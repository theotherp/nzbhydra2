package org.nzbhydra.downloading.downloaders.torbox.mapping;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;
import org.nzbhydra.springnative.ReflectionMarker;

/**
 * Response of /usenet/editusenetdownload and /torrents/edittorrent. Its data is not needed.
 */
@Data
@ReflectionMarker
@JsonIgnoreProperties(ignoreUnknown = true)
public class EditDownloadResponse implements UsenetResponse {
    private boolean success;
    private String error;
    private String detail;
}
