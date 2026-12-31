package org.nzbhydra.webaccess;

import com.google.common.base.Stopwatch;
import okhttp3.Call;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Request.Builder;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.BufferedSink;
import okio.Okio;
import org.apache.logging.log4j.util.Strings;
import org.nzbhydra.Jackson;
import org.nzbhydra.logging.LoggingMarkers;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;

import java.io.File;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Map.Entry;
import java.util.concurrent.TimeUnit;

@Component
public class WebAccess {

    private static final Logger logger = LoggerFactory.getLogger(WebAccess.class);

    @Autowired
    private HydraOkHttp3ClientHttpRequestFactory requestFactory;
    @Value("${nzbhydra.connectionTimeout:10}")
    private int timeout;

    public String callUrl(String url) throws IOException {
        return callUrl(url, new HashMap<>());
    }

    public String callUrl(String url, Map<String, String> headers) throws IOException {
        return callUrl(url, headers, timeout);
    }

    public String callUrl(String url, Map<String, String> headers, int timeout) throws IOException {
        Builder builder = new Builder().url(url);

        return callUrl(url, headers, timeout, null, builder);
    }

    /**
     * Like {@link #callUrl(String, Map, int)}, but the whole call - connecting, writing the request and reading the
     * complete response body - must finish within {@code callTimeout}. The connect, read and write timeouts only bound
     * single steps, so a server sending its response slowly enough can outlive all of them. Only this call is
     * affected, the shared client keeps no call timeout.
     *
     * @throws java.io.InterruptedIOException (but not a {@link SocketTimeoutException}) if the call timeout fired or
     *                                        the calling thread was interrupted while the response body was read
     */
    public String callUrl(String url, Map<String, String> headers, int timeout, Duration callTimeout) throws IOException {
        Builder builder = new Builder().url(url);

        return callUrl(url, headers, timeout, callTimeout, builder);
    }

    public String postToUrl(String url, MediaType mediaContent, String content, Map<String, String> headers, int timeout) throws IOException {
        Builder builder = new Builder()
                .url(url)
                .post(RequestBody.create(content, mediaContent));

        return callUrl(url, headers, timeout, null, builder);
    }

    public String putToUrl(String url, MediaType mediaContent, String content, Map<String, String> headers, int timeout) throws IOException {
        Builder builder = new Builder()
                .url(url)
                .put(RequestBody.create(content, mediaContent));

        return callUrl(url, headers, timeout, null, builder);
    }

    public String deleteToUrl(String url, Map<String, String> headers, int timeout) throws IOException {
        Builder builder = new Builder()
                .url(url)
                .delete();

        return callUrl(url, headers, timeout, null, builder);
    }

    private String callUrl(String url, Map<String, String> headers, int timeout, Duration callTimeout, Builder builder) throws IOException {
        for (Entry<String, String> entry : headers.entrySet()) {
            builder.addHeader(entry.getKey(), entry.getValue());
        }

        Request request = builder.build();

        OkHttpClient client = requestFactory.getOkHttpClient(request.url().uri().getHost(), timeout);


        Call call = client.newCall(request);
        if (callTimeout != null) {
            call.timeout().timeout(callTimeout.toMillis(), TimeUnit.MILLISECONDS);
        }

        String bodyAsString;
        try (Response response = call.execute(); ResponseBody body = response.body()) {
            try {
                bodyAsString = body == null ? null : body.string();
            } catch (IOException e) {
                if (response.isSuccessful()) {
                    //A read timeout or a dropped connection in the middle of the body. The body is incomplete and must
                    //not be returned as if the server had sent none. A SocketTimeoutException is wrapped by the outer catch
                    throw e;
                }
                if (callTimeout != null && e instanceof InterruptedIOException && !(e instanceof SocketTimeoutException)) {
                    //The call timeout fired or the thread was interrupted: the body is incomplete and must not be
                    //returned as if the server had sent none
                    throw e;
                }
                //For an error response the status code is what matters, the body is optional
                bodyAsString = null;
            }
            if (!response.isSuccessful()) {
                if (response.code() == 429) {
                    //No reason to log body of 429 errors, they all look more or less the same
                    logger.debug("Error 429 (Too many requests or API call limit exceeded) from {}", url);

                    String message = response.message();
                    if (Strings.isBlank(message)) {
                        message = "Error 429 (Too many requests or API call limit exceeded)";
                    }
                    throw new WebAccessException(message, bodyAsString, response.code(), RetryAfter.parse(response.header("Retry-After"), Instant.now()));
                }
                //Debug only because the whole body is rarely needed
                logger.debug("URL call to {} returned {}: {}\n{}", url, response.code(), response.message(), bodyAsString);

                throw new WebAccessException(response.message(), bodyAsString, response.code());
            }
            return bodyAsString;
        } catch (ConnectException | SocketTimeoutException e) {
            throw new WebAccessException(e);
        }
    }

    public <T> T callUrl(String url, Map<String, String> headers, Class<T> clazz) throws IOException {
        String body = callUrl(url, headers);
        return Jackson.JSON_MAPPER.readValue(body, clazz);
    }

    public <T> T callUrl(String url, TypeReference<T> valueTypeRef) throws IOException {
        String body = callUrl(url);
        return Jackson.JSON_MAPPER.readValue(body, valueTypeRef);
    }

    public void downloadToFile(String url, File file) throws IOException {
        logger.debug("Downloading file from {} to {}", url, file.getAbsolutePath());
        Stopwatch stopwatch = Stopwatch.createStarted();
        Request request = new Request.Builder().url(url).build();
        try (Response response = requestFactory.getOkHttpClient(request.url().uri().getHost()).newCall(request).execute(); ResponseBody body = response.body()) {
            long contentLength = body.contentLength();
            if (!response.isSuccessful()) {
                String error = String.format("URL call to %s returned %d:%s", url, response.code(), response.message());
                logger.error(error);
                throw new IOException(error);
            }
            try (BufferedSink sink = Okio.buffer(Okio.sink(file))) {
                sink.writeAll(body.source());
                sink.flush();
            }
            logger.debug(LoggingMarkers.PERFORMANCE, "Took {}ms to download file with {} bytes", stopwatch.elapsed(TimeUnit.MILLISECONDS), contentLength);
        }
    }

}
