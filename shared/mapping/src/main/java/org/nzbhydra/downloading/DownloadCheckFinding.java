package org.nzbhydra.downloading;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.nzbhydra.springnative.ReflectionMarker;

@Data
@ReflectionMarker
@NoArgsConstructor
@AllArgsConstructor
public class DownloadCheckFinding {

    public enum Source {
        SONARR,
        RADARR,
        HISTORY
    }

    private Source source;
    /**
     * Title of the selected result the finding is about, null if it concerns the selection as a whole.
     */
    private String resultTitle;
    private String message;
}
