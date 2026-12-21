package org.nzbhydra.downloading.check;

import io.swagger.v3.oas.annotations.Hidden;
import org.nzbhydra.downloading.AddFilesRequest;
import org.nzbhydra.downloading.DownloadCheckResponse;
import org.nzbhydra.searching.DemoModeWeb;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.access.annotation.Secured;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.util.List;

/**
 * Hidden from every API documentation, including the internal one the UI's types are generated from.
 */
@Hidden
@RestController
public class DownloadCheckWeb {

    @Autowired
    private DownloadCheckService downloadCheckService;

    @Secured({"ROLE_USER"})
    @PutMapping(value = "/internalapi/downloadcheck", produces = MediaType.APPLICATION_JSON_VALUE)
    public DownloadCheckResponse check(@RequestBody AddFilesRequest request, Principal principal) {
        if (DemoModeWeb.isDemoModeActive(principal)) {
            return new DownloadCheckResponse(null, List.of());
        }
        return downloadCheckService.check(request, principal);
    }

    @Secured({"ROLE_USER"})
    @PutMapping(value = "/internalapi/downloadcheck/{checkId}/abort")
    public void abort(@PathVariable("checkId") String checkId, Principal principal) {
        downloadCheckService.abort(checkId, principal);
    }
}
