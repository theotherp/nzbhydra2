package org.nzbhydra.downloading.downloaders.sabnzbd;

import com.google.common.base.Strings;
import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.apache.commons.lang3.StringUtils;
import org.nzbhydra.GenericResponse;
import org.nzbhydra.Jackson;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.downloading.DownloaderType;
import org.nzbhydra.downloading.FileDownloadStatus;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.downloading.IndexerSpecificDownloadExceptions;
import org.nzbhydra.downloading.downloaders.Downloader;
import org.nzbhydra.downloading.downloaders.DownloaderEntry;
import org.nzbhydra.downloading.downloaders.DownloaderStatus;
import org.nzbhydra.downloading.downloaders.sabnzbd.mapping.AddNzbResponse;
import org.nzbhydra.downloading.downloaders.sabnzbd.mapping.CategoriesResponse;
import org.nzbhydra.downloading.downloaders.sabnzbd.mapping.HistoryEntry;
import org.nzbhydra.downloading.downloaders.sabnzbd.mapping.HistoryResponse;
import org.nzbhydra.downloading.downloaders.sabnzbd.mapping.Queue;
import org.nzbhydra.downloading.downloaders.sabnzbd.mapping.QueueEntry;
import org.nzbhydra.downloading.downloaders.sabnzbd.mapping.QueueResponse;
import org.nzbhydra.downloading.downloadurls.DownloadUrlBuilder;
import org.nzbhydra.downloading.exceptions.DownloaderException;
import org.nzbhydra.downloading.exceptions.DownloaderUnreachableException;
import org.nzbhydra.downloading.exceptions.DuplicateNzbException;
import org.nzbhydra.logging.LoggingMarkers;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.nzbhydra.webaccess.HydraOkHttp3ClientHttpRequestFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.client.UnknownContentTypeException;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.core.JacksonException;

import java.io.IOException;
import java.net.ConnectException;
import java.net.URI;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class Sabnzbd extends Downloader {

    private static final Logger logger = LoggerFactory.getLogger(Sabnzbd.class);

    private static final Map<String, FileDownloadStatus> SABNZBD_STATUS_TO_HYDRA_STATUS = new HashMap<>();

    static {
        //TODO Get feedback from Safihre how well mapping would work and how/if any NZBs would be reported which were rejected
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Grabbing", FileDownloadStatus.REQUESTED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Queued", FileDownloadStatus.NZB_ADDED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Paused", FileDownloadStatus.NZB_ADDED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Checking", FileDownloadStatus.NZB_ADDED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Downloading", FileDownloadStatus.NZB_ADDED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("QuickCheck", FileDownloadStatus.NZB_ADDED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Verifying", FileDownloadStatus.NZB_ADDED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Repairing", FileDownloadStatus.NZB_ADDED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Fetching", FileDownloadStatus.NZB_ADDED);// Fetching additional blocks
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Extracting", FileDownloadStatus.NZB_ADDED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Moving", FileDownloadStatus.NZB_ADDED);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Running", FileDownloadStatus.NZB_ADDED);// Running PP Script
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Completed", FileDownloadStatus.CONTENT_DOWNLOAD_SUCCESSFUL);
        SABNZBD_STATUS_TO_HYDRA_STATUS.put("Failed", FileDownloadStatus.CONTENT_DOWNLOAD_ERROR);
    }

    private final RestTemplate restTemplate;
    private final HydraOkHttp3ClientHttpRequestFactory requestFactory;

    public Sabnzbd(FileHandler nzbHandler, SearchResultRepository searchResultRepository, ApplicationEventPublisher applicationEventPublisher, IndexerSpecificDownloadExceptions indexerSpecificDownloadExceptions, ConfigProvider configProvider, RestTemplate restTemplate, HydraOkHttp3ClientHttpRequestFactory requestFactory, DownloadUrlBuilder downloadUrlBuilder) {
        super(nzbHandler, searchResultRepository, applicationEventPublisher, indexerSpecificDownloadExceptions, configProvider, downloadUrlBuilder);
        this.restTemplate = new RestTemplate(requestFactory);
        this.restTemplate.getInterceptors().add((request, body, execution) -> {
            request.getHeaders().add("User-Agent", "NZBHydra2");
            return execution.execute(request, body);
        });
        this.requestFactory = requestFactory;
    }

    private UriComponentsBuilder getBaseUrl() {
        UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(downloaderConfig.getUrl()).pathSegment("api");
        if (!Strings.isNullOrEmpty(downloaderConfig.getApiKey())) {
            builder.queryParam("apikey", downloaderConfig.getApiKey());
        }
        builder.queryParam("output", "json");
        return builder;
    }

    @Override
    public String addLink(String url, String title, DownloadType downloadType, String category) throws DownloaderException {
        logger.debug("Sending link for NZB {} to sabnzbd", title);
        title = suffixNzbToTitle(title);
        title = title.replace("\"", "_").replace("/", "_");
        UriComponentsBuilder urlBuilder = getBaseUrl();
        urlBuilder.queryParam("mode", "addurl").queryParam("name", url).queryParam("nzbname", title).queryParam("priority", getPriority());
        if (!Strings.isNullOrEmpty(category)) {
            urlBuilder.queryParam("cat", category);
        }
        String nzoId = sendAddNzbLinkCommand(urlBuilder, null, HttpMethod.POST);
        logger.info("Successfully added link {} for NZB \"{}\" to sabnzbd queue with ID {}", url, title, nzoId);
        return nzoId;
    }


    private String sendAddNzbLinkCommand(UriComponentsBuilder urlBuilder, HttpEntity<?> httpEntity, HttpMethod httpMethod) throws DownloaderException {
        try {
            URI url = urlBuilder.build().encode().toUri();
            ResponseEntity<AddNzbResponse> response = restTemplate.exchange(url, httpMethod, httpEntity, AddNzbResponse.class);
            if (!response.getStatusCode().is2xxSuccessful()) {
                throw new DownloaderException("Downloader returned status code " + response.getStatusCode());
            }
            if (!response.getBody().isStatus()) {
                throw new DownloaderException("Downloader says NZB was not added successfully.");
            }
            if (response.getBody().getNzoIds().isEmpty()) {
                throw new DownloaderException("Sabnzbd says NZB was added successfully but didn't return an NZO ID");
            }
            return response.getBody().getNzoIds().get(0);
        } catch (RestClientException e) {
            throw new DownloaderUnreachableException("Error while adding NZB(s): " + e.getMessage());
        }
    }

    @Override
    public String addContent(byte[] fileContent, String title, DownloadType downloadType, String category) throws DownloaderException {
        //Using OKHTTP here because RestTemplate wouldn't work
        logger.debug("Uploading NZB {} to sabnzbd", title);
        UriComponentsBuilder urlBuilder = getBaseUrl();
        title = suffixNzbToTitle(title);
        title = title.replace("\"", "_").replace("/", "_");
        urlBuilder.queryParam("mode", "addfile").queryParam("nzbname", title).queryParam("priority", getPriority());
        if (!Strings.isNullOrEmpty(category)) {
            urlBuilder.queryParam("cat", category);
        }
        RequestBody formBody = new MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("name", title, RequestBody.create(MediaType.parse(org.springframework.http.MediaType.APPLICATION_XML_VALUE), fileContent)).build();
        Request request = new Request.Builder()
                .url(urlBuilder.toUriString())
            .header("User-Agent", "NZBHydra2")
                .post(formBody)
                .build();
        OkHttpClient client = requestFactory.getOkHttpClient(urlBuilder.build().encode().toUri().getHost());
        try (Response response = client.newCall(request).execute(); ResponseBody body = response.body()) {
            if (!response.isSuccessful()) {
                throw new DownloaderException("Downloader returned status code " + response.code() + " and message " + response.message());
            }
            final String bodyContent = body.string();
            AddNzbResponse addNzbResponse = Jackson.JSON_MAPPER.readValue(bodyContent, AddNzbResponse.class);
            if (addNzbResponse.getNzoIds().isEmpty()) {
                //We'll assume this is a duplicate, the documentation doesn't say anything about it
                logger.warn("Tried to add NZB \"{}\" but sabNZBd reports it as a duplicate", title);
                throw new DuplicateNzbException("Duplicate: " + title);
            }
            String nzoId = addNzbResponse.getNzoIds().get(0);
            logger.info("Successfully added NZB \"{}\" to sabnzbd queue with ID {}", title, nzoId);
            return nzoId;
        } catch (JacksonException | IOException e) {
            throw new DownloaderException("Error while communicating with downloader: " + e.getMessage());
        }

    }

    private String getPriority() {
        if (downloaderConfig.isAddPaused()) {
            return "-2";
        }
        return "-100";
    }

    @Override
    public DownloaderStatus getStatus() throws DownloaderException {
        UriComponentsBuilder uriBuilder = getBaseUrl().queryParam("mode", "queue");
        QueueResponse queueResponse = null;
        try {
            queueResponse = callSabnzb(uriBuilder.build().toUri(), QueueResponse.class);
            resetStatusErrorThrottle();
        } catch (DownloaderException e) {
            return handleStatusRequestError(logger, "Error contacting sabnzbd", e);
        }
        DownloaderStatus status = new DownloaderStatus();
        if (queueResponse == null || queueResponse.getQueue() == null || queueResponse.getQueue().getSlots() == null) {
            throw new DownloaderException("Sanzbd returned empty respone");
        }
        Queue queue = queueResponse.getQueue();
        if (queue.getPaused()) {
            status.setState(DownloaderStatus.State.PAUSED);
        } else if ("Downloading".equals(queue.getStatus())) {
            status.setState(DownloaderStatus.State.DOWNLOADING);
        } else {
            status.setState(DownloaderStatus.State.IDLE);
        }
        status.setDownloaderType(DownloaderType.SABNZBD);
        status.setDownloaderName(downloaderConfig.getName());

        if (queue.getKbpersec() != null) {
            status.setDownloadRateInKilobytes((long) Float.parseFloat(queue.getKbpersec()));
            addDownloadRate(status.getDownloadRateInKilobytes());
        }
        status.setElementsInQueue(queue.getSlots().size());
        if (queue.getMbleft() != null) {
            status.setRemainingSizeInMegaBytes((long) Float.parseFloat(queue.getMbleft()));
        }
        status.setRemainingSeconds(parseRemainingTime(queue.getTimeleft()));
        status.setFreeIncompleteDiskSpaceBytes(parseGigabytesToBytes(queue.getDiskspace1()));
        status.setFreeDiskSpaceBytes(parseGigabytesToBytes(queue.getDiskspace2()));

        if (!queue.getSlots().isEmpty()) {
            QueueEntry currentEntry = queue.getSlots().get(0);
            status.setDownloadingTitle(currentEntry.getFilename());
            status.setDownloadingTitleRemainingTimeSeconds(parseRemainingTime(currentEntry.getTimeleft()));
            status.setDownloadingTitleRemainingSizeKilobytes((long) Float.parseFloat(currentEntry.getMbleft()) * 1024);
            status.setDownloadingTitlePercentFinished(Integer.parseInt(currentEntry.getPercentage()));
        }

        status.setDownloadingRatesInKilobytes(getDownloadRates());
        return status;
    }

    private Long parseGigabytesToBytes(String gigabytes) {
        if (Strings.isNullOrEmpty(gigabytes)) {
            return null;
        }
        try {
            return (long) (Double.parseDouble(gigabytes) * 1024D * 1024D * 1024D);
        } catch (NumberFormatException e) {
            logger.debug("Unable to parse disk space from value '{}'", gigabytes);
            return null;
        }
    }

    private long parseRemainingTime(String timeleft) {
        if (Strings.isNullOrEmpty(timeleft)) {
            return 0;
        }
        try {
            if (StringUtils.countMatches(timeleft, ":") == 3) {
                return durationStringToSeconds(timeleft);
            }
            return durationStringToSeconds(timeleft);
        } catch (Exception e) {
            logger.error("Unable to parse time left from value '{}'", timeleft);
            return 0;
        }
    }

    static int durationStringToSeconds(String duration) {
        String[] tokens = duration.split(":");
        if (tokens.length == 2) {
            int minutes = Integer.parseInt(tokens[0]);
            int seconds = Integer.parseInt(tokens[1]);
            return 60 * minutes + seconds;
        } else {
            int hours = Integer.parseInt(tokens[0]);
            int minutes = Integer.parseInt(tokens[1]);
            int seconds = Integer.parseInt(tokens[2]);
            return 3600 * hours + 60 * minutes + seconds;
        }
    }

    @Override
    public List<DownloaderEntry> getHistory(Instant earliestDownloadTime) throws DownloaderException {
        //TODO: Store and use last_history_update? See https://sabnzbd.org/wiki/advanced/api#history_main
        UriComponentsBuilder uriBuilder = getBaseUrl().queryParam("mode", "history").queryParam("archive", "0");
        HistoryResponse queueResponse = callSabnzb(uriBuilder.build().toUri(), HistoryResponse.class);
        List<DownloaderEntry> historyEntries = new ArrayList<>();
        for (HistoryEntry historyEntry : queueResponse.getHistory().getSlots()) {
            DownloaderEntry entry = new DownloaderEntry();
            entry.setNzbId(historyEntry.getNzo_id());
            entry.setNzbName(historyEntry.getName()); //nzbName ends with .nzb
            entry.setStatus(historyEntry.getStatus());
            entry.setTime(Instant.ofEpochSecond(historyEntry.getCompleted()));
            if (entry.getTime().isBefore(earliestDownloadTime)) {
                logger.debug(LoggingMarkers.DOWNLOAD_STATUS_UPDATE, "Stopping transforming history entries because the current history entry is from {} which is before earliest download to check which is from {}. Found {} entries before this one", entry.getTime(), earliestDownloadTime, historyEntries.size());
                return historyEntries;
            }
            historyEntries.add(entry);
        }

        return historyEntries;
    }

    @Override
    public List<DownloaderEntry> getQueue(Instant earliestDownload) throws DownloaderException {
        UriComponentsBuilder uriBuilder = getBaseUrl().queryParam("mode", "queue");
        QueueResponse queueResponse = callSabnzb(uriBuilder.build().toUri(), QueueResponse.class);
        List<DownloaderEntry> historyEntries = new ArrayList<>();
        for (QueueEntry slotEntry : queueResponse.getQueue().getSlots()) {
            DownloaderEntry entry = new DownloaderEntry();
            entry.setNzbId(slotEntry.getNzo_id());
            entry.setNzbName(slotEntry.getFilename()); //Does not end with NZB
            entry.setStatus(slotEntry.getStatus());
            historyEntries.add(entry);
        }

        return historyEntries;
    }

    @Override
    protected void removeFromHistory(DownloaderEntry entry) throws DownloaderException {
        //del_files is not set, so only the history entry is removed and the downloaded files are kept
        UriComponentsBuilder uriBuilder = getBaseUrl().queryParam("mode", "history").queryParam("name", "delete").queryParam("value", entry.getNzbId());
        Map<?, ?> response = callSabnzb(uriBuilder.build().encode().toUri(), Map.class);
        if (response == null || !Boolean.TRUE.equals(response.get("status"))) {
            throw new DownloaderException("sabnzbd did not confirm the removal. Response: " + response);
        }
    }

    protected <T> T callSabnzb(URI uri, Class<T> responseType) throws DownloaderException {
        try {
            return restTemplate.getForObject(uri, responseType);
        } catch (RestClientException e) {
            throw new DownloaderException("Error while calling sabNZBd", e);
        }
    }

    @Override
    protected FileDownloadStatus getDownloadStatusFromDownloaderEntry(DownloaderEntry entry, StatusCheckType statusCheckType) {
        return SABNZBD_STATUS_TO_HYDRA_STATUS.get(entry.getStatus());
    }

    @Override
    public GenericResponse checkConnection() {
        logger.debug("Checking connection");
        UriComponentsBuilder baseUrl = getBaseUrl();
        try {
            final ResponseEntity<QueueResponse> exchange = restTemplate.exchange(baseUrl.queryParam("mode", "queue").build().toUri().toString(), HttpMethod.GET, null, QueueResponse.class);
            if (!exchange.getStatusCode().is2xxSuccessful()) {
                logger.info("Connection check with sabNZBd using URL {}\n failed: Response body: {}", baseUrl.toUriString(), exchange.getBody().toString());
                return new GenericResponse(false, "Connection check with sabnzbd failed. Status code: " + exchange.getStatusCode() + ".The log may contain more infos.");
            }
            if (exchange.getBody() == null || exchange.getBody().getQueue() == null) {
                logger.info("Connection check with sabNZBd using URL {} failed. Unable to parse response.", baseUrl.toUriString());
                return new GenericResponse(false, "Connection check with sabnzbd failed. Unable to parse response.");
            }
            logger.info("Connection check with sabNZBd using URL {} successful", baseUrl.toUriString());
            return new GenericResponse(true, null);
        } catch (UnknownContentTypeException e) {
            logger.info("Connection check with sabnzbd using URL {} failed. Hydra was unable to parse the response. This usually means that whatever is behind that URL is not sabNZBd. Response: {}", baseUrl.toUriString(), e.getMessage());
            return new GenericResponse(false, "Connection check failed. Whatever is behind that URL is probably not sabNZBd.");
        } catch (RestClientException e) {
            Throwable exception = e;
            if (exception.getCause() != null && exception.getCause() instanceof ConnectException) {
                exception = exception.getCause();
            }
            logger.info("Connection check with sabNZBd using URL {} failed: {}", baseUrl.toUriString(), exception.getMessage());
            return new GenericResponse(false, exception.getMessage());
        } catch (Exception e) {
            logger.info("Connection check with sabNZBd using URL {} failed: {}", baseUrl.toUriString(), e.getMessage());
            return new GenericResponse(false, e.getMessage());
        }
    }

    @Override
    public List<String> getCategories() throws DownloaderException {
        logger.debug("Loading list of categories");
        UriComponentsBuilder uriBuilder = getBaseUrl().queryParam("mode", "get_cats");
        try {
            CategoriesResponse response = restTemplate.getForObject(uriBuilder.build().toUri(), CategoriesResponse.class);
            if (response == null || response.getCategories() == null) {
                throw new DownloaderException("Unable to load categories from sabnzbd: Unable to parse response");
            }
            return response.getCategories();
        } catch (RestClientException e) {
            logger.warn("Unable to load categories from sabnzbd using URL {}: {}", downloaderConfig.getUrl(), e.getMessage());
            throw new DownloaderException("Unable to load categories from sabnzbd: " + e.getMessage());
        }
    }

}
