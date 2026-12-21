package org.nzbhydra.downloading.check;

import com.google.common.base.Strings;
import okhttp3.MediaType;
import org.nzbhydra.Jackson;
import org.nzbhydra.webaccess.WebAccess;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/**
 * Posts a {@link DownloadCheckCallback} as JSON to the URL set in the environment, if any. The call is made in the
 * background so the user never waits for it, and a failure is only logged.
 */
@Component
public class DownloadCheckCallbackSender {

    static final String CALLBACK_URL_PROPERTY = "nzbhydra.downloadCheck.callbackUrl";

    private static final Logger logger = LoggerFactory.getLogger(DownloadCheckCallbackSender.class);
    private static final int TIMEOUT_SECONDS = 10;

    @Autowired
    private Environment environment;
    @Autowired
    private WebAccess webAccess;

    Executor executor = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "download-check-callback");
        thread.setDaemon(true);
        return thread;
    });

    public void send(DownloadCheckCallback callback) {
        String url = environment.getProperty(CALLBACK_URL_PROPERTY);
        if (Strings.isNullOrEmpty(url)) {
            return;
        }
        executor.execute(() -> {
            try {
                String content = Jackson.JSON_MAPPER.writeValueAsString(callback);
                webAccess.postToUrl(url, MediaType.get("application/json"), content, Map.of(), TIMEOUT_SECONDS);
                logger.debug("Sent download check callback with outcome {}", callback.outcome());
            } catch (Exception e) {
                logger.warn("Unable to send download check callback with outcome {}: {}", callback.outcome(), e.getMessage());
            }
        });
    }
}
