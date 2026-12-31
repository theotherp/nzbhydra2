

package org.nzbhydra.downloading;

import org.junit.jupiter.api.Test;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;

import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

public class DownloadResultTest {

    @Test
    void shouldBuildFilenameCorrectly() {
        SearchResultEntity searchResultEntity = new SearchResultEntity();
        searchResultEntity.setDownloadType(DownloadType.NZB);
        FileDownloadEntity nzbDownloadEntity = new FileDownloadEntity();
        nzbDownloadEntity.setSearchResult(searchResultEntity);

        DownloadResult testee = DownloadResult.createSuccessfulDownloadResult("title", "content".getBytes(), nzbDownloadEntity);
        assertThat(testee.getAsResponseEntity().getHeaders().get(HttpHeaders.CONTENT_DISPOSITION)).containsExactly("attachment; filename=\"title.nzb\"");

        searchResultEntity.setDownloadType(DownloadType.TORRENT);
        testee = DownloadResult.createSuccessfulDownloadResult("title", "content".getBytes(), nzbDownloadEntity);
        assertThat(testee.getAsResponseEntity().getHeaders().get(HttpHeaders.CONTENT_DISPOSITION)).containsExactly("attachment; filename=\"title.torrent\"");
    }

    @Test
    void shouldAddPassthroughHeadersToProxiedResponse() {
        SearchResultEntity searchResultEntity = new SearchResultEntity();
        searchResultEntity.setDownloadType(DownloadType.NZB);
        FileDownloadEntity nzbDownloadEntity = new FileDownloadEntity();
        nzbDownloadEntity.setSearchResult(searchResultEntity);

        DownloadResult testee = DownloadResult.createSuccessfulDownloadResult("title", "content".getBytes(), nzbDownloadEntity);
        testee.setPassthroughHeaders(Map.of("X-DNZB-Failure", "http://127.0.0.1/failure", "X-DNZB-Name", "Some.Name"));

        HttpHeaders headers = testee.getAsResponseEntity().getHeaders();
        assertThat(headers.get("X-DNZB-Failure")).containsExactly("http://127.0.0.1/failure");
        assertThat(headers.get("X-DNZB-Name")).containsExactly("Some.Name");
        assertThat(headers.get(HttpHeaders.CONTENT_TYPE)).containsExactly("application/x-nzb");
    }

    @Test
    void shouldRedirectToLinkWithSurroundingWhitespace() {
        FileDownloadEntity nzbDownloadEntity = new FileDownloadEntity();
        DownloadResult testee = DownloadResult.createSuccessfulRedirectResult("title", " https://indexer.com/getnzb/abc.nzb&i=1&r=key \n", nzbDownloadEntity);

        assertThat(testee.getAsResponseEntity().getHeaders().getLocation()).hasToString("https://indexer.com/getnzb/abc.nzb&i=1&r=key");
    }

    @Test
    void shouldCleanMagnetLink() {
        FileDownloadEntity nzbDownloadEntity = new FileDownloadEntity();
        DownloadResult testee = DownloadResult.createSuccessfulRedirectResult("title", "magnet:?xt=urn:btih:738c4612aefe678bf76aa8e2e4fbacf8bd541&dn=Some Guy S06E35.Title.WEB.h264-GROUP", nzbDownloadEntity);
        String cleanedUrl = testee.getCleanedUrl();
        assertThat(cleanedUrl).contains("Some+Guy+S06E35.Title.WEB.h264-GROUP");
    }

    @Test
    void shouldTellClientHowLongToWaitWhenRateLimited() {
        DownloadResult testee = DownloadResult.createErrorResult("error", HttpStatus.TOO_MANY_REQUESTS, null);
        assertThat(testee.getAsResponseEntity().getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(testee.getAsResponseEntity().getHeaders().get(HttpHeaders.RETRY_AFTER)).isNull();

        testee.setRetryAfter(Duration.ofMillis(1500));
        assertThat(testee.getAsResponseEntity().getHeaders().get(HttpHeaders.RETRY_AFTER)).containsExactly("2");

        testee.setRetryAfter(Duration.ofHours(24));
        assertThat(testee.getAsResponseEntity().getHeaders().get(HttpHeaders.RETRY_AFTER)).containsExactly("14400");
    }

    @Test
    void shouldNotReportInternalServerErrorAsRateLimit() {
        DownloadResult testee = DownloadResult.createErrorResult("error", HttpStatus.INTERNAL_SERVER_ERROR, null);

        assertThat(testee.getAsResponseEntity().getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
        assertThat(testee.getAsResponseEntity().getHeaders().get(HttpHeaders.RETRY_AFTER)).isNull();
    }
}
