

package org.nzbhydra.downloading;

import lombok.Getter;

import java.time.Duration;

@Getter
public class DownloadException extends Exception {

    private final String url;
    private final int status;
    private final String message;
    /**
     * How long to wait before trying again. Null if unknown.
     */
    private final Duration retryAfter;
    /**
     * False if the download was not even attempted because the indexer is known to be rate limited.
     */
    private final boolean indexerContacted;

    public DownloadException(String url, int status, String message) {
        this(url, status, message, null, true);
    }

    public DownloadException(String url, int status, String message, Duration retryAfter, boolean indexerContacted) {
        this.url = url;
        this.status = status;
        this.message = message;
        this.retryAfter = retryAfter;
        this.indexerContacted = indexerContacted;
    }

}
