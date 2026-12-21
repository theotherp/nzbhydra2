package org.nzbhydra.downloading.check;

import okhttp3.MediaType;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.nzbhydra.Jackson;
import org.nzbhydra.downloading.DownloadCheckFinding;
import org.nzbhydra.downloading.DownloadCheckFinding.Source;
import org.nzbhydra.downloading.check.DownloadCheckCallback.Outcome;
import org.nzbhydra.webaccess.WebAccess;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.JsonNode;

import java.io.IOException;
import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DownloadCheckCallbackSenderTest {

    private static final DownloadCheckCallback CALLBACK = new DownloadCheckCallback(Outcome.DOWNLOADED, Instant.parse("2026-12-21T10:00:00Z"), "user", "sabnzbd",
            "better quality", true, List.of(new DownloadCheckCallback.Result("The.Matrix.1999.2160p", "indexer1", "Movies HD")),
            List.of(new DownloadCheckFinding(Source.RADARR, "The.Matrix.1999.2160p", "The Matrix (1999) is already on disk")));

    @Mock
    private WebAccess webAccess;

    @InjectMocks
    private DownloadCheckCallbackSender testee;

    private MockEnvironment environment;

    @BeforeEach
    void setUp() {
        environment = new MockEnvironment();
        ReflectionTestUtils.setField(testee, "environment", environment);
        testee.executor = Runnable::run;
    }

    @Test
    void shouldNotSendWithoutUrl() throws Exception {
        testee.send(CALLBACK);

        verify(webAccess, never()).postToUrl(anyString(), any(), anyString(), anyMap(), anyInt());
    }

    @Test
    void shouldPostCallbackAsJson() throws Exception {
        environment.setProperty(DownloadCheckCallbackSender.CALLBACK_URL_PROPERTY, "http://callback/hook");

        testee.send(CALLBACK);

        ArgumentCaptor<String> content = ArgumentCaptor.forClass(String.class);
        verify(webAccess).postToUrl(eq("http://callback/hook"), eq(MediaType.get("application/json")), content.capture(), anyMap(), anyInt());
        JsonNode json = Jackson.JSON_MAPPER.readTree(content.getValue());
        assertThat(json.path("outcome").asString()).isEqualTo("DOWNLOADED");
        assertThat(json.path("username").asString()).isEqualTo("user");
        assertThat(json.path("downloader").asString()).isEqualTo("sabnzbd");
        assertThat(json.path("reason").asString()).isEqualTo("better quality");
        assertThat(json.path("sendSuccessful").asBoolean()).isTrue();
        assertThat(json.path("results").get(0).path("indexer").asString()).isEqualTo("indexer1");
        assertThat(json.path("findings").get(0).path("source").asString()).isEqualTo("RADARR");
        assertThat(json.path("findings").get(0).path("message").asString()).isEqualTo("The Matrix (1999) is already on disk");
    }

    @Test
    void shouldSwallowFailure() throws Exception {
        environment.setProperty(DownloadCheckCallbackSender.CALLBACK_URL_PROPERTY, "http://callback/hook");
        when(webAccess.postToUrl(anyString(), any(), anyString(), anyMap(), anyInt())).thenThrow(new IOException("Connection refused"));

        testee.send(CALLBACK);

        verify(webAccess).postToUrl(anyString(), any(), anyString(), anyMap(), anyInt());
    }
}
