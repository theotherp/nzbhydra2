

package org.nzbhydra.downloading.downloaders.torbox;

import com.google.common.collect.Lists;
import jakarta.annotation.Nullable;
import lombok.extern.slf4j.Slf4j;
import okhttp3.Request;
import org.jetbrains.annotations.NotNull;
import org.nzbhydra.GenericResponse;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.downloading.NzbAddingType;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.config.indexer.SearchModuleType;
import org.nzbhydra.downloading.DownloaderType;
import org.nzbhydra.downloading.FileDownloadStatus;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.downloading.IndexerSpecificDownloadExceptions;
import org.nzbhydra.downloading.Infohash;
import org.nzbhydra.downloading.downloaders.Downloader;
import org.nzbhydra.downloading.downloaders.DownloaderEntry;
import org.nzbhydra.downloading.downloaders.DownloaderStatus;
import org.nzbhydra.downloading.downloaders.torbox.mapping.AddUDlResponse;
import org.nzbhydra.downloading.downloaders.torbox.mapping.CheckCachedResponse;
import org.nzbhydra.downloading.downloaders.torbox.mapping.EditDownloadResponse;
import org.nzbhydra.downloading.downloaders.torbox.mapping.TagsResponse;
import org.nzbhydra.downloading.downloaders.torbox.mapping.TorboxAddUdlData;
import org.nzbhydra.downloading.downloaders.torbox.mapping.TorboxDownload;
import org.nzbhydra.downloading.downloaders.torbox.mapping.UsenetListResponse;
import org.nzbhydra.downloading.downloadurls.DownloadUrlBuilder;
import org.nzbhydra.downloading.exceptions.DownloaderException;
import org.nzbhydra.downloading.exceptions.DownloaderUnreachableException;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.nzbhydra.webaccess.HydraOkHttp3ClientHttpRequestFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.JsonNode;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

@Slf4j
@Component("torboxdownloader")
public class Torbox extends Downloader {

    private enum ResultType {
        TORBOX_TORRENT,
        TORRENT,
        MAGNET,
        TORBOX_USENET,
        NZB
    }

    // TODO sist 14.12.2024: Switching the downloader doesn't update the status footer

    private static final String HOST = "torbox.app";
    private static final String BASE_URL = "https://torbox.app";
    private static final Set<String> FINISHED_STATES = Set.of("failed", "completed", "cached", "expired");
    private static final String BASE_API_URL = "https://api.torbox.app/v1/api";
    public static final Duration CACHE_TIME = Duration.ofSeconds(5);
    static final int HASHES_PER_CACHE_CHECK = 100;
    static final int MAX_HASHES_TO_CHECK = 1000;

    private final RestTemplate restTemplate;
    private Instant lastUpdate = Instant.MIN;
    private final List<TorboxDownload> lastTorboxDownloads = new ArrayList<>();


    public Torbox(FileHandler nzbHandler, SearchResultRepository searchResultRepository, ApplicationEventPublisher applicationEventPublisher, IndexerSpecificDownloadExceptions indexerSpecificDownloadExceptions, ConfigProvider configProvider, HydraOkHttp3ClientHttpRequestFactory requestFactory, DownloadUrlBuilder downloadUrlBuilder, TorboxHttpRequestFactory torboxHttpRequestFactory) {
        super(nzbHandler, searchResultRepository, applicationEventPublisher, indexerSpecificDownloadExceptions, configProvider, downloadUrlBuilder);
        this.restTemplate = new RestTemplate(torboxHttpRequestFactory);
        this.restTemplate.getInterceptors().add((request, body, execution) -> {
            request.getHeaders().add("Authorization", "Bearer " + downloaderConfig.getApiKey());
            request.getHeaders().add("User-Agent", "NZBHydra2");
            return execution.execute(request, body);
        });
    }

    @Override
    public GenericResponse checkConnection() {
        log.debug("Checking connection");
        UriComponentsBuilder url = getBaseUrl().path("/user/me");

        try {
            ResponseEntity<String> response = restTemplate.getForEntity(getBaseUrl().path("/user/me").toUriString(), String.class);
            if (response.getStatusCode().is2xxSuccessful()) {
                log.info("Connection check with torbox using URL {} successful", url.toUriString());
                return new GenericResponse(true, null);
            }
            log.error("Connection check with torbox using URL {} failed. Response code: {}. Response body:\n{}", url, response.getStatusCode(), response.getBody());
            return new GenericResponse(false, null);
        } catch (RestClientException e) {
            log.info("Connection check with torbox using URL {} failed: {}", url.toUriString(), e.getMessage());
            return new GenericResponse(false, e.getMessage());
        }
    }

    private Request.Builder getRequestBuilder(UriComponentsBuilder uriComponentsBuilder) {
        return new Request.Builder().url(uriComponentsBuilder.toUriString()).header("Authorization", "Bearer " + downloaderConfig.getApiKey());
    }

    /**
     * Torbox has no categories but tags, which also decide the WebDAV subfolder. The tags of the account are offered
     * as categories, and a category chosen when adding is assigned to the new download as its tag.
     */
    @Override
    public List<String> getCategories() {
        //Tags are optional, so a failure to load them must not prevent sending downloads. Like NZBGet, no categories are offered then
        String url = getBaseUrl().path("/tags/mytags").toUriString();
        try {
            ResponseEntity<TagsResponse> response = restTemplate.getForEntity(url, TagsResponse.class);
            TagsResponse body = response.getBody();
            if (body == null || !body.isSuccess()) {
                String error = body == null ? "empty response" : body.getError();
                log.error("Loading tags from torbox failed. Error: {}. Details:\n{}", error, body == null ? null : body.getDetail());
                return List.of();
            }
            if (body.getData() == null) {
                return List.of();
            }
            return body.getData().entrySet().stream()
                .map(entry -> entry.getValue() != null && entry.getValue().getDisplay_name() != null ? entry.getValue().getDisplay_name() : entry.getKey())
                .sorted(String.CASE_INSENSITIVE_ORDER)
                .toList();
        } catch (RestClientException e) {
            log.error("Error loading tags from torbox: {}", e.getMessage());
            return List.of();
        }
    }

    /**
     * Returns those of the given torrent infohashes that Torbox has cached, so adding them makes the files available
     * right away. Hashes that are not infohashes are skipped. Torbox's GET endpoint takes about 100 hashes per
     * request, so they are checked in chunks, and at most {@link #MAX_HASHES_TO_CHECK} of them to keep a search with
     * thousands of results from sending dozens of requests to Torbox.
     */
    public Set<String> checkCached(Collection<String> hashes) throws DownloaderException {
        List<String> toCheck = hashes.stream()
            .map(Infohash::normalize)
            .filter(Objects::nonNull)
            .distinct()
            .limit(MAX_HASHES_TO_CHECK)
            .toList();
        if (toCheck.size() < hashes.size()) {
            log.debug("Checking {} of {} hashes for torbox cache status", toCheck.size(), hashes.size());
        }
        Set<String> cached = new HashSet<>();
        for (List<String> chunk : Lists.partition(toCheck, HASHES_PER_CACHE_CHECK)) {
            String url = getBaseUrl().path("/torrents/checkcached")
                .queryParam("hash", String.join(",", chunk))
                .queryParam("format", "list")
                .queryParam("list_files", false)
                .toUriString();
            try {
                CheckCachedResponse body = restTemplate.getForEntity(url, CheckCachedResponse.class).getBody();
                if (body == null || !body.isSuccess()) {
                    String error = body == null ? "empty response" : body.getError();
                    log.error("Checking cache status with torbox failed. Error: {}. Details: {}", error, body == null ? null : body.getDetail());
                    throw new DownloaderException("Torbox returned error: " + error);
                }
                cached.addAll(extractCachedHashes(body.getData()));
            } catch (RestClientException e) {
                log.error("Error checking cache status with torbox: {}", e.getMessage());
                throw new DownloaderException("Error checking cache status with torbox", e);
            }
        }
        log.debug("Torbox has {} of {} checked torrents cached", cached.size(), toCheck.size());
        return cached;
    }

    /**
     * Reads the hashes from the list format. An object keyed by hash (format=object) is accepted as well.
     */
    private static Set<String> extractCachedHashes(@Nullable JsonNode data) {
        Set<String> hashes = new HashSet<>();
        if (data == null || data.isNull()) {
            return hashes;
        }
        if (data.isArray()) {
            for (JsonNode entry : data) {
                JsonNode hash = entry.get("hash");
                if (hash != null && hash.isString()) {
                    String normalized = Infohash.normalize(hash.asString());
                    if (normalized != null) {
                        hashes.add(normalized);
                    }
                }
            }
        } else if (data.isObject()) {
            for (String key : data.propertyNames()) {
                String normalized = Infohash.normalize(key);
                if (normalized != null) {
                    hashes.add(normalized);
                }
            }
        }
        return hashes;
    }

    @Override
    public String addLink(String link, String title, DownloadType downloadType, String category) throws DownloaderException {
        return sendAddRequest(link.getBytes(StandardCharsets.UTF_8), title, "link", "link", downloadType, category);
    }

    @Override
    public String addContent(byte[] content, String title, DownloadType downloadType, String category) throws DownloaderException {
        return sendAddRequest(content, title, "file", "data", downloadType, category);
    }

    private String sendAddRequest(byte[] value, String title, String addType, String descInLog, DownloadType downloadType, String category) throws DownloaderException {
        log.debug("Sending {} for \"{}\" to torbox", descInLog, title);
        UriComponentsBuilder url;
        // We have no way of knowing if the original search result was a torrent or usenet result. Kinda hacky, I know...
        final ResultType resultType = determineResultType(value, title, downloadType);

        switch (resultType) {
            case TORBOX_USENET, NZB -> url = getBaseUrl().path("/usenet/createusenetdownload");
            case TORBOX_TORRENT, TORRENT, MAGNET -> url = getBaseUrl().path("/torrents/createtorrent");
            default -> throw new IllegalStateException("Unexpected result type " + resultType);
        }

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        MultiValueMap<String, Object> map = new LinkedMultiValueMap<>();
        if (addType.equals("file") && resultType != ResultType.MAGNET) {
            ByteArrayResource fileResource = new ByteArrayResource(value) {
                @Override
                public String getFilename() {
                    return suffixTitleToResultType(title, resultType);
                }
            };
            map.add("file", fileResource);
        } else {
            if (resultType == ResultType.MAGNET || ("link".equals(addType) && new String(value).startsWith("magnet"))) {
                map.add("magnet", URLDecoder.decode(new String(value), StandardCharsets.UTF_8));
            } else {
                map.add(addType, value);
            }
        }
        map.add("name", title);
        HttpEntity<MultiValueMap<String, Object>> request = new HttpEntity<>(map, headers);
        try {
            ResponseEntity<AddUDlResponse> entity = restTemplate.postForEntity(url.toUriString(), request, AddUDlResponse.class);
            AddUDlResponse dlResponse = entity.getBody();
            if (dlResponse == null) {
                log.error("Error adding {} for \"{}\" to torbox: torbox returned an empty response", descInLog, title);
                throw new DownloaderException("Torbox returned an empty response");
            }
            if (dlResponse.isSuccess()) {
                final String downloadId = extractDownloadId(dlResponse.getData(), resultType);
                if (downloadId == null) {
                    log.error("Error adding {} for \"{}\" to torbox: torbox reported success but did not return a download ID", descInLog, title);
                    throw new DownloaderException("Torbox did not return a download ID for " + title);
                }
                log.info("Successfully added \"{}\" to torbox", title);
                if (category != null && !category.isBlank()) {
                    assignTag(dlResponse.getData(), resultType, title, category.trim());
                }
                return downloadId;
            }
            log.error("Error adding {} for NZB {} to torbox. Error: {}\nDetail:{}", descInLog, title, dlResponse.getError(), dlResponse.getDetail());
            throw new DownloaderException("Torbox returned error: " + dlResponse.getError());

        } catch (DownloaderException e) {
            //Already logged and carries a specific message, don't hide it behind the generic one below
            throw e;
        } catch (ResourceAccessException | HttpServerErrorException.BadGateway | HttpServerErrorException.ServiceUnavailable | HttpServerErrorException.GatewayTimeout e) {
            //No answer from Torbox itself, so it may still have added the download
            log.error("No answer from torbox when sending {} for {}", descInLog, title, e);
            throw new DownloaderUnreachableException("Error sending " + descInLog + " to torbox: " + e.getMessage(), e);
        } catch (Exception e) {
            log.error("Unexpected response when sending add request for {} to torbox", title, e);
            throw new DownloaderException("Error sending " + descInLog + " to torbox", e);
        }
    }

    /**
     * Torbox's create endpoints don't take tags, so the tag is set by editing the download afterwards. The edit
     * replaces the download's name and tags, which is why the name is sent again. The download was already added, so
     * a failure here is only logged.
     */
    private void assignTag(TorboxAddUdlData data, ResultType resultType, String title, String tag) {
        boolean isUsenet = resultType == ResultType.TORBOX_USENET || resultType == ResultType.NZB;
        String id = isUsenet ? data.getUsenetdownload_id() : (data.getTorrent_id() == null ? null : String.valueOf(data.getTorrent_id()));
        if (id == null) {
            log.warn("Unable to assign tag \"{}\" to \"{}\": torbox did not return its ID", tag, title);
            return;
        }
        UriComponentsBuilder url = getBaseUrl().path(isUsenet ? "/usenet/editusenetdownload" : "/torrents/edittorrent");
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put(isUsenet ? "usenet_download_id" : "torrent_id", Long.parseLong(id));
            body.put("name", title);
            body.put("tags", List.of(tag));
            ResponseEntity<EditDownloadResponse> response = restTemplate.exchange(url.toUriString(), HttpMethod.PUT, new HttpEntity<>(body, headers), EditDownloadResponse.class);
            EditDownloadResponse editResponse = response.getBody();
            if (editResponse != null && editResponse.isSuccess()) {
                log.info("Assigned tag \"{}\" to \"{}\" in torbox", tag, title);
            } else {
                log.warn("Unable to assign tag \"{}\" to \"{}\" in torbox. Error: {}. Details: {}", tag, title,
                    editResponse == null ? "empty response" : editResponse.getError(), editResponse == null ? null : editResponse.getDetail());
            }
        } catch (Exception e) {
            log.warn("Unable to assign tag \"{}\" to \"{}\" in torbox", tag, title, e);
        }
    }

    /**
     * The usenet endpoint answers with a usenet download ID, the torrent endpoint with a hash and a numeric torrent ID.
     * For torrents the hash is preferred: torbox's torrent and usenet ID spaces are independent and we only ever list
     * usenet entries (by numeric ID), so a stored torrent ID could equals-match an unrelated usenet entry while a hash
     * cannot. Returns null only when torbox reported success without any usable identifier.
     */
    @Nullable
    private static String extractDownloadId(@Nullable TorboxAddUdlData data, ResultType resultType) {
        if (data == null) {
            return null;
        }
        if (resultType == ResultType.TORBOX_USENET || resultType == ResultType.NZB) {
            return data.getUsenetdownload_id();
        }
        if (data.getHash() != null) {
            return data.getHash();
        }
        return data.getTorrent_id() == null ? null : String.valueOf(data.getTorrent_id());
    }

    private static ResultType determineResultType(byte[] value, String title, DownloadType downloadType) throws DownloaderException {
        String valueString = new String(value);
        final ResultType resultType;

        if (downloadType == DownloadType.TORRENT) {
            resultType = ResultType.TORRENT;
        } else if (downloadType == DownloadType.NZB) {
            resultType = ResultType.NZB;
        } else if (valueString.contains("usenet/download")) {
            resultType = ResultType.TORBOX_USENET;
        } else if (valueString.startsWith("magnet:")) {
            resultType = ResultType.MAGNET;
        } else {
            throw new DownloaderException("Unable to determine type of download for " + title + " from type " + downloadType + " and content " + valueString);
        }
        return resultType;
    }

    /**
     * Append the file extension matching the result type. Torrents must not be named .nzb,
     * otherwise Torbox's torrent endpoint rejects the upload.
     */
    private static String suffixTitleToResultType(String title, ResultType resultType) {
        boolean isNzb = resultType == ResultType.NZB || resultType == ResultType.TORBOX_USENET;
        String suffix = isNzb ? ".nzb" : ".torrent";
        if (!title.toLowerCase().endsWith(suffix)) {
            title += suffix;
        }
        return title;
    }

    @Override
    public DownloaderStatus getStatus() throws DownloaderException {
        List<TorboxDownload> downloadingEntries = getLastTorboxDownloads().stream().filter(x -> "downloading".equals(x.getDownloadState())).toList();
        long downloadSpeedKb = downloadingEntries.stream().mapToLong(TorboxDownload::getDownloadSpeedBytes).sum() / 1024;
        addDownloadRate(downloadSpeedKb);
        DownloaderStatus.DownloaderStatusBuilder statusBuilder = DownloaderStatus.builder()
                .downloaderName("Torbox")
                .downloaderType(DownloaderType.TORBOX)
                .state(downloadingEntries.isEmpty() ? DownloaderStatus.State.IDLE : DownloaderStatus.State.DOWNLOADING)
                .url(BASE_URL)
                .downloadingRatesInKilobytes(getDownloadRates())
                .downloadRateInKilobytes(downloadSpeedKb)
                .elementsInQueue(downloadingEntries.size());
        if (!downloadingEntries.isEmpty()) {
            double etaSeconds = downloadingEntries.stream().mapToLong(TorboxDownload::getEta).average().orElse(0);
            long remainingMegaBytes = downloadingEntries.stream().mapToLong(TorboxDownload::getSize).sum() / 1024 / 1024;

            TorboxDownload torboxDownload = downloadingEntries.get(0);
            statusBuilder = statusBuilder
                    .remainingSeconds((long) etaSeconds)
                    .remainingSizeInMegaBytes(remainingMegaBytes)
                    .downloadingTitle(torboxDownload.getName())
                    .downloadingTitlePercentFinished((int) (100 * torboxDownload.getProgress()))
                    .downloadingTitleRemainingSizeKilobytes(torboxDownload.getSize() / 1024)
                    .downloadingTitleRemainingTimeSeconds(torboxDownload.getEta())
            ;
        }
        return statusBuilder.build();
    }

    @Override
    public List<DownloaderEntry> getHistory(Instant earliestDownload) throws DownloaderException {
        return getDownloaderEntries()
                .stream()
            .filter(x -> x.getStatus() != null && FINISHED_STATES.contains(x.getStatus()))
                .toList();
    }

    @Override
    public List<DownloaderEntry> getQueue(@Nullable Instant earliestDownload) throws DownloaderException {
        return getDownloaderEntries()
                .stream()
            .filter(x -> x.getStatus() == null || !FINISHED_STATES.contains(x.getStatus()))
                .toList();
    }

    @NotNull
    private List<DownloaderEntry> getDownloaderEntries() throws DownloaderException {
        return getLastTorboxDownloads().stream().map(entry -> DownloaderEntry.builder()
                        .nzbId(String.valueOf(entry.getId()))
                        .nzbName(entry.getName())
                        .time(entry.getCreated_at())
                        .status(entry.getDownloadState())
                        .build())
                .toList();
    }

    @Override
    protected NzbAddingType getNzbAddingType(DownloadType downloadType, SearchResultEntity searchResult) {
        IndexerConfig indexer = configProvider.getIndexerByName(searchResult.getIndexer().getName());
        if (downloadType == DownloadType.TORBOX
            || indexer.getSearchModuleType() == SearchModuleType.TORBOX
            || indexer.getHost().contains("torbox.app")
        ) {
            //Torbox only allows downloading their results for themselves
            return NzbAddingType.SEND_LINK;
        }
        if (downloadType == DownloadType.TORRENT) {
            //Magnet links can be sent directly, but HTTP URLs to .torrent files need to be downloaded and uploaded as file content
            if (searchResult.isMagnetLink()) {
                return NzbAddingType.SEND_LINK;
            }
            return NzbAddingType.UPLOAD;
        }
        return NzbAddingType.UPLOAD;
    }

    private List<TorboxDownload> getLastTorboxDownloads() throws DownloaderException {
        if (lastUpdate.isAfter(Instant.now().minus(CACHE_TIME))) {
            return lastTorboxDownloads;
        }
        UriComponentsBuilder url = getBaseUrl()
                .path("/usenet/mylist")
                .queryParam("bypass_cache", true);
        try {
            ResponseEntity<UsenetListResponse> response = restTemplate.getForEntity(url.toUriString(), UsenetListResponse.class);
            UsenetListResponse body = response.getBody();

            if (response.getStatusCode().is2xxSuccessful()) {
                lastUpdate = Instant.now();
                lastTorboxDownloads.clear();
                if (body != null && body.getData() != null) {
                    lastTorboxDownloads.addAll(body.getData());
                }
                return lastTorboxDownloads;
            }
            log.error("Loading usenet list from torbox failed. Error: {}. Details:\n{}", body.getError(), body.getDetail());
            throw new DownloaderException("Error loading usenet list from torbox. Error: " + body.getError());

        } catch (RestClientException e) {
            throw new DownloaderException("Error loading usenet list from torbox", e);
        }
    }

    /**
     * Not supported: a torbox download is the downloaded content itself, so removing it would delete the files.
     */
    @Override
    protected void removeFromHistory(DownloaderEntry entry) {
        log.debug("Not removing {} from torbox because that would delete its files", entry.getNzbName());
    }

    @Override
    protected FileDownloadStatus getDownloadStatusFromDownloaderEntry(DownloaderEntry entry, StatusCheckType statusCheckType) {
        if (entry.getStatus() == null) {
            return FileDownloadStatus.NONE;
        }
        switch (entry.getStatus()) {
            //Expired downloads were finished but their files have since been removed by torbox
            case "completed", "cached", "expired" -> {
                return FileDownloadStatus.CONTENT_DOWNLOAD_SUCCESSFUL;
            }
            case "failed" -> {
                return FileDownloadStatus.CONTENT_DOWNLOAD_ERROR;
            }
            case "downloading" -> {
                return FileDownloadStatus.NZB_ADDED;
            }
            default -> {
                return FileDownloadStatus.NONE;
            }
        }

    }


    UriComponentsBuilder getBaseUrl() {
        String url = downloaderConfig.getUrl();
        return UriComponentsBuilder.fromUriString(url == null || url.isBlank() ? BASE_API_URL : url);
    }


}
