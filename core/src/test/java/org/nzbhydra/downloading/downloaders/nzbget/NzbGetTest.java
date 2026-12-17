package org.nzbhydra.downloading.downloaders.nzbget;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.googlecode.jsonrpc4j.JsonRpcClientException;
import com.googlecode.jsonrpc4j.JsonRpcHttpClient;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.nzbhydra.config.downloading.DownloaderConfig;
import org.nzbhydra.downloading.FileDownloadStatus;
import org.nzbhydra.downloading.downloaders.Downloader;
import org.nzbhydra.downloading.downloaders.DownloaderEntry;
import org.nzbhydra.downloading.downloaders.DownloaderStatus;
import org.nzbhydra.downloading.exceptions.DownloaderException;
import org.nzbhydra.downloading.exceptions.DownloaderUnreachableException;
import org.nzbhydra.webaccess.Ssl;
import org.slf4j.LoggerFactory;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.IOException;
import java.net.SocketTimeoutException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class NzbGetTest {

    @Test
    void shouldOnlyReturnNzbGetCategoryNames() {
        NzbGet nzbGet = new NzbGet(null, null, null, null, null, null, null) {
            @Override
            protected ArrayList<LinkedHashMap<String, Object>> callNzbget(String listgroups, Object[] argument) throws DownloaderException {
                return new ArrayList<>(List.of(
                        configEntry("Category1.Name", "books"),
                        configEntry("Category1.DestDir", "/data/books/downloads"),
                        configEntry("Category2.Name", "movies"),
                        configEntry("SpeedControl:Category1.Name", "books"),
                        configEntry("WtfnzbRenamer:Category3.Name", "music"),
                        configEntry("Category.Name", "invalid")
                ));
            }
        };

        List<String> categories = nzbGet.getCategories();

        assertThat(categories).containsExactly("books", "movies");
    }

    @Test
    void shouldReturnUniqueCategoryNames() {
        NzbGet nzbGet = new NzbGet(null, null, null, null, null, null, null) {
            @Override
            protected ArrayList<LinkedHashMap<String, Object>> callNzbget(String listgroups, Object[] argument) throws DownloaderException {
                return new ArrayList<>(List.of(
                        configEntry("Category1.Name", "books"),
                        configEntry("Category2.Name", "movies"),
                        configEntry("Category3.Name", "books")
                ));
            }
        };

        List<String> categories = nzbGet.getCategories();

        assertThat(categories).containsExactly("books", "movies");
    }

    @Test
    void shouldInitializeJsonRpcClient() {
        Ssl ssl = mock(Ssl.class);
        when(ssl.getVerificationStateForHost("localhost")).thenReturn(Ssl.SslVerificationState.DISABLED_HOST);
        when(ssl.getAllTrustingSslContext()).thenReturn(null);
        DownloaderConfig config = new DownloaderConfig();
        config.setUrl("http://localhost/nzbget/");

        NzbGet nzbGet = new NzbGet(null, null, null, null, null, ssl, null);

        assertThatCode(() -> nzbGet.initialize(config)).doesNotThrowAnyException();
    }

    @Test
    void shouldSendUserAgentHeader() {
        Ssl ssl = mock(Ssl.class);
        when(ssl.getVerificationStateForHost("localhost")).thenReturn(Ssl.SslVerificationState.DISABLED_HOST);
        when(ssl.getAllTrustingSslContext()).thenReturn(null);
        DownloaderConfig config = new DownloaderConfig();
        config.setUrl("http://localhost/nzbget/");

        NzbGet nzbGet = new NzbGet(null, null, null, null, null, ssl, null);
        nzbGet.initialize(config);

        JsonRpcHttpClient client = (JsonRpcHttpClient) ReflectionTestUtils.getField(nzbGet, "client");
        assertThat(client.getHeaders()).containsEntry("User-Agent", "NZBHydra2");
    }

    /**
     * A link NZBGet fetched but could not use stays in its history as a URL entry, keeping the ID returned when adding.
     */
    @Test
    void shouldReturnFailedLinksFromHistory() throws Throwable {
        NzbGet nzbGet = new NzbGet(null, null, null, null, null, null, null);
        JsonRpcHttpClient client = mock(JsonRpcHttpClient.class);
        ArrayList<LinkedHashMap<String, Object>> history = new ArrayList<>();
        history.add(historyEntry(2, "URL", "FAILURE/FETCH"));
        history.add(historyEntry(1, "URL", "FAILURE/SCAN"));
        history.add(historyEntry(0, "NZB", "SUCCESS/ALL"));
        when(client.invoke(eq("history"), any(), eq(ArrayList.class))).thenReturn(history);
        ReflectionTestUtils.setField(nzbGet, "client", client);

        List<DownloaderEntry> entries = nzbGet.getHistory(Instant.EPOCH);

        assertThat(entries).extracting(DownloaderEntry::getNzbId).containsExactly("2", "1", "0");
        assertThat(nzbGet.getDownloadStatusFromDownloaderEntry(entries.get(0), Downloader.StatusCheckType.HISTORY)).isEqualTo(FileDownloadStatus.NZB_ADD_ERROR);
        assertThat(nzbGet.getDownloadStatusFromDownloaderEntry(entries.get(1), Downloader.StatusCheckType.HISTORY)).isEqualTo(FileDownloadStatus.NZB_ADD_REJECTED);
        assertThat(entries.get(1).getNzbName()).isEqualTo("Some title 1");
    }

    @Test
    void shouldRemoveHistoryEntryButKeepFiles() throws Throwable {
        NzbGet nzbGet = new NzbGet(null, null, null, null, null, null, null);
        JsonRpcHttpClient client = mock(JsonRpcHttpClient.class);
        when(client.invoke(eq("editqueue"), any(), eq(Boolean.class))).thenReturn(true);
        ReflectionTestUtils.setField(nzbGet, "client", client);

        nzbGet.removeFromHistory(DownloaderEntry.builder().nzbId("42").nzbName("Some title").build());

        ArgumentCaptor<Object[]> arguments = ArgumentCaptor.forClass(Object[].class);
        verify(client).invoke(eq("editqueue"), arguments.capture(), eq(Boolean.class));
        assertThat(arguments.getValue()[0]).isEqualTo("HistoryDelete");
        assertThat(arguments.getValue()[1]).isEqualTo("");
        assertThat((int[]) arguments.getValue()[2]).containsExactly(42);
    }

    @Test
    void shouldFailRemovalWhenNzbGetDoesNotConfirm() throws Throwable {
        NzbGet nzbGet = new NzbGet(null, null, null, null, null, null, null);
        JsonRpcHttpClient client = mock(JsonRpcHttpClient.class);
        when(client.invoke(eq("editqueue"), any(), eq(Boolean.class))).thenReturn(false);
        ReflectionTestUtils.setField(nzbGet, "client", client);

        assertThatThrownBy(() -> nzbGet.removeFromHistory(DownloaderEntry.builder().nzbId("42").build()))
            .isInstanceOf(DownloaderException.class);
    }

    @Test
    void shouldReportAnUnansweredAddAsUnreachable() throws Throwable {
        //NZBGet may have added the NZB before the connection broke
        NzbGet nzbGet = nzbGetWithAppendFailure(new SocketTimeoutException("Read timed out"));

        assertThatThrownBy(() -> nzbGet.addLink("http://hydra/getnzb/api/1", "Some title", null, null))
                .isInstanceOf(DownloaderUnreachableException.class);
        assertThatThrownBy(() -> nzbGet.addContent(new byte[]{1}, "Some title", null, null))
                .isInstanceOf(DownloaderUnreachableException.class);
    }

    @Test
    void shouldReportAnAddNzbGetAnsweredWithAnErrorAsFailed() throws Throwable {
        NzbGet nzbGet = nzbGetWithAppendFailure(new JsonRpcClientException(1, "Invalid parameter", null));

        assertThatThrownBy(() -> nzbGet.addLink("http://hydra/getnzb/api/1", "Some title", null, null))
                .isInstanceOf(DownloaderException.class)
                .isNotInstanceOf(DownloaderUnreachableException.class);
    }

    private static NzbGet nzbGetWithAppendFailure(Throwable failure) throws Throwable {
        NzbGet nzbGet = new NzbGet(null, null, null, null, null, null, null);
        JsonRpcHttpClient client = mock(JsonRpcHttpClient.class);
        when(client.invoke(eq("append"), any(), eq(Integer.class))).thenThrow(failure);
        ReflectionTestUtils.setField(nzbGet, "client", client);
        ReflectionTestUtils.setField(nzbGet, "downloaderConfig", new DownloaderConfig());
        return nzbGet;
    }

    private static LinkedHashMap<String, Object> historyEntry(int id, String kind, String status) {
        LinkedHashMap<String, Object> entry = new LinkedHashMap<>();
        entry.put("NZBID", id);
        entry.put("Kind", kind);
        entry.put("Name", "Some title " + id);
        entry.put("NZBName", "Some title " + id);
        entry.put("Status", status);
        entry.put("HistoryTime", 1797184266);
        return entry;
    }

    @Test
    void shouldReportFreeDiskSpaceFromStatus() throws Throwable {
        NzbGet nzbGet = new NzbGet(null, null, null, null, null, null, null);
        DownloaderConfig downloaderConfig = new DownloaderConfig();
        downloaderConfig.setName("nzbget");
        ReflectionTestUtils.setField(nzbGet, "downloaderConfig", downloaderConfig);
        JsonRpcHttpClient client = mock(JsonRpcHttpClient.class);
        LinkedHashMap<String, Object> statusMap = new LinkedHashMap<>();
        statusMap.put("RemainingSizeMB", 4096);
        statusMap.put("PausedSizeMB", 0);
        statusMap.put("DownloadRate", 0);
        statusMap.put("DownloadPaused", false);
        statusMap.put("FreeDiskSpaceMB", 2048);
        statusMap.put("FreeInterDiskSpaceMB", 1_258_291); //~1.2 TB
        when(client.invoke(eq("status"), any(), eq(LinkedHashMap.class))).thenReturn(statusMap);
        when(client.invoke(eq("listgroups"), any(), eq(ArrayList.class))).thenReturn(new ArrayList<>());
        ReflectionTestUtils.setField(nzbGet, "client", client);

        DownloaderStatus status = nzbGet.getStatus();

        assertThat(status.getFreeDiskSpaceBytes()).isEqualTo(2048L * 1024 * 1024);
        assertThat(status.getFreeDiskSpaceFormatted()).isEqualTo("2 GB");
        assertThat(status.getFreeIncompleteDiskSpaceFormatted()).isEqualTo("1.2 TB");
        //4 GB left to download but only 2 GB free on DestDir
        assertThat(status.isQueueExceedsFreeDiskSpace()).isTrue();

        statusMap.remove("FreeInterDiskSpaceMB");
        status = nzbGet.getStatus();
        assertThat(status.getFreeIncompleteDiskSpaceBytes()).isNull();
        assertThat(status.getFreeIncompleteDiskSpaceFormatted()).isEmpty();
    }

    @Test
    void shouldFallBackToOfflineStatusAndLogTheErrorOnlyOncePerThrottleWindow() throws Throwable {
        class FailingNzbGet extends NzbGet {
            FailingNzbGet() {
                super(null, null, null, null, null, null, null);
            }

            List<Long> recordedRates() {
                return getDownloadRates();
            }
        }
        FailingNzbGet failing = new FailingNzbGet();
        JsonRpcHttpClient client = mock(JsonRpcHttpClient.class);
        when(client.invoke(eq("status"), any(), eq(LinkedHashMap.class))).thenThrow(new IOException("downloader is offline"));
        ReflectionTestUtils.setField(failing, "client", client);
        ListAppender<ILoggingEvent> logAppender = new ListAppender<>();
        logAppender.start();
        Logger nzbGetLogger = (Logger) LoggerFactory.getLogger(NzbGet.class);
        nzbGetLogger.addAppender(logAppender);
        try {
            DownloaderStatus first = failing.getStatus();
            DownloaderStatus second = failing.getStatus();

            assertThat(first.getState()).isEqualTo(DownloaderStatus.State.OFFLINE);
            assertThat(second.getState()).isEqualTo(DownloaderStatus.State.OFFLINE);
            assertThat(failing.recordedRates()).containsExactly(0L, 0L);
            assertThat(logAppender.list.stream()
                    .filter(x -> x.getLevel() == Level.ERROR)
                    .filter(x -> "Error contacting NZBGet".equals(x.getMessage()))
                    .toList()).hasSize(1);
        } finally {
            nzbGetLogger.detachAppender(logAppender);
            logAppender.stop();
        }
    }

    private static LinkedHashMap<String, Object> configEntry(String name, String value) {
        LinkedHashMap<String, Object> entry = new LinkedHashMap<>();
        entry.put("Name", name);
        entry.put("Value", value);
        return entry;
    }

}
