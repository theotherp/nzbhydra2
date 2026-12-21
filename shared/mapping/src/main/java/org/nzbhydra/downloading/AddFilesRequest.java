package org.nzbhydra.downloading;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.nzbhydra.springnative.ReflectionMarker;

import java.util.ArrayList;
import java.util.List;

@Data
@ReflectionMarker
@NoArgsConstructor
@AllArgsConstructor
public class AddFilesRequest {

    private String downloaderName;
    private List<SearchResult> searchResults = new ArrayList<>();
    private String category;
    @Schema(hidden = true)
    private String reason;
    @Schema(hidden = true)
    private String checkId;

    @Data
@ReflectionMarker
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SearchResult {

        private String searchResultId;
        private String originalCategory;
        private String mappedCategory;

    }

}
