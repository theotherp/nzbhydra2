package org.nzbhydra.downloading;

import net.jodah.expiringmap.ExpirationPolicy;
import net.jodah.expiringmap.ExpiringMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * Connects a link sent to a downloader with the history entries created when the downloader fetches that link.
 * <p>
 * When Hydra sends a downloader a link to itself, the history entry is not created by the code that adds the link
 * but by the separate request the downloader makes to fetch the NZB. sabnzbd and NZBGet return from the add call
 * right away and fetch the link afterwards, so the fetch may come before or after the add's result is known. Each
 * add gets a random token which is part of the link. Whichever of the two arrives second applies the add's
 * outcome to the history entries: the downloader's ID, so later status updates match the entry by ID instead of by
 * title, or the failure status.
 */
@Component
public class LinkAddTracker {

    public static final String TOKEN_PARAMETER = "hydraAddToken";

    private static final Logger logger = LoggerFactory.getLogger(LinkAddTracker.class);

    /**
     * Long enough for a downloader whose queue is paused to fetch the link later.
     */
    private final Map<String, PendingAdd> pendingAdds = ExpiringMap.builder()
        .expirationPolicy(ExpirationPolicy.CREATED)
        .expiration(24, TimeUnit.HOURS)
        .build();

    @Autowired
    private FileDownloadRepository downloadRepository;

    public String register() {
        String token = UUID.randomUUID().toString();
        pendingAdds.put(token, new PendingAdd());
        return token;
    }

    public void discard(String token) {
        if (token != null) {
            pendingAdds.remove(token);
        }
    }

    /**
     * Called for every fetch of a link carrying a token. Unknown or expired tokens are ignored, so a token can never
     * change entries it was not created for.
     */
    public void fetched(String token, FileDownloadEntity download) {
        PendingAdd pendingAdd = token == null ? null : pendingAdds.get(token);
        if (pendingAdd == null) {
            return;
        }
        if (!isStored(download)) {
            //Keeping history is disabled
            return;
        }
        synchronized (pendingAdd) {
            pendingAdd.downloadIds.add(download.getId());
            try {
                apply(pendingAdd, download);
            } catch (RuntimeException e) {
                //Only bookkeeping: must never keep the downloader from getting the NZB
                logger.error("Unable to update history entry of \"{}\" for link sent to downloader", download.getSearchResult().getTitle(), e);
            }
        }
    }

    public void succeeded(String token, String externalId) {
        complete(token, pendingAdd -> pendingAdd.externalId = externalId);
    }

    public void failed(String token, FileDownloadStatus status) {
        complete(token, pendingAdd -> pendingAdd.failureStatus = status);
    }

    private void complete(String token, Consumer<PendingAdd> outcome) {
        PendingAdd pendingAdd = token == null ? null : pendingAdds.get(token);
        if (pendingAdd == null) {
            return;
        }
        synchronized (pendingAdd) {
            outcome.accept(pendingAdd);
            for (Integer downloadId : pendingAdd.downloadIds) {
                try {
                    Optional<FileDownloadEntity> download = downloadRepository.findById(downloadId);
                    download.ifPresent(x -> apply(pendingAdd, x));
                } catch (RuntimeException e) {
                    //Only bookkeeping: must never change the outcome of adding the link
                    logger.error("Unable to update history entry with ID {} for link sent to downloader", downloadId, e);
                }
            }
        }
    }

    private void apply(PendingAdd pendingAdd, FileDownloadEntity download) {
        boolean changed = false;
        if (pendingAdd.externalId != null && download.getExternalId() == null) {
            download.setExternalId(pendingAdd.externalId);
            changed = true;
        }
        if (pendingAdd.failureStatus != null && pendingAdd.failureStatus.canUpdate(download.getStatus())) {
            logger.info("Updating download status of \"{}\" from {} to {} because the downloader did not add it", download.getSearchResult().getTitle(), download.getStatus(), pendingAdd.failureStatus);
            download.setStatus(pendingAdd.failureStatus);
            changed = true;
        }
        if (changed) {
            downloadRepository.save(download);
        }
    }

    static boolean isStored(FileDownloadEntity download) {
        return download != null && download.getId() != 0;
    }

    private static class PendingAdd {
        private final Set<Integer> downloadIds = new LinkedHashSet<>();
        private String externalId;
        private FileDownloadStatus failureStatus;
    }
}
