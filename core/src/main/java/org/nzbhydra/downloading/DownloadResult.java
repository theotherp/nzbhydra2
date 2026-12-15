

package org.nzbhydra.downloading;

import lombok.Data;
import org.apache.commons.lang3.StringUtils;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.springnative.ReflectionMarker;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Data
@ReflectionMarker
public class DownloadResult {

    private static final Logger logger = LoggerFactory.getLogger(DownloadResult.class);

    private byte[] content;
    private String url;
    private String title;
    private boolean successful;
    private String error;
    private FileDownloadEntity downloadEntity;
    private HttpStatusCode statusCode;
    /**
     * Headers of the indexer's response which are forwarded unchanged when the file is proxied (X-DNZB-*).
     */
    private Map<String, String> passthroughHeaders = Collections.emptyMap();

    private static final Pattern URL_PARAM_PATTERN = Pattern.compile("dn=([^&$]+)");

    protected DownloadResult(String title, byte[] content, String url, boolean successful, String error, FileDownloadEntity downloadEntity) {
        this.content = content;
        this.title = title;
        this.url = url;
        this.successful = successful;
        this.error = error;
        this.downloadEntity = downloadEntity;
        this.statusCode = HttpStatus.OK;
    }

    protected DownloadResult(String title, byte[] content, String url, boolean successful, String error, HttpStatusCode statusCode, FileDownloadEntity downloadEntity) {
        this(title, content, url, successful, error, downloadEntity);
        this.statusCode = statusCode;
    }

    public boolean isRedirect() {
        return url != null;
    }

    protected String getFileName() {
        String filename = title;
        if (downloadEntity.getSearchResult().getDownloadType() == DownloadType.NZB) {
            filename += ".nzb";
        } else {
            filename += ".torrent";
        }
        return filename;
    }

    public ResponseEntity<Object> getAsResponseEntity() {
        ResponseEntity<Object> response;
        if (!statusCode.isSameCodeAs(HttpStatus.OK)) {
            if (statusCode.isSameCodeAs(HttpStatus.TOO_MANY_REQUESTS) || statusCode.isSameCodeAs(HttpStatus.INTERNAL_SERVER_ERROR)) {
                //In case of an internal server error we just hope that it works later again...
                HttpHeaders headers = new HttpHeaders();
                //Retry after 4 hours by default. Ideally we would know this (see IndexerForSearchSelector), but that would require a DB access and so on. This hardcoded value should be good enough for most cases.
                final String headerValue = String.valueOf(60 * 60 * 4);
                headers.add(HttpHeaders.RETRY_AFTER, headerValue);
                response = new ResponseEntity<>(error, headers, HttpStatus.TOO_MANY_REQUESTS);

                logger.warn("Download not OK. Status: {}. Adding RetryAfter header with value {}", statusCode, headerValue);

            } else {
                response = new ResponseEntity<>(error, statusCode);
            }
        } else if (isRedirect()) {
            HttpHeaders headers = new HttpHeaders();
            //Jackett doesn't properly encode magnet URLs. Completely encoding it would destroy the magnet link
            String url = getCleanedUrl();
            headers.setLocation(URI.create(url));
            response = new ResponseEntity<>(headers, HttpStatus.FOUND);
        } else {
            HttpHeaders headers = new HttpHeaders();
            passthroughHeaders.forEach(headers::add);
            headers.add(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + getFileName().replace("\\", "\\\\").replace("\"", "\\\"") + "\"");
            if (downloadEntity.getSearchResult().getDownloadType() == DownloadType.TORRENT) {
                headers.add(HttpHeaders.CONTENT_TYPE, "application/x-bittorrent");
            } else if (downloadEntity.getSearchResult().getDownloadType() == DownloadType.NZB) {
                headers.add(HttpHeaders.CONTENT_TYPE, "application/x-nzb");
            }
            response = new ResponseEntity<>(getContent(), headers, HttpStatus.OK);
        }
        return response;
    }

    public String getCleanedUrl() {
        //Some indexers return links with surrounding whitespace which URI doesn't accept
        url = StringUtils.strip(url);
        if (url.startsWith("magnet%3A")) {
            url = URLDecoder.decode(url, StandardCharsets.UTF_8);
        }
        if (!url.contains("magnet:")) {
            return url;
        }
        Matcher matcher = URL_PARAM_PATTERN.matcher(url);
        if (!matcher.find()) {
            return url;
        }
        String dn = matcher.group(1);
        url = url.replace("dn=" + dn, "dn=" + URLEncoder.encode(dn, StandardCharsets.UTF_8)).replace(" ", "%20");
        return url;
    }

    public static DownloadResult createSuccessfulDownloadResult(String title, byte[] content, FileDownloadEntity entity) {
        return new DownloadResult(title, content, null, true, null, entity);
    }

    public static DownloadResult createSuccessfulRedirectResult(String title, String url, FileDownloadEntity entity) {
        return new DownloadResult(title, null, url, true, null, entity);
    }

    public static DownloadResult createErrorResult(String error, FileDownloadEntity entity) {
        return new DownloadResult(null, null, null, false, error, entity);
    }

    public static DownloadResult createErrorResult(String error) {
        return new DownloadResult(null, null, null, false, error, null);
    }

    public static DownloadResult createErrorResult(String error, HttpStatusCode httpStatus, FileDownloadEntity entity) {
        return new DownloadResult(null, null, null, false, error, httpStatus, entity);
    }


}
