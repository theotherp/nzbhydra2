package org.nzbhydra.downloading.downloaders.torbox.mapping;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;
import org.nzbhydra.springnative.ReflectionMarker;
import tools.jackson.databind.JsonNode;

/**
 * Response of /torrents/checkcached. With format=list the data is a list of the cached torrents, each with its hash.
 * The data is kept as a node because the API is not documented to return a list when nothing is cached: it may be
 * null or an empty object as well.
 */
@Data
@ReflectionMarker
@JsonIgnoreProperties(ignoreUnknown = true)
public class CheckCachedResponse implements UsenetResponse {
    private boolean success;
    private String error;
    private String detail;
    private JsonNode data;
}
