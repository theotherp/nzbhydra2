package org.nzbhydra.downloading;

import okhttp3.Call;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.BaseConfigHandler;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.downloading.FileDownloadAccessType;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.indexers.Indexer;
import org.nzbhydra.indexers.IndexerApiAccessEntityShortRepository;
import org.nzbhydra.indexers.IndexerApiAccessType;
import org.nzbhydra.indexers.IndexerEntity;
import org.nzbhydra.indexers.NfoResult;
import org.nzbhydra.misc.TempFileProvider;
import org.nzbhydra.searching.SearchModuleProvider;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.nzbhydra.webaccess.HydraOkHttp3ClientHttpRequestFactory;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@MockitoSettings(strictness = Strictness.LENIENT)
class FileHandlerTest {

    @Mock
    private TempFileProvider tempFileProvider;
    @Mock
    private ConfigProvider configProvider;
    @Mock
    private FileDownloadRepository downloadRepository;
    @Mock
    private IndexerApiAccessEntityShortRepository shortRepository;
    @Mock
    private ApplicationEventPublisher eventPublisher;
    @Mock
    private SearchResultRepository searchResultRepository;
    @Mock
    private SearchModuleProvider searchModuleProvider;
    @Mock
    private HydraOkHttp3ClientHttpRequestFactory clientHttpRequestFactory;
    @Mock
    private LinkAddTracker linkAddTracker;
    @Mock
    private IndexerSpecificDownloadExceptions indexerSpecificDownloadExceptions;

    @InjectMocks
    private FileHandler testee;

    @TempDir
    Path tempDir;

    private final List<File> providedTempFiles = new ArrayList<>();

    @BeforeEach
    void setUp() throws IOException {
        when(tempFileProvider.getTempFile(anyString(), anyString()))
                .thenAnswer(inv -> {
                    final File file = File.createTempFile("nzbhydra-test", inv.getArgument(1));
                    providedTempFiles.add(file);
                    return file;
                });
        when(configProvider.getBaseConfig()).thenReturn(new BaseConfig());
    }

    @Test
    void shouldFetchNfoUsingStoredIndexerGuid() throws Exception {
        when(searchResultRepository.findByHash(42L)).thenReturn(Optional.of(newSearchResult("http://127.0.0.1/nzb")));
        Indexer<?> indexer = mock(Indexer.class);
        Mockito.<Indexer<?>>when(searchModuleProvider.getIndexerByName("indexerName")).thenReturn(indexer);
        when(indexer.getNfo("guid")).thenReturn(NfoResult.withNfo("example"));

        assertThat(testee.getNfo(42L, SearchSource.API).getContent()).isEqualTo("example");
    }

    @Test
    void shouldReturnErrorResultForNonStandardHttpStatusCode() throws Exception {
        SearchResultEntity searchResult = new SearchResultEntity(new IndexerEntity("indexerName"), Instant.now(), "title", "guid", "http://127.0.0.1/nzb", "details", DownloadType.NZB, Instant.now());
        FileHandler spy = spy(testee);
        doThrow(new DownloadException("http://127.0.0.1/nzb", 521, "Web server is down")).when(spy).downloadFile(any());

        DownloadResult result = spy.handleContentDownload(SearchSource.INTERNAL, searchResult);

        assertThat(result.isSuccessful()).isFalse();
        assertThat(result.getStatusCode().value()).isEqualTo(521);
    }

    @Test
    void shouldReportTheDownloadOfALinkSentToADownloaderToTheTracker() throws Exception {
        FileDownloadEntity download = new FileDownloadEntity();
        FileHandler spy = spy(testee);
        doReturn(DownloadResult.createSuccessfulDownloadResult("title", new byte[]{1}, download)).when(spy).getFileByGuid("123", SearchSource.API);

        DownloadResult result = spy.getFileByGuid("123", SearchSource.API, "token");

        assertThat(result.getDownloadEntity()).isSameAs(download);
        verify(linkAddTracker).fetched("token", download);
    }

    @Test
    void shouldRecordAFailedExternalLinkAddWithoutCountingAnIndexerAccess() {
        SearchResultEntity searchResult = new SearchResultEntity(new IndexerEntity("indexerName"), Instant.now(), "title", "guid", "http://127.0.0.1/nzb", "details", DownloadType.NZB, Instant.now());

        testee.recordFailedExternalLinkAdd(SearchSource.INTERNAL, searchResult, FileDownloadStatus.NZB_ADD_ERROR, "Torbox returned error");

        ArgumentCaptor<FileDownloadEntity> saved = ArgumentCaptor.forClass(FileDownloadEntity.class);
        verify(downloadRepository).save(saved.capture());
        assertThat(saved.getValue().getSearchResult()).isSameAs(searchResult);
        assertThat(saved.getValue().getStatus()).isEqualTo(FileDownloadStatus.NZB_ADD_ERROR);
        assertThat(saved.getValue().getError()).isEqualTo("Torbox returned error");
        assertThat(saved.getValue().getNzbAccessType()).isEqualTo(FileDownloadAccessType.REDIRECT);
        //The indexer was never asked for the NZB, so neither its API hits nor download notifications may count it
        verifyNoInteractions(shortRepository, eventPublisher);
    }

    @Test
    void shouldNotRecordAFailedExternalLinkAddWithoutHistory() {
        BaseConfig baseConfig = new BaseConfig();
        baseConfig.getMain().setKeepHistory(false);
        when(configProvider.getBaseConfig()).thenReturn(baseConfig);
        SearchResultEntity searchResult = new SearchResultEntity(new IndexerEntity("indexerName"), Instant.now(), "title", "guid", "http://127.0.0.1/nzb", "details", DownloadType.NZB, Instant.now());

        testee.recordFailedExternalLinkAdd(SearchSource.INTERNAL, searchResult, FileDownloadStatus.NZB_ADD_ERROR, "Torbox returned error");

        verifyNoInteractions(downloadRepository);
    }

    @Test
    void shouldUpdateTheStatusOfAStoredDownload() {
        FileDownloadEntity download = new FileDownloadEntity();
        download.setId(5);
        download.setSearchResult(new SearchResultEntity(new IndexerEntity("indexerName"), Instant.now(), "title", "guid", "http://127.0.0.1/nzb", "details", DownloadType.NZB, Instant.now()));

        testee.updateStatusByEntity(download, FileDownloadStatus.NZB_ADDED);

        assertThat(download.getStatus()).isEqualTo(FileDownloadStatus.NZB_ADDED);
        verify(downloadRepository).save(download);
    }

    @Test
    void shouldNotSaveTheStatusOfADownloadThatWasNotStored() {
        //Not stored because keeping history is disabled; saving it would create the entry anyway
        FileDownloadEntity download = new FileDownloadEntity();

        testee.updateStatusByEntity(download, FileDownloadStatus.NZB_ADDED);

        verify(downloadRepository, never()).save(any());
    }

    @Test
    void shouldCreateZipWithUnicodeEntryNames() throws Exception {
        String unicodeTitle = "Star ⭐️.nzb";
        byte[] content = "<nzb>test content</nzb>".getBytes();

        File tempFile = File.createTempFile("nzbhydra-safe-", ".nzb");
        tempFile.deleteOnExit();
        java.nio.file.Files.write(tempFile.toPath(), content);

        Map<File, String> fileToTitle = new LinkedHashMap<>();
        fileToTitle.put(tempFile, unicodeTitle);

        File zip = testee.createZip(fileToTitle);

        assertThat(zip).exists();
        try (ZipFile zipFile = new ZipFile(zip)) {
            assertThat(zipFile.size()).isEqualTo(1);
            assertThat(zipFile.getEntry(unicodeTitle)).isNotNull();
        }

        zip.delete();
    }

    @Test
    void shouldCreateZipWithMultipleUnicodeEntryNames() throws Exception {
        Map<File, String> fileToTitle = new LinkedHashMap<>();
        String[] titles = {
                "Normal title.nzb",
                "Mélissandre .nzb",
                "Star ⭐️.nzb"
        };

        for (String title : titles) {
            File tempFile = File.createTempFile("nzbhydra-safe-", ".nzb");
            tempFile.deleteOnExit();
            java.nio.file.Files.write(tempFile.toPath(), "content".getBytes());
            fileToTitle.put(tempFile, title);
        }

        File zip = testee.createZip(fileToTitle);

        assertThat(zip).exists();
        try (ZipFile zipFile = new ZipFile(zip)) {
            assertThat(zipFile.size()).isEqualTo(3);
            for (String title : titles) {
                assertThat(zipFile.getEntry(title))
                        .as("ZIP should contain entry with original Unicode name: " + title)
                        .isNotNull();
            }
        }

        zip.delete();
    }

    @Test
    void shouldCreateZipWithUniqueEntryNamesForDuplicateTitles() throws Exception {
        Map<File, String> fileToTitle = new LinkedHashMap<>();

        for (int i = 0; i < 2; i++) {
            File tempFile = File.createTempFile("nzbhydra-safe-", ".nzb");
            tempFile.deleteOnExit();
            java.nio.file.Files.write(tempFile.toPath(), ("content" + i).getBytes());
            fileToTitle.put(tempFile, "Duplicate title.nzb");
        }

        File zip = testee.createZip(fileToTitle);

        assertThat(zip).exists();
        try (ZipFile zipFile = new ZipFile(zip)) {
            assertThat(zipFile.size()).isEqualTo(2);
            assertThat(zipFile.getEntry("Duplicate title.nzb")).isNotNull();
            assertThat(zipFile.getEntry("Duplicate title_1.nzb")).isNotNull();

            Enumeration<? extends ZipEntry> entries = zipFile.entries();
            assertThat(entries.nextElement().getName()).isEqualTo("Duplicate title.nzb");
            assertThat(entries.nextElement().getName()).isEqualTo("Duplicate title_1.nzb");
        }

        zip.delete();
    }

    @Test
    void shouldCreateZipWithUniqueEntryNamesForSanitizedTitleCollisions() throws Exception {
        Map<File, String> fileToTitle = new LinkedHashMap<>();

        File firstFile = File.createTempFile("nzbhydra-safe-", ".nzb");
        firstFile.deleteOnExit();
        java.nio.file.Files.write(firstFile.toPath(), "content1".getBytes());
        fileToTitle.put(firstFile, "A_B.nzb");

        File secondFile = File.createTempFile("nzbhydra-safe-", ".nzb");
        secondFile.deleteOnExit();
        java.nio.file.Files.write(secondFile.toPath(), "content2".getBytes());
        fileToTitle.put(secondFile, "A_B.nzb");

        File zip = testee.createZip(fileToTitle);

        assertThat(zip).exists();
        try (ZipFile zipFile = new ZipFile(zip)) {
            assertThat(zipFile.size()).isEqualTo(2);
            assertThat(zipFile.getEntry("A_B.nzb")).isNotNull();
            assertThat(zipFile.getEntry("A_B_1.nzb")).isNotNull();
        }

        zip.delete();
    }

    @Test
    void shouldCleanUpZipFileWhenZipCreationFails() throws Exception {
        Map<File, String> fileToTitle = new LinkedHashMap<>();

        File goodFile = new File(tempDir.toFile(), "good.nzb");
        Files.write(goodFile.toPath(), "content".getBytes());
        fileToTitle.put(goodFile, "good.nzb");

        File missingFile = new File(tempDir.toFile(), "does-not-exist.nzb");
        fileToTitle.put(missingFile, "missing.nzb");

        assertThatThrownBy(() -> testee.createZip(fileToTitle)).isInstanceOf(IOException.class);

        assertThat(providedTempFiles)
                .as("The partially written ZIP file must be deleted when ZIP creation fails")
                .allMatch(x -> !x.exists());
        assertThat(testee.getTemporaryZipFiles())
                .as("A failed ZIP must not stay registered as temporary ZIP file")
                .isEmpty();
    }

    @Test
    void shouldRemoveTemporaryZipFilesOnCleanup() throws Exception {
        Map<File, String> fileToTitle = new LinkedHashMap<>();
        File tempFile = new File(tempDir.toFile(), "some.nzb");
        Files.write(tempFile.toPath(), "content".getBytes());
        fileToTitle.put(tempFile, "some.nzb");

        File zip = testee.createZip(fileToTitle);
        assertThat(testee.getTemporaryZipFiles()).hasSize(1);

        zip.setLastModified(System.currentTimeMillis() - 1000L * 60 * 60 * 24);
        testee.cleanUpTemporaryZipFiles();

        assertThat(testee.getTemporaryZipFiles()).isEmpty();
        assertThat(zip).doesNotExist();
    }

    @Test
    void shouldDeleteTempDirectoryWhenNoFilesCouldBeRetrieved() throws Exception {
        when(searchResultRepository.findByHash(anyLong())).thenReturn(Optional.empty());
        final Set<Path> before = listTempDirectories();

        final FileZipResponse response = testee.getFilesAsZip(List.of("123"));

        assertThat(response.isSuccessful()).isFalse();
        assertThat(listTempDirectories())
                .as("No temporary directory may be left behind when no files could be retrieved")
                .isEqualTo(before);
    }

    private Set<Path> listTempDirectories() throws IOException {
        try (Stream<Path> stream = Files.list(Path.of(System.getProperty("java.io.tmpdir")))) {
            return stream.filter(Files::isDirectory)
                    .filter(x -> x.getFileName().toString().startsWith("nzbhydra"))
                    .collect(Collectors.toSet());
        }
    }

    @Test
    void shouldCollectOnlyDnzbHeadersFromIndexerResponse() throws Exception {
        SearchResultEntity searchResult = newSearchResult("http://127.0.0.1/nzb");
        mockHttp(request -> buildResponse(request, 200, null, "nzbcontent".getBytes()).newBuilder()
                .header("X-DNZB-Failure", "http://127.0.0.1/failure")
                .header("x-dnzb-name", "Some.Name")
                .header("Set-Cookie", "session=secret")
                .build());

        final FileHandler.DownloadedFile downloadedFile = testee.downloadFile(searchResult);

        assertThat(downloadedFile.passthroughHeaders())
                .containsOnly(Map.entry("X-DNZB-Failure", "http://127.0.0.1/failure"), Map.entry("x-dnzb-name", "Some.Name"));
    }

    @Test
    void shouldForwardDnzbHeadersOfIndexerWhenProxying() throws Exception {
        SearchResultEntity searchResult = newSearchResult("http://127.0.0.1/nzb");
        FileHandler spy = spy(testee);
        doReturn(new FileHandler.DownloadedFile("nzbcontent".getBytes(), Map.of("X-DNZB-Failure", "http://127.0.0.1/failure")))
                .when(spy).downloadFile(any());

        DownloadResult result = spy.handleContentDownload(SearchSource.INTERNAL, searchResult);

        assertThat(result.getAsResponseEntity().getHeaders().get("X-DNZB-Failure")).containsExactly("http://127.0.0.1/failure");
    }

    @Test
    void shouldAbortAfterTooManyRedirects() {
        SearchResultEntity searchResult = newSearchResult("http://127.0.0.1/nzb");
        AtomicInteger callCount = new AtomicInteger();
        mockHttp(request -> {
            int count = callCount.incrementAndGet();
            return buildResponse(request, 302, "http://127.0.0.1/redirect" + count, null);
        });

        assertThatThrownBy(() -> testee.downloadFile(searchResult))
                .isInstanceOf(DownloadException.class);
        assertThat(callCount.get())
                .as("Redirects must be limited to the initial request plus MAX_REDIRECTS follow-ups")
                .isEqualTo(6);
    }

    @Test
    void shouldNotChangeSearchResultLinkWhenFollowingRedirect() throws Exception {
        SearchResultEntity searchResult = newSearchResult("http://127.0.0.1/nzb");
        mockHttp(request -> {
            if (request.url().encodedPath().equals("/nzb")) {
                return buildResponse(request, 302, "http://127.0.0.1/actual", null);
            }
            return buildResponse(request, 200, null, "nzbcontent".getBytes());
        });

        final byte[] bytes = testee.downloadFile(searchResult).content();

        assertThat(new String(bytes)).isEqualTo("nzbcontent");
        assertThat(searchResult.getLink())
                .as("The link of the (managed) search result entity must not be overwritten with the redirect target")
                .isEqualTo("http://127.0.0.1/nzb");
    }

    @Test
    void shouldFollowRelativeRedirect() throws Exception {
        SearchResultEntity searchResult = newSearchResult("http://127.0.0.1/some/path/nzb");
        List<String> requestedUrls = new ArrayList<>();
        mockHttp(request -> {
            requestedUrls.add(request.url().toString());
            if (request.url().encodedPath().equals("/some/path/nzb")) {
                return buildResponse(request, 302, "/relative/path", null);
            }
            return buildResponse(request, 200, null, "nzbcontent".getBytes());
        });

        final byte[] bytes = testee.downloadFile(searchResult).content();

        assertThat(new String(bytes)).isEqualTo("nzbcontent");
        assertThat(requestedUrls)
                .as("A relative location header must be resolved against the requested URL")
                .containsExactly("http://127.0.0.1/some/path/nzb", "http://127.0.0.1/relative/path");
    }

    @Test
    void shouldThrowDownloadExceptionForUnresolvableRedirectTarget() {
        SearchResultEntity searchResult = newSearchResult("http://127.0.0.1/nzb");
        mockHttp(request -> buildResponse(request, 302, "ftp://example.com/file.nzb", null));

        assertThatThrownBy(() -> testee.downloadFile(searchResult))
                .isInstanceOf(DownloadException.class)
                .hasMessageContaining("Invalid redirect target");
    }

    private SearchResultEntity newSearchResult(String link) {
        return new SearchResultEntity(new IndexerEntity("indexerName"), Instant.now(), "title", "guid", link, "details", DownloadType.NZB, Instant.now());
    }

    private void mockHttp(java.util.function.Function<Request, Response> responseProvider) {
        final Indexer<?> indexer = mock(Indexer.class);
        when(indexer.getConfig()).thenReturn(new IndexerConfig());
        Mockito.<Indexer<?>>when(searchModuleProvider.getIndexerByName(anyString())).thenReturn(indexer);
        final OkHttpClient client = mock(OkHttpClient.class);
        when(clientHttpRequestFactory.getOkHttpClient(anyString(), any())).thenReturn(client);
        when(client.newCall(any())).thenAnswer(inv -> {
            final Request request = inv.getArgument(0);
            final Call call = mock(Call.class);
            when(call.execute()).thenReturn(responseProvider.apply(request));
            return call;
        });
    }

    private Response buildResponse(Request request, int code, String location, byte[] content) {
        final Response.Builder builder = new Response.Builder()
                .request(request)
                .protocol(Protocol.HTTP_1_1)
                .code(code)
                .message("message")
                .body(ResponseBody.create(content == null ? new byte[0] : content, MediaType.parse("application/xml")));
        if (location != null) {
            builder.header("location", location);
        }
        return builder.build();
    }

    /**
     * Returns the actual indexer mock, which starts to report the rate limit once it was told about one
     */
    private Indexer<?> mockRateLimitedHttp(List<Request> requests, java.util.function.Function<Request, Response> responseProvider) {
        mockHttp(request -> {
            requests.add(request);
            return responseProvider.apply(request);
        });
        final Indexer<?> indexer = searchModuleProvider.getIndexerByName("indexerName");
        final AtomicReference<Instant> until = new AtomicReference<>();
        doAnswer(inv -> {
            final Duration retryAfter = inv.getArgument(0);
            until.set(Instant.now().plus(retryAfter));
            return null;
        }).when(indexer).handleRateLimit(any(), any(), any());
        when(indexer.getRateLimitedUntil(IndexerApiAccessType.NZB)).thenAnswer(inv -> Optional.ofNullable(until.get()).filter(x -> x.isAfter(Instant.now())));
        return indexer;
    }

    private Response rateLimited(Request request, String retryAfter) {
        return buildResponse(request, 429, null, null).newBuilder().header("Retry-After", retryAfter).build();
    }

    @Test
    void shouldNotDownloadWhileIndexerIsRateLimited() throws Exception {
        List<Request> requests = new ArrayList<>();
        Indexer<?> indexer = mockRateLimitedHttp(requests, request -> rateLimited(request, "600"));
        SearchResultEntity searchResult = newSearchResult("http://127.0.0.1/nzb");

        DownloadResult first = testee.handleContentDownload(SearchSource.API, searchResult);
        DownloadResult second = testee.handleContentDownload(SearchSource.API, searchResult);

        assertThat(requests).hasSize(1);
        verify(indexer).handleRateLimit(eq(Duration.ofSeconds(600)), any(), eq(IndexerApiAccessType.NZB));
        for (DownloadResult result : List.of(first, second)) {
            assertThat(result.getStatusCode().value()).isEqualTo(429);
            assertThat(result.getRetryAfter()).isBetween(Duration.ofSeconds(590), Duration.ofSeconds(600));
        }
        verify(shortRepository, times(1)).save(any());
        verify(downloadRepository, times(2)).save(any());
    }

    @Test
    void shouldNotPauseIndexerWhenRedirectTargetIsRateLimited() {
        List<Request> requests = new ArrayList<>();
        Indexer<?> indexer = mockRateLimitedHttp(requests, request -> request.url().host().equals("127.0.0.1")
            ? buildResponse(request, 302, "http://example.com/nzb", null)
            : rateLimited(request, "600"));

        assertThatThrownBy(() -> testee.downloadFile(newSearchResult("http://127.0.0.1/nzb")))
            .isInstanceOfSatisfying(DownloadException.class, e -> assertThat(e.getRetryAfter()).hasSeconds(600));

        verify(indexer, never()).handleRateLimit(any(), any(), any());
    }

    @Test
    void shouldNotFallBackToResultOfRateLimitedIndexer() {
        when(indexerSpecificDownloadExceptions.getAccessTypeForIndexer(any(), any(), any())).thenReturn(FileDownloadAccessType.PROXY);
        List<Request> requests = new ArrayList<>();
        mockRateLimitedHttp(requests, request -> rateLimited(request, "600"));
        when(searchResultRepository.findAllByTitleLikeIgnoreCase(any())).thenReturn(Set.of(newSearchResult("http://127.0.0.1/other")));

        DownloadResult result = testee.getFileByResult(FileDownloadAccessType.PROXY, SearchSource.API, newSearchResult("http://127.0.0.1/nzb"));

        assertThat(result.getStatusCode().value()).isEqualTo(429);
        assertThat(requests).hasSize(1);
        verify(downloadRepository, times(1)).save(any());
    }

    @Test
    void shouldWaitForShortRateLimitOnlyInBulkDownload() throws Exception {
        when(indexerSpecificDownloadExceptions.getAccessTypeForIndexer(any(), any(), any())).thenReturn(FileDownloadAccessType.PROXY);
        List<Request> requests = new ArrayList<>();
        mockRateLimitedHttp(requests, request -> requests.size() == 1 ? rateLimited(request, "1") : buildResponse(request, 200, null, "nzb".getBytes()));

        DownloadResult result = testee.getFileForBulk(newSearchResult("http://127.0.0.1/nzb"), new RateLimitWaitBudget());

        assertThat(result.isSuccessful()).isTrue();
        assertThat(requests).hasSize(2);
    }

    @Test
    void shouldNotWaitForLongRateLimitInBulkDownload() throws Exception {
        when(indexerSpecificDownloadExceptions.getAccessTypeForIndexer(any(), any(), any())).thenReturn(FileDownloadAccessType.PROXY);
        List<Request> requests = new ArrayList<>();
        mockRateLimitedHttp(requests, request -> rateLimited(request, "600"));
        FileHandler spy = spy(testee);
        RateLimitWaitBudget waitBudget = new RateLimitWaitBudget();

        assertThat(spy.getFileForBulk(newSearchResult("http://127.0.0.1/nzb"), waitBudget).isSuccessful()).isFalse();
        assertThat(spy.getFileForBulk(newSearchResult("http://127.0.0.1/nzb2"), waitBudget).isSuccessful()).isFalse();

        assertThat(requests).hasSize(1);
        verify(spy, never()).sleep(any());
    }

    @Test
    void shouldLimitTotalWaitOfBulkDownload() {
        RateLimitWaitBudget waitBudget = new RateLimitWaitBudget();

        assertThat(waitBudget.tryUse(Duration.ofSeconds(11))).isFalse();
        for (int i = 0; i < 6; i++) {
            assertThat(waitBudget.tryUse(Duration.ofSeconds(10))).isTrue();
        }
        assertThat(waitBudget.tryUse(Duration.ofSeconds(1))).isFalse();
    }

    @Test
    void shouldShareWaitBudgetBetweenAllFilesOfZip() throws Exception {
        when(configProvider.getIndexerByName(any())).thenReturn(new IndexerConfig());
        when(indexerSpecificDownloadExceptions.getAccessTypeForIndexer(any(), any(), any())).thenReturn(FileDownloadAccessType.PROXY);
        when(searchResultRepository.findByHash(anyLong())).thenAnswer(inv -> Optional.of(newSearchResult("http://127.0.0.1/nzb")));
        mockRateLimitedHttp(new ArrayList<>(), request -> rateLimited(request, "10"));
        FileHandler spy = spy(testee);
        List<Duration> waits = new ArrayList<>();
        doAnswer(inv -> waits.add(inv.getArgument(0))).when(spy).sleep(any());

        FileZipResponse response = spy.getFilesAsZip(List.of("1", "2", "3", "4", "5"));

        assertThat(response.isSuccessful()).isFalse();
        //Up to two waits per file would be possible
        assertThat(waits).hasSize(6);
        assertThat(waits.stream().reduce(Duration.ZERO, Duration::plus)).isLessThanOrEqualTo(Duration.ofSeconds(60));
    }

    @Test
    void shouldPauseActualIndexerAndNotCallItAgain() throws Exception {
        List<Request> requests = new ArrayList<>();
        mockHttp(request -> {
            requests.add(request);
            return rateLimited(request, "600");
        });
        IndexerConfig indexerConfig = new IndexerConfig();
        indexerConfig.setName("actual indexer");
        Indexer<?> indexer = mock(Indexer.class, inv -> inv.getMethod().getName().equals("getLogger") ? LoggerFactory.getLogger("test") : inv.callRealMethod());
        ReflectionTestUtils.setField(indexer, "config", indexerConfig);
        ReflectionTestUtils.setField(indexer, "configProvider", configProvider);
        ReflectionTestUtils.setField(indexer, "baseConfigHandler", mock(BaseConfigHandler.class));
        Mockito.<Indexer<?>>when(searchModuleProvider.getIndexerByName(anyString())).thenReturn(indexer);
        SearchResultEntity searchResult = newSearchResult("http://127.0.0.1/nzb");

        //Paused after an ordinary error, which downloads ignore
        indexerConfig.setState(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        indexerConfig.setDisabledUntil(Instant.now().plusSeconds(60).toEpochMilli());
        testee.handleContentDownload(SearchSource.API, searchResult);
        testee.handleContentDownload(SearchSource.API, searchResult);

        assertThat(requests).hasSize(1);
        assertThat(Instant.ofEpochMilli(indexerConfig.getDisabledUntil())).isAfter(Instant.now().plusSeconds(590));
    }
}
