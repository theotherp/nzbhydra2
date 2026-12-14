package org.nzbhydra.downloading.downloaders.torbox;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import okhttp3.OkHttpClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.downloading.DownloaderConfig;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.downloading.IndexerSpecificDownloadExceptions;
import org.nzbhydra.downloading.downloadurls.DownloadUrlBuilder;
import org.nzbhydra.downloading.exceptions.DownloaderException;
import org.nzbhydra.downloading.exceptions.DownloaderUnreachableException;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.nzbhydra.webaccess.HydraOkHttp3ClientHttpRequestFactory;
import org.springframework.context.ApplicationEventPublisher;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

class TorboxDispatchTest {

    private HttpServer server;
    private final AtomicReference<String> requestPath = new AtomicReference<>();
    private final AtomicReference<String> requestBody = new AtomicReference<>();
    private final AtomicReference<String> requestUserAgent = new AtomicReference<>();
    private final AtomicReference<String> editPath = new AtomicReference<>();
    private final AtomicReference<String> editMethod = new AtomicReference<>();
    private final AtomicReference<String> editBody = new AtomicReference<>();
    private final List<String> checkCachedQueries = new CopyOnWriteArrayList<>();
    private final AtomicReference<String> checkCachedResponse = new AtomicReference<>();
    private final AtomicReference<String> editResponse = new AtomicReference<>("{\"success\":true,\"error\":null,\"detail\":\"Updated\",\"data\":null}");

    @BeforeEach
    void setUp() throws IOException {
        server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/configured/torrents/createtorrent", exchange -> {
            requestPath.set(exchange.getRequestURI().getPath());
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            requestUserAgent.set(exchange.getRequestHeaders().getFirst("User-Agent"));
            byte[] response = "{\"success\":true,\"error\":null,\"detail\":\"Torrent Added Successfully\",\"data\":{\"hash\":\"abc\",\"torrent_id\":123,\"auth_id\":\"auth\"}}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.createContext("/configured/usenet/createusenetdownload", exchange -> {
            requestPath.set(exchange.getRequestURI().getPath());
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] response = "{\"success\":true,\"error\":null,\"detail\":\"Usenet Download Added Successfully\",\"data\":{\"usenetdownload_id\":\"456\",\"auth_id\":\"auth\"}}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        HttpHandler editHandler = exchange -> {
            editPath.set(exchange.getRequestURI().getPath());
            editMethod.set(exchange.getRequestMethod());
            editBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            respond(exchange, editResponse.get());
        };
        server.createContext("/configured/torrents/edittorrent", editHandler);
        server.createContext("/configured/usenet/editusenetdownload", editHandler);
        server.createContext("/configured/tags/mytags", exchange -> respond(exchange,
            "{\"success\":true,\"error\":null,\"detail\":\"Tags retrieved successfully.\",\"data\":{"
            + "\"tv\":{\"id\":2,\"display_name\":\"TV\",\"usenet_ids\":[1],\"num_downloads\":1,\"total_size\":10},"
            + "\"movies\":{\"id\":1,\"display_name\":\"Movies\",\"torrent_ids\":[],\"num_downloads\":0,\"total_size\":0}}}"));
        server.createContext("/configured/torrents/checkcached", exchange -> {
            checkCachedQueries.add(exchange.getRequestURI().getQuery());
            respond(exchange, checkCachedResponse.get());
        });
        server.createContext("/unavailable/usenet/createusenetdownload", exchange -> {
            exchange.sendResponseHeaders(503, -1);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void tearDown() {
        server.stop(0);
    }

    private static void respond(HttpExchange exchange, String body) throws IOException {
        byte[] response = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, response.length);
        exchange.getResponseBody().write(response);
        exchange.close();
    }

    @Test
    void shouldUseConfiguredUrlAndSendTitle() throws Exception {
        Torbox torbox = newTorbox();
        torbox.initialize(DownloaderConfig.builder()
                .apiKey("test-key")
                .url("http://127.0.0.1:" + server.getAddress().getPort() + "/configured")
                .build());

        String downloadId = torbox.addContent("torrent-content".getBytes(StandardCharsets.UTF_8), "Torrent title", DownloadType.TORRENT, "movies");

        assertThat(downloadId).isEqualTo("abc");
        assertThat(requestPath.get()).isEqualTo("/configured/torrents/createtorrent");
        assertThat(requestBody.get()).contains("name=\"name\"", "Torrent title", "torrent-content").doesNotContain("name=\"category\"");
        assertThat(requestUserAgent.get()).isEqualTo("NZBHydra2");
    }

    @Test
    void shouldAssignCategoryAsTagToTorrent() throws Exception {
        Torbox torbox = newConfiguredTorbox();

        torbox.addContent("torrent-content".getBytes(StandardCharsets.UTF_8), "Torrent title", DownloadType.TORRENT, "Movies");

        assertThat(editPath.get()).isEqualTo("/configured/torrents/edittorrent");
        assertThat(editMethod.get()).isEqualTo("PUT");
        assertThat(editBody.get()).isEqualTo("{\"torrent_id\":123,\"name\":\"Torrent title\",\"tags\":[\"Movies\"]}");
    }

    @Test
    void shouldAssignCategoryAsTagToUsenetDownload() throws Exception {
        Torbox torbox = newConfiguredTorbox();

        torbox.addContent("nzb-content".getBytes(StandardCharsets.UTF_8), "Nzb title", DownloadType.NZB, "TV");

        assertThat(editPath.get()).isEqualTo("/configured/usenet/editusenetdownload");
        assertThat(editBody.get()).isEqualTo("{\"usenet_download_id\":456,\"name\":\"Nzb title\",\"tags\":[\"TV\"]}");
    }

    @Test
    void shouldNotEditDownloadWithoutCategory() throws Exception {
        Torbox torbox = newConfiguredTorbox();

        torbox.addContent("nzb-content".getBytes(StandardCharsets.UTF_8), "Nzb title", DownloadType.NZB, null);

        assertThat(editPath.get()).isNull();
    }

    @Test
    void shouldStillReturnDownloadIdWhenTaggingFails() throws Exception {
        editResponse.set("{\"success\":false,\"error\":\"ITEM_NOT_FOUND\",\"detail\":\"Not found\",\"data\":null}");
        Torbox torbox = newConfiguredTorbox();

        String downloadId = torbox.addContent("nzb-content".getBytes(StandardCharsets.UTF_8), "Nzb title", DownloadType.NZB, "TV");

        assertThat(downloadId).isEqualTo("456");
        assertThat(editPath.get()).isEqualTo("/configured/usenet/editusenetdownload");
    }

    @Test
    void shouldOfferTagsAsCategories() throws Exception {
        Torbox torbox = newConfiguredTorbox();

        assertThat(torbox.getCategories()).containsExactly("Movies", "TV");
    }

    @Test
    void shouldOfferNoCategoriesWhenTagsCannotBeLoaded() {
        //Tags are optional, an error must not prevent sending
        Torbox torbox = torboxWithUrl("/missing");

        assertThat(torbox.getCategories()).isEmpty();
    }

    @Test
    void shouldReportAnUnreachableTorboxAsSuch() throws IOException {
        //Nothing listens on the port anymore, so Torbox might never have seen the request
        Torbox torbox = newConfiguredTorbox();
        server.stop(0);

        assertThatThrownBy(() -> torbox.addContent("nzb-content".getBytes(StandardCharsets.UTF_8), "Nzb title", DownloadType.NZB, null))
                .isInstanceOf(DownloaderUnreachableException.class);
    }

    @Test
    void shouldReportAnUnavailableTorboxAsUnreachable() {
        Torbox torbox = torboxWithUrl("/unavailable");

        assertThatThrownBy(() -> torbox.addContent("nzb-content".getBytes(StandardCharsets.UTF_8), "Nzb title", DownloadType.NZB, null))
                .isInstanceOf(DownloaderUnreachableException.class);
    }

    @Test
    void shouldReportARefusedAddAsAnError() {
        Torbox torbox = torboxWithUrl("/missing");

        assertThatThrownBy(() -> torbox.addContent("nzb-content".getBytes(StandardCharsets.UTF_8), "Nzb title", DownloadType.NZB, null))
                .isInstanceOf(DownloaderException.class)
                .isNotInstanceOf(DownloaderUnreachableException.class);
    }

    private Torbox torboxWithUrl(String path) {
        Torbox torbox = newTorbox();
        torbox.initialize(DownloaderConfig.builder()
                .apiKey("test-key")
                .url("http://127.0.0.1:" + server.getAddress().getPort() + path)
                .build());
        return torbox;
    }

    @Test
    void shouldNameUploadedTorrentFileTorrent() throws Exception {
        Torbox torbox = newConfiguredTorbox();

        torbox.addContent("torrent-content".getBytes(StandardCharsets.UTF_8), "Torrent title", DownloadType.TORRENT, null);

        assertThat(requestBody.get()).contains("filename=\"Torrent title.torrent\"").doesNotContain(".nzb");
    }

    @Test
    void shouldNameUploadedNzbFileNzb() throws Exception {
        Torbox torbox = newConfiguredTorbox();

        String downloadId = torbox.addContent("nzb-content".getBytes(StandardCharsets.UTF_8), "Nzb title", DownloadType.NZB, null);

        assertThat(downloadId).isEqualTo("456");
        assertThat(requestPath.get()).isEqualTo("/configured/usenet/createusenetdownload");
        assertThat(requestBody.get()).contains("filename=\"Nzb title.nzb\"");
    }

    @Test
    void shouldUseDefaultUrlWhenNoUrlIsConfigured() {
        Torbox torbox = newTorbox();
        torbox.initialize(DownloaderConfig.builder().apiKey("test-key").build());

        assertThat(torbox.getBaseUrl().toUriString()).isEqualTo("https://api.torbox.app/v1/api");
    }

    @Test
    void shouldReturnCachedInfohashes() throws Exception {
        String cachedHash = "0123456789abcdef0123456789abcdef01234567";
        String uncachedHash = "fedcba9876543210fedcba9876543210fedcba98";
        checkCachedResponse.set("{\"success\":true,\"error\":null,\"detail\":\"Torrent cache status retrieved successfully.\",\"data\":["
                                + "{\"name\":\"Cached\",\"size\":100,\"hash\":\"" + cachedHash.toUpperCase() + "\"}]}");
        Torbox torbox = newConfiguredTorbox();

        Set<String> cached = torbox.checkCached(List.of(cachedHash, uncachedHash, "not-a-hash"));

        assertThat(cached).containsExactly(cachedHash);
        assertThat(checkCachedQueries).containsExactly("hash=" + cachedHash + "," + uncachedHash + "&format=list&list_files=false");
    }

    @Test
    void shouldReturnNoCachedInfohashesForEmptyObject() throws Exception {
        checkCachedResponse.set("{\"success\":true,\"error\":null,\"detail\":\"Torrent cache status retrieved successfully.\",\"data\":{}}");
        Torbox torbox = newConfiguredTorbox();

        Set<String> cached = torbox.checkCached(List.of("0123456789abcdef0123456789abcdef01234567"));

        assertThat(cached).isEmpty();
    }

    @Test
    void shouldCheckCachedInChunks() throws Exception {
        checkCachedResponse.set("{\"success\":true,\"error\":null,\"detail\":\"ok\",\"data\":null}");
        Torbox torbox = newConfiguredTorbox();
        List<String> hashes = IntStream.range(0, Torbox.MAX_HASHES_TO_CHECK + 50).mapToObj(i -> String.format("%040x", i)).toList();

        torbox.checkCached(hashes);

        assertThat(checkCachedQueries).hasSize(Torbox.MAX_HASHES_TO_CHECK / Torbox.HASHES_PER_CACHE_CHECK);
    }

    @Test
    void shouldThrowWhenCheckCachedFails() {
        checkCachedResponse.set("{\"success\":false,\"error\":\"BAD_TOKEN\",\"detail\":\"Invalid token\",\"data\":null}");
        Torbox torbox = newConfiguredTorbox();

        assertThatThrownBy(() -> torbox.checkCached(List.of("0123456789abcdef0123456789abcdef01234567")))
            .isInstanceOf(DownloaderException.class)
            .hasMessageContaining("BAD_TOKEN");
    }

    private Torbox newConfiguredTorbox() {
        return torboxWithUrl("/configured");
    }

    private Torbox newTorbox() {
        TorboxHttpRequestFactory requestFactory = new TorboxHttpRequestFactory() {
            @Override
            public OkHttpClient getOkHttpClient(String host, Integer timeout) {
                return new OkHttpClient();
            }
        };
        return new Torbox(
                mock(FileHandler.class),
                mock(SearchResultRepository.class),
                mock(ApplicationEventPublisher.class),
                mock(IndexerSpecificDownloadExceptions.class),
                mock(ConfigProvider.class),
                mock(HydraOkHttp3ClientHttpRequestFactory.class),
                mock(DownloadUrlBuilder.class),
                requestFactory);
    }
}
