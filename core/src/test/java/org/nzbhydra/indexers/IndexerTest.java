package org.nzbhydra.indexers;

import com.google.common.base.Stopwatch;
import com.google.common.collect.HashMultiset;
import dev.failsafe.FailsafeException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.invocation.InvocationOnMock;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.mockito.stubbing.Answer;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.BaseConfigHandler;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.SearchSourceRestriction;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.config.mediainfo.MediaIdType;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.indexers.exceptions.IndexerAccessException;
import org.nzbhydra.indexers.exceptions.IndexerAuthException;
import org.nzbhydra.indexers.exceptions.IndexerErrorCodeException;
import org.nzbhydra.indexers.exceptions.IndexerParsingException;
import org.nzbhydra.indexers.exceptions.IndexerRateLimitedException;
import org.nzbhydra.indexers.exceptions.IndexerSearchAbortedException;
import org.nzbhydra.indexers.exceptions.IndexerUnreachableException;
import org.nzbhydra.mapping.newznab.xml.NewznabXmlError;
import org.nzbhydra.mediainfo.InfoProvider;
import org.nzbhydra.mediainfo.MediaInfo;
import org.nzbhydra.mediainfo.TvInfo;
import org.nzbhydra.notifications.IndexerDisabledNotificationEvent;
import org.nzbhydra.searching.SearchResultAcceptor;
import org.nzbhydra.searching.SearchResultAcceptor.AcceptorResult;
import org.nzbhydra.searching.db.SearchResultEntity;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.nzbhydra.searching.dtoseventsenums.IndexerSearchResult;
import org.nzbhydra.searching.dtoseventsenums.SearchResultItem;
import org.nzbhydra.searching.searchrequests.SearchRequest;
import org.nzbhydra.webaccess.WebAccessException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEvent;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

@MockitoSettings(strictness = Strictness.LENIENT)
public class IndexerTest {

    private Logger testLogger = LoggerFactory.getLogger("test");
    private BaseConfig baseConfig;
    private IndexerEntity indexerEntityMock = new IndexerEntity("indexerName");
    private IndexerConfig indexerConfig = new IndexerConfig();
    @Mock
    private Indexer indexerMock;

    private SearchResultEntity searchResultEntityMock = new SearchResultEntity(indexerEntityMock, Instant.now(), "title", "guid", "link", "details", DownloadType.NZB, Instant.now());
    @Mock
    private IndexerRepository indexerRepositoryMock;
    @Mock
    private IndexerWebAccess indexerWebAccessMock;
    @Mock
    private IndexerApiAccessRepository indexerApiAccessRepositoryMock;
    @Mock
    private IndexerApiAccessEntityShortRepository shortRepositoryMock;
    @Mock
    private SearchResultRepository searchResultRepositoryMock;
    @Mock
    private IndexerSearchResultPersistor searchResultPersistor;

    @Captor
    private ArgumentCaptor<String> errorMessageCaptor;
    @Captor
    private ArgumentCaptor<Boolean> disabledPermanentlyCaptor;
    @Captor
    private ArgumentCaptor<SearchRequest> searchRequestCaptor;
    @Captor
    private ArgumentCaptor<? extends IndexerAccessResult> indexerApiAccessResultCaptor;
    @Mock
    private ConfigProvider configProviderMock;
    @Mock
    private SearchResultAcceptor resultAcceptor;
    @Mock
    private ApplicationEventPublisher eventPublisherMock;
    @Mock
    private InfoProvider infoProviderMock;
    @Mock
    private QueryGenerator queryGeneratorMock;
    @Mock
    private BaseConfigHandler baseConfigHandler;

    private List<SearchResultItem> searchResultItemsToReturn = Collections.emptyList();

    @InjectMocks
    private Indexer testee = getTestee();

    private Indexer<String> getTestee() {
        return new Indexer<>() {
            @Override
            protected Logger getLogger() {
                return testLogger;
            }


            @Override
            protected void completeIndexerSearchResult(String response, IndexerSearchResult indexerSearchResult, AcceptorResult acceptorResult, SearchRequest searchRequest, int offset, Integer limit) {
                indexerSearchResult.setTotalResults(searchResultItemsToReturn.size());
                indexerSearchResult.setHasMoreResults(false);
            }

            @Override
            protected List<SearchResultItem> getSearchResultItems(String searchRequestResponse, SearchRequest searchRequest) {
                return searchResultItemsToReturn;
            }

            @Override
            protected UriComponentsBuilder buildSearchUrl(SearchRequest searchRequest, Integer offset, Integer limit) throws IndexerSearchAbortedException {
                return UriComponentsBuilder.fromUriString("http://127.0.0.1");
            }

            @Override
            public NfoResult getNfo(String guid) {
                return null;
            }

            @Override
            protected String getAndStoreResultToDatabase(URI uri, IndexerApiAccessType apiAccessType) throws IndexerAccessException {
                return null;
            }

            @Override
            protected List<SearchResultItem> persistSearchResults(List<SearchResultItem> searchResultItems, IndexerSearchResult indexerSearchResult) {
                return searchResultItems;
            }
        };
    }

    @BeforeEach
    public void setUp() throws Exception {
        when(indexerMock.getIndexerEntity()).thenReturn(indexerEntityMock);
        when(indexerMock.getConfig()).thenReturn(indexerConfig);

        when(indexerMock.getName()).thenReturn("indexerName");

        Indexer.RATE_LIMITS.clear();
        testee.indexer = indexerEntityMock;
        testee.config = indexerConfig;
        indexerConfig.setName("testIndexer");
        indexerConfig.setTimeout(1);
        baseConfig = new BaseConfig();
        when(configProviderMock.getBaseConfig()).thenReturn(baseConfig);
        baseConfig.getSearching().setIdFallbackToQueryGeneration(SearchSourceRestriction.BOTH);

        when(resultAcceptor.acceptResults(anyList(), any(), any())).then(new Answer<Object>() {
            @Override
            public Object answer(InvocationOnMock invocation) throws Throwable {
                return new AcceptorResult(invocation.getArgument(0), HashMultiset.create());
            }
        });

        when(infoProviderMock.convert(anyString(), any())).thenReturn(new MediaInfo(new TvInfo("tvdbid", "tvrageid", "tvmazeid", null, "title", 2017, "")));

        testee = spy(testee);

        when(queryGeneratorMock.generateQueryIfApplicable(any(), any(), any())).thenAnswer((Answer<String>) invocation -> {
            final SearchRequest searchRequest = invocation.getArgument(0);
            if (searchRequest.getQuery().isPresent()) {
                return searchRequest.getQuery().get();
            }
            return invocation.getArgument(1);
        });
    }


    @Test
    void handleSuccess() throws Exception {
        indexerConfig.setState(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        indexerConfig.setDisabledLevel(1);
        indexerConfig.setDisabledUntil(Instant.now().toEpochMilli());

        testee.handleSuccess(IndexerApiAccessType.SEARCH, 0L);

        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.ENABLED);
        assertThat(indexerConfig.getDisabledLevel()).isEqualTo(0);
        assertThat(indexerConfig.getDisabledUntil()).isNull();
    }

    @Test
    void shouldNotSaveConfigWhenHandlingSuccessForHealthyIndexer() {
        indexerConfig.setState(IndexerConfig.State.ENABLED);
        indexerConfig.setLastError(null);
        indexerConfig.setDisabledUntil(null);
        indexerConfig.setDisabledLevel(0);
        indexerConfig.setDisabledAt(null);

        testee.handleSuccess(IndexerApiAccessType.SEARCH, 0L);

        verify(baseConfigHandler, never()).save(anyBoolean());
    }

    @Test
    void shouldSaveConfigOnceWhenHandlingSuccessForDisabledIndexer() {
        indexerConfig.setState(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        indexerConfig.setLastError("some error");
        indexerConfig.setDisabledUntil(Instant.now().toEpochMilli());
        indexerConfig.setDisabledLevel(1);
        indexerConfig.setDisabledAt(Instant.now());

        testee.handleSuccess(IndexerApiAccessType.SEARCH, 0L);

        verify(baseConfigHandler, times(1)).save(false);
    }

    @Test
    void shouldSaveConfigWhenHandlingSuccessForIndexerWithOnlyLastErrorSet() {
        indexerConfig.setState(IndexerConfig.State.ENABLED);
        indexerConfig.setLastError("some error");
        indexerConfig.setDisabledUntil(null);
        indexerConfig.setDisabledLevel(0);
        indexerConfig.setDisabledAt(null);

        testee.handleSuccess(IndexerApiAccessType.SEARCH, 0L);

        assertThat(indexerConfig.getLastError()).isNull();
        verify(baseConfigHandler, times(1)).save(false);
    }

    @Test
    void handleFailure() throws Exception {
        indexerConfig.setState(IndexerConfig.State.ENABLED);
        indexerConfig.setDisabledLevel(0);
        indexerConfig.setDisabledUntil(null);

        testee.handleFailure("reason", false, null, null, null);

        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        assertThat(indexerConfig.getDisabledLevel()).isEqualTo(1);
        long disabledPeriod = Math.abs(Instant.ofEpochMilli(indexerConfig.getDisabledUntil()).getEpochSecond() - Instant.now().getEpochSecond());
        long delta = Math.abs(Indexer.DISABLE_PERIODS.get(1) * 60 - disabledPeriod);
        org.assertj.core.api.Assertions.assertThat(delta).isLessThan(5);

        indexerConfig.setState(IndexerConfig.State.ENABLED);
        indexerConfig.setDisabledLevel(0);
        indexerConfig.setDisabledUntil(null);

        testee.handleFailure("reason", true, null, null, null);

        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.DISABLED_SYSTEM);
    }

    @Test
    void shouldGetAndStoreResultToDatabaseWithSuccess() throws Exception {
        when(indexerWebAccessMock.get(any(), eq(testee.config), any())).thenReturn("result");

        String result = (String) testee.getAndStoreResultToDatabase(new URI("http://127.0.0.1"), String.class, IndexerApiAccessType.SEARCH);

        assertThat(result).isEqualTo("result");
        verify(testee).handleSuccess(eq(IndexerApiAccessType.SEARCH), anyLong());
    }

    @Test
    void shouldGetAndStoreResultToDatabaseWithError() throws Exception {
        assertThrows(IndexerAccessException.class, () -> {
            IndexerAccessException exception = new IndexerAccessException("error");
            when(indexerWebAccessMock.get(any(), eq(testee.config), any())).thenThrow(exception);

            testee.getAndStoreResultToDatabase(new URI("http://127.0.0.1"), String.class, IndexerApiAccessType.SEARCH);

            verify(testee).handleIndexerAccessException(exception, IndexerApiAccessType.SEARCH);
        });
    }

    @Test
    void shouldHandleIndexerAccessException() throws Exception {
        IndexerAccessException exception = new IndexerAuthException("error");
        testee.handleIndexerAccessException(exception, IndexerApiAccessType.SEARCH);
        verify(testee).handleFailure("error", true, IndexerApiAccessType.SEARCH, null, IndexerAccessResult.AUTH_ERROR);

        exception = new IndexerUnreachableException("error");
        testee.handleIndexerAccessException(exception, IndexerApiAccessType.SEARCH);
        verify(testee).handleFailure("error", false, IndexerApiAccessType.SEARCH, null, IndexerAccessResult.CONNECTION_ERROR);

        exception = new IndexerErrorCodeException(new NewznabXmlError("101", "errorMessage"));
        testee.handleIndexerAccessException(exception, IndexerApiAccessType.SEARCH);
        verify(testee).handleFailure("Indexer returned with error code 101 and description errorMessage", false, IndexerApiAccessType.SEARCH, null, IndexerAccessResult.API_ERROR);
    }

    @Test
    void shouldLogRateLimitWithoutResponseBodyOrStackTrace() {
        WebAccessException cause = new WebAccessException("Too Many Requests", "<html>rate limit</html>", 429);
        IndexerUnreachableException exception = new IndexerUnreachableException(
            "Error while communicating with indexer testIndexer. Server returned: Too Many Requests. Code: 429", cause);

        testee.handleIndexerAccessException(exception, IndexerApiAccessType.SEARCH);

        verify(testee).warn("Error while communicating with indexer testIndexer. Server returned: Too Many Requests. Code: 429");
        verify(testee, never()).error(anyString(), any(Throwable.class));
        verify(testee).handleRateLimit(null, exception.getMessage(), IndexerApiAccessType.SEARCH);
        verify(shortRepositoryMock).save(any());
    }

    private static IndexerUnreachableException rateLimitException(Duration retryAfter) {
        return new IndexerUnreachableException("Too many requests", new WebAccessException("Too Many Requests", null, 429, retryAfter));
    }

    @SuppressWarnings("unchecked")
    private Optional<Instant> rateLimitedUntil(IndexerApiAccessType accessType) {
        return testee.getRateLimitedUntil(accessType);
    }

    private long secondsUntilEnabled() {
        return Math.round((indexerConfig.getDisabledUntil() - Instant.now().toEpochMilli()) / 1000D);
    }

    @Test
    void shouldPauseForSpecifiedTimeWithoutCountingAsFailure() {
        testee.handleIndexerAccessException(rateLimitException(Duration.ofSeconds(30)), IndexerApiAccessType.SEARCH);

        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        assertThat(secondsUntilEnabled()).isBetween(28L, 30L);
        assertThat(indexerConfig.getDisabledLevel()).isEqualTo(0);
        assertThat(rateLimitedUntil(IndexerApiAccessType.SEARCH)).isPresent();
        assertThat(rateLimitedUntil(IndexerApiAccessType.NZB)).isPresent();
        verify(eventPublisherMock, never()).publishEvent(any(IndexerDisabledNotificationEvent.class));
        verify(shortRepositoryMock).save(any());
    }

    @Test
    void shouldCountSeveralRateLimitsWithoutSpecifiedTimeOnce() {
        for (int i = 0; i < 5; i++) {
            testee.handleIndexerAccessException(rateLimitException(null), IndexerApiAccessType.SEARCH);
        }

        assertThat(indexerConfig.getDisabledLevel()).isEqualTo(1);
        assertThat(secondsUntilEnabled()).isBetween(298L, 300L);
        verify(eventPublisherMock).publishEvent(any(IndexerDisabledNotificationEvent.class));
        verify(shortRepositoryMock, times(5)).save(any());
        assertThat(rateLimitedUntil(IndexerApiAccessType.SEARCH)).isPresent();
        //Perhaps only the API hits were used up
        assertThat(rateLimitedUntil(IndexerApiAccessType.NZB)).isEmpty();
    }

    @Test
    void shouldNotShortenPauseAndNotBlockDownloadsForLongerThanAsked() {
        testee.handleRateLimit(null, "reason", IndexerApiAccessType.SEARCH);
        testee.handleRateLimit(Duration.ofSeconds(10), "reason", IndexerApiAccessType.NZB);

        assertThat(secondsUntilEnabled()).isBetween(298L, 300L);
        assertThat(rateLimitedUntil(IndexerApiAccessType.NZB))
            .hasValueSatisfying(x -> assertThat(x).isBefore(Instant.now().plusSeconds(11)));
    }

    @Test
    void shouldKeepPauseAfterParallelSuccessOrFailure() {
        testee.handleRateLimit(Duration.ofSeconds(30), "reason", IndexerApiAccessType.SEARCH);
        Long disabledUntil = indexerConfig.getDisabledUntil();

        testee.handleSuccess(IndexerApiAccessType.SEARCH, 0L);
        testee.handleFailure("timeout", false, IndexerApiAccessType.SEARCH, null, IndexerAccessResult.CONNECTION_ERROR);

        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        assertThat(indexerConfig.getDisabledUntil()).isEqualTo(disabledUntil);
        assertThat(indexerConfig.getDisabledLevel()).isEqualTo(0);
        verify(shortRepositoryMock, times(2)).save(any());
    }

    @Test
    void shouldNotChangeStateOfIndexerDisabledByUser() {
        indexerConfig.setState(IndexerConfig.State.DISABLED_USER);

        testee.handleRateLimit(Duration.ofSeconds(30), "reason", IndexerApiAccessType.NZB);

        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.DISABLED_USER);
        assertThat(indexerConfig.getDisabledUntil()).isNull();
        assertThat(rateLimitedUntil(IndexerApiAccessType.NZB)).isPresent();
    }

    @Test
    void shouldRespectSpecifiedTimeEvenIfTemporarilyDisabledIsIgnored() {
        baseConfig.getSearching().setIgnoreTemporarilyDisabled(true);

        testee.handleIndexerAccessException(rateLimitException(null), IndexerApiAccessType.SEARCH);
        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.ENABLED);
        assertThat(rateLimitedUntil(IndexerApiAccessType.SEARCH)).isEmpty();

        testee.handleIndexerAccessException(rateLimitException(Duration.ofSeconds(30)), IndexerApiAccessType.SEARCH);
        assertThat(rateLimitedUntil(IndexerApiAccessType.SEARCH)).isPresent();
        verify(shortRepositoryMock, times(2)).save(any());
    }

    @Test
    void shouldApplyRateLimitToReplacedConfig() {
        IndexerConfig replaced = new IndexerConfig();
        replaced.setName("testIndexer");
        baseConfig.setIndexers(new ArrayList<>(List.of(replaced)));

        testee.handleRateLimit(Duration.ofSeconds(30), "reason", IndexerApiAccessType.SEARCH);

        assertThat(replaced.getState()).isEqualTo(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        assertThat(rateLimitedUntil(IndexerApiAccessType.SEARCH)).isPresent();

        replaced.setState(IndexerConfig.State.ENABLED);
        assertThat(rateLimitedUntil(IndexerApiAccessType.SEARCH)).as("Reenabled by the user").isEmpty();
    }

    @Test
    void shouldNotCallRateLimitedIndexer() throws Exception {
        testee.handleRateLimit(Duration.ofSeconds(30), "reason", IndexerApiAccessType.SEARCH);

        IndexerAccessException exception = assertThrows(IndexerRateLimitedException.class,
            () -> testee.getAndStoreResultToDatabase(URI.create("http://127.0.0.1"), String.class, IndexerApiAccessType.SEARCH));
        testee.handleIndexerAccessException(exception, IndexerApiAccessType.SEARCH);

        verify(indexerWebAccessMock, never()).get(any(), any(), any());
        verify(shortRepositoryMock, never()).save(any());
    }

    @Test
    void shouldPauseWhenOtherCallsThanSearchesAreRateLimited() throws Exception {
        when(indexerWebAccessMock.get(any(), any(), any())).thenThrow(rateLimitException(Duration.ofSeconds(30)));

        assertThrows(IndexerUnreachableException.class,
            () -> testee.getAndStoreResultToDatabase(URI.create("http://127.0.0.1"), String.class, IndexerApiAccessType.NFO));

        assertThat(rateLimitedUntil(IndexerApiAccessType.SEARCH)).isPresent();
        verify(shortRepositoryMock).save(any());
    }

    @Test
    void shouldNotDisableIndexerWhenProcessingResultsThrowsUnexpectedException() throws Exception {
        callWebAccessWhenSearching("result");
        doThrow(new NullPointerException("bug in result processing")).when(testee).getSearchResultItems(any(), any());

        IndexerSearchResult result = testee.search(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), 0, 100);

        assertThat(result.isWasSuccessful()).isFalse();
        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.ENABLED);
        assertThat(indexerConfig.getDisabledLevel()).isEqualTo(0);
        assertThat(indexerConfig.getDisabledUntil()).isNull();
        verify(testee, never()).handleFailure(any(), any(), any(), any(), any());
        assertThat(savedApiAccessResults()).containsExactly(IndexerAccessResult.HYDRA_ERROR);
        verify(shortRepositoryMock, times(1)).save(any());
    }

    @Test
    void shouldRecordOneApiAccessWhenParsingResponseFails() throws Exception {
        callWebAccessWhenSearching("result");
        doAnswer(invocation -> {
            throw new IndexerParsingException("Unable to find result table");
        }).when(testee).getSearchResultItems(any(), any());

        IndexerSearchResult result = testee.search(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), 0, 100);

        assertThat(result.isWasSuccessful()).isFalse();
        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.ENABLED);
        verify(testee, never()).handleFailure(any(), any(), any(), any(), any());
        assertThat(savedApiAccessResults()).containsExactly(IndexerAccessResult.HYDRA_ERROR);
        verify(shortRepositoryMock, times(1)).save(any());
    }

    @Test
    void shouldRecordOneSuccessfulApiAccessForSuccessfulSearch() throws Exception {
        callWebAccessWhenSearching("result");

        IndexerSearchResult result = testee.search(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), 0, 100);

        assertThat(result.isWasSuccessful()).isTrue();
        assertThat(savedApiAccessResults()).containsExactly(IndexerAccessResult.SUCCESSFUL);
        verify(shortRepositoryMock, times(1)).save(any());
    }

    @Test
    void shouldReenableIndexerWhenCallSucceedsButProcessingFails() throws Exception {
        indexerConfig.setState(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        indexerConfig.setDisabledLevel(2);
        indexerConfig.setDisabledUntil(Instant.now().toEpochMilli());
        callWebAccessWhenSearching("result");
        doThrow(new NullPointerException("bug in result processing")).when(testee).getSearchResultItems(any(), any());

        testee.search(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), 0, 100);

        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.ENABLED);
        assertThat(indexerConfig.getDisabledLevel()).isEqualTo(0);
        verify(testee, never()).handleFailure(any(), any(), any(), any(), any());
    }

    @Test
    void shouldStillDisableIndexerWhenIndexerIsUnreachable() throws Exception {
        when(indexerWebAccessMock.get(any(), eq(testee.config), any())).thenThrow(new IndexerUnreachableException("Connection with indexer timed out"));
        callWebAccessWhenSearching(null);

        testee.search(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), 0, 100);

        verify(testee).handleFailure("Connection with indexer timed out", false, IndexerApiAccessType.SEARCH, null, IndexerAccessResult.CONNECTION_ERROR);
        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        assertThat(indexerConfig.getDisabledLevel()).isEqualTo(1);
        assertThat(savedApiAccessResults()).containsExactly(IndexerAccessResult.CONNECTION_ERROR);
    }

    @Test
    void shouldStillDisableIndexerWhenRetryPolicyWrapsConnectionError() throws Exception {
        //Binsearch and NzbKing call the indexer through Failsafe, which wraps the checked IndexerAccessException
        IndexerUnreachableException connectionError = new IndexerUnreachableException("Connection with indexer timed out");
        doThrow(new FailsafeException(connectionError)).when(testee).getAndStoreResultToDatabase(any(URI.class), any(IndexerApiAccessType.class));

        testee.search(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), 0, 100);

        verify(testee).handleFailure("Connection with indexer timed out", false, IndexerApiAccessType.SEARCH, null, IndexerAccessResult.CONNECTION_ERROR);
        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        assertThat(savedApiAccessResults()).containsExactly(IndexerAccessResult.CONNECTION_ERROR);
    }

    @Test
    void shouldStillDisableIndexerWhenIndexerReturnsErrorAfterTheCall() throws Exception {
        //Newznab records the call and then throws when the response is an error response
        doAnswer(invocation -> {
            testee.getAndStoreResultToDatabase(invocation.getArgument(0), String.class, invocation.getArgument(1));
            throw new IndexerErrorCodeException(new NewznabXmlError("900", "errorMessage"));
        }).when(testee).getAndStoreResultToDatabase(any(URI.class), any(IndexerApiAccessType.class));
        when(indexerWebAccessMock.get(any(), eq(testee.config), any())).thenReturn("error response");

        testee.search(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), 0, 100);

        verify(testee).handleFailure(any(), eq(false), eq(IndexerApiAccessType.SEARCH), isNull(), eq(IndexerAccessResult.API_ERROR));
        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        assertThat(savedApiAccessResults()).contains(IndexerAccessResult.API_ERROR);
    }

    @Test
    void shouldNotRecordApiAccessOrDisableIndexerWhenCallIsInterrupted() throws Exception {
        when(indexerWebAccessMock.get(any(), eq(testee.config), any())).thenThrow(new RuntimeException("Unexpected error while accessing indexer", new InterruptedException("Indexer call was interrupted")));
        callWebAccessWhenSearching(null);

        testee.search(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), 0, 100);

        verify(testee, never()).handleFailure(any(), any(), any(), any(), any());
        assertThat(indexerConfig.getState()).isEqualTo(IndexerConfig.State.ENABLED);
        verify(shortRepositoryMock, never()).save(any());
    }

    @Test
    void shouldRecordSuccessfulCallWhenSearchIsInterruptedWhileProcessingResults() throws Exception {
        callWebAccessWhenSearching("result");
        doThrow(new RuntimeException("Interrupted", new InterruptedException())).when(testee).getSearchResultItems(any(), any());

        testee.search(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), 0, 100);

        verify(testee, never()).handleFailure(any(), any(), any(), any(), any());
        assertThat(savedApiAccessResults()).containsExactly(IndexerAccessResult.SUCCESSFUL);
        verify(shortRepositoryMock, times(1)).save(any());
    }

    /**
     * Lets the search call the (mocked) web access through the real {@link Indexer#getAndStoreResultToDatabase(URI, Class, IndexerApiAccessType)}
     * which records the API access like the actual indexer implementations do.
     */
    @SuppressWarnings("unchecked")
    private void callWebAccessWhenSearching(String response) throws Exception {
        if (response != null) {
            when(indexerWebAccessMock.get(any(), eq(testee.config), any())).thenReturn(response);
        }
        doAnswer(invocation -> testee.getAndStoreResultToDatabase(invocation.getArgument(0), String.class, invocation.getArgument(1)))
            .when(testee).getAndStoreResultToDatabase(any(URI.class), any(IndexerApiAccessType.class));
    }

    private List<IndexerAccessResult> savedApiAccessResults() {
        ArgumentCaptor<IndexerApiAccessEntity> captor = ArgumentCaptor.forClass(IndexerApiAccessEntity.class);
        verify(indexerApiAccessRepositoryMock, atLeast(0)).save(captor.capture());
        return captor.getAllValues().stream().map(IndexerApiAccessEntity::getResult).collect(Collectors.toList());
    }

    @Test
    void shouldUseFallback() throws Exception {

        SearchRequest searchRequest = new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100);
        Map<MediaIdType, String> identifiers = new HashMap<>();
        identifiers.put(MediaIdType.IMDB, "123");
        searchRequest.setIdentifiers(identifiers);
        SearchResultItem item = new SearchResultItem();
        item.setIndexer(indexerMock);
        item.setIndexerGuid("indexerGuid");
        //searchResultItemsToReturn = Arrays.asList(item);

        IndexerSearchResult search = testee.search(searchRequest, 0, 100);
        verify(testee, times(2)).buildSearchUrlAndCall(searchRequestCaptor.capture(), anyInt(), anyInt());
    }


    @Test
    void shouldRemoveTrailing() throws Exception {
        baseConfig.getSearching().setRemoveTrailing(Arrays.asList("trailing1", "trailing2"));
        String result = testee.cleanUpTitle("abc trailing1 trailing2");
        assertThat(result).isEqualTo("abc");

        testee.initialize(indexerConfig, indexerEntityMock);
        result = testee.cleanUpTitle("abc trailing1 trailing2 def");
        assertThat(result).isEqualTo("abc trailing1 trailing2 def");

        testee.initialize(indexerConfig, indexerEntityMock);
        result = testee.cleanUpTitle("abc");
        assertThat(result).isEqualTo("abc");

        testee.initialize(indexerConfig, indexerEntityMock);
        baseConfig.getSearching().setRemoveTrailing(Collections.emptyList());
        result = testee.cleanUpTitle("abc");
        assertThat(result).isEqualTo("abc");

        testee.initialize(indexerConfig, indexerEntityMock);
        baseConfig.getSearching().setRemoveTrailing(Arrays.asList("trailing*"));
        result = testee.cleanUpTitle("abc trailing1 trailing2");
        assertThat(result).isEqualTo("abc");

        testee.initialize(indexerConfig, indexerEntityMock);
        baseConfig.getSearching().setRemoveTrailing(Arrays.asList("-obfuscated"));
        result = testee.cleanUpTitle("abc-obfuscated");
        assertThat(result).isEqualTo("abc");

        testee.initialize(indexerConfig, indexerEntityMock);
        baseConfig.getSearching().setRemoveTrailing(Arrays.asList("-obfuscated******"));
        result = testee.cleanUpTitle("abc-obfuscated");
        assertThat(result).isEqualTo("abc");

        testee.initialize(indexerConfig, indexerEntityMock);
        baseConfig.getSearching().setRemoveTrailing(Arrays.asList("[*]"));
        result = testee.cleanUpTitle("abc [obfuscated]");
        assertThat(result).isEqualTo("abc");

        testee.initialize(indexerConfig, indexerEntityMock);
        baseConfig.getSearching().setRemoveTrailing(Arrays.asList("[*]"));
        result = testee.cleanUpTitle("abc [obfuscated] def");
        assertThat(result).isEqualTo("abc [obfuscated] def");
    }

    @Test
    void shouldApplyChangedRemoveTrailingAfterReload() {
        baseConfig.getSearching().setRemoveTrailing(Collections.emptyList());
        assertThat(testee.cleanUpTitle("abc trailing1")).isEqualTo("abc trailing1");

        //The pattern is built once per instance, so the live instance keeps its state until indexers are reloaded
        baseConfig.getSearching().setRemoveTrailing(List.of("trailing1"));
        assertThat(testee.cleanUpTitle("abc trailing1")).isEqualTo("abc trailing1");

        //SearchModuleProvider.loadIndexers initializes the indexers with the new config
        testee.initialize(indexerConfig, indexerEntityMock);
        assertThat(testee.cleanUpTitle("abc trailing1")).isEqualTo("abc");
        assertThat(testee.cleanUpTitle("abc trailing2")).isEqualTo("abc trailing2");

        baseConfig.getSearching().setRemoveTrailing(List.of("trailing2"));
        testee.initialize(indexerConfig, indexerEntityMock);
        assertThat(testee.cleanUpTitle("abc trailing1")).isEqualTo("abc trailing1");
        assertThat(testee.cleanUpTitle("abc trailing2")).isEqualTo("abc");

        baseConfig.getSearching().setRemoveTrailing(Collections.emptyList());
        testee.initialize(indexerConfig, indexerEntityMock);
        assertThat(testee.cleanUpTitle("abc trailing2")).isEqualTo("abc trailing2");
    }

    @Test
    void shouldRemoveTrailing2() {
        List<String> collect = IntStream.range(1, 100).mapToObj(x -> "trailing" + x + "*********").collect(Collectors.toList());
        List<String> all = new ArrayList<>();
        all.addAll(collect);
        all.add("trailing*");
        baseConfig.getSearching().setRemoveTrailing(all);

        testee.cleanUpTitle("abc trailing1 trailing2");
        testee.cleanUpTitle("abc trailing1 trailing2");
        testee.cleanUpTitle("abc trailing1 trailing2");
        Stopwatch stopwatch = Stopwatch.createStarted();
        for (int i = 0; i < 100; i++) {
            testee.cleanUpTitle("abc trailing1 trailing2");
        }
        System.out.println(stopwatch.elapsed(TimeUnit.MILLISECONDS));
    }

    @Test
    public void shouldLogWithMessages() {
        testee.info("Some message {}", "arg1");
    }

    @Test
    void shouldNotShareDbLockBetweenIndexers() throws Exception {
        CountDownLatch firstIsInsideLock = new CountDownLatch(1);
        CountDownLatch releaseFirst = new CountDownLatch(1);
        AtomicBoolean isFirstCall = new AtomicBoolean(true);
        IndexerSearchResultPersistor persistor = mock(IndexerSearchResultPersistor.class);
        when(persistor.persistSearchResults(any(), anyList(), any())).thenAnswer(invocation -> {
            if (isFirstCall.getAndSet(false)) {
                firstIsInsideLock.countDown();
                releaseFirst.await(10, TimeUnit.SECONDS);
            }
            return invocation.getArgument(1);
        });
        Indexer<String> firstIndexer = createIndexerWithPersistor(persistor, "indexer1");
        Indexer<String> secondIndexer = createIndexerWithPersistor(persistor, "indexer2");
        ExecutorService executor = Executors.newFixedThreadPool(2);
        try {
            executor.submit(() -> firstIndexer.persistSearchResults(Collections.emptyList(), new IndexerSearchResult()));
            assertThat(firstIsInsideLock.await(10, TimeUnit.SECONDS)).isTrue();

            Future<?> secondCall = executor.submit(() -> secondIndexer.persistSearchResults(Collections.emptyList(), new IndexerSearchResult()));

            //Fails with a TimeoutException as long as all indexers share one lock
            assertThat(secondCall.get(5, TimeUnit.SECONDS)).isNotNull();
        } finally {
            releaseFirst.countDown();
            executor.shutdownNow();
        }
    }

    @Test
    void shouldShareDbLockBetweenInstancesOfTheSameIndexer() throws Exception {
        //The instances are replaced when the config is changed while searches on the old ones may still be running. See #1112
        CountDownLatch firstIsInsideLock = new CountDownLatch(1);
        CountDownLatch releaseFirst = new CountDownLatch(1);
        AtomicBoolean isFirstCall = new AtomicBoolean(true);
        IndexerSearchResultPersistor persistor = mock(IndexerSearchResultPersistor.class);
        when(persistor.persistSearchResults(any(), anyList(), any())).thenAnswer(invocation -> {
            if (isFirstCall.getAndSet(false)) {
                firstIsInsideLock.countDown();
                releaseFirst.await(10, TimeUnit.SECONDS);
            }
            return invocation.getArgument(1);
        });
        Indexer<String> oldInstance = createIndexerWithPersistor(persistor, "indexer");
        Indexer<String> newInstance = createIndexerWithPersistor(persistor, "indexer");
        ExecutorService executor = Executors.newFixedThreadPool(2);
        try {
            Future<?> firstCall = executor.submit(() -> oldInstance.persistSearchResults(Collections.emptyList(), new IndexerSearchResult()));
            assertThat(firstIsInsideLock.await(10, TimeUnit.SECONDS)).isTrue();

            Future<?> secondCall = executor.submit(() -> newInstance.persistSearchResults(Collections.emptyList(), new IndexerSearchResult()));
            assertThrows(TimeoutException.class, () -> secondCall.get(500, TimeUnit.MILLISECONDS));

            releaseFirst.countDown();
            assertThat(firstCall.get(5, TimeUnit.SECONDS)).isNotNull();
            assertThat(secondCall.get(5, TimeUnit.SECONDS)).isNotNull();
        } finally {
            releaseFirst.countDown();
            executor.shutdownNow();
        }
    }

    private Indexer<String> createIndexerWithPersistor(IndexerSearchResultPersistor persistor, String name) {
        Indexer<String> indexer = new Indexer<>(null, null, null, null, null, null, null, null, null, null, null, null, null, null, persistor) {
            @Override
            protected Logger getLogger() {
                return testLogger;
            }

            @Override
            protected void completeIndexerSearchResult(String response, IndexerSearchResult indexerSearchResult, AcceptorResult acceptorResult, SearchRequest searchRequest, int offset, Integer limit) {
            }

            @Override
            protected List<SearchResultItem> getSearchResultItems(String searchRequestResponse, SearchRequest searchRequest) {
                return Collections.emptyList();
            }

            @Override
            protected UriComponentsBuilder buildSearchUrl(SearchRequest searchRequest, Integer offset, Integer limit) {
                return UriComponentsBuilder.fromUriString("http://127.0.0.1");
            }

            @Override
            public NfoResult getNfo(String guid) {
                return null;
            }

            @Override
            protected String getAndStoreResultToDatabase(URI uri, IndexerApiAccessType apiAccessType) {
                return null;
            }
        };
        IndexerConfig config = new IndexerConfig();
        config.setName(name);
        indexer.initialize(config, new IndexerEntity(name));
        return indexer;
    }

    @Test
    void shouldRespectShorterRateLimitAfterUserReenabledIndexer() {
        testee.handleRateLimit(Duration.ofHours(1), "reason", IndexerApiAccessType.NZB);
        indexerConfig.setState(IndexerConfig.State.ENABLED);
        indexerConfig.setDisabledUntil(null);

        testee.handleRateLimit(Duration.ofSeconds(60), "reason", IndexerApiAccessType.NZB);

        assertThat(rateLimitedUntil(IndexerApiAccessType.SEARCH)).hasValueSatisfying(x -> assertThat(x).isBefore(Instant.now().plusSeconds(61)));
        assertThat(rateLimitedUntil(IndexerApiAccessType.NZB)).hasValueSatisfying(x -> assertThat(x).isBefore(Instant.now().plusSeconds(61)));
    }

    @Test
    void shouldNotHoldLockWhilePublishingEvents() {
        List<Boolean> lockHeld = new ArrayList<>();
        doAnswer(invocation -> lockHeld.add(Thread.holdsLock(Indexer.RATE_LIMITS))).when(eventPublisherMock).publishEvent(any(Object.class));
        doAnswer(invocation -> lockHeld.add(Thread.holdsLock(Indexer.RATE_LIMITS))).when(eventPublisherMock).publishEvent(any(ApplicationEvent.class));

        testee.handleFailure("reason", false, IndexerApiAccessType.SEARCH, null, IndexerAccessResult.CONNECTION_ERROR);
        testee.handleSuccess(IndexerApiAccessType.SEARCH, 0L);
        testee.handleRateLimit(null, "reason", IndexerApiAccessType.SEARCH);

        assertThat(lockHeld).containsExactly(false, false, false);
    }
}
