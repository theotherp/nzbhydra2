package org.nzbhydra.indexers.capscheck;

import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;
import org.nzbhydra.GenericResponse;
import org.nzbhydra.springnative.ReflectionMarker;

@Data
@ReflectionMarker
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
public class IndexerConnectionCheckResponse extends GenericResponse {

    /**
     * The host with which the connection succeeded if it differs from the submitted one, otherwise null.
     */
    private String correctedHost;

    public IndexerConnectionCheckResponse(GenericResponse response, String correctedHost) {
        super(response.isSuccessful(), response.getMessage());
        this.correctedHost = correctedHost;
    }

}
