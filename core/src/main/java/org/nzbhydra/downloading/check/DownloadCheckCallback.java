package org.nzbhydra.downloading.check;

import org.nzbhydra.downloading.DownloadCheckFinding;
import org.nzbhydra.springnative.ReflectionMarker;

import java.time.Instant;
import java.util.List;

/**
 * Sent to the callback URL when a download check that needed confirmation ends.
 *
 * @param sendSuccessful only for {@link Outcome#DOWNLOADED}: whether the downloader accepted the results
 */
@ReflectionMarker
public record DownloadCheckCallback(Outcome outcome,
                                    Instant time,
                                    String username,
                                    String downloader,
                                    String reason,
                                    Boolean sendSuccessful,
                                    List<Result> results,
                                    List<DownloadCheckFinding> findings) {

    public enum Outcome {
        ABORTED,
        DOWNLOADED,
        /**
         * Nobody aborted or sent within {@link DownloadCheckService#PENDING_CHECK_LIFETIME}, e.g. the browser was closed.
         */
        EXPIRED
    }

    @ReflectionMarker
    public record Result(String title, String indexer, String category) {
    }
}
