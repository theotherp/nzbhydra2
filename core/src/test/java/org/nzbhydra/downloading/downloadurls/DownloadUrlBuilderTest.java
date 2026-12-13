package org.nzbhydra.downloading.downloadurls;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.indexers.IndexerEntity;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.nzbhydra.web.UrlCalculator;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DownloadUrlBuilderTest {

    @Mock
    private ConfigProvider configProvider;
    @Mock
    private UrlCalculator urlCalculator;
    @InjectMocks
    private DownloadUrlBuilder testee;

    private final List<DownloadUrlBuilderStrategy> strategies = new ArrayList<>();
    private SearchResultEntity searchResult;

    @BeforeEach
    void setUp() {
        BaseConfig baseConfig = new BaseConfig();
        baseConfig.getMain().setApiKey("apikey");
        lenient().when(configProvider.getBaseConfig()).thenReturn(baseConfig);
        ReflectionTestUtils.setField(testee, "downloadUrlBuilderStrategies", strategies);
        searchResult = new SearchResultEntity(new IndexerEntity("indexer"), Instant.now(), "Some title", "guid", "http://indexer/link", "http://details", DownloadType.NZB, Instant.now());
        searchResult.setHash(123L);
    }

    @Test
    void shouldAddTheTokenToALinkToHydra() {
        when(urlCalculator.getRequestBasedUriBuilder()).thenReturn(UriComponentsBuilder.fromUriString("http://hydra:5076"));

        DownloadLink link = testee.getDownloadLinkForSendingToDownloader(searchResult, false, "token");

        assertThat(link.isInternal()).isTrue();
        assertThat(link.link()).isEqualTo("http://hydra:5076/getnzb/api/123?hydraAddToken=token&apikey=apikey");
    }

    @Test
    void shouldNotAddATokenWithoutOne() {
        when(urlCalculator.getRequestBasedUriBuilder()).thenReturn(UriComponentsBuilder.fromUriString("http://hydra:5076"));

        DownloadLink link = testee.getDownloadLinkForSendingToDownloader(searchResult, false);

        assertThat(link.link()).isEqualTo("http://hydra:5076/getnzb/api/123?apikey=apikey");
    }

    @Test
    void shouldNotAddTheTokenToALinkFromAStrategy() {
        strategies.add((result, internal, downloadType) -> Optional.of(new DownloadLink(result.getLink(), false)));

        DownloadLink link = testee.getDownloadLinkForSendingToDownloader(searchResult, false, "token");

        assertThat(link.link()).isEqualTo("http://indexer/link");
    }
}
