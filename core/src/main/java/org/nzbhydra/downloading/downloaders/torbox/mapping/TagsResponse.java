package org.nzbhydra.downloading.downloaders.torbox.mapping;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;
import org.nzbhydra.springnative.ReflectionMarker;

import java.util.Map;

/**
 * Response of /tags/mytags. The data maps each tag's name to its details.
 */
@Data
@ReflectionMarker
@JsonIgnoreProperties(ignoreUnknown = true)
public class TagsResponse implements UsenetResponse {
    private boolean success;
    private String error;
    private String detail;
    private Map<String, TorboxTag> data;
}
