package org.nzbhydra.api;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.invocation.InvocationOnMock;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.mockito.stubbing.Answer;
import org.nzbhydra.Jackson;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.MainConfig;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.downloading.DownloadResult;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.downloading.InvalidSearchResultIdException;
import org.nzbhydra.indexers.Indexer;
import org.nzbhydra.indexers.NfoResult;
import org.nzbhydra.mapping.newznab.ActionAttribute;
import org.nzbhydra.mapping.newznab.NewznabParameters;
import org.nzbhydra.mapping.newznab.OutputType;
import org.nzbhydra.mapping.newznab.json.NewznabJsonError;
import org.nzbhydra.mapping.newznab.json.NewznabJsonRoot;
import org.nzbhydra.mapping.newznab.xml.NewznabXmlRoot;
import org.nzbhydra.misc.UserAgentMapper;
import org.nzbhydra.searching.CategoryProvider;
import org.nzbhydra.searching.CustomQueryAndTitleMappingHandler;
import org.nzbhydra.searching.SearchResult;
import org.nzbhydra.searching.Searcher;
import org.nzbhydra.searching.searchrequests.SearchRequest;
import org.nzbhydra.searching.searchrequests.SearchRequestFactory;
import org.nzbhydra.springconfig.ControllerAdvices;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.oxm.jaxb.Jaxb2Marshaller;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import javax.xml.transform.stream.StreamResult;
import java.lang.reflect.Field;
import java.time.Clock;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.xpath;

@MockitoSettings(strictness = Strictness.LENIENT)
public class ExternalApiTest {

    BaseConfig baseConfig = new BaseConfig();

    @InjectMocks
    private ExternalApi testee = new ExternalApi();

    @Mock
    protected Searcher searcher;
    @Mock
    protected SearchRequestFactory searchRequestFactory;
    @Mock
    protected FileHandler nzbHandler;
    @Mock
    protected ConfigProvider configProvider;
    @Mock
    private CategoryProvider categoryProvider;
    @Mock
    private SearchResult searchResult;
    @Mock
    private UserAgentMapper userAgentMapperMock;
    @Mock
    private Indexer indexerMock;
    @Mock
    private NewznabXmlTransformer newznabXmlTransformerMock;
    @Mock
    private NewznabJsonTransformer newznabJsonTransformerMock;
    @Mock
    private Jaxb2Marshaller jaxb2MarshallerMock;
    @Mock
    private CustomQueryAndTitleMappingHandler customQueryAndTitleMappingHandler;
    IndexerConfig indexerConfig = new IndexerConfig();


    @BeforeEach
    public void setUp() {

        when(configProvider.getBaseConfig()).thenReturn(baseConfig);
        baseConfig.setMain(new MainConfig());
        baseConfig.getMain().setApiKey("apikey");

        when(searchRequestFactory.getSearchRequest(any(), any(), any(), anyLong(), any(), any())).thenReturn(new SearchRequest(SearchSource.API, SearchType.SEARCH, 0, 100));
        when(searchRequestFactory.extendWithSavedIdentifiers(any())).thenAnswer(x -> x.getArguments()[0]);
        when(searcher.search(any())).thenReturn(searchResult);
        when(searchResult.getNumberOfAcceptedResults()).thenReturn(10);
        when(searchResult.getNumberOfProcessedResults()).thenReturn(10);
        when(searchResult.getNumberOfRejectedResults()).thenReturn(0);
        when(searchResult.getNumberOfRemovedDuplicates()).thenReturn(0);
        when(searchResult.getNumberOfTotalAvailableResults()).thenReturn(10);
        doAnswer(new Answer<Void>() {
            @Override
            public Void answer(InvocationOnMock invocation) throws Throwable {
                StreamResult streamResult = (StreamResult) invocation.getArguments()[1];
                streamResult.getOutputStream().write("".getBytes(), 0, "".getBytes().length);
                return null;
            }
        }).when(jaxb2MarshallerMock).marshal(any(), any());
        when(indexerMock.getConfig()).thenReturn(indexerConfig);

        when(newznabXmlTransformerMock.getRssRoot(any(), anyInt(), anyInt(), any(Boolean.class))).thenReturn(new NewznabXmlRoot());
        when(customQueryAndTitleMappingHandler.mapSearchRequest(any())).thenAnswer((Answer<SearchRequest>) invocation -> invocation.getArgument(0));
    }

    @Test
    void shouldReturnNfoAsRawTextOrInTheRequestedContainer() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(testee).setControllerAdvice(new ControllerAdvices()).build();
        String content = "  [color=red]Café & <text>[/color]\n";
        when(nzbHandler.getNfo(42L, SearchSource.API)).thenReturn(NfoResult.withNfo(content));
        when(newznabXmlTransformerMock.getRssRoot(any(), eq(0), eq(1), eq(true))).thenCallRealMethod();
        when(newznabJsonTransformerMock.transformToRoot(any(), eq(0), eq(1), eq(true))).thenCallRealMethod();

        String url = "/api?t=getnfo&apikey=apikey&id=42";
        mvc.perform(get(url + "&raw=1"))
                .andExpect(status().isOk())
                .andExpect(content().contentType("text/plain;charset=UTF-8"))
                .andExpect(content().string(content));
        mvc.perform(get(url))
                .andExpect(xpath("/rss/channel/item/guid").string("42"))
                .andExpect(xpath("/rss/channel/item/description").string(content));
        mvc.perform(get(url + "&o=json"))
                .andExpect(jsonPath("$.channel.item[0].guid").value("42"))
                .andExpect(jsonPath("$.channel.item[0].description").value(content));
    }

    @Test
    void shouldReportNfoErrorsWithoutReturningIndexerMessages() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(testee).setControllerAdvice(new ControllerAdvices()).build();
        when(nzbHandler.getNfo(42L, SearchSource.API)).thenReturn(NfoResult.withoutNfo());
        when(nzbHandler.getNfo(43L, SearchSource.API)).thenReturn(NfoResult.unsuccessful("private indexer details"));
        when(nzbHandler.getNfo(44L, SearchSource.API)).thenThrow(new InvalidSearchResultIdException(44L, false));

        String url = "/api?t=getnfo&apikey=apikey&raw=1&o=json";
        mvc.perform(get(url)).andExpect(jsonPath("$.code").value("200"));
        mvc.perform(get(url + "&id=invalid")).andExpect(jsonPath("$.code").value("300"));
        mvc.perform(get(url + "&id=42")).andExpect(jsonPath("$.code").value("300"));
        mvc.perform(get(url + "&id=43"))
                .andExpect(jsonPath("$.code").value("900"))
                .andExpect(jsonPath("$.description").value("Unable to retrieve NFO from indexer"));
        mvc.perform(get(url + "&id=44")).andExpect(jsonPath("$.code").value("300"));
    }

    @Test
    void shouldCache() throws Exception {
        NewznabParameters parameters = new NewznabParameters();
        parameters.setQ("q");
        parameters.setApikey("apikey");
        parameters.setT(ActionAttribute.SEARCH);
        parameters.setCachetime(5);

        testee.api(parameters, null, null);
        verify(searcher).search(any());

        testee.api(parameters, null, null);
        verify(searcher, times(1)).search(any());
    }

    @Test
    void shouldRepeatSearchWhenCacheTimeIsOver() throws Exception {
        NewznabParameters parameters = new NewznabParameters();
        parameters.setQ("q");
        parameters.setApikey("apikey");
        parameters.setT(ActionAttribute.SEARCH);
        parameters.setCachetime(5);

        testee.api(parameters, null, null);
        verify(searcher).search(any());

        testee.api(parameters, null, null);
        verify(searcher, times(1)).search(any());

        testee.clock = Clock.fixed(testee.clock.instant().plus(6, ChronoUnit.MINUTES), ZoneId.of("UTC"));
        testee.api(parameters, null, null);
        verify(searcher, times(2)).search(any());
    }

    @Test
    void shouldCacheRemoveEntriesWhenLimitReached() throws Exception {
        NewznabParameters parameters = getNewznabParameters("q1");

        testee.api(parameters, null, null);
        verify(searcher).search(any());

        testee.api(parameters, null, null);
        verify(searcher, times(1)).search(any());

        parameters.setQ("q2");
        testee.api(getNewznabParameters("q2"), null, null);
        verify(searcher, times(2)).search(any());
        parameters.setQ("q3");
        testee.api(getNewznabParameters("q3"), null, null);
        verify(searcher, times(3)).search(any());
        parameters.setQ("q4");
        testee.api(getNewznabParameters("q4"), null, null);
        verify(searcher, times(4)).search(any());
        parameters.setQ("q5");
        testee.api(getNewznabParameters("q5"), null, null);
        verify(searcher, times(5)).search(any());

        //q1 is still cached
        testee.api(getNewznabParameters("q1"), null, null);
        verify(searcher, times(5)).search(any());

        //now q1 is removed as oldest entry
        testee.api(getNewznabParameters("q6"), null, null);
        verify(searcher, times(6)).search(any());
        //Not cached anymore, will do another search
        testee.api(getNewznabParameters("q1"), null, null);
        verify(searcher, times(7)).search(any());
    }

    @Test
    void shouldUseCorrectHeaders() throws Exception {
        NewznabJsonRoot jsonRoot = new NewznabJsonRoot();
        when(newznabJsonTransformerMock.transformToRoot(any(), any(), anyInt(), any(Boolean.class))).thenReturn(jsonRoot);
        NewznabParameters parameters = new NewznabParameters();
        parameters.setQ("q1");
        parameters.setApikey("apikey");
        parameters.setT(ActionAttribute.SEARCH);
        parameters.setO(OutputType.JSON);

        ResponseEntity<?> responseEntity = testee.api(parameters, null, null);
        assertThat(responseEntity.getHeaders().getContentType().toString()).isEqualTo(MediaType.APPLICATION_JSON + ";charset=UTF-8");

        NewznabXmlRoot xmlRoot = new NewznabXmlRoot();
        when(newznabXmlTransformerMock.getRssRoot(any(), any(), anyInt(), any(Boolean.class))).thenReturn(xmlRoot);

        parameters.setO(OutputType.XML);
        responseEntity = testee.api(parameters, null, null);
        assertThat(responseEntity.getHeaders().getContentType()).isEqualTo(MediaType.APPLICATION_XML);
    }

    @Test
    void shouldReturnJsonErrorForInvalidDownloadIdentifier() throws Exception {
        NewznabParameters parameters = new NewznabParameters();
        parameters.setApikey("apikey");
        parameters.setT(ActionAttribute.GET);
        parameters.setId("invalid");
        parameters.setO(OutputType.JSON);
        doThrow(new InvalidSearchResultIdException("invalid", false)).when(nzbHandler).getFileByGuid("invalid", SearchSource.API);

        ResponseEntity<?> responseEntity = testee.api(parameters, null, null);

        assertThat(responseEntity.getHeaders().getContentType()).isEqualTo(MediaType.APPLICATION_JSON);
        NewznabJsonError error = (NewznabJsonError) responseEntity.getBody();
        assertThat(error.getCode()).isEqualTo("300");
        assertThat(error.getDescription()).isEqualTo("Invalid or outdated search result ID");
        var errorJson = Jackson.JSON_MAPPER.readTree(Jackson.JSON_MAPPER.writeValueAsString(error));
        assertThat(errorJson.size()).isEqualTo(2);
        assertThat(errorJson.get("code").asString()).isEqualTo("300");
        assertThat(errorJson.get("description").asString()).isEqualTo("Invalid or outdated search result ID");
    }


    @Test
    void shouldReturnInvalidIdErrorForNonNumericDetailsId() throws Exception {
        NewznabParameters parameters = new NewznabParameters();
        parameters.setApikey("apikey");
        parameters.setT(ActionAttribute.DETAILS);
        parameters.setId("notanumber");
        parameters.setO(OutputType.JSON);

        ResponseEntity<?> responseEntity = testee.api(parameters, null, null);

        NewznabJsonError error = (NewznabJsonError) responseEntity.getBody();
        assertThat(error.getCode()).isEqualTo("300");
        assertThat(error.getDescription()).isEqualTo("Invalid or outdated search result ID");
    }

    @Test
    void shouldAnswerUnexpectedErrorAsJsonWhenJsonWasRequested() {
        baseConfig.getSearching().setWrapApiErrors(false);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setParameter("o", "json");

        ResponseEntity result = testee.handleUnexpectedError(new RuntimeException("something broke"), request);

        assertThat(result.getHeaders().getContentType()).isEqualTo(MediaType.APPLICATION_JSON);
        NewznabJsonError error = (NewznabJsonError) result.getBody();
        assertThat(error.getCode()).isEqualTo("900");
        assertThat(error.getDescription()).isEqualTo("something broke");
    }

    @Test
    void shouldWrapUnexpectedErrorInEmptyJsonResultWhenJsonWasRequested() {
        baseConfig.getSearching().setWrapApiErrors(true);
        NewznabJsonRoot emptyRoot = new NewznabJsonRoot();
        when(newznabJsonTransformerMock.transformToRoot(any(), anyInt(), anyInt(), anyBoolean())).thenReturn(emptyRoot);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setParameter("o", "json");

        ResponseEntity result = testee.handleUnexpectedError(new RuntimeException("something broke"), request);

        assertThat(result.getBody()).isSameAs(emptyRoot);
    }

    protected NewznabParameters getNewznabParameters(String q1) {
        NewznabParameters parameters = new NewznabParameters();
        parameters.setQ(q1);
        parameters.setApikey("apikey");
        parameters.setT(ActionAttribute.SEARCH);
        parameters.setCachetime(5);
        return parameters;
    }


    @Test
    void shouldShrinkCacheToMaxSizeWhenItGrewBeyondItAfterRace() throws Exception {
        for (int i = 1; i <= 5; i++) {
            testee.api(getNewznabParameters("q" + i), null, null);
        }
        Field cacheField = ExternalApi.class.getDeclaredField("cache");
        cacheField.setAccessible(true);
        @SuppressWarnings("unchecked")
        Map<String, Object> cache = (Map<String, Object>) cacheField.get(testee);
        assertThat(cache).hasSize(5);
        //Simulate two concurrent puts having pushed the cache beyond its maximum size
        Object anyEntry = cache.values().iterator().next();
        cache.put("raced1", anyEntry);
        cache.put("raced2", anyEntry);
        assertThat(cache).hasSize(7);

        testee.api(getNewznabParameters("q6"), null, null);

        assertThat(cache).hasSizeLessThanOrEqualTo(5);
    }


    @Test
    public void shouldEscapeAndUseXmlContentTypeWhenErrorHandlingItselfFails() {
        when(configProvider.getBaseConfig()).thenThrow(new RuntimeException("config broken"));

        ResponseEntity result = testee.handleUnexpectedError(new RuntimeException("<img src=x onerror=alert(1)>"), new MockHttpServletRequest());

        assertThat(result.getHeaders().getContentType()).isEqualTo(MediaType.APPLICATION_XML);
        assertThat((String) result.getBody()).doesNotContain("<img").contains("&lt;img");
    }

    @Test
    void shouldReturnRateLimitOfIndexerWhenDownloading() throws Exception {
        NewznabParameters parameters = new NewznabParameters();
        parameters.setApikey("apikey");
        parameters.setT(ActionAttribute.GET);
        parameters.setId("123");
        DownloadResult downloadResult = DownloadResult.createErrorResult("error", HttpStatus.TOO_MANY_REQUESTS, null);
        downloadResult.setRetryAfter(Duration.ofSeconds(30));
        when(nzbHandler.getFileByGuid("123", SearchSource.API)).thenReturn(downloadResult);

        ResponseEntity<?> responseEntity = testee.api(parameters, null, null);

        assertThat(responseEntity.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(responseEntity.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("30");
    }
}
