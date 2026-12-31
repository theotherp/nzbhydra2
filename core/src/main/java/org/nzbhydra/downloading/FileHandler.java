package org.nzbhydra.downloading;

import com.google.common.base.Stopwatch;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.apache.commons.io.FilenameUtils;
import org.jetbrains.annotations.NotNull;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.downloading.FileDownloadAccessType;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.indexers.Indexer;
import org.nzbhydra.indexers.IndexerApiAccessEntityShort;
import org.nzbhydra.indexers.IndexerApiAccessEntityShortRepository;
import org.nzbhydra.indexers.IndexerApiAccessType;
import org.nzbhydra.indexers.NfoResult;
import org.nzbhydra.misc.TempFileProvider;
import org.nzbhydra.notifications.DownloadNotificationEvent;
import org.nzbhydra.searching.SearchModuleProvider;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.nzbhydra.tasks.HydraTask;
import org.nzbhydra.web.UrlCalculator;
import org.nzbhydra.webaccess.HydraOkHttp3ClientHttpRequestFactory;
import org.nzbhydra.webaccess.RetryAfter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatusCode;
import org.springframework.stereotype.Component;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

@SuppressWarnings("ResultOfMethodCallIgnored")
@Component
public class FileHandler {

    private static final Logger logger = LoggerFactory.getLogger(FileHandler.class);

    @Autowired
    protected ConfigProvider configProvider;
    @Autowired
    protected SearchResultRepository searchResultRepository;
    @Autowired
    protected FileDownloadRepository downloadRepository;
    @Autowired
    private IndexerApiAccessEntityShortRepository shortRepository;
    @Autowired
    protected SearchModuleProvider searchModuleProvider;
    @Autowired
    protected HydraOkHttp3ClientHttpRequestFactory clientHttpRequestFactory;
    @Autowired
    protected ApplicationEventPublisher eventPublisher;
    @Autowired
    protected UrlCalculator urlCalculator;
    @Autowired
    private IndexerSpecificDownloadExceptions indexerSpecificDownloadExceptions;

    private static final int MAX_REDIRECTS = 5;
    private static final String DNZB_HEADER_PREFIX = "X-DNZB-";
    private static final long ONE_HOUR = 1000L * 60 * 60;
    /**
     * Zip files created for downloads by the user. Cleaned up regularly so the set can't grow without bounds.
     */
    private final Set<File> temporaryZipFiles = ConcurrentHashMap.newKeySet();
    @Autowired
    private TempFileProvider tempFileProvider;
    @Autowired
    private LinkAddTracker linkAddTracker;

    public DownloadResult getFileByGuid(long guid, SearchSource accessSource) throws InvalidSearchResultIdException {
        final SearchResultEntity searchResult = getResultFromGuid(guid, accessSource);
        final IndexerConfig indexerConfig = configProvider.getIndexerByName(searchResult.getIndexer().getName());

        FileDownloadAccessType fileDownloadAccessType = indexerSpecificDownloadExceptions.getAccessTypeForIndexer(indexerConfig, configProvider.getBaseConfig().getDownloading().getNzbAccessType(), searchResult);
        return getFileByResult(fileDownloadAccessType, accessSource, searchResult);
    }

    /**
     * @param linkAddToken The token of a link Hydra sent to a downloader, see {@link LinkAddTracker}. May be null.
     */
    public DownloadResult getFileByGuid(String identifier, SearchSource accessSource, String linkAddToken) throws InvalidSearchResultIdException {
        DownloadResult result = getFileByGuid(identifier, accessSource);
        linkAddTracker.fetched(linkAddToken, result.getDownloadEntity());
        return result;
    }

    public String registerLinkAdd() {
        return linkAddTracker.register();
    }

    public void discardLinkAdd(String linkAddToken) {
        linkAddTracker.discard(linkAddToken);
    }

    public void linkAddSucceeded(String linkAddToken, String externalId) {
        linkAddTracker.succeeded(linkAddToken, externalId);
    }

    public void linkAddFailed(String linkAddToken, FileDownloadStatus status) {
        linkAddTracker.failed(linkAddToken, status);
    }

    public DownloadResult getFileByGuid(String identifier, SearchSource accessSource) throws InvalidSearchResultIdException {
        DownloadIdentifier downloadIdentifier = DownloadIdentifier.parse(identifier, accessSource == SearchSource.INTERNAL);
        SearchResultEntity searchResult = getResultFromGuid(downloadIdentifier.searchResultId(), accessSource);
        searchResult.setDownloadSearchId(downloadIdentifier.searchId());
        final IndexerConfig indexerConfig = configProvider.getIndexerByName(searchResult.getIndexer().getName());
        FileDownloadAccessType accessType = indexerSpecificDownloadExceptions.getAccessTypeForIndexer(indexerConfig, configProvider.getBaseConfig().getDownloading().getNzbAccessType(), searchResult);
        return getFileByResult(accessType, accessSource, searchResult);
    }

    @NotNull
    private SearchResultEntity getResultFromGuid(long guid, SearchSource accessSource) throws InvalidSearchResultIdException {
        Optional<SearchResultEntity> optionalResult = searchResultRepository.findByHash(guid);
        if (optionalResult.isEmpty()) {
            logger.error("Download request with invalid/outdated GUID {}", guid);
            throw new InvalidSearchResultIdException(guid, accessSource == SearchSource.INTERNAL);
        }
        return optionalResult.get();
    }

    /**
     * Not transactional on purpose: the download from the indexer can take long and must not hold a database
     * connection. The history rows are written by the repositories in their own short transactions. The same goes
     * for {@link #handleContentDownload} and {@link #handleRedirect}, which other beans call directly.
     */
    public DownloadResult getFileByResult(FileDownloadAccessType fileDownloadAccessType, SearchSource accessSource, SearchResultEntity result) {
        fileDownloadAccessType = indexerSpecificDownloadExceptions.getAccessTypeForIndexer(configProvider.getIndexerByName(result.getIndexer().getName()), fileDownloadAccessType, result);
        return getFileByResult(fileDownloadAccessType, accessSource, result, new HashSet<>());
    }

    private DownloadResult getFileByResult(FileDownloadAccessType fileDownloadAccessType, SearchSource accessSource, SearchResultEntity result, Set<SearchResultEntity> alreadyTriedDownloading) {
        logger.info("{} download request for \"{}\" from indexer {}", fileDownloadAccessType, result.getTitle(), result.getIndexer().getName());
        if (fileDownloadAccessType == FileDownloadAccessType.REDIRECT) {
            return handleRedirect(accessSource, result, null);
        } else {
            try {
                final DownloadResult downloadResult = handleContentDownload(accessSource, result);
                if (downloadResult.isSuccessful()) {
                    return downloadResult;
                }
                if (!accessSource.meets(configProvider.getBaseConfig().getDownloading().getFallbackForFailed())) {
                    return downloadResult;
                }

                alreadyTriedDownloading.add(result);
                final Set<SearchResultEntity> similarResults = searchResultRepository.findAllByTitleLikeIgnoreCase(result.getTitle().replaceAll("[ .\\-_]", "_"));
                final Optional<SearchResultEntity> similarResult = similarResults.stream()
                        .filter(x -> x != result && !alreadyTriedDownloading.contains(x))
                        .filter(x -> getRateLimitWait(x).isEmpty())
                        .findFirst();
                if (similarResult.isPresent()) {
                    logger.info("Falling back from failed download to similar result {}", similarResult.get());
                    similarResult.get().setDownloadSearchId(result.getDownloadSearchId());
                    return getFileByResult(fileDownloadAccessType, accessSource, similarResult.get(), alreadyTriedDownloading);
                }
                logger.info("Unable to find similar result to fall back to. Returning download failure.");

                return downloadResult;

            } catch (MagnetLinkRedirectException e) {
                logger.warn("Unable to download magnet link as file");
                return DownloadResult.createErrorResult("Unable to download magnet link as file");
            }
        }
    }

    /**
     * Downloads one of several files requested by the user at once. If the indexer is rate limited for a short time only
     * this waits and tries it once more.
     *
     * @param waitBudget Must be shared by all files of the bulk download
     */
    public DownloadResult getFileForBulk(SearchResultEntity result, RateLimitWaitBudget waitBudget) {
        return downloadForBulk(result, waitBudget, () -> getFileByResult(FileDownloadAccessType.PROXY, SearchSource.INTERNAL, result));
    }

    /**
     * Like {@link #getFileForBulk} but with a custom way to download the file.
     */
    public DownloadResult downloadForBulk(SearchResultEntity result, RateLimitWaitBudget waitBudget, Supplier<DownloadResult> download) {
        try {
            //The previous file may have triggered the rate limit
            waitForRateLimit(result, waitBudget);
            final DownloadResult downloadResult = download.get();
            if (downloadResult.isSuccessful() || !waitForRateLimit(result, waitBudget)) {
                return downloadResult;
            }
            return download.get();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return DownloadResult.createErrorResult("Interrupted while waiting for rate limited indexer " + result.getIndexer().getName());
        }
    }

    /**
     * @return true if the indexer is rate limited and this waited until it may be called again
     */
    private boolean waitForRateLimit(SearchResultEntity result, RateLimitWaitBudget waitBudget) throws InterruptedException {
        final Optional<Duration> wait = getRateLimitWait(result);
        if (wait.isEmpty() || !waitBudget.tryUse(wait.get())) {
            return false;
        }
        logger.info("Waiting {}ms because indexer {} is rate limited", wait.get().toMillis(), result.getIndexer().getName());
        sleep(wait.get());
        return true;
    }

    protected void sleep(Duration duration) throws InterruptedException {
        //One more because the duration may contain a fraction of a millisecond
        Thread.sleep(duration.toMillis() + 1);
    }

    private Optional<Duration> getRateLimitWait(SearchResultEntity result) {
        return getRateLimitWait(searchModuleProvider.getIndexerByName(result.getIndexer().getName()));
    }

    private static Optional<Duration> getRateLimitWait(Indexer<?> indexer) {
        return indexer.getRateLimitedUntil(IndexerApiAccessType.NZB)
                .map(x -> Duration.between(Instant.now(), x))
                .filter(x -> x.compareTo(Duration.ZERO) > 0);
    }

    public DownloadResult handleContentDownload(SearchSource accessSource, SearchResultEntity result) throws MagnetLinkRedirectException {
        if (result.getLink().contains("magnet:")) {
            logger.warn("Unable to download magnet link as file");
            return DownloadResult.createErrorResult("Unable to download magnet link as file");
        }
        DownloadedFile downloadedFile;
        Stopwatch stopwatch = Stopwatch.createStarted();
        try {
            downloadedFile = downloadFile(result);
        } catch (DownloadException e) {
            if (e.isIndexerContacted()) {
                //LATER get status code and use that
                logger.error("Error while downloading NZB from URL {}: Status code: {}. Message: {}", result.getLink(), e.getStatus(), e.getMessage());
            } else {
                logger.warn("Not downloading \"{}\": {}", result.getTitle(), e.getMessage());
            }
            FileDownloadEntity downloadEntity = new FileDownloadEntity(result, FileDownloadAccessType.PROXY, accessSource, FileDownloadStatus.NZB_DOWNLOAD_ERROR, e.getMessage());

            if (configProvider.getBaseConfig().getMain().isKeepHistory()) {
                downloadRepository.save(downloadEntity);
            }
            if (e.isIndexerContacted()) {
                shortRepository.save(new IndexerApiAccessEntityShort(result.getIndexer(), false, IndexerApiAccessType.NZB));
                publishEvents(result, downloadEntity);
            }
            final DownloadResult errorResult = DownloadResult.createErrorResult("An error occurred while downloading " + result.getTitle() + " from indexer " + result.getIndexer().getName(), HttpStatusCode.valueOf(e.getStatus()), downloadEntity);
            errorResult.setRetryAfter(e.getRetryAfter());
            return errorResult;
        }

        long responseTime = stopwatch.elapsed(TimeUnit.MILLISECONDS);
        //LATER CHeck content of file for errors, perhaps an indexer returns successful code but error in message for some reason
        logger.info("{} download from indexer successfully completed in {}ms", result.getDownloadType() == DownloadType.NZB ? "NZB" : "Torrent", responseTime);

        FileDownloadEntity downloadEntity = new FileDownloadEntity(result, FileDownloadAccessType.PROXY, accessSource, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL, null);
        if (configProvider.getBaseConfig().getMain().isKeepHistory()) {
            downloadRepository.save(downloadEntity);
        }
        shortRepository.save(new IndexerApiAccessEntityShort(result.getIndexer(), true, IndexerApiAccessType.NZB));
        publishEvents(result, downloadEntity);

        final DownloadResult downloadResult = DownloadResult.createSuccessfulDownloadResult(result.getTitle(), downloadedFile.content(), downloadEntity);
        downloadResult.setPassthroughHeaders(downloadedFile.passthroughHeaders());
        return downloadResult;
    }

    /**
     * Records that an external link could not be added to a downloader. Unlike {@link #handleRedirect} this is no
     * access of the indexer, so neither the indexer's API hits nor notifications are affected.
     */
    public void recordFailedExternalLinkAdd(SearchSource accessSource, SearchResultEntity result, FileDownloadStatus status, String error) {
        if (configProvider.getBaseConfig().getMain().isKeepHistory()) {
            downloadRepository.save(new FileDownloadEntity(result, FileDownloadAccessType.REDIRECT, accessSource, status, error));
        }
    }

    public DownloadResult handleRedirect(SearchSource accessSource, SearchResultEntity result, String actualUrl) {
        logger.debug("Redirecting to {}", result.getLink());
        FileDownloadEntity downloadEntity = new FileDownloadEntity(result, FileDownloadAccessType.REDIRECT, accessSource, FileDownloadStatus.REQUESTED, null);
        if (configProvider.getBaseConfig().getMain().isKeepHistory()) {
            downloadRepository.save(downloadEntity);
        }
        shortRepository.save(new IndexerApiAccessEntityShort(result.getIndexer(), true, IndexerApiAccessType.NZB));
        publishEvents(result, downloadEntity);

        return DownloadResult.createSuccessfulRedirectResult(result.getTitle(), actualUrl != null ? actualUrl : result.getLink(), downloadEntity);
    }

    private void publishEvents(SearchResultEntity result, FileDownloadEntity downloadEntity) {
        try {
            eventPublisher.publishEvent(new FileDownloadEvent(downloadEntity, result));
            String age = result.getDownloadType() == DownloadType.NZB ? String.valueOf(((int) (Duration.between(result.getPubDate(), Instant.now()).get(ChronoUnit.SECONDS) / (24 * 60 * 60)))) : "[]";
            String source = result.getDownloadType() == DownloadType.NZB ? "NZB" : "torrent";
            eventPublisher.publishEvent(new DownloadNotificationEvent(result.getIndexer().getName(), result.getTitle(), age, source));
        } catch (Exception e) {
            logger.error("Error publishing event", e);
        }
    }


    public FileZipResponse getFilesAsZip(List<String> guids) throws Exception {
        Path tempDirectory;
        try {
            tempDirectory = Files.createTempDirectory("nzbhydra");
        } catch (IOException e) {
            throw new RuntimeException(e);
        }
        try {
            final NzbsDownload nzbsDownload = getNzbsAsFiles(guids, tempDirectory);
            if (nzbsDownload.fileToTitle.isEmpty()) {
                return new FileZipResponse(false, null, "No files could be retrieved", Collections.emptyList(), Collections.emptyList(), nzbsDownload.invalidIds);
            }
            File zip = createZip(nzbsDownload.fileToTitle);
            zip.deleteOnExit();
            logger.info("Successfully added {}/{} files to ZIP", nzbsDownload.fileToTitle.size(), guids.size());

            int failedCount = nzbsDownload.failedIds.size() + nzbsDownload.invalidIds.size();
            String message = failedCount == 0 ? "All files successfully retrieved" : failedCount + " files could not be loaded";
            return new FileZipResponse(true, zip.getAbsolutePath(), message, nzbsDownload.successfulIds, nzbsDownload.failedIds, nzbsDownload.invalidIds);
        } finally {
            deleteRecursively(tempDirectory);
        }
    }

    private static void deleteRecursively(Path directory) {
        if (directory == null || !Files.exists(directory)) {
            return;
        }
        try (Stream<Path> stream = Files.walk(directory)) {
            stream.sorted(Comparator.reverseOrder())
                    .forEach(path -> {
                        try {
                            Files.deleteIfExists(path);
                        } catch (IOException e) {
                            logger.warn("Unable to delete temporary file {}: {}", path, e.getMessage());
                        }
                    });
        } catch (IOException e) {
            logger.warn("Unable to delete temporary directory {}: {}", directory, e.getMessage());
        }
    }

    private NzbsDownload getNzbsAsFiles(Collection<String> guids, Path targetDirectory) {
        // fileToTitle maps the temp file (ASCII-safe name) to the original Unicode title for use as ZIP entry name
        final Map<File, String> fileToTitle = new LinkedHashMap<>();
        final List<File> files = new ArrayList<>();
        final List<Long> successfulIds = new ArrayList<>();
        final List<Long> failedIds = new ArrayList<>();
        final List<String> invalidIds = new ArrayList<>();
        final RateLimitWaitBudget waitBudget = new RateLimitWaitBudget();

        for (String guid : guids) {
            DownloadResult result;
            long searchResultId;
            try {
                DownloadIdentifier downloadIdentifier = DownloadIdentifier.parse(guid, true);
                searchResultId = downloadIdentifier.searchResultId();
                final SearchResultEntity searchResult = getResultFromGuid(searchResultId, SearchSource.INTERNAL);
                searchResult.setDownloadSearchId(downloadIdentifier.searchId());
                final IndexerConfig indexerConfig = configProvider.getIndexerByName(searchResult.getIndexer().getName());
                final FileDownloadAccessType accessType = indexerSpecificDownloadExceptions.getAccessTypeForIndexer(indexerConfig, FileDownloadAccessType.PROXY, searchResult);
                if (accessType == FileDownloadAccessType.PROXY) {
                    result = getFileForBulk(searchResult, waitBudget);
                } else {
                    logger.info("Can't download NZB from indexer {} because it forbids direct access from NZBHydra", indexerConfig.getName());
                    failedIds.add(searchResultId);
                    continue;
                }
            } catch (InvalidSearchResultIdException e) {
                invalidIds.add(guid);
                continue;
            }
            if (!result.isSuccessful()) {
                failedIds.add(searchResultId);
                continue;
            }
            try {
                String title = result.getFileName().replaceAll("[\\\\/:*?\"<>|!]", "_");
                // Use ASCII-safe name for the temp file to avoid InvalidPathException on systems where
                // the native charset (sun.jnu.encoding) is not UTF-8, e.g. in GraalVM native images.
                // The original Unicode title is preserved separately for use as the ZIP entry name.
                String safeTitle = title.replaceAll("[^\\x20-\\x7E]", "_");
                File tempFile = new File(targetDirectory.toFile(), safeTitle);
                int counter = 1;
                while (tempFile.exists()) {
                    String newName = FilenameUtils.getBaseName(safeTitle) + "_" + counter + "." + FilenameUtils.getExtension(safeTitle);
                    tempFile = new File(targetDirectory.toFile(), newName);
                    counter++;
                }
                logger.debug("Writing content to temp file {}", tempFile.getAbsolutePath());
                Files.write(tempFile.toPath(), result.getContent());
                fileToTitle.put(tempFile, title);
                files.add(tempFile);
                successfulIds.add(searchResultId);
            } catch (IOException e) {
                logger.error("Unable to write file content to temporary file: {}", e.getMessage());
                failedIds.add(searchResultId);
            }
        }

        return new NzbsDownload(fileToTitle, files, successfulIds, failedIds, invalidIds, targetDirectory);
    }

    public File createZip(Map<File, String> fileToTitle) throws Exception {
        logger.info("Creating ZIP with files");

        File tempFile = tempFileProvider.getTempFile("nzbs", ".zip");
        temporaryZipFiles.add(tempFile);
        tempFile.deleteOnExit();
        logger.debug("Using temp file {}", tempFile.getAbsolutePath());
        try (FileOutputStream fos = new FileOutputStream(tempFile);
             //Use UTF-8 so ZIP entry names with non-ASCII characters are encoded correctly
             ZipOutputStream zos = new ZipOutputStream(fos, StandardCharsets.UTF_8)) {
            Set<String> usedEntryNames = new HashSet<>();

            for (Map.Entry<File, String> entry : fileToTitle.entrySet()) {
                String uniqueEntryName = getUniqueEntryName(entry.getValue(), usedEntryNames);
                addToZipFile(entry.getKey(), uniqueEntryName, zos);
                entry.getKey().delete();
            }
        } catch (Exception e) {
            logger.error("Error while creating ZIP file {}. Deleting it", tempFile.getAbsolutePath(), e);
            deleteTemporaryZipFile(tempFile);
            for (File file : fileToTitle.keySet()) {
                file.delete();
            }
            throw e;
        }

        return tempFile;
    }

    private void deleteTemporaryZipFile(File tempFile) {
        if (tempFile.exists() && !tempFile.delete()) {
            //Keep the entry so that the regular cleanup will try again later
            logger.warn("Unable to delete temporary ZIP file {}", tempFile.getAbsolutePath());
            return;
        }
        temporaryZipFiles.remove(tempFile);
    }

    /**
     * Deletes temporary ZIP files which are old enough that they surely have been downloaded already (or never will be)
     * and removes all entries for files which don't exist anymore.
     */
    @HydraTask(configId = "deleteTemporaryZipFiles", name = "Delete temporary ZIP files", interval = ONE_HOUR)
    public void cleanUpTemporaryZipFiles() {
        final long deleteOlderThan = System.currentTimeMillis() - ONE_HOUR;
        for (File temporaryZipFile : new ArrayList<>(temporaryZipFiles)) {
            if (!temporaryZipFile.exists()) {
                temporaryZipFiles.remove(temporaryZipFile);
            } else if (temporaryZipFile.lastModified() < deleteOlderThan) {
                logger.debug("Deleting old temporary ZIP file {}", temporaryZipFile.getAbsolutePath());
                deleteTemporaryZipFile(temporaryZipFile);
            }
        }
    }

    private static String getUniqueEntryName(String entryName, Set<String> usedEntryNames) {
        if (usedEntryNames.add(entryName)) {
            return entryName;
        }

        String baseName = FilenameUtils.getBaseName(entryName);
        String extension = FilenameUtils.getExtension(entryName);
        int counter = 1;
        String candidateName;
        do {
            candidateName = extension.isEmpty() ? baseName + "_" + counter : baseName + "_" + counter + "." + extension;
            counter++;
        } while (!usedEntryNames.add(candidateName));

        return candidateName;
    }

    private static void addToZipFile(File file, String entryName, ZipOutputStream zos) throws IOException {
        logger.debug("Adding file {} to temporary ZIP file", file.getAbsolutePath());
        try (FileInputStream fis = new FileInputStream(file)) {
            ZipEntry zipEntry = new ZipEntry(entryName);
            zos.putNextEntry(zipEntry);

            byte[] bytes = new byte[1024];
            int length;
            while ((length = fis.read(bytes)) >= 0) {
                zos.write(bytes, 0, length);
            }

            zos.closeEntry();
        }
    }


    public NfoResult getNfo(long searchResultId, SearchSource source) throws InvalidSearchResultIdException {
        SearchResultEntity result = getResultFromGuid(searchResultId, source);
        Indexer<?> indexer = searchModuleProvider.getIndexerByName(result.getIndexer().getName());
        return indexer.getNfo(result.getIndexerGuid());
    }

    public void updateStatusByEntity(FileDownloadEntity entity, FileDownloadStatus status) {
        if (!LinkAddTracker.isStored(entity)) {
            //Keeping history is disabled. Saving would create the history entry that was deliberately not stored
            return;
        }
        FileDownloadStatus oldStatus = entity.getStatus();
        entity.setStatus(status);
        downloadRepository.save(entity);
        logger.info("Updated download status of \"{}\" from {} to {}", entity.getSearchResult().getTitle(), oldStatus, status);
    }


    protected DownloadedFile downloadFile(SearchResultEntity result) throws MagnetLinkRedirectException, DownloadException {
        final Indexer<?> indexer = searchModuleProvider.getIndexerByName(result.getIndexer().getName());
        final Optional<Duration> wait = getRateLimitWait(indexer);
        if (wait.isPresent()) {
            throw new DownloadException(result.getLink(), 429, "Indexer " + result.getIndexer().getName() + " is rate limited", wait.get(), false);
        }
        return downloadFile(result, result.getLink(), 0);
    }

    private DownloadedFile downloadFile(SearchResultEntity result, String url, int redirectCount) throws MagnetLinkRedirectException, DownloadException {
        Indexer<?> indexerByName = searchModuleProvider.getIndexerByName(result.getIndexer().getName());
        IndexerConfig indexerConfig = indexerByName.getConfig();
        Integer timeout = indexerConfig.getTimeout().orElse(configProvider.getBaseConfig().getSearching().getTimeout());
        Request.Builder requestBuilder = new Request.Builder().url(url);

        indexerConfig.getUserAgent()
                .or(() -> configProvider.getBaseConfig().getSearching().getUserAgent())
                .ifPresent(s -> requestBuilder.header("User-Agent", s));

        Request request = requestBuilder.build();
        final OkHttpClient client = clientHttpRequestFactory.getOkHttpClient(request.url().uri().getHost(), timeout);

        try (Response response = client.newCall(request).execute()) {
            if (response.isRedirect()) {
                return handleRedirect(result, url, response, redirectCount);
            }
            if (response.code() == 429) {
                throw handleRateLimit(result, indexerByName, url, response);
            }
            if (!response.isSuccessful()) {
                throw new DownloadException(url, response.code(), response.message());
            }
            ResponseBody body = response.body();
            if (body == null) {
                throw new DownloadException(url, 500, "NZB downloaded is empty");
            }
            return new DownloadedFile(body.bytes(), getPassthroughHeaders(response));
        } catch (IOException e) {
            logger.error("Error downloading result", e);
            throw new DownloadException(url, 500, "IOException: " + e.getMessage());
        }
    }

    private static DownloadException handleRateLimit(SearchResultEntity result, Indexer<?> indexer, String url, Response response) {
        Duration retryAfter = RetryAfter.parse(response.header("Retry-After"), Instant.now());
        final HttpUrl originalUrl = HttpUrl.parse(result.getLink());
        if (originalUrl != null && originalUrl.host().equals(response.request().url().host())) {
            //Otherwise we were redirected and it's not the indexer that is rate limited
            indexer.handleRateLimit(retryAfter, "Too many requests while downloading. Code: 429", IndexerApiAccessType.NZB);
            retryAfter = getRateLimitWait(indexer).orElse(retryAfter);
        }
        return new DownloadException(url, response.code(), response.message(), retryAfter, true);
    }

    /**
     * Collects the indexer's X-DNZB-* headers (e.g. X-DNZB-Failure) so they can be forwarded to the downloader when the NZB is proxied.
     * SABnzbd and NZBGet use them, among other things, to fetch an alternative NZB when a download fails.
     */
    private static Map<String, String> getPassthroughHeaders(Response response) {
        final Map<String, String> headers = new LinkedHashMap<>();
        for (String name : response.headers().names()) {
            if (name.regionMatches(true, 0, DNZB_HEADER_PREFIX, 0, DNZB_HEADER_PREFIX.length())) {
                final String value = response.header(name);
                if (value != null) {
                    headers.put(name, value);
                }
            }
        }
        return headers;
    }

    protected record DownloadedFile(byte[] content, Map<String, String> passthroughHeaders) {
    }

    private DownloadedFile handleRedirect(SearchResultEntity result, String url, Response response, int redirectCount) throws MagnetLinkRedirectException, DownloadException {
        String locationHeader = response.header("location");
        if (locationHeader != null) {
            if (locationHeader.startsWith("magnet:")) {
                throw new MagnetLinkRedirectException(locationHeader);
            }
            if (redirectCount >= MAX_REDIRECTS) {
                logger.error("Aborting download from URL {} after {} redirects, the last one to {}", result.getLink(), redirectCount, locationHeader);
                throw new DownloadException(url, 508, "More than " + MAX_REDIRECTS + " redirects followed while downloading from URL " + result.getLink());
            }
            //The location header may be relative, resolve it against the requested URL
            final HttpUrl redirectTarget = response.request().url().resolve(locationHeader);
            if (redirectTarget == null) {
                logger.error("Unable to handle redirect from URL {} to invalid target {}", url, locationHeader);
                throw new DownloadException(url, 500, "Invalid redirect target " + locationHeader + " for URL " + url);
            }
            logger.info("Redirecting to URL {}", redirectTarget);
            //Don't write the redirect target to the (possibly managed) entity, it would be silently persisted
            return downloadFile(result, redirectTarget.toString(), redirectCount + 1);
        }
        logger.error("Unable to handle redirect from URL {} because no redirection location is set", url);
        throw new DownloadException(url, 500, "Unable to handle redirect from URL " + url + " because no redirection location is set");
    }

    public SaveOrSendResultsResponse saveNzbToBlackhole(Set<String> searchResultIds) {
        if (configProvider.getBaseConfig().getDownloading().getSaveNzbsTo().isEmpty()) {
            //Shouldn't happen
            return SaveOrSendResultsResponse.notOk("Black hole folder not set", Collections.emptySet());
        }
        final NzbsDownload nzbsAsFiles = getNzbsAsFiles(searchResultIds, Path.of(configProvider.getBaseConfig().getDownloading().getSaveNzbsTo().get()));
        if (nzbsAsFiles.successfulIds.isEmpty()) {
            return new SaveOrSendResultsResponse(false, "Unable to save file for download NZB for some reason", Collections.emptySet(), nzbsAsFiles.failedIds, nzbsAsFiles.invalidIds);
        }
        return new SaveOrSendResultsResponse(true, null, nzbsAsFiles.successfulIds, nzbsAsFiles.failedIds, nzbsAsFiles.invalidIds);
    }

    public Set<File> getTemporaryZipFiles() {
        return temporaryZipFiles;
    }

    private static class NzbsDownload {
        private final Map<File, String> fileToTitle;
        private final List<File> files;
        private final List<Long> successfulIds;
        private final List<Long> failedIds;
        private final List<String> invalidIds;
        private final Path tempDirectory;


        private NzbsDownload(Map<File, String> fileToTitle, List<File> files, List<Long> successfulIds, List<Long> failedIds, List<String> invalidIds, Path tempDirectory) {
            this.fileToTitle = fileToTitle;
            this.files = files;
            this.successfulIds = successfulIds;
            this.failedIds = failedIds;
            this.invalidIds = invalidIds;
            this.tempDirectory = tempDirectory;
        }
    }

}
