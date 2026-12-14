package org.nzbhydra.downloading.exceptions;

public class DownloaderUnreachableException extends DownloaderException {
    public DownloaderUnreachableException(String message) {
        super(message);
    }

    public DownloaderUnreachableException(String message, Throwable throwable) {
        super(message, throwable);
    }
}
