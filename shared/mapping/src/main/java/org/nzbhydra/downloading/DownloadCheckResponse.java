package org.nzbhydra.downloading;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.nzbhydra.springnative.ReflectionMarker;

import java.util.ArrayList;
import java.util.List;

/**
 * Answer to a check run before results are sent to a downloader. With no findings the results are sent right away and
 * {@link #checkId} is null. Otherwise the user is asked to confirm, and {@link #checkId} identifies the check when the
 * user aborts or sends the results anyway.
 */
@Data
@ReflectionMarker
@NoArgsConstructor
@AllArgsConstructor
public class DownloadCheckResponse {

    private String checkId;
    private List<DownloadCheckFinding> findings = new ArrayList<>();
}
