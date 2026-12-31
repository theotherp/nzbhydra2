

package org.nzbhydra.downloading.torrents;

import org.apache.commons.lang3.SystemUtils;
import org.assertj.core.api.Assertions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.downloading.DownloadResult;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.indexers.IndexerEntity;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.nzbhydra.searching.db.SearchResultRepository;

import java.io.File;
import java.net.URI;
import java.time.Instant;
import java.util.Optional;
import java.util.Set;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@MockitoSettings(strictness = Strictness.LENIENT)
public class TorrentFileHandlerTest {

    @Mock
    private ConfigProvider configProviderMock;
    @Mock
    private FileHandler fileHandler;
    @Mock
    private SearchResultRepository searchResultRepository;

    @InjectMocks
    private TorrentFileHandler testee;

    String saveTorrentsTo;

    @BeforeEach
    public void setUp() {


        final BaseConfig baseConfig = new BaseConfig();
        when(configProviderMock.getBaseConfig()).thenReturn(baseConfig);
        if (SystemUtils.IS_OS_WINDOWS) {
            saveTorrentsTo = "c:\\torrents";
        } else {
            saveTorrentsTo = "/torrents";
        }
        baseConfig.getDownloading().setSaveTorrentsTo(saveTorrentsTo);

    }

    @Test
    void shouldCalculateTorrentFilePath() {
        final File targetFile = testee.getTargetFile(DownloadResult.createSuccessfulDownloadResult("Some title", "".getBytes(), null), null);
        Assertions.assertThat(targetFile).isEqualTo(new File(saveTorrentsTo, "Some title.torrent"));
    }

    @Test
    void shouldShortenFileName() {
        final String title = "Some title that is so long that the resulting path exceeds 220 characters which is roughly the max length of a path on windows and perhaps even some linux systems, not sure about that. I think 255 is the limit but let's just be sure, no filename should be that long anyway.";
        final File targetFile = testee.getTargetFile(DownloadResult.createSuccessfulDownloadResult(title, "".getBytes(), null), null);
        Assertions.assertThat(targetFile.getAbsolutePath()).hasSizeLessThan(230);
    }

    @Test
    void shouldCalculateMagnetFilePath() throws Exception {
        final File targetFile = testee.getTargetFile(DownloadResult.createSuccessfulDownloadResult("Some title", "".getBytes(), null), new URI("http://127.0.0.1"));
        Assertions.assertThat(targetFile).isEqualTo(new File(saveTorrentsTo, "Some title.magnet"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void shouldWaitForRateLimitOnlyForTorrentsDownloadedFromIndexer() {
        SearchResultEntity torrent = torrent("http://127.0.0.1/torrent");
        SearchResultEntity magnet = torrent("magnet:?xt=urn:btih:123");
        when(searchResultRepository.findByHash(1L)).thenReturn(Optional.of(torrent));
        when(searchResultRepository.findByHash(2L)).thenReturn(Optional.of(magnet));
        when(fileHandler.downloadForBulk(any(), any(), any())).thenReturn(DownloadResult.createErrorResult("error"));
        when(fileHandler.handleRedirect(any(), any(), any())).thenReturn(DownloadResult.createErrorResult("error"));

        testee.saveOrSendTorrents(Set.of("1", "2"));

        verify(fileHandler).downloadForBulk(eq(torrent), any(), any());
        verify(fileHandler, never()).downloadForBulk(eq(magnet), any(), any());
        verify(fileHandler).handleRedirect(SearchSource.INTERNAL, magnet, null);
    }

    private static SearchResultEntity torrent(String link) {
        return new SearchResultEntity(new IndexerEntity("indexer"), Instant.now(), link, link, link, "details", DownloadType.TORRENT, Instant.now());
    }
}
