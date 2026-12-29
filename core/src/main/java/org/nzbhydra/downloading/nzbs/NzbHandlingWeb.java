

package org.nzbhydra.downloading.nzbs;

import org.nzbhydra.auth.PublicEndpoint;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.downloading.DownloadIdentifier;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.downloading.FileZipResponse;
import org.nzbhydra.downloading.InvalidSearchResultIdException;
import org.nzbhydra.downloading.LinkAddTracker;
import org.nzbhydra.downloading.SaveOrSendResultsResponse;
import org.nzbhydra.indexers.NfoResult;
import org.nzbhydra.indexers.exceptions.IndexerAccessException;
import org.nzbhydra.mapping.newznab.xml.NewznabXmlError;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.annotation.Secured;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.File;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.Set;

@RestController
public class NzbHandlingWeb {

    private static final Logger logger = LoggerFactory.getLogger(NzbHandlingWeb.class);

    @Value("${nzbhydra.dev.noApiKey:false}")
    private boolean noApiKeyNeeded = false;

    @Autowired
    private FileHandler fileHandler;
    @Autowired
    private ConfigProvider configProvider;


    /**
     * Provides an internal access to NZBs via GUID
     *
     * @return A {@link ResponseEntity} with the NZB content, a redirect to the actual indexer link or an error
     */
    @RequestMapping(value = "/internalapi/nzb/{guid}")
    @Secured({"ROLE_USER"})
    public ResponseEntity<Object> downloadNzbInternal(@PathVariable("guid") String guid) throws InvalidSearchResultIdException {
        logger.debug("downloadNzbInternal: {}", guid);
        return fileHandler.getFileByGuid(guid, SearchSource.INTERNAL).getAsResponseEntity();
    }


    @PutMapping(value = "/internalapi/saveNzbsToBlackhole", produces = MediaType.APPLICATION_JSON_VALUE)
    @Secured({"ROLE_USER"})
    public SaveOrSendResultsResponse saveNzbToBlackhole(@RequestBody Set<String> searchResultId) {
        logger.debug("saveNzbToBlackhole searchResultId: {}", searchResultId);
        return fileHandler.saveNzbToBlackhole(searchResultId);
    }

    /**
     * Provides an internal access to a ZIP file with NZBs via GUID
     *
     * @return The ZIP content or a generic response with an error
     */
    @PostMapping(value = "/internalapi/nzbzip", produces = MediaType.APPLICATION_JSON_VALUE)
    @Secured({"ROLE_USER"})
    public FileZipResponse getNzbZipData(@RequestBody List<String> guids) {
        logger.debug("getNzbZipData: {}", guids);
        try {
            return fileHandler.getFilesAsZip(guids);
        } catch (Exception e) {
            logger.error("Error while creating ZIP with NZBs", e);
            return new FileZipResponse(false, null, "Error while creating ZIP with NZBs: " + e.getMessage(), Collections.emptyList(), Collections.emptyList());
        }
    }

    @PostMapping(value = "/internalapi/nzbzipDownload", produces = MediaType.APPLICATION_JSON_VALUE)
    @Secured({"ROLE_USER"})
    public FileSystemResource downloadNzbZip(@RequestBody String zipFilepath) {
        logger.debug("downloadNzbZip: {}", zipFilepath);
        final Optional<File> matchingFile = fileHandler.getTemporaryZipFiles().stream().filter(x -> x.getAbsolutePath().equals(zipFilepath)).findFirst();
        if (matchingFile.isPresent()) {
            return new FileSystemResource(matchingFile.get());
        }
        throw new RuntimeException("Not allowed to access file " + zipFilepath + " as it was not created by NZBHydra");
    }


    @RequestMapping(value = "/internalapi/nfo/{guid}", produces = MediaType.APPLICATION_JSON_VALUE)
    @Secured({"ROLE_USER"})
    public NfoResult getNfo(@PathVariable("guid") String guid) throws IndexerAccessException, InvalidSearchResultIdException {
        return fileHandler.getNfo(DownloadIdentifier.parse(guid, true).searchResultId(), SearchSource.INTERNAL);
    }

    /**
     * Provides an external access to NZBs via GUID for users.
     *
     * @return A {@link ResponseEntity} with the NZB content, a redirect to the actual indexer link or an error
     */
    @RequestMapping(value = "/getnzb/user/{guid}", produces = "application/x-nzb")
    @Secured({"ROLE_USER"})
    public ResponseEntity<Object> downloadNzbForUsers(@PathVariable("guid") String guid) throws InvalidSearchResultIdException {
        logger.debug("downloadNzbForUsers guid: {}", guid);
        return fileHandler.getFileByGuid(guid, SearchSource.INTERNAL).getAsResponseEntity();
    }

    /**
     * Provides an external access to NZBs via GUID and API key
     *
     * @return A {@link ResponseEntity} with the NZB content, a redirect to the actual indexer link or an error
     */
    @PublicEndpoint(reason = "NZB download links handed to external tools; checks the API key itself")
    @RequestMapping(value = "/getnzb/api/{guid}", produces = "application/x-nzb")
    public ResponseEntity<?> downloadNzbWithApikey(@PathVariable("guid") String guid, @RequestParam(required = false) String apikey, @RequestParam(name = LinkAddTracker.TOKEN_PARAMETER, required = false) String linkAddToken) {
        logger.debug("downloadNzbWithApikey guid: {}", guid);

        BaseConfig baseConfig = configProvider.getBaseConfig();
        if ((apikey == null || !apikey.equals(baseConfig.getMain().getApiKey())) && !noApiKeyNeeded) {
            logger.error("Received NZB API download call with wrong API key");
            return ResponseEntity.ok().contentType(MediaType.APPLICATION_XML).body(new NewznabXmlError("100", "Wrong api key"));
        }

        try {
            return fileHandler.getFileByGuid(guid, SearchSource.API, linkAddToken).getAsResponseEntity();
        } catch (InvalidSearchResultIdException e) {
            //Should be RssError but causes an exception in ServletInvocableHandlerMethod.invokeAndHandle()
            return ResponseEntity.ok().contentType(MediaType.APPLICATION_XML).body("<error code=\"300\" description=\"Invalid or outdated search result ID\"/>");
        }
    }


}
