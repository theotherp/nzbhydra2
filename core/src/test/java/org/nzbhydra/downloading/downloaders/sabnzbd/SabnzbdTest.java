

package org.nzbhydra.downloading.downloaders.sabnzbd;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.google.common.base.Charsets;
import com.google.common.io.Resources;
import okhttp3.Call;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.downloading.DownloaderConfig;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.downloading.IndexerSpecificDownloadExceptions;
import org.nzbhydra.downloading.downloaders.DownloaderEntry;
import org.nzbhydra.downloading.downloaders.DownloaderStatus;
import org.nzbhydra.downloading.downloaders.sabnzbd.mapping.QueueResponse;
import org.nzbhydra.downloading.downloadurls.DownloadUrlBuilder;
import org.nzbhydra.downloading.exceptions.DownloaderException;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.nzbhydra.webaccess.HydraOkHttp3ClientHttpRequestFactory;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.ClientHttpRequest;
import org.springframework.http.client.ClientHttpRequestFactory;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SabnzbdTest {

    @Mock
    private FileHandler fileHandler;
    @Mock
    private SearchResultRepository searchResultRepository;
    @Mock
    private ApplicationEventPublisher applicationEventPublisher;
    @Mock
    private IndexerSpecificDownloadExceptions indexerSpecificDownloadExceptions;
    @Mock
    private ConfigProvider configProvider;
    @Mock
    private RestTemplate restTemplate;
    @Mock
    private HydraOkHttp3ClientHttpRequestFactory requestFactory;
    @Mock
    private DownloadUrlBuilder downloadUrlBuilder;
    @Mock
    private OkHttpClient okHttpClient;
    @Mock
    private Call call;

    private Sabnzbd sabnzbd;

    @BeforeEach
    void setUp() {
        sabnzbd = new Sabnzbd(fileHandler, searchResultRepository, applicationEventPublisher,
                indexerSpecificDownloadExceptions, configProvider, restTemplate, requestFactory, downloadUrlBuilder);
    }

    @Test
    void shouldParseDurationStringToSeconds() {
        assertThat(Sabnzbd.durationStringToSeconds("01:01:01")).isEqualTo(3661);
        assertThat(Sabnzbd.durationStringToSeconds("01:01")).isEqualTo(61);
    }

    @Test
    void shouldSendMultipartFormDataContentType() throws Exception {
        // Given
        DownloaderConfig downloaderConfig = new DownloaderConfig();
        downloaderConfig.setUrl("http://localhost:8080/sabnzbd");
        downloaderConfig.setApiKey("testApiKey");
        sabnzbd.initialize(downloaderConfig);

        when(requestFactory.getOkHttpClient(any(String.class))).thenReturn(okHttpClient);
        when(okHttpClient.newCall(any(Request.class))).thenReturn(call);

        String jsonResponse = "{\"status\": true, \"nzo_ids\": [\"SABnzbd_nzo_12345\"]}";
        Response response = new Response.Builder()
                .request(new Request.Builder().url("http://localhost:8080/sabnzbd/api").build())
                .protocol(Protocol.HTTP_1_1)
                .code(200)
                .message("OK")
                .body(ResponseBody.create(jsonResponse, okhttp3.MediaType.parse("application/json")))
                .build();
        when(call.execute()).thenReturn(response);

        byte[] nzbContent = "<nzb>test content</nzb>".getBytes();

        // When
        String nzoId = sabnzbd.addContent(nzbContent, "Test NZB", DownloadType.NZB, null);

        // Then
        assertThat(nzoId).isEqualTo("SABnzbd_nzo_12345");

        ArgumentCaptor<Request> requestCaptor = ArgumentCaptor.forClass(Request.class);
        verify(okHttpClient).newCall(requestCaptor.capture());

        Request capturedRequest = requestCaptor.getValue();
        String contentType = capturedRequest.body().contentType().toString();
        assertThat(contentType).startsWith("multipart/form-data");
        assertThat(capturedRequest.header("User-Agent")).isEqualTo("NZBHydra2");
    }

    @Test
    void shouldReportFreeDiskSpaceFromQueue() throws Exception {
        String json = Resources.toString(Resources.getResource(QueueResponseTest.class, "queueResponse.json"), Charsets.UTF_8);
        QueueResponse queueResponse = new JsonMapper().readValue(json, QueueResponse.class);
        class StubbedSabnzbd extends Sabnzbd {
            StubbedSabnzbd(HydraOkHttp3ClientHttpRequestFactory requestFactory) {
                super(null, null, null, null, null, null, requestFactory, null);
            }

            @Override
            @SuppressWarnings("unchecked")
            protected <T> T callSabnzb(java.net.URI uri, Class<T> responseType) {
                return (T) queueResponse;
            }
        }
        StubbedSabnzbd stubbed = new StubbedSabnzbd(requestFactory);
        DownloaderConfig downloaderConfig = new DownloaderConfig();
        downloaderConfig.setUrl("http://localhost:8080/sabnzbd");
        downloaderConfig.setName("sabnzbd");
        stubbed.initialize(downloaderConfig);

        DownloaderStatus status = stubbed.getStatus();

        //diskspace1 is the temporary folder, diskspace2 the complete folder, both in GB
        assertThat(status.getFreeIncompleteDiskSpaceBytes()).isEqualTo((long) (236.51D * 1024 * 1024 * 1024));
        assertThat(status.getFreeDiskSpaceBytes()).isEqualTo((long) (122.17D * 1024 * 1024 * 1024));
        assertThat(status.getFreeDiskSpaceFormatted()).isEqualTo("122 GB");
        assertThat(status.getFreeIncompleteDiskSpaceFormatted()).isEqualTo("237 GB");
        assertThat(status.isQueueExceedsFreeDiskSpace()).isFalse();
    }

    @Test
    void shouldRemoveHistoryEntryButKeepFiles() throws Exception {
        List<java.net.URI> calledUris = new ArrayList<>();
        Sabnzbd stubbed = sabnzbdAnswering(Map.of("status", true), calledUris);

        stubbed.removeFromHistory(DownloaderEntry.builder().nzbId("SABnzbd_nzo_abc").nzbName("Some title").build());

        assertThat(calledUris).hasSize(1);
        assertThat(calledUris.get(0).getQuery())
            .contains("mode=history", "name=delete", "value=SABnzbd_nzo_abc", "apikey=apikey")
            .doesNotContain("del_files");
    }

    @Test
    void shouldFailRemovalWhenSabnzbdDoesNotConfirm() {
        Sabnzbd stubbed = sabnzbdAnswering(Map.of("status", false), new ArrayList<>());

        assertThatThrownBy(() -> stubbed.removeFromHistory(DownloaderEntry.builder().nzbId("SABnzbd_nzo_abc").build()))
            .isInstanceOf(DownloaderException.class);
    }

    private Sabnzbd sabnzbdAnswering(Map<String, Object> response, List<java.net.URI> calledUris) {
        Sabnzbd stubbed = new Sabnzbd(null, null, null, null, null, null, requestFactory, null) {
            @Override
            @SuppressWarnings("unchecked")
            protected <T> T callSabnzb(java.net.URI uri, Class<T> responseType) {
                calledUris.add(uri);
                return (T) response;
            }
        };
        DownloaderConfig downloaderConfig = new DownloaderConfig();
        downloaderConfig.setUrl("http://localhost:8080/sabnzbd");
        downloaderConfig.setApiKey("apikey");
        stubbed.initialize(downloaderConfig);
        return stubbed;
    }

    @Test
    void shouldFallBackToOfflineStatusAndLogTheErrorOnlyOncePerThrottleWindow() throws Exception {
        class FailingSabnzbd extends Sabnzbd {
            FailingSabnzbd(HydraOkHttp3ClientHttpRequestFactory requestFactory) {
                super(null, null, null, null, null, null, requestFactory, null);
            }

            @Override
            protected <T> T callSabnzb(java.net.URI uri, Class<T> responseType) throws DownloaderException {
                throw new DownloaderException("downloader is offline");
            }

            List<Long> recordedRates() {
                return getDownloadRates();
            }
        }
        FailingSabnzbd failing = new FailingSabnzbd(requestFactory);
        DownloaderConfig downloaderConfig = new DownloaderConfig();
        downloaderConfig.setUrl("http://localhost:8080/sabnzbd");
        downloaderConfig.setName("sabnzbd");
        failing.initialize(downloaderConfig);
        ListAppender<ILoggingEvent> logAppender = new ListAppender<>();
        logAppender.start();
        Logger sabnzbdLogger = (Logger) LoggerFactory.getLogger(Sabnzbd.class);
        sabnzbdLogger.addAppender(logAppender);
        try {
            DownloaderStatus first = failing.getStatus();
            DownloaderStatus second = failing.getStatus();

            assertThat(first.getState()).isEqualTo(DownloaderStatus.State.OFFLINE);
            assertThat(second.getState()).isEqualTo(DownloaderStatus.State.OFFLINE);
            assertThat(failing.recordedRates()).containsExactly(0L, 0L);
            assertThat(logAppender.list.stream()
                    .filter(x -> x.getLevel() == Level.ERROR)
                    .filter(x -> "Error contacting sabnzbd".equals(x.getMessage()))
                    .toList()).hasSize(1);
        } finally {
            sabnzbdLogger.detachAppender(logAppender);
            logAppender.stop();
        }
    }

    @Test
    void shouldSendUserAgentHeaderOnRestTemplateCalls() throws Exception {
        RestTemplate internalRestTemplate = (RestTemplate) ReflectionTestUtils.getField(sabnzbd, "restTemplate");

        ClientHttpRequest clientHttpRequest = mock(ClientHttpRequest.class);
        ClientHttpResponse clientHttpResponse = mock(ClientHttpResponse.class);
        HttpHeaders responseHeaders = new HttpHeaders();
        responseHeaders.setContentType(MediaType.APPLICATION_JSON);
        HttpHeaders requestHeaders = new HttpHeaders();

        when(clientHttpRequest.getHeaders()).thenReturn(requestHeaders);
        when(clientHttpRequest.execute()).thenReturn(clientHttpResponse);
        when(clientHttpResponse.getStatusCode()).thenReturn(HttpStatus.OK);
        when(clientHttpResponse.getHeaders()).thenReturn(responseHeaders);
        when(clientHttpResponse.getBody()).thenReturn(new ByteArrayInputStream("{\"categories\":[]}".getBytes()));

        ClientHttpRequestFactory delegateFactory = mock(ClientHttpRequestFactory.class);
        when(delegateFactory.createRequest(any(), any())).thenReturn(clientHttpRequest);
        internalRestTemplate.setRequestFactory(delegateFactory);

        DownloaderConfig downloaderConfig = new DownloaderConfig();
        downloaderConfig.setUrl("http://localhost:8080/sabnzbd");
        sabnzbd.initialize(downloaderConfig);

        sabnzbd.getCategories();

        assertThat(requestHeaders.getFirst("User-Agent")).isEqualTo("NZBHydra2");
    }

    @Test
    void shouldThrowDownloaderExceptionWhenCategoriesCannotBeLoaded() throws Exception {
        RestTemplate internalRestTemplate = (RestTemplate) ReflectionTestUtils.getField(sabnzbd, "restTemplate");

        ClientHttpRequest clientHttpRequest = mock(ClientHttpRequest.class);
        ClientHttpResponse clientHttpResponse = mock(ClientHttpResponse.class);
        HttpHeaders responseHeaders = new HttpHeaders();
        responseHeaders.setContentType(MediaType.APPLICATION_JSON);

        when(clientHttpRequest.getHeaders()).thenReturn(new HttpHeaders());
        when(clientHttpRequest.execute()).thenReturn(clientHttpResponse);
        when(clientHttpResponse.getStatusCode()).thenReturn(HttpStatus.NOT_FOUND);
        when(clientHttpResponse.getHeaders()).thenReturn(responseHeaders);
        when(clientHttpResponse.getBody()).thenReturn(new ByteArrayInputStream("{}".getBytes()));

        ClientHttpRequestFactory delegateFactory = mock(ClientHttpRequestFactory.class);
        when(delegateFactory.createRequest(any(), any())).thenReturn(clientHttpRequest);
        internalRestTemplate.setRequestFactory(delegateFactory);

        DownloaderConfig downloaderConfig = new DownloaderConfig();
        downloaderConfig.setUrl("http://localhost:8080/sabnzbd");
        sabnzbd.initialize(downloaderConfig);

        assertThatThrownBy(() -> sabnzbd.getCategories())
                .isInstanceOf(DownloaderException.class)
                .hasMessageContaining("Unable to load categories from sabnzbd")
                .hasMessageContaining("404");
    }

}
