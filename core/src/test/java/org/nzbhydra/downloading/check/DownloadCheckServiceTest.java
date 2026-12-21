package org.nzbhydra.downloading.check;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.nzbhydra.downloading.AddFilesRequest;
import org.nzbhydra.downloading.DownloadCheckFinding;
import org.nzbhydra.downloading.DownloadCheckFinding.Source;
import org.nzbhydra.downloading.DownloadCheckResponse;
import org.nzbhydra.downloading.DuplicateMovieDownloadService;
import org.nzbhydra.downloading.check.DownloadCheckCallback.Outcome;
import org.nzbhydra.downloading.check.MediaLibraryCheckService.Release;
import org.nzbhydra.indexers.IndexerEntity;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.nzbhydra.searching.db.SearchResultRepository;

import java.security.Principal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class DownloadCheckServiceTest {

    private static final String TITLE = "The.Matrix.1999.2160p";
    private static final DownloadCheckFinding ON_DISK = new DownloadCheckFinding(Source.RADARR, TITLE, "The Matrix (1999) is already on disk");

    @Mock
    private DuplicateMovieDownloadService duplicateMovieDownloadService;
    @Mock
    private MediaLibraryCheckService mediaLibraryCheckService;
    @Mock
    private SearchResultRepository searchResultRepository;
    @Mock
    private DownloadCheckCallbackSender callbackSender;
    @Mock
    private Principal principal;
    @Mock
    private Principal otherPrincipal;

    @InjectMocks
    private DownloadCheckService testee;

    private final Instant now = Instant.parse("2026-12-21T10:00:00Z");

    @BeforeEach
    void setUp() {
        testee.clock = Clock.fixed(now, ZoneOffset.UTC);
        when(principal.getName()).thenReturn("user");
        when(otherPrincipal.getName()).thenReturn("other");
        when(mediaLibraryCheckService.isEnabled()).thenReturn(true);
        IndexerEntity indexer = new IndexerEntity("indexer1");
        SearchResultEntity searchResult = new SearchResultEntity();
        searchResult.setHash(123L);
        searchResult.setTitle(TITLE);
        searchResult.setIndexer(indexer);
        when(searchResultRepository.findAllByHashIn(any())).thenReturn(List.of(searchResult));
    }

    @Test
    void shouldReturnNoCheckIdWithoutFindings() {
        when(mediaLibraryCheckService.check(any())).thenReturn(List.of());

        DownloadCheckResponse response = testee.check(request(null, null), principal);

        assertThat(response.getCheckId()).isNull();
        assertThat(response.getFindings()).isEmpty();
    }

    @Test
    void shouldCheckReleasesWithTitleFromDatabaseAndCategoryFromRequest() {
        when(mediaLibraryCheckService.check(any())).thenReturn(List.of());

        testee.check(request(null, null), principal);

        verify(mediaLibraryCheckService).check(List.of(new Release(TITLE, "Movies HD")));
    }

    @Test
    void shouldNotAskLibraryWhenDisabled() {
        when(mediaLibraryCheckService.isEnabled()).thenReturn(false);

        DownloadCheckResponse response = testee.check(request(null, null), principal);

        assertThat(response.getFindings()).isEmpty();
        verify(mediaLibraryCheckService, never()).check(any());
    }

    @Test
    void shouldCombineFindings() {
        when(duplicateMovieDownloadService.isRecentDuplicate(any(), any())).thenReturn(true);
        when(mediaLibraryCheckService.check(any())).thenReturn(List.of(ON_DISK));

        DownloadCheckResponse response = testee.check(request(null, null), principal);

        assertThat(response.getCheckId()).isNotNull();
        assertThat(response.getFindings()).extracting(DownloadCheckFinding::getSource).containsExactly(Source.HISTORY, Source.RADARR);
    }

    @Test
    void shouldSendCallbackWhenAborted() {
        when(mediaLibraryCheckService.check(any())).thenReturn(List.of(ON_DISK));
        String checkId = testee.check(request(null, null), principal).getCheckId();

        testee.abort(checkId, principal);

        DownloadCheckCallback callback = captureCallback();
        assertThat(callback.outcome()).isEqualTo(Outcome.ABORTED);
        assertThat(callback.reason()).isNull();
        assertThat(callback.username()).isEqualTo("user");
        assertThat(callback.downloader()).isEqualTo("downloader");
        assertThat(callback.time()).isEqualTo(now);
        assertThat(callback.results()).containsExactly(new DownloadCheckCallback.Result(TITLE, "indexer1", "Movies HD"));
        assertThat(callback.findings()).containsExactly(ON_DISK);
    }

    @Test
    void shouldSendCallbackWithReasonWhenDownloaded() {
        when(mediaLibraryCheckService.check(any())).thenReturn(List.of(ON_DISK));
        String checkId = testee.check(request(null, null), principal).getCheckId();

        testee.onDownloadSent(request(checkId, "  better quality "), principal, true);

        DownloadCheckCallback callback = captureCallback();
        assertThat(callback.outcome()).isEqualTo(Outcome.DOWNLOADED);
        assertThat(callback.reason()).isEqualTo("better quality");
        assertThat(callback.sendSuccessful()).isTrue();
    }

    @Test
    void shouldCompleteCheckOnlyOnce() {
        when(mediaLibraryCheckService.check(any())).thenReturn(List.of(ON_DISK));
        String checkId = testee.check(request(null, null), principal).getCheckId();

        testee.onDownloadSent(request(checkId, "reason"), principal, true);
        testee.abort(checkId, principal);

        verify(callbackSender).send(any());
    }

    @Test
    void shouldIgnoreDownloadWithoutCheck() {
        testee.onDownloadSent(request(null, null), principal, true);
        testee.onDownloadSent(request("unknown", "reason"), principal, true);

        verify(callbackSender, never()).send(any());
    }

    @Test
    void shouldIgnoreCheckOfOtherUser() {
        when(mediaLibraryCheckService.check(any())).thenReturn(List.of(ON_DISK));
        String checkId = testee.check(request(null, null), principal).getCheckId();

        testee.abort(checkId, otherPrincipal);
        verify(callbackSender, never()).send(any());

        testee.abort(checkId, principal);
        verify(callbackSender).send(any());
    }

    @Test
    void shouldReportFailedSend() {
        when(mediaLibraryCheckService.check(any())).thenReturn(List.of(ON_DISK));
        String checkId = testee.check(request(null, null), principal).getCheckId();

        testee.onDownloadSent(request(checkId, "reason"), principal, false);

        DownloadCheckCallback callback = captureCallback();
        assertThat(callback.outcome()).isEqualTo(Outcome.DOWNLOADED);
        assertThat(callback.sendSuccessful()).isFalse();
    }

    @Test
    void shouldReportExpiredCheckOnceAndNotCompleteItLater() {
        when(mediaLibraryCheckService.check(any())).thenReturn(List.of(ON_DISK));
        String checkId = testee.check(request(null, null), principal).getCheckId();

        testee.removeExpiredChecks();
        verify(callbackSender, never()).send(any());

        testee.clock = Clock.fixed(now.plus(DownloadCheckService.PENDING_CHECK_LIFETIME).plusSeconds(1), ZoneOffset.UTC);
        testee.removeExpiredChecks();
        testee.removeExpiredChecks();
        testee.abort(checkId, principal);

        DownloadCheckCallback callback = captureCallback();
        assertThat(callback.outcome()).isEqualTo(Outcome.EXPIRED);
        assertThat(callback.sendSuccessful()).isNull();
    }

    @Test
    void shouldNotBlockSendingWhenCheckFails() {
        when(duplicateMovieDownloadService.isRecentDuplicate(any(), any())).thenThrow(new RuntimeException("Database closed"));

        DownloadCheckResponse response = testee.check(request(null, null), principal);

        assertThat(response.getCheckId()).isNull();
        assertThat(response.getFindings()).isEmpty();
    }

    @Test
    void shouldHandleRequestWithoutResults() {
        AddFilesRequest request = request(null, null);
        request.setSearchResults(null);

        assertThat(testee.check(request, principal).getFindings()).isEmpty();
        verify(mediaLibraryCheckService, never()).check(any());
    }

    @Test
    void shouldRemoveLineBreaksFromLoggedValues() {
        assertThat(DownloadCheckService.forLog("reason\r\nFAKE LOG LINE")).isEqualTo("reason FAKE LOG LINE");
        assertThat(DownloadCheckService.forLog(null)).isEqualTo("<anonymous>");
    }

    private DownloadCheckCallback captureCallback() {
        ArgumentCaptor<DownloadCheckCallback> captor = ArgumentCaptor.forClass(DownloadCheckCallback.class);
        verify(callbackSender).send(captor.capture());
        return captor.getValue();
    }

    private static AddFilesRequest request(String checkId, String reason) {
        AddFilesRequest.SearchResult result = new AddFilesRequest.SearchResult("123", "2040", "Movies HD");
        return new AddFilesRequest("downloader", List.of(result), null, reason, checkId);
    }
}
