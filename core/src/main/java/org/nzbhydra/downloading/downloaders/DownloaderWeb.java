

package org.nzbhydra.downloading.downloaders;

import jakarta.servlet.http.HttpServletRequest;
import org.nzbhydra.ExceptionInfo;
import org.nzbhydra.GenericResponse;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.downloading.DownloaderConfig;
import org.nzbhydra.downloading.AddFilesRequest;
import org.nzbhydra.downloading.DuplicateMovieDownloadCheckResponse;
import org.nzbhydra.downloading.DuplicateMovieDownloadService;
import org.nzbhydra.downloading.downloaders.torbox.Torbox;
import org.nzbhydra.downloading.exceptions.DownloaderException;
import org.nzbhydra.searching.DemoDataProvider;
import org.nzbhydra.searching.DemoModeWeb;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.annotation.Secured;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.util.List;
import java.util.Set;

@RestController
public class DownloaderWeb {
    private static final Logger logger = LoggerFactory.getLogger(DownloaderWeb.class);

    @Autowired
    private ConfigProvider configProvider;

    @Autowired
    private DownloaderProvider downloaderProvider;

    @Autowired
    private DownloaderStatusRetrieval downloaderStatusRetrieval;

    @Autowired
    private DemoDataProvider demoDataProvider;

    @Autowired
    private DuplicateMovieDownloadService duplicateMovieDownloadService;

    @Secured({"ROLE_ADMIN"})
    @PostMapping(value = "/internalapi/downloader/checkConnection", produces = MediaType.APPLICATION_JSON_VALUE, consumes = MediaType.APPLICATION_JSON_VALUE)
    public GenericResponse checkConnection(@RequestBody DownloaderConfig downloaderConfig) {
        return downloaderProvider.checkConnection(downloaderConfig);
    }

    @Secured({"ROLE_STATS"})
    @GetMapping(value = "/internalapi/downloader/getStatus", produces = MediaType.APPLICATION_JSON_VALUE)
    public DownloaderStatus getStatus() {
        return downloaderStatusRetrieval.getStatus();
    }

    @Secured({"ROLE_USER"})
    @PutMapping(value = "/internalapi/downloader/addNzbs", produces = MediaType.APPLICATION_JSON_VALUE)
    public AddNzbsResponse addNzb(@RequestBody AddFilesRequest addNzbsRequest, Principal principal) {
        duplicateMovieDownloadService.logReasonIfEntered(addNzbsRequest, principal);
        if (DemoModeWeb.isDemoModeActive(principal)) {
            logger.info("Demo mode active, returning mock download response");
            return demoDataProvider.generateDownloadResponse(addNzbsRequest);
        }
        Downloader downloader = downloaderProvider.getDownloaderByName(addNzbsRequest.getDownloaderName());
        return downloader.addBySearchResultIds(addNzbsRequest.getSearchResults(), addNzbsRequest.getCategory());
    }

    @Secured({"ROLE_USER"})
    @PutMapping(value = "/internalapi/downloader/checkDuplicateMovieDownload", produces = MediaType.APPLICATION_JSON_VALUE)
    public DuplicateMovieDownloadCheckResponse checkDuplicateMovieDownload(@RequestBody AddFilesRequest addNzbsRequest, Principal principal) {
        if (DemoModeWeb.isDemoModeActive(principal)) {
            return new DuplicateMovieDownloadCheckResponse(false);
        }
        return duplicateMovieDownloadService.checkIfReasonIsRequired(addNzbsRequest, principal);
    }

    @Secured({"ROLE_USER"})
    @RequestMapping(value = "/internalapi/downloader/{downloaderName}/categories", produces = MediaType.APPLICATION_JSON_VALUE)
    public List<String> getCategories(@PathVariable("downloaderName") String downloaderName, Principal principal) throws DownloaderException {
        if (DemoModeWeb.isDemoModeActive(principal)) {
            logger.info("Demo mode active, returning mock downloader categories");
            return demoDataProvider.generateDownloaderCategories();
        }
        Downloader downloader = downloaderProvider.getDownloaderByName(downloaderName);
        return downloader.getCategories();
    }

    /**
     * Returns those of the given torrent infohashes that the downloader has cached. Only Torbox caches downloads, so
     * any other downloader returns none (#1136).
     */
    @Secured({"ROLE_USER"})
    @PostMapping(value = "/internalapi/downloader/{downloaderName}/checkCached", produces = MediaType.APPLICATION_JSON_VALUE, consumes = MediaType.APPLICATION_JSON_VALUE)
    public Set<String> checkCached(@PathVariable("downloaderName") String downloaderName, @RequestBody List<String> infohashes, Principal principal) throws DownloaderException {
        if (DemoModeWeb.isDemoModeActive(principal)) {
            return Set.of();
        }
        Downloader downloader = downloaderProvider.getDownloaderByName(downloaderName);
        if (downloader instanceof Torbox torbox) {
            return torbox.checkCached(infohashes);
        }
        return Set.of();
    }

    @ExceptionHandler(DownloaderException.class)
    public ResponseEntity<ExceptionInfo> handleDownloaderException(DownloaderException ex, HttpServletRequest request) {
        //Already logged by the downloader, no stack trace needed
        HttpStatus status = HttpStatus.BAD_GATEWAY;
        return ResponseEntity.status(status)
                .contentType(MediaType.APPLICATION_JSON)
                .body(new ExceptionInfo(status.value(), status.getReasonPhrase(), ex.getClass().getName(), ex.getMessage(), request.getRequestURI()));
    }


}
