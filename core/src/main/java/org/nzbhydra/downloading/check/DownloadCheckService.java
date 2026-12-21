package org.nzbhydra.downloading.check;

import com.google.common.base.Strings;
import org.nzbhydra.downloading.AddFilesRequest;
import org.nzbhydra.downloading.DownloadCheckFinding;
import org.nzbhydra.downloading.DownloadCheckFinding.Source;
import org.nzbhydra.downloading.DownloadCheckResponse;
import org.nzbhydra.downloading.DownloadIdentifier;
import org.nzbhydra.downloading.DuplicateMovieDownloadService;
import org.nzbhydra.downloading.InvalidSearchResultIdException;
import org.nzbhydra.downloading.check.DownloadCheckCallback.Outcome;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.InitializingBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.security.Principal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Checks results before they're sent to a downloader: whether a selected movie was downloaded recently (see
 * {@link DuplicateMovieDownloadService}) and whether Sonarr or Radarr already have it on disk (see
 * {@link MediaLibraryCheckService}). If anything was found the user is asked to confirm. The check is then kept until
 * the user aborts or sends the results anyway, which is logged and reported to the callback URL. A check nobody completes
 * (e.g. the browser tab was closed) is reported as expired.
 *
 * <p>The check never prevents sending: if it fails, nothing is found.
 */
@Component
public class DownloadCheckService implements InitializingBean, DisposableBean {

    private static final Logger logger = LoggerFactory.getLogger(DownloadCheckService.class);
    static final Duration PENDING_CHECK_LIFETIME = Duration.ofMinutes(30);

    @Autowired
    private DuplicateMovieDownloadService duplicateMovieDownloadService;
    @Autowired
    private MediaLibraryCheckService mediaLibraryCheckService;
    @Autowired
    private SearchResultRepository searchResultRepository;
    @Autowired
    private DownloadCheckCallbackSender callbackSender;

    Clock clock = Clock.systemUTC();

    private final Map<String, PendingCheck> pendingChecks = new ConcurrentHashMap<>();
    private ScheduledExecutorService expiryExecutor;

    private record PendingCheck(String username, String downloader, List<DownloadCheckCallback.Result> results,
                                List<DownloadCheckFinding> findings, Instant created) {
    }

    @Override
    public void afterPropertiesSet() {
        expiryExecutor = Executors.newSingleThreadScheduledExecutor(runnable -> {
            Thread thread = new Thread(runnable, "download-check-expiry");
            thread.setDaemon(true);
            return thread;
        });
        expiryExecutor.scheduleWithFixedDelay(this::removeExpiredChecks, 1, 1, TimeUnit.MINUTES);
    }

    @Override
    public void destroy() {
        if (expiryExecutor != null) {
            expiryExecutor.shutdownNow();
        }
    }

    public DownloadCheckResponse check(AddFilesRequest request, Principal principal) {
        try {
            return runCheck(request, principal);
        } catch (Exception e) {
            logger.warn("Unable to check results before sending them to {}. Sending them without asking", request.getDownloaderName(), e);
            return new DownloadCheckResponse(null, List.of());
        }
    }

    private DownloadCheckResponse runCheck(AddFilesRequest request, Principal principal) {
        if (request.getSearchResults() == null || request.getSearchResults().isEmpty()) {
            return new DownloadCheckResponse(null, List.of());
        }
        List<DownloadCheckFinding> findings = new ArrayList<>();
        if (duplicateMovieDownloadService.isRecentDuplicate(request, principal)) {
            findings.add(new DownloadCheckFinding(Source.HISTORY, null, "A movie in this selection was downloaded via NZBHydra recently"));
        }
        List<DownloadCheckCallback.Result> results = null;
        if (mediaLibraryCheckService.isEnabled()) {
            results = getResults(request);
            findings.addAll(mediaLibraryCheckService.check(results.stream()
                    .map(result -> new MediaLibraryCheckService.Release(result.title(), result.category()))
                    .toList()));
        }
        if (findings.isEmpty()) {
            return new DownloadCheckResponse(null, List.of());
        }
        if (results == null) {
            results = getResults(request);
        }

        removeExpiredChecks();
        String checkId = UUID.randomUUID().toString();
        pendingChecks.put(checkId, new PendingCheck(getUsername(principal), request.getDownloaderName(), results, findings, clock.instant()));
        return new DownloadCheckResponse(checkId, findings);
    }

    public void abort(String checkId, Principal principal) {
        PendingCheck check = takeCheck(checkId, principal);
        if (check == null) {
            return;
        }
        logger.info("User {} aborted sending {} result(s) to {} after the download check", forLog(check.username()), check.results().size(), check.downloader());
        callbackSender.send(toCallback(check, Outcome.ABORTED, null, null));
    }

    /**
     * Called after results were sent to a downloader, whether that succeeded or not. Does nothing unless the request
     * belongs to a check that needed confirmation.
     */
    public void onDownloadSent(AddFilesRequest request, Principal principal, boolean successful) {
        PendingCheck check = takeCheck(request.getCheckId(), principal);
        if (check == null) {
            return;
        }
        String reason = Strings.nullToEmpty(request.getReason()).trim();
        logger.info("User {} sent {} result(s) to {} despite the download check ({}). Reason: {}", forLog(check.username()), check.results().size(), check.downloader(),
                successful ? "successful" : "failed", forLog(reason));
        callbackSender.send(toCallback(check, Outcome.DOWNLOADED, reason, successful));
    }

    private PendingCheck takeCheck(String checkId, Principal principal) {
        if (Strings.isNullOrEmpty(checkId)) {
            return null;
        }
        removeExpiredChecks();
        PendingCheck check = pendingChecks.get(checkId);
        if (check == null) {
            logger.debug("Unknown or expired download check {}", forLog(checkId));
            return null;
        }
        if (!Objects.equals(check.username(), getUsername(principal))) {
            logger.warn("Download check {} was made by user {} but completed by user {}", checkId, forLog(check.username()), forLog(getUsername(principal)));
            return null;
        }
        return pendingChecks.remove(checkId);
    }

    /**
     * Removes checks nobody completed in time. Called regularly and before checks are taken or added.
     */
    void removeExpiredChecks() {
        Instant earliest = clock.instant().minus(PENDING_CHECK_LIFETIME);
        for (String checkId : List.copyOf(pendingChecks.keySet())) {
            PendingCheck check = pendingChecks.get(checkId);
            //remove() only returns the check to one caller, so it's reported once even if called concurrently
            if (check != null && check.created().isBefore(earliest) && pendingChecks.remove(checkId) != null) {
                logger.info("Download check for user {} sending {} result(s) to {} expired without an answer", forLog(check.username()), check.results().size(), check.downloader());
                callbackSender.send(toCallback(check, Outcome.EXPIRED, null, null));
            }
        }
    }

    private DownloadCheckCallback toCallback(PendingCheck check, Outcome outcome, String reason, Boolean sendSuccessful) {
        return new DownloadCheckCallback(outcome, clock.instant(), check.username(), check.downloader(), reason, sendSuccessful, check.results(), check.findings());
    }

    /**
     * Titles and indexers are taken from the database. Only the category comes from the request, as the result in the
     * database doesn't know it.
     */
    private List<DownloadCheckCallback.Result> getResults(AddFilesRequest request) {
        Map<Long, String> categoriesByHash = new HashMap<>();
        for (AddFilesRequest.SearchResult searchResult : request.getSearchResults()) {
            if (searchResult == null) {
                continue;
            }
            Long hash = parseSearchResultId(searchResult.getSearchResultId());
            if (hash != null) {
                categoriesByHash.put(hash, searchResult.getMappedCategory());
            }
        }
        if (categoriesByHash.isEmpty()) {
            return List.of();
        }
        List<SearchResultEntity> entities = searchResultRepository.findAllByHashIn(categoriesByHash.keySet());
        return entities.stream()
                .map(entity -> new DownloadCheckCallback.Result(
                        entity.getTitle(),
                        entity.getIndexer() == null ? null : entity.getIndexer().getName(),
                        categoriesByHash.get(entity.getHash())))
                .toList();
    }

    private Long parseSearchResultId(String id) {
        try {
            return DownloadIdentifier.parse(id, true).searchResultId();
        } catch (InvalidSearchResultIdException e) {
            return null;
        }
    }

    /**
     * For user names and user input: no null, and no line breaks which could fake log lines.
     */
    static String forLog(String value) {
        return value == null ? "<anonymous>" : value.replaceAll("[\\r\\n]+", " ");
    }

    private static String getUsername(Principal principal) {
        if (principal == null || Strings.isNullOrEmpty(principal.getName()) || "anonymousUser".equals(principal.getName())) {
            return null;
        }
        return principal.getName();
    }
}
