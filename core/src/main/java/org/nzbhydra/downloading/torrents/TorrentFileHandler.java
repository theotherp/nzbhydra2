

package org.nzbhydra.downloading.torrents;

import com.google.common.io.Files;
import org.apache.commons.io.FilenameUtils;
import org.apache.commons.lang3.StringUtils;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.downloading.FileDownloadAccessType;
import org.nzbhydra.downloading.DownloadIdentifier;
import org.nzbhydra.downloading.DownloadResult;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.downloading.InvalidSearchResultIdException;
import org.nzbhydra.downloading.MagnetLinkRedirectException;
import org.nzbhydra.downloading.RateLimitWaitBudget;
import org.nzbhydra.downloading.SaveOrSendResultsResponse;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import uriSchemeHandler.CouldNotOpenUriSchemeHandler;
import uriSchemeHandler.URISchemeHandler;

import java.io.File;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

@Component
public class TorrentFileHandler {

    private static final Logger logger = LoggerFactory.getLogger(TorrentFileHandler.class);

    @Autowired
    private FileHandler fileHandler;
    @Autowired
    protected ConfigProvider configProvider;
    @Autowired
    private SearchResultRepository searchResultRepository;

    public DownloadResult getTorrentByGuid(long guid, FileDownloadAccessType accessType, SearchSource accessSource) throws InvalidSearchResultIdException {
        //Get result. if link contains magnet: return redirect to magnet URI. otherwise return file
        Optional<SearchResultEntity> optionalResult = searchResultRepository.findByHash(guid);
        if (optionalResult.isEmpty()) {
            logger.error("Download request with invalid/outdated GUID {}", guid);
            throw new InvalidSearchResultIdException(guid, accessSource == SearchSource.INTERNAL);
        }
        SearchResultEntity result = optionalResult.get();
        logger.info("Download request for \"{}\" from indexer {}", result.getTitle(), result.getIndexer().getName());
        if (result.getLink().startsWith("magnet") || accessType == FileDownloadAccessType.REDIRECT) {
            return fileHandler.handleRedirect(accessSource, result, null);
        } else {
            try {
                return fileHandler.handleContentDownload(accessSource, result);
            } catch (MagnetLinkRedirectException e) {
                return fileHandler.handleRedirect(accessSource, result, e.getMagnetLink());
            }
        }
    }

    public DownloadResult getTorrentByGuid(String identifier, FileDownloadAccessType accessType, SearchSource accessSource) throws InvalidSearchResultIdException {
        return getTorrentByResult(getResultByIdentifier(identifier, accessSource), accessType, accessSource);
    }

    private SearchResultEntity getResultByIdentifier(String identifier, SearchSource accessSource) throws InvalidSearchResultIdException {
        DownloadIdentifier downloadIdentifier = DownloadIdentifier.parse(identifier, accessSource == SearchSource.INTERNAL);
        Optional<SearchResultEntity> optionalResult = searchResultRepository.findByHash(downloadIdentifier.searchResultId());
        if (optionalResult.isEmpty()) {
            throw new InvalidSearchResultIdException(identifier, accessSource == SearchSource.INTERNAL);
        }
        SearchResultEntity result = optionalResult.get();
        result.setDownloadSearchId(downloadIdentifier.searchId());
        return result;
    }

    private DownloadResult getTorrentByResult(SearchResultEntity result, FileDownloadAccessType accessType, SearchSource accessSource) {
        if (result.getLink().startsWith("magnet") || accessType == FileDownloadAccessType.REDIRECT) {
            return fileHandler.handleRedirect(accessSource, result, null);
        }
        try {
            return fileHandler.handleContentDownload(accessSource, result);
        } catch (MagnetLinkRedirectException e) {
            return fileHandler.handleRedirect(accessSource, result, e.getMagnetLink());
        }
    }

    public SaveOrSendResultsResponse saveOrSendTorrents(Set<String> guids) {
        List<Long> successfulIds = new ArrayList<>();
        List<Long> failedIds = new ArrayList<>();
        List<String> invalidIds = new ArrayList<>();
        final RateLimitWaitBudget waitBudget = new RateLimitWaitBudget();
        for (String guid : guids) {
            DownloadResult result;
            boolean successful = false;
            DownloadIdentifier downloadIdentifier;
            try {
                downloadIdentifier = DownloadIdentifier.parse(guid, true);
            } catch (InvalidSearchResultIdException e) {
                logger.error("Unable to parse download identifier {}", guid);
                invalidIds.add(guid);
                continue;
            }
            long searchResultId = downloadIdentifier.searchResultId();
            try {
                final SearchResultEntity searchResult = getResultByIdentifier(guid, SearchSource.INTERNAL);
                if (searchResult.getLink().startsWith("magnet")) {
                    //The indexer is not called for these
                    result = getTorrentByResult(searchResult, FileDownloadAccessType.PROXY, SearchSource.INTERNAL);
                } else {
                    result = fileHandler.downloadForBulk(searchResult, waitBudget, () -> getTorrentByResult(searchResult, FileDownloadAccessType.PROXY, SearchSource.INTERNAL));
                }
            } catch (InvalidSearchResultIdException e) {
                logger.error("Unable to find result with ID {}", guid);
                failedIds.add(searchResultId);
                continue;
            }
            try {
                if (result.isSuccessful()) {
                    if (result.getContent() != null) {
                        successful = saveToBlackHole(result, null);
                    } else {
                        successful = handleMagnetLink(result);
                    }
                }
            } catch (Exception e) {
                logger.error("Error while handling " + result, e);
            }
            if (successful) {
                successfulIds.add(searchResultId);
            } else {
                failedIds.add(searchResultId);
            }
        }
        int failedCount = failedIds.size() + invalidIds.size();
        String message = failedCount == 0 ? "All torrents successfully handled" : failedCount + " torrents could not be handled";
        return new SaveOrSendResultsResponse(!successfulIds.isEmpty(), message, successfulIds, failedIds, invalidIds);
    }

    private boolean handleMagnetLink(DownloadResult result) {
        URI magnetLinkUri;
        try {
            magnetLinkUri = new URI(result.getCleanedUrl());
        } catch (URISyntaxException e) {
            logger.error("Unable to encode magnet URI {}", result.getUrl());
            return false;
        }
        if (configProvider.getBaseConfig().getDownloading().getSaveTorrentsTo().isPresent()) {
            return saveToBlackHole(result, magnetLinkUri);
        } else {
            logger.error("Torrent black hole folder not set");
            URISchemeHandler uriSchemeHandler = new URISchemeHandler();
            try {
                uriSchemeHandler.open(magnetLinkUri);
                return true;
            } catch (CouldNotOpenUriSchemeHandler e) {
                logger.error("Unable to add magnet link for {}: {}", result.getTitle(), e.getMessage());
                return false;
            } catch (RuntimeException e) {
                logger.error("No handler registered for magnet links. Unable to add link for {}", result.getTitle());
                return false;
            }
        }
    }

    private boolean saveToBlackHole(DownloadResult result, URI magnetLinkUri) {
        if (configProvider.getBaseConfig().getDownloading().getSaveTorrentsTo().isEmpty()) {
            logger.error("Torrent black hole folder not set");
            return false;
        }
        byte[] content;
        if (magnetLinkUri != null) {
            String uriContent = magnetLinkUri.toString();
            content = uriContent.getBytes(StandardCharsets.UTF_8);
        } else {
            content = result.getContent();
        }

        File torrentFileName = getTargetFile(result, magnetLinkUri);
        if (torrentFileName == null) {
            return false;
        }
        try {
            Files.write(content, torrentFileName);
            logger.info("Saved torrent file to {}", torrentFileName.getAbsolutePath());
            return true;
        } catch (Exception e) {
            logger.error("Error saving torrent file", e);
            return false;
        }

    }

    protected File getTargetFile(DownloadResult result, URI magnetLinkUri) {
        String sanitizedTitle = result.getTitle().replaceAll("[\\\\/:*?\"<>|]", "_");
        if (!Objects.equals(sanitizedTitle, result.getTitle())) {
            logger.info("Sanitized torrent title from '{}' to '{}'", result.getTitle(), sanitizedTitle);
        }
        File torrentFileName;
        if (magnetLinkUri != null) {
            torrentFileName = new File(configProvider.getBaseConfig().getDownloading().getSaveTorrentsTo().get(), sanitizedTitle + ".magnet");
        } else {
            torrentFileName = new File(configProvider.getBaseConfig().getDownloading().getSaveTorrentsTo().get(), sanitizedTitle + ".torrent");
        }
        final String torrentFileNameAbsolutePath = torrentFileName.getAbsolutePath();
        if (torrentFileName.exists()) {
            logger.info("File {} already exists and will be skipped", torrentFileNameAbsolutePath);
            return null;
        }
        if (torrentFileNameAbsolutePath.length() > 220) {
            int maxFilenameLength = 220 - torrentFileName.getParentFile().getAbsolutePath().length() - FilenameUtils.getExtension(torrentFileNameAbsolutePath).length() - "/".length() - ".".length();
            torrentFileName = new File(torrentFileName.getParent(), StringUtils.truncate(FilenameUtils.removeExtension(torrentFileName.getName()), maxFilenameLength) + "." + FilenameUtils.getExtension(torrentFileNameAbsolutePath));
            logger.info("Shortened file name to '{}'", torrentFileName);
        }
        return torrentFileName;
    }

}
