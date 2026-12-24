

package org.nzbhydra.indexers.capscheck;

import com.google.common.base.Charsets;
import com.google.common.io.Resources;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchingConfig;
import org.nzbhydra.config.indexer.BackendType;
import org.nzbhydra.config.indexer.CheckCapsResponse;
import org.nzbhydra.config.indexer.IndexerCategoryConfig;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.config.indexer.SearchModuleType;
import org.nzbhydra.fortests.NewznabResponseBuilder;
import org.nzbhydra.indexers.BinsearchTest;
import org.nzbhydra.indexers.IndexerWebAccess;
import org.nzbhydra.indexers.exceptions.IndexerAccessException;
import org.nzbhydra.indexers.exceptions.IndexerUnreachableException;
import org.nzbhydra.mapping.newznab.ActionAttribute;
import org.nzbhydra.mapping.newznab.xml.NewznabXmlError;
import org.nzbhydra.mapping.newznab.xml.NewznabXmlRoot;
import org.nzbhydra.mapping.newznab.xml.caps.CapsXmlLimits;
import org.nzbhydra.mapping.newznab.xml.caps.CapsXmlRoot;
import org.nzbhydra.mapping.newznab.xml.caps.CapsXmlSearch;
import org.nzbhydra.mapping.newznab.xml.caps.CapsXmlSearching;
import org.nzbhydra.searching.SearchModuleProvider;
import org.nzbhydra.web.JaxbConfiguration;
import org.nzbhydra.webaccess.WebAccessException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.oxm.Unmarshaller;

import javax.xml.transform.stream.StreamSource;
import java.io.StringReader;
import java.net.URI;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.nzbhydra.config.mediainfo.MediaIdType.*;

@SuppressWarnings("ALL")

@MockitoSettings(strictness = Strictness.LENIENT)
public class NewznabCheckerTest {


    private CapsXmlRoot capsRoot;
    @Mock
    private IndexerWebAccess indexerWebAccess;
    @Mock
    private BaseConfig baseConfig;
    @Mock
    private SearchingConfig searchingConfig;
    @Mock
    private ConfigProvider configProviderMock;
    @Mock
    private ApplicationEventPublisher publisherMock;
    @Mock
    private SearchModuleProvider searchModuleProviderMock;
    @InjectMocks
    private IndexerChecker testee = new IndexerChecker();
    private Unmarshaller unmarshaller = new JaxbConfiguration().marshaller();


    private IndexerConfig indexerConfig;

    @BeforeEach
    public void setUp() throws Exception {

        indexerConfig = new IndexerConfig();
        indexerConfig.setName("testindexer");
        indexerConfig.setHost("http://127.0.0.1:1234");
        indexerConfig.setApiKey("apikey");
        indexerConfig.setSearchModuleType(SearchModuleType.NEWZNAB);
        when(searchingConfig.getTimeout()).thenReturn(1);
        when(configProviderMock.getBaseConfig()).thenReturn(baseConfig);
        when(baseConfig.getSearching()).thenReturn(searchingConfig);
        capsRoot = new CapsXmlRoot();
        capsRoot.setSearching(new CapsXmlSearching());
        CapsXmlLimits capsLimits = new CapsXmlLimits(200, 100);
        capsRoot.setLimits(capsLimits);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=caps"), indexerConfig)).thenReturn(capsRoot);
        testee.PAUSE_BETWEEN_CALLS = 0;
    }

    @Test
    void shouldCheckConnectionUsingMovieImdbFallback() throws Exception {
        NewznabResponseBuilder builder = new NewznabResponseBuilder();
        NewznabXmlRoot emptyResult = builder.getTestResult(1, 0, "none", 0, 0);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=search&q=mp3"), indexerConfig))
                .thenReturn(emptyResult);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&imdbid=26443597"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 1, "Movie", 0, 1));

        assertThat(testee.checkConnection(indexerConfig).isSuccessful()).isTrue();

        verify(indexerWebAccess).get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=search&q=mp3"), indexerConfig);
        verify(indexerWebAccess).get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&imdbid=26443597"), indexerConfig);
        verify(searchModuleProviderMock, times(2)).registerApiHitLimits(indexerConfig.getName(), 1);
    }

    @Test
    void shouldNotCheckConnectionWhenNeitherQueryReturnsResults() throws Exception {
        NewznabResponseBuilder builder = new NewznabResponseBuilder();
        NewznabXmlRoot emptyResult = builder.getTestResult(1, 0, "none", 0, 0);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=search&q=mp3"), indexerConfig))
                .thenReturn(emptyResult);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&imdbid=26443597"), indexerConfig))
                .thenReturn(emptyResult);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvdbid=121361"), indexerConfig))
                .thenReturn(emptyResult);

        var response = testee.checkConnection(indexerConfig);

        assertThat(response.isSuccessful()).isFalse();
        assertThat(response.getMessage()).isEqualTo("Indexer did not return any results");
    }

    @Test
    void shouldNotFailWhenConnectionCheckReturnsNullRoot() throws Exception {
        NewznabResponseBuilder builder = new NewznabResponseBuilder();
        NewznabXmlRoot emptyResult = builder.getTestResult(1, 0, "none", 0, 0);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=search&q=mp3"), indexerConfig))
                .thenReturn(null);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&imdbid=26443597"), indexerConfig))
                .thenReturn(emptyResult);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvdbid=121361"), indexerConfig))
                .thenReturn(emptyResult);

        var response = testee.checkConnection(indexerConfig);

        assertThat(response.isSuccessful()).isFalse();
        assertThat(response.getMessage()).isEqualTo("Indexer returned an invalid RSS response");
        verify(searchModuleProviderMock, times(3)).registerApiHitLimits(indexerConfig.getName(), 1);
    }

    @Test
    void shouldRetryConnectionWithoutTrailingApiInHost() throws Exception {
        for (String host : new String[]{"http://127.0.0.1:1234/api", "http://127.0.0.1:1234/api/"}) {
            indexerConfig.setHost(host);
            when(indexerWebAccess.get(any(URI.class), any(IndexerConfig.class))).thenAnswer(invocation -> {
                if (invocation.getArgument(0).toString().startsWith("http://127.0.0.1:1234/api?")) {
                    return new NewznabResponseBuilder().getTestResult(1, 1, "Result", 0, 1);
                }
                throw new IndexerAccessException("404");
            });

            var response = testee.checkConnection(indexerConfig);

            assertThat(response.isSuccessful()).isTrue();
            assertThat(response.getCorrectedHost()).isEqualTo("http://127.0.0.1:1234");
        }
    }

    @Test
    void shouldKeepWorkingHostWithTrailingApi() throws Exception {
        indexerConfig.setHost("http://127.0.0.1:1234/api");
        when(indexerWebAccess.get(any(URI.class), any(IndexerConfig.class)))
            .thenReturn(new NewznabResponseBuilder().getTestResult(1, 1, "Result", 0, 1));

        var response = testee.checkConnection(indexerConfig);

        assertThat(response.isSuccessful()).isTrue();
        assertThat(response.getCorrectedHost()).isNull();
        verify(indexerWebAccess, times(1)).get(any(URI.class), any(IndexerConfig.class));
    }

    @Test
    void shouldReportOriginalErrorWhenConnectionWithoutTrailingApiFailsToo() throws Exception {
        indexerConfig.setHost("http://127.0.0.1:1234/api");
        when(indexerWebAccess.get(any(URI.class), any(IndexerConfig.class)))
            .thenThrow(new IndexerAccessException("first"))
            .thenThrow(new IndexerAccessException("second"));

        var response = testee.checkConnection(indexerConfig);

        assertThat(response.isSuccessful()).isFalse();
        assertThat(response.getMessage()).isEqualTo("first");
        assertThat(response.getCorrectedHost()).isNull();
        assertThat(indexerConfig.getHost()).isEqualTo("http://127.0.0.1:1234/api");
        verify(indexerWebAccess, times(2)).get(any(URI.class), any(IndexerConfig.class));
    }

    @Test
    void shouldCheckCaps() throws Exception {
        NewznabResponseBuilder builder = new NewznabResponseBuilder();
        NewznabXmlRoot thronesResult = builder.getTestResult(1, 100, "Thrones", 0, 100);
        thronesResult.getRssChannel().setGenerator("nzedb");
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvdbid=121361"), indexerConfig))
                .thenReturn(thronesResult);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&rid=24493"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvmazeid=82"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&imdbid=0944947"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&traktid=1390"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "GOT", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&tmdbid=24428"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Avengers", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&imdbid=0848228"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Avengers", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=search&q=Avengers%20--1080p"), indexerConfig, NewznabXmlRoot.class))
                .thenReturn(builder.getTestResult(1, 100, "Avengers", 0, 100));

        capsRoot.getSearching().setAudioSearch(new CapsXmlSearch("yes", "q"));

        CheckCapsResponse checkCapsRespone = testee.checkCaps(indexerConfig);
        assertThat(checkCapsRespone.getIndexerConfig().getSupportedSearchIds()).hasSize(7);
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchIds().contains(TVDB));
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchIds().contains(TVRAGE));
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchIds().contains(TVMAZE));
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchIds().contains(TRAKT));
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchIds().contains(IMDB));
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchIds().contains(TVIMDB));
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchIds().contains(TMDB));

        assertThat(checkCapsRespone.getIndexerConfig().getSupportedSearchTypes()).hasSize(3);
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchTypes().contains(ActionAttribute.AUDIO));
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchTypes().contains(ActionAttribute.TVSEARCH));
        assertTrue(checkCapsRespone.getIndexerConfig().getSupportedSearchTypes().contains(ActionAttribute.MOVIE));

        assertThat(checkCapsRespone.getIndexerConfig().getBackend()).isEqualTo(BackendType.NZEDB);

        assertTrue(checkCapsRespone.isAllCapsChecked());
        assertEquals(IndexerConfig.ForbiddenWordPrefix.DOUBLE_DASH, checkCapsRespone.getIndexerConfig().getForbiddenWordPrefix());

        verify(indexerWebAccess, times(8)).get(any(), eq(indexerConfig));
    }

    @Test
    void shouldIdentifyCategoryMapping() throws Exception {
        String xml = Resources.toString(Resources.getResource(BinsearchTest.class, "/org/nzbhydra/mapping/nzbsOrgCapsResponse.xml"), Charsets.UTF_8);
        capsRoot = (CapsXmlRoot) unmarshaller.unmarshal(new StreamSource(new StringReader(xml)));
        when(indexerWebAccess.get(any(), eq(indexerConfig))).thenReturn(capsRoot);

        testee.setSupportedSearchTypesAndIndexerCategoryMapping(indexerConfig, 100);
        IndexerCategoryConfig categoryConfig = indexerConfig.getCategoryMapping();
        assertThat(categoryConfig.getAnime().isPresent()).isEqualTo(true);
        assertThat(categoryConfig.getAnime().get()).isEqualTo(7040);
        assertThat(categoryConfig.getNameFromId(7040)).isEqualTo("Other Anime");
        assertThat(categoryConfig.getNameFromId(5040)).isEqualTo("TV HD");

        //Test with dog which has different mappings
        xml = Resources.toString(Resources.getResource(BinsearchTest.class, "/org/nzbhydra/mapping/dognzbCapsResponse.xml"), Charsets.UTF_8);
        capsRoot = (CapsXmlRoot) unmarshaller.unmarshal(new StreamSource(new StringReader(xml)));
        when(indexerWebAccess.get(any(), eq(indexerConfig))).thenReturn(capsRoot);

        testee.setSupportedSearchTypesAndIndexerCategoryMapping(indexerConfig, 100);
        categoryConfig = indexerConfig.getCategoryMapping();
        assertThat(categoryConfig.getAnime().isPresent()).isEqualTo(true);
        assertThat(categoryConfig.getAnime().get()).isEqualTo(5070);
        assertThat(categoryConfig.getComic().isPresent()).isEqualTo(true);
        assertThat(categoryConfig.getComic().get()).isEqualTo(7030);
        assertThat(categoryConfig.getNameFromId(7040)).isEqualTo("N/A");
        assertThat(categoryConfig.getNameFromId(5040)).isEqualTo("TV HD");
    }

    @Test
    void shouldCheckCapsWithoutSupport() throws Exception {
        NewznabResponseBuilder builder = new NewznabResponseBuilder();
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvdbid=121361"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&rid=24493"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvmazeid=82"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&traktid=1390"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&tmdbid=24428"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&imdbid=0848228"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&imdbid=0944947"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));

        CheckCapsResponse checkCapsRespone = testee.checkCaps(indexerConfig);
        assertThat(checkCapsRespone.getIndexerConfig().getSupportedSearchIds()).hasSize(1);
        verify(indexerWebAccess, times(8)).get(any(), eq(indexerConfig));
    }

    @Test
    void shouldSaySoIfNotAllWereChecked() throws Exception {
        NewznabResponseBuilder builder = new NewznabResponseBuilder();
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvdbid=121361"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&rid=24493"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvmazeid=82"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&traktid=1390"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&imdbid=0944947"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&tmdbid=24428"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Avengers", 0, 100));

        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&imdbid=0848228"), indexerConfig))
                .thenThrow(new IndexerAccessException("some error"));

        CheckCapsResponse checkCapsRespone = testee.checkCaps(indexerConfig);
        assertThat(checkCapsRespone.getIndexerConfig().getSupportedSearchIds()).hasSize(6);
        assertThat(checkCapsRespone.isAllCapsChecked()).isFalse();
        verify(indexerWebAccess, times(8)).get(any(), eq(indexerConfig));
    }

    /**
     * ADR-0019 removed the response body from the message {@code IndexerWebAccess} builds, so the "Incorrect parameter"
     * marker an indexer returns for an unsupported ID is only found in {@code WebAccessException.getBody()} now.
     * The exception thrown here is exactly what {@code IndexerWebAccess} produces after the change: a bounded message
     * that does not mention the marker, with the original {@code WebAccessException} as cause. Without the body check
     * in {@code singleCheckCaps} the failure propagates and {@code allCapsChecked} turns false.
     */
    @Test
    void shouldTreatIncorrectParameterInResponseBodyAsUnsupportedId() throws Exception {
        NewznabResponseBuilder builder = new NewznabResponseBuilder();
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvdbid=121361"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&rid=24493"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvmazeid=82"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&traktid=1390"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&imdbid=0944947"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&tmdbid=24428"), indexerConfig))
                .thenReturn(builder.getTestResult(1, 100, "Avengers", 0, 100));

        WebAccessException webAccessException = new WebAccessException("Bad Request", "<error code=\"200\" description=\"Incorrect parameter\"/>", 400);
        IndexerUnreachableException indexerException = new IndexerUnreachableException(
                "Error while communicating with indexer testindexer. Server returned: Bad Request. Code: 400", webAccessException);
        assertThat(indexerException.getMessage()).doesNotContain("Incorrect parameter");
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&imdbid=0848228"), indexerConfig))
                .thenThrow(indexerException);

        CheckCapsResponse checkCapsRespone = testee.checkCaps(indexerConfig);

        assertThat(checkCapsRespone.getIndexerConfig().getSupportedSearchIds()).hasSize(6);
        assertThat(checkCapsRespone.getIndexerConfig().getSupportedSearchIds()).doesNotContain(IMDB);
        assertThat(checkCapsRespone.isAllCapsChecked()).isTrue();
        verify(indexerWebAccess, times(8)).get(any(), eq(indexerConfig));
    }

    @Test
    void shouldTreatUnknownFunctionErrorAsUnsupportedSearchType() throws Exception {
        NewznabResponseBuilder builder = new NewznabResponseBuilder();
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvdbid=121361"), indexerConfig))
            .thenReturn(builder.getTestResult(1, 100, "Thrones", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&rid=24493"), indexerConfig))
            .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&tvmazeid=82"), indexerConfig))
            .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&traktid=1390"), indexerConfig))
            .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=tvsearch&imdbid=0944947"), indexerConfig))
            .thenReturn(builder.getTestResult(1, 100, "somethingElse", 0, 100));
        NewznabXmlError unknownFunction = new NewznabXmlError("202", "Unknown function: movie");
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&tmdbid=24428"), indexerConfig))
            .thenReturn(unknownFunction);
        when(indexerWebAccess.get(new URI("http://127.0.0.1:1234/api?apikey=apikey&t=movie&imdbid=0848228"), indexerConfig))
            .thenReturn(unknownFunction);

        CheckCapsResponse checkCapsRespone = testee.checkCaps(indexerConfig);

        assertThat(checkCapsRespone.getIndexerConfig().getSupportedSearchIds()).containsExactly(TVDB);
        assertThat(checkCapsRespone.getIndexerConfig().getSupportedSearchTypes()).containsExactly(ActionAttribute.TVSEARCH);
        assertThat(checkCapsRespone.isAllCapsChecked()).isTrue();
        assertThat(checkCapsRespone.isConfigComplete()).isTrue();
    }


}
