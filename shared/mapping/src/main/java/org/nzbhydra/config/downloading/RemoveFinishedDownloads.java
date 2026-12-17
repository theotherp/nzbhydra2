package org.nzbhydra.config.downloading;

/**
 * Whether NZBHydra removes a download it sent to a downloader from the downloader's history once the download has
 * finished.
 */
public enum RemoveFinishedDownloads {
    /**
     * Leave the downloader's history alone.
     */
    NEVER,
    /**
     * Remove every finished download, whether it succeeded or not.
     */
    ALWAYS,
    /**
     * Only remove downloads that finished successfully.
     */
    SUCCESSFUL
}
