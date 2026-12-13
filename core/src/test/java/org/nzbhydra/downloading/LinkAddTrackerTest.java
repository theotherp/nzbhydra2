package org.nzbhydra.downloading;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.downloading.FileDownloadAccessType;
import org.nzbhydra.indexers.IndexerEntity;
import org.nzbhydra.searching.db.SearchResultEntity;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class LinkAddTrackerTest {

    @Mock
    private FileDownloadRepository downloadRepository;
    @InjectMocks
    private LinkAddTracker testee;

    private final Map<Integer, FileDownloadEntity> stored = new HashMap<>();

    @BeforeEach
    void setUp() {
        when(downloadRepository.findById(anyInt())).thenAnswer(invocation -> Optional.ofNullable(stored.get(invocation.<Integer>getArgument(0))));
    }

    @Test
    void shouldMarkAnAlreadyFetchedDownloadAsFailed() {
        String token = testee.register();
        FileDownloadEntity download = storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);
        testee.fetched(token, download);

        testee.failed(token, FileDownloadStatus.NZB_ADD_ERROR);

        assertThat(download.getStatus()).isEqualTo(FileDownloadStatus.NZB_ADD_ERROR);
        verify(downloadRepository).save(download);
    }

    @Test
    void shouldMarkADownloadFetchedAfterTheFailureAsFailed() {
        String token = testee.register();
        testee.failed(token, FileDownloadStatus.NZB_ADD_REJECTED);
        FileDownloadEntity download = storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);

        testee.fetched(token, download);

        assertThat(download.getStatus()).isEqualTo(FileDownloadStatus.NZB_ADD_REJECTED);
    }

    @Test
    void shouldSetTheDownloaderIdOnADownloadFetchedBeforeTheAddReturned() {
        String token = testee.register();
        FileDownloadEntity download = storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);
        testee.fetched(token, download);

        testee.succeeded(token, "SABnzbd_nzo_1");

        assertThat(download.getExternalId()).isEqualTo("SABnzbd_nzo_1");
        assertThat(download.getStatus()).isEqualTo(FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);
    }

    /**
     * sabnzbd and NZBGet return from the add call before they fetch the link.
     */
    @Test
    void shouldSetTheDownloaderIdOnADownloadFetchedAfterTheAddReturned() {
        String token = testee.register();
        testee.succeeded(token, "42");
        FileDownloadEntity download = storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);

        testee.fetched(token, download);

        assertThat(download.getExternalId()).isEqualTo("42");
        verify(downloadRepository).save(download);
    }

    @Test
    void shouldApplyTheOutcomeToEveryFetchOfTheLink() {
        String token = testee.register();
        FileDownloadEntity first = storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);
        FileDownloadEntity retry = storedDownload(2, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);
        testee.fetched(token, first);
        testee.fetched(token, retry);

        testee.failed(token, FileDownloadStatus.NZB_ADD_ERROR);

        assertThat(first.getStatus()).isEqualTo(FileDownloadStatus.NZB_ADD_ERROR);
        assertThat(retry.getStatus()).isEqualTo(FileDownloadStatus.NZB_ADD_ERROR);
    }

    @Test
    void shouldNotReplaceAFailedNzbDownload() {
        String token = testee.register();
        FileDownloadEntity download = storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_ERROR);
        testee.fetched(token, download);

        testee.failed(token, FileDownloadStatus.NZB_ADD_ERROR);

        assertThat(download.getStatus()).isEqualTo(FileDownloadStatus.NZB_DOWNLOAD_ERROR);
        verify(downloadRepository, never()).save(any());
    }

    @Test
    void shouldIgnoreUnknownAndMissingTokens() {
        testee.failed("unknown", FileDownloadStatus.NZB_ADD_ERROR);
        FileDownloadEntity download = storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);

        testee.fetched("unknown", download);
        testee.fetched(null, download);
        testee.succeeded(null, "42");

        assertThat(download.getStatus()).isEqualTo(FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);
        assertThat(download.getExternalId()).isNull();
        verify(downloadRepository, never()).save(any());
    }

    @Test
    void shouldIgnoreADiscardedToken() {
        String token = testee.register();
        testee.discard(token);
        testee.failed(token, FileDownloadStatus.NZB_ADD_ERROR);
        FileDownloadEntity download = storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);

        testee.fetched(token, download);

        assertThat(download.getStatus()).isEqualTo(FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);
    }

    @Test
    void shouldNotStoreADownloadWhenHistoryIsDisabled() {
        String token = testee.register();
        testee.failed(token, FileDownloadStatus.NZB_ADD_ERROR);
        FileDownloadEntity notStored = download(FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);

        testee.fetched(token, notStored);

        verify(downloadRepository, never()).save(any());
    }

    @Test
    void shouldNotFailTheFetchWhenTheHistoryEntryCannotBeUpdated() {
        String token = testee.register();
        testee.failed(token, FileDownloadStatus.NZB_ADD_ERROR);
        when(downloadRepository.save(any())).thenThrow(new IllegalStateException("database unavailable"));
        FileDownloadEntity download = storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL);

        assertThatCode(() -> testee.fetched(token, download)).doesNotThrowAnyException();
    }

    @Test
    void shouldNotFailTheAddWhenTheHistoryEntryCannotBeUpdated() {
        String token = testee.register();
        testee.fetched(token, storedDownload(1, FileDownloadStatus.NZB_DOWNLOAD_SUCCESSFUL));
        when(downloadRepository.findById(anyInt())).thenThrow(new IllegalStateException("database unavailable"));

        assertThatCode(() -> testee.succeeded(token, "42")).doesNotThrowAnyException();
    }

    private FileDownloadEntity storedDownload(int id, FileDownloadStatus status) {
        FileDownloadEntity download = download(status);
        download.setId(id);
        stored.put(id, download);
        return download;
    }

    private static FileDownloadEntity download(FileDownloadStatus status) {
        SearchResultEntity searchResult = new SearchResultEntity(new IndexerEntity("indexer"), Instant.now(), "Some title", "guid", "http://link", "http://details", DownloadType.NZB, Instant.now());
        return new FileDownloadEntity(searchResult, FileDownloadAccessType.PROXY, SearchSource.API, status, null);
    }
}
