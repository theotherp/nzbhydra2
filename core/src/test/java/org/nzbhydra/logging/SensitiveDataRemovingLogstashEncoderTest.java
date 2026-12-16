package org.nzbhydra.logging;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.LoggingEvent;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

public class SensitiveDataRemovingLogstashEncoderTest {

    private SensitiveDataRemovingLogstashEncoder testee;
    private LoggerContext loggerContext;

    @BeforeEach
    public void setUp() {
        loggerContext = (LoggerContext) LoggerFactory.getILoggerFactory();
        testee = new SensitiveDataRemovingLogstashEncoder();
        testee.setContext(loggerContext);
        testee.setIncludeContext(false);
        testee.start();
    }

    @AfterEach
    public void tearDown() {
        testee.stop();
        SensitiveDataRemovingPatternLayoutEncoder.setDisabled(false);
    }

    @Test
    void shouldRemoveSensitiveDataFromMessage() {
        String json = encode("Calling https://www.indexer.com/api?apikey=12345678&t=search&password=secret&q=abc", null);

        assertThat(json)
            .contains("https://www.indexer.com/api?apikey=<apikey>&t=search&password=<password>&q=abc")
            .doesNotContain("12345678")
            .doesNotContain("secret");
    }

    @Test
    void shouldRemoveArrApiKeyAndUrlFromMessage() {
        String json = encode("""
            "name": "apiKey",
                 "label": "API Key",
                 "value": "12345678",
            "name": "baseUrl",
                 "label": "URL",
                 "value": "http://127.0.0.1:5076",""", null);

        assertThat(json)
            .contains("<apikey>")
            .contains("<url>")
            .doesNotContain("12345678")
            .doesNotContain("http://127.0.0.1:5076");
    }

    @Test
    void shouldRemoveSensitiveDataFromStackTrace() {
        String json = encode("Error", new RuntimeException("Unable to open https://www.indexer.com/api?apikey=12345678"));

        assertThat(json)
            .contains("apikey=<apikey>")
            .doesNotContain("12345678");
    }

    @Test
    void shouldKeepSensitiveDataWhenRemovalIsDisabled() {
        SensitiveDataRemovingPatternLayoutEncoder.setDisabled(true);

        String json = encode("Calling https://www.indexer.com/api?apikey=12345678", null);

        assertThat(json).contains("apikey=12345678");
    }

    private String encode(String message, Throwable throwable) {
        LoggingEvent event = new LoggingEvent(SensitiveDataRemovingLogstashEncoderTest.class.getName(),
            loggerContext.getLogger("test"), Level.INFO, message, throwable, null);
        return new String(testee.encode(event), StandardCharsets.UTF_8);
    }

}
