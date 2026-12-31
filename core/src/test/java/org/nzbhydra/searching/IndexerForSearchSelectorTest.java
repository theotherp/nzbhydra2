package org.nzbhydra.searching;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.internal.util.collections.Sets;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.SearchSourceRestriction;
import org.nzbhydra.config.SearchingConfig;
import org.nzbhydra.config.category.Category;
import org.nzbhydra.config.category.Category.Subtype;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.config.indexer.SearchModuleType;
import org.nzbhydra.config.mediainfo.MediaIdType;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.downloading.FileDownloadRepository;
import org.nzbhydra.indexers.Indexer;
import org.nzbhydra.indexers.IndexerApiAccessRepository;
import org.nzbhydra.indexers.IndexerEntity;
import org.nzbhydra.indexers.status.IndexerLimit;
import org.nzbhydra.indexers.status.IndexerLimitRepository;
import org.nzbhydra.mediainfo.InfoProvider;
import org.nzbhydra.searching.dtoseventsenums.SearchMessageEvent;
import org.nzbhydra.searching.searchrequests.SearchRequest;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@MockitoSettings(strictness = Strictness.LENIENT)
public class IndexerForSearchSelectorTest {

    @Mock
    private IndexerApiAccessRepository indexerApiAccessRepository;
    @Mock
    private FileDownloadRepository nzbDownloadRepository;
    @Mock
    private SearchModuleProvider searchModuleProviderMock;
    @Mock
    private Indexer indexer;
    private IndexerEntity indexerEntity = new IndexerEntity("indexer");
    @Mock
    private InfoProvider infoProviderMock;
    @Mock
    private SearchRequest searchRequest;
    private IndexerConfig indexerConfigMock = new IndexerConfig();
    @Mock
    private BaseConfig baseConfig;
    @Mock
    private ConfigProvider configProvider;
    @Mock
    private SearchingConfig searchingConfig;
    @Mock
    private ApplicationEventPublisher eventPublisher;
    @Mock
    private Category category;
    @Mock
    private EntityManager entityManagerMock;
    @Mock
    private Query queryMock;
    @Mock
    private IndexerLimitRepository indexerLimitRepositoryMock;


    private Map<Indexer, String> count;
    private final IndexerLimit indexerLimit = new IndexerLimit();

    private ListAppender<ILoggingEvent> logAppender;
    private ch.qos.logback.classic.Logger logbackLogger;

    @InjectMocks
    private IndexerForSearchSelector testee;

    @BeforeEach
    public void setUp() throws Exception {

        logAppender = new ListAppender<>();
        logAppender.start();
        logbackLogger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(IndexerForSearchSelector.class);
        logbackLogger.setLevel(Level.DEBUG);
        logbackLogger.addAppender(logAppender);

        count = new HashMap<>();
        when(searchModuleProviderMock.getIndexers()).thenReturn(Arrays.asList(indexer));
        when(configProvider.getBaseConfig()).thenReturn(baseConfig);
        when(indexer.getConfig()).thenReturn(indexerConfigMock);
        when(indexer.getName()).thenReturn("indexer");
        when(indexer.getIndexerEntity()).thenReturn(indexerEntity);
        when(baseConfig.getSearching()).thenReturn(searchingConfig);
        when(category.getName()).thenReturn("category");
        when(category.getSubtype()).thenReturn(Subtype.NONE);
        when(entityManagerMock.createNativeQuery(anyString())).thenReturn(queryMock);
        when(indexerLimitRepositoryMock.findByIndexer(any())).thenReturn(indexerLimit);
        when(searchRequest.meets(any())).thenCallRealMethod();
    }

    @AfterEach
    public void tearDown() {
        logbackLogger.detachAppender(logAppender);
        logbackLogger.setLevel(null);
        logAppender.stop();
    }

    private String getLastLoggedMessageContaining(String part) {
        return logAppender.list.stream()
            .map(ILoggingEvent::getFormattedMessage)
            .filter(x -> x.contains(part))
            .reduce((first, second) -> second)
            .orElseThrow(() -> new AssertionError("No log message containing '" + part + "' was logged. Logged: " + logAppender.list));
    }


    @Test
    void shouldCheckIfSelectedByUser() {
        when(searchModuleProviderMock.getIndexers()).thenReturn(Arrays.asList(indexer));
        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        when(searchRequest.getIndexers()).thenReturn(Optional.of(Sets.newSet("anotherIndexer")));

        assertThat(testee.checkIndexerSelected(indexer)).isFalse();

        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        assertThat(testee.checkIndexerSelected(indexer)).isFalse();

        when(searchRequest.getIndexers()).thenReturn(Optional.of(Sets.newSet("indexer")));

        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        assertTrue(testee.checkIndexerSelected(indexer));

        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        assertTrue(testee.checkIndexerSelected(indexer));
    }

    @Test
    void shouldNotUseBinsearchBecauseItIsCurrentlyNotSupported() {
        indexerConfigMock.setSearchModuleType(SearchModuleType.BINSEARCH);
        assertThat(testee.checkBinsearchNotSupported(indexer)).isFalse();
        assertThat(testee.notSelectedIndersWithReason).containsEntry(indexer, "Binsearch currently not supported");

        indexerConfigMock.setSearchModuleType(SearchModuleType.NEWZNAB);
        assertThat(testee.checkBinsearchNotSupported(indexer)).isTrue();
    }

    @Test
    void shouldCheckIfDisabledBySystem() {
        when(searchingConfig.isIgnoreTemporarilyDisabled()).thenReturn(false);

        indexerConfigMock.setState(IndexerConfig.State.ENABLED);
        indexerConfigMock.setDisabledUntil(null);
        assertTrue(testee.checkIndexerStatus(indexer));

        indexerConfigMock.setState(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        indexerConfigMock.setDisabledUntil(Instant.now().plus(1, ChronoUnit.DAYS).toEpochMilli());
        assertThat(testee.checkIndexerStatus(indexer)).isFalse();

        indexerConfigMock.setState(IndexerConfig.State.DISABLED_SYSTEM);
        assertThat(testee.checkIndexerStatus(indexer)).isFalse();
    }

    @Test
    void shouldCheckForCategory() {
        when(searchRequest.getCategory()).thenReturn(category);
        indexerConfigMock.setEnabledCategories(Collections.emptyList());

        assertTrue(testee.checkDisabledForCategory(indexer));

        indexerConfigMock.setEnabledCategories(Arrays.asList("anotherCategory"));
        assertThat(testee.checkDisabledForCategory(indexer)).isFalse();

        indexerConfigMock.setEnabledCategories(Arrays.asList(("category")));
        assertTrue(testee.checkDisabledForCategory(indexer));
    }

    @Test
    void shouldCheckForLoadLimiting() {
        indexerConfigMock.setLoadLimitOnRandom(null);
        assertTrue(testee.checkLoadLimiting(indexer));

        indexerConfigMock.setLoadLimitOnRandom(1);
        for (int i = 0; i < 50; i++) {
            assertTrue(testee.checkLoadLimiting(indexer));
        }

        indexerConfigMock.setLoadLimitOnRandom(2);
        int countNotPicked = 0;
        for (int i = 0; i < 500; i++) {
            countNotPicked += testee.checkLoadLimiting(indexer) ? 0 : 1;
        }
        assertTrue(countNotPicked > 0);
    }

    @Test
    void shouldIgnoreLoadLimitingForConcreteApiSearches() {
        // Set load limit to a value that would always block (very high number means almost never picked)
        indexerConfigMock.setLoadLimitOnRandom(1000000);

        // Without the setting enabled, load limiting should block most searches
        when(searchingConfig.isIgnoreLoadLimitingForConcreteApiSearches()).thenReturn(false);
        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        when(searchRequest.getIdentifiers()).thenReturn(Map.of(MediaIdType.IMDB, "tt1234567"));
        when(searchRequest.getQuery()).thenReturn(Optional.empty());

        int countNotPicked = 0;
        for (int i = 0; i < 100; i++) {
            countNotPicked += testee.checkLoadLimiting(indexer) ? 0 : 1;
        }
        assertThat(countNotPicked).isGreaterThan(0);

        // With the setting enabled and API source with identifiers, load limiting should be ignored
        when(searchingConfig.isIgnoreLoadLimitingForConcreteApiSearches()).thenReturn(true);
        for (int i = 0; i < 100; i++) {
            assertThat(testee.checkLoadLimiting(indexer)).isTrue();
        }

        // With the setting enabled and API source with query, load limiting should be ignored
        when(searchRequest.getIdentifiers()).thenReturn(Collections.emptyMap());
        when(searchRequest.getQuery()).thenReturn(Optional.of("test query"));
        for (int i = 0; i < 100; i++) {
            assertThat(testee.checkLoadLimiting(indexer)).isTrue();
        }

        // With the setting enabled but no identifiers and no query, load limiting should NOT be ignored
        when(searchRequest.getIdentifiers()).thenReturn(Collections.emptyMap());
        when(searchRequest.getQuery()).thenReturn(Optional.empty());
        countNotPicked = 0;
        for (int i = 0; i < 100; i++) {
            countNotPicked += testee.checkLoadLimiting(indexer) ? 0 : 1;
        }
        assertThat(countNotPicked).isGreaterThan(0);

        // With the setting enabled but INTERNAL source, load limiting should NOT be ignored by this feature
        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        when(searchRequest.getIdentifiers()).thenReturn(Map.of(MediaIdType.IMDB, "tt1234567"));
        when(searchingConfig.isIgnoreLoadLimitingForInternalSearches()).thenReturn(false);
        countNotPicked = 0;
        for (int i = 0; i < 100; i++) {
            countNotPicked += testee.checkLoadLimiting(indexer) ? 0 : 1;
        }
        assertThat(countNotPicked).isGreaterThan(0);
    }

    @Test
    void shouldCheckContext() {
        when(searchModuleProviderMock.getIndexers()).thenReturn(Arrays.asList(indexer));
        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        indexerConfigMock.setEnabledForSearchSource(SearchSourceRestriction.API);

        assertThat(testee.checkSearchSource(indexer)).isFalse();

        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        assertTrue(testee.checkSearchSource(indexer));
    }

    @Test
    void shouldCheckIdConversion() {
        Set<MediaIdType> supported = Sets.newSet(MediaIdType.TVMAZE, MediaIdType.TVDB);
        Set<MediaIdType> provided = Sets.newSet(MediaIdType.TVMAZE);

        when(searchRequest.getQuery()).thenReturn(Optional.empty());
        when(infoProviderMock.canConvertAny(provided, supported)).thenReturn(true);
        assertTrue(testee.checkSearchId(indexer));

        //Search ID doesn't matter if a query is provided
        when(searchRequest.getQuery()).thenReturn(Optional.of("a query"));
        when(infoProviderMock.canConvertAny(provided, supported)).thenReturn(false);
        assertTrue(testee.checkSearchId(indexer));

        //When no IDs are provided and no query is provided the ID check should be successful (might be an update query)
        provided = new HashSet<>();
        when(searchRequest.getQuery()).thenReturn(Optional.empty());
        verify(infoProviderMock, never()).canConvertAny(provided, supported);
        assertTrue(testee.checkSearchId(indexer));
    }

    @Test
    void shouldIgnoreHitLimitIfNotYetReached() {
        indexerConfigMock.setHitLimit(10);
        when(queryMock.getResultList()).thenReturn(Collections.emptyList());
        boolean result = testee.checkIndexerHitLimit(indexer);
        assertTrue(result);
        verify(entityManagerMock).createNativeQuery(anyString());
    }

    @Test
    void shouldFollowApiHitLimitRollingTimeWindowUsingAccessHistory() {
        //Last access was yesterday afternoon, next possible hit should be today at afternoon
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimit(1);
        indexerConfigMock.setHitLimitResetTime(null);
        when(queryMock.getResultList()).thenReturn(Arrays.asList(Timestamp.from(firstAccess)));
        boolean result = testee.checkIndexerHitLimit(indexer);
        assertThat(result).isFalse();
        verify(entityManagerMock).createNativeQuery(anyString());
    }

    @Test
    void shouldFollowApiHitLimitFixedResetTimeLaterUsingAccessHistoryAboveLimit() {
        //Last access was yesterday afternoon, fixed reset time is later today, should allow then
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimit(1);
        indexerConfigMock.setHitLimitResetTime(12);
        when(queryMock.getResultList()).thenReturn(Arrays.asList(Timestamp.from(firstAccess)));
        boolean result = testee.checkIndexerHitLimit(indexer);
        assertThat(result).isFalse();
        verify(entityManagerMock).createNativeQuery(anyString());
    }

    @Test
    void shouldFollowApiHitLimitFixedResetTimeLaterUsingAccessHistoryBelowLimit() {
        //Last access was yesterday afternoon, fixed reset time is later today, should allow then
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimit(2);
        indexerConfigMock.setHitLimitResetTime(12);
        when(queryMock.getResultList()).thenReturn(Arrays.asList(Timestamp.from(firstAccess)));
        boolean result = testee.checkIndexerHitLimit(indexer);
        assertTrue(result);
        verify(entityManagerMock).createNativeQuery(anyString());
    }

    @Test
    void shouldFollowApiHitLimitFixedResetTimeReachedUsingAccessHistoryA() {
        //Last access was yesterday afternoon, fixed reset time was today, should allow
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimit(1);
        indexerConfigMock.setHitLimitResetTime(6);
        when(queryMock.getResultList()).thenReturn(Arrays.asList(Timestamp.from(firstAccess)));
        boolean result = testee.checkIndexerHitLimit(indexer);
        assertTrue(result);
        verify(entityManagerMock).createNativeQuery(anyString());
    }

    @Test
    void shouldFollowApiHitLimitUsingApiHitsAndOldestHitAboveLimit() {
        //Last access was yesterday afternoon, next possible hit should be today at afternoon
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimit(1);
        indexerLimit.setApiHits(1);
        indexerLimit.setOldestApiHit(firstAccess);

        boolean result = testee.checkIndexerHitLimit(indexer);
        assertThat(result).isFalse();
        verify(entityManagerMock, never()).createNativeQuery(anyString());
    }

    @Test
    void shouldFollowApiHitLimitUsingApiHitsAndOldestHitOlderThanOneDay() {
        //Last access was yesterday afternoon, next possible hit should be today at afternoon
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-11T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimit(1);
        indexerLimit.setApiHits(1);
        indexerLimit.setOldestApiHit(firstAccess);

        boolean result = testee.checkIndexerHitLimit(indexer);
        assertTrue(result);
        verify(entityManagerMock, never()).createNativeQuery(anyString());
    }

    @Test
    void shouldFollowApiHitLimitUsingApiHitsAndOldestHitBelowlimit() {
        //Last access was yesterday afternoon, next possible hit should be today at afternoon
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimit(2);
        indexerLimit.setApiHits(1);
        indexerLimit.setOldestApiHit(firstAccess);

        boolean result = testee.checkIndexerHitLimit(indexer);
        assertTrue(result);
        verify(entityManagerMock, never()).createNativeQuery(anyString());
    }

    @Test
    void shouldPreferApiResultOldestHitOverHistory() {
        //Last access was yesterday afternoon, next possible hit should be today at afternoon
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        //A while ago
        Instant oldestHitDatabase = Instant.parse("2021-01-01T16:00:00.000Z");
        Instant oldestHitApiResult = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimit(1);
        indexerLimit.setApiHits(1);
        when(queryMock.getResultList()).thenReturn(Arrays.asList(Timestamp.from(oldestHitDatabase)));
        indexerLimit.setOldestApiHit(oldestHitApiResult);

        boolean result = testee.checkIndexerHitLimit(indexer);
        assertThat(result).isFalse();
        verify(entityManagerMock, never()).createNativeQuery(anyString());
    }

    @Test
    void shouldFollowApiHitLimitUsingApiHitsFromResponsAndOldestHitFromHistory() {
        //Last access was yesterday afternoon, next possible hit should be today at afternoon
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimit(1);
        indexerLimit.setApiHits(1);
        when(queryMock.getResultList()).thenReturn(Arrays.asList(Timestamp.from(firstAccess)));

        boolean result = testee.checkIndexerHitLimit(indexer);

        assertThat(result).isFalse();
        verify(entityManagerMock).createNativeQuery(anyString());
    }

    @Test
    void shouldIgnoreDownloadLimitIfNotYetReachedUsingAccessHistory() {
        indexerConfigMock.setDownloadLimit(10);
        when(queryMock.getResultList()).thenReturn(Arrays.asList(Timestamp.from(Instant.now().minus(10, ChronoUnit.MILLIS))));
        boolean result = testee.checkIndexerHitLimit(indexer);
        assertTrue(result);
    }

    @Test
    void shouldPreferConfiguredDownloadLimitOverCachedApiLimit() {
        Instant currentTime = Instant.parse("2026-04-20T04:00:00.000Z");
        Instant oldestDownload = Instant.parse("2026-04-19T05:49:21.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setDownloadLimit(100);
        indexerLimit.setDownloadLimit(2);
        indexerLimit.setDownloads(2);
        indexerLimit.setOldestDownload(oldestDownload);

        boolean result = testee.checkIndexerHitLimit(indexer);

        assertThat(result).isTrue();
        verify(entityManagerMock, never()).createNativeQuery(anyString());
    }

    @Test
    void shouldNotSelectIndexerSilentlyIfLimitIsReachedButNoAccessTimeIsKnown() {
        //Indexer reports as many hits as are allowed but neither it nor the access history knows when the oldest of
        //them was made, so the indexer is not used but no reason or message can be given
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setName("indexer");
        indexerConfigMock.setHitLimit(1);
        indexerLimit.setApiHits(1);
        indexerLimit.setOldestApiHit(null);
        when(queryMock.getResultList()).thenReturn(Collections.emptyList());

        boolean result = testee.checkIndexerHitLimit(indexer);

        assertThat(result).isFalse();
        assertThat(testee.notSelectedIndersWithReason).isEmpty();
        verify(eventPublisher, never()).publishEvent(any(SearchMessageEvent.class));
        assertThat(getLastLoggedMessageContaining("we have no results in list"))
            .isEqualTo("Indexer indexer. Current hits 1 exceeds limit 1 but we have no results in list. We'll have to allow it");
    }

    @Test
    void shouldReportReasonAndNextPossibleHitWhenApiHitLimitIsReachedAccordingToAccessHistory() {
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setName("indexer");
        indexerConfigMock.setHitLimit(1);
        indexerConfigMock.setHitLimitResetTime(null);
        when(queryMock.getResultList()).thenReturn(Arrays.asList(Timestamp.from(firstAccess)));

        boolean result = testee.checkIndexerHitLimit(indexer);

        assertThat(result).isFalse();
        assertThat(testee.notSelectedIndersWithReason).containsEntry(indexer, "API hit limit reached");
        verify(eventPublisher).publishEvent(any(SearchMessageEvent.class));
        assertThat(getLastLoggedMessageContaining("allowed API hits"))
            .isEqualTo("Not using indexer because all 1 allowed API hits were already made. The next API hit should be possible at 2021-01-13T16:00:00Z");
    }

    @Test
    void shouldReportReasonAndNextPossibleDownloadWhenDownloadLimitIsReachedAccordingToIndexerStatus() {
        Instant currentTime = Instant.parse("2026-04-20T04:00:00.000Z");
        Instant oldestDownload = Instant.parse("2026-04-19T05:49:21.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setName("indexer");
        indexerConfigMock.setDownloadLimit(2);
        indexerLimit.setDownloads(2);
        indexerLimit.setOldestDownload(oldestDownload);

        boolean result = testee.checkIndexerHitLimit(indexer);

        assertThat(result).isFalse();
        assertThat(testee.notSelectedIndersWithReason).containsEntry(indexer, "download limit reached");
        verify(eventPublisher).publishEvent(any(SearchMessageEvent.class));
        verify(entityManagerMock, never()).createNativeQuery(anyString());
        assertThat(getLastLoggedMessageContaining("allowed downloads"))
            .isEqualTo("Not using indexer because all 2 allowed downloads were already made. The next download should be possible at 2026-04-20T05:49:21Z");
    }

    @Test
    void shouldAllowAccessWhenOldestAccessIsBeforeComparisonTime() {
        //Hit limit is reached but the oldest of the hits is older than the reset time, so a new hit is possible
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-12T16:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setName("indexer");
        indexerConfigMock.setHitLimit(1);
        indexerConfigMock.setHitLimitResetTime(6);
        when(queryMock.getResultList()).thenReturn(Arrays.asList(Timestamp.from(firstAccess)));

        boolean result = testee.checkIndexerHitLimit(indexer);

        assertTrue(result);
        assertThat(testee.notSelectedIndersWithReason).isEmpty();
        verify(eventPublisher, never()).publishEvent(any(SearchMessageEvent.class));
        assertThat(getLastLoggedMessageContaining("Allowing access"))
            .isEqualTo("Indexer indexer. oldest access from API 2021-01-12T16:00:00Z is before 2021-01-13T06:00:00Z. Allowing access");
    }

    @Test
    void shouldNameTheIndexerAndTheSearchTypeInTheRightOrderWhenSearchTypeIsNotSupported() {
        when(searchRequest.getSearchType()).thenReturn(SearchType.BOOK);
        doReturn(false).when(searchRequest).meets(any());

        assertThat(testee.checkSearchType(indexer)).isFalse();

        assertThat(testee.notSelectedIndersWithReason).containsEntry(indexer, "Search type not supported");
        assertThat(getLastLoggedMessageContaining("Not using"))
            .isEqualTo("Not using indexer because the search uses type BOOK which the indexer can't handle and query generation is disabled");
    }

    @Test
    void shouldCalculateNextHitWithRollingTimeWindows() throws Exception {
        //First access was at 05:38, hit limit reset time is 10:00, now it's 09:00, next possible hit tomorrow at 05:38
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-13T05:38:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimitResetTime(null);

        Instant nextHit = testee.calculateNextPossibleHit(indexerConfigMock, firstAccess).toInstant(ZoneOffset.UTC);

        assertThat(nextHit).isEqualTo(Instant.parse("2021-01-14T05:38:00.000Z"));
    }

    @Test
    void shouldOnlyUseTorznabIndexersForTorrentSearches() throws Exception {
        indexerConfigMock.setSearchModuleType(SearchModuleType.NEWZNAB);
        when(searchRequest.getDownloadType()).thenReturn(DownloadType.TORRENT);
        assertFalse(testee.checkTorznabOnlyUsedForTorrentOrInternalSearches(indexer), "Only torznab indexers should be used for torrent searches");

        indexerConfigMock.setSearchModuleType(SearchModuleType.TORZNAB);
        when(searchRequest.getDownloadType()).thenReturn(DownloadType.TORRENT);
        assertTrue(testee.checkTorznabOnlyUsedForTorrentOrInternalSearches(indexer), "Torznab indexers should be used for torrent searches");

        indexerConfigMock.setSearchModuleType(SearchModuleType.TORZNAB);
        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        when(searchRequest.getDownloadType()).thenReturn(DownloadType.NZB);
        assertTrue(testee.checkTorznabOnlyUsedForTorrentOrInternalSearches(indexer), "Torznab indexers should be selected for internal NZB searches");

        indexerConfigMock.setSearchModuleType(SearchModuleType.TORZNAB);
        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        when(searchRequest.getDownloadType()).thenReturn(DownloadType.NZB);
        assertFalse(testee.checkTorznabOnlyUsedForTorrentOrInternalSearches(indexer), "Torznab indexers should not be selected for API NZB searches");
    }

    @Test
    void shouldCalculateNextHitWithFixedResetTime() {
        //First access was at 05:38, hit limit reset time is 10:00, now it's 09:00, next possible hit today at 10:00
        Instant currentTime = Instant.parse("2021-01-13T09:00:00.000Z");
        Instant firstAccess = Instant.parse("2021-01-13T05:38:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimitResetTime(10);

        Instant nextHit = testee.calculateNextPossibleHit(indexerConfigMock, firstAccess).toInstant(ZoneOffset.UTC);

        assertThat(nextHit).isEqualTo(Instant.parse("2021-01-13T10:00:00.000Z"));

        //First access was at 05:38, hit limit reset time is 10:00, now it's 14:00, next possible hit tomorrow at 04:00
        currentTime = Instant.parse("2021-01-13T14:00:00.000Z");
        testee.clock = Clock.fixed(currentTime, ZoneId.of("UTC"));
        indexerConfigMock.setHitLimitResetTime(4);

        nextHit = testee.calculateNextPossibleHit(indexerConfigMock, firstAccess).toInstant(ZoneOffset.UTC);

        assertThat(nextHit).isEqualTo(Instant.parse("2021-01-14T04:00:00.000Z"));
    }


    @Test
    void shouldHonorSchedule() throws Exception {
        testee.clock = Clock.fixed(Instant.ofEpochSecond(1512974083), ZoneId.of("UTC")); //Monday, December 11, 2017 6:34:43 AM
        assertTrue(testee.isInTime("mo"));
        assertTrue(testee.isInTime("mo-tu"));
        assertTrue(testee.isInTime("mo-su"));
        assertTrue(testee.isInTime("tu-mo"));
        assertThat(testee.isInTime("tu")).isFalse();
        assertThat(testee.isInTime("tu-we")).isFalse();

        assertTrue(testee.isInTime("mo6"));
        assertTrue(testee.isInTime("mo6-10"));
        assertTrue(testee.isInTime("mo6-23"));
        assertTrue(testee.isInTime("mo1-10"));
        assertThat(testee.isInTime("mo1-5")).isFalse();
        assertThat(testee.isInTime("mo7-23")).isFalse();
        assertTrue(testee.isInTime("mo22-8"));
        assertThat(testee.isInTime("mo22-5")).isFalse();

        assertTrue(testee.isInTime("mo-tu6"));
        assertTrue(testee.isInTime("mo-tu6-10"));
        assertThat(testee.isInTime("mo-tu1-2")).isFalse();
        assertThat(testee.isInTime("tu-we6")).isFalse();
        assertThat(testee.isInTime("tu-we6-10")).isFalse();

        assertTrue(testee.isInTime("6"));
        assertTrue(testee.isInTime("6-10"));
        assertThat(testee.isInTime("7-10")).isFalse();
        assertTrue(testee.isInTime("10-7"));

        indexerConfigMock.setSchedule(Arrays.asList("tu-we6", "mo"));
        assertTrue(testee.checkSchedule(indexer));

        indexerConfigMock.setSchedule(Arrays.asList("tu-we6"));
        assertThat(testee.checkSchedule(indexer)).isFalse();

        testee.clock = Clock.fixed(Instant.ofEpochSecond(1513412203), ZoneId.of("UTC")); //Saturday, December 16, 2017 8:16:43 AM
        assertTrue(testee.isInTime("fr-sa"));
        assertTrue(testee.isInTime("mo-sa"));
    }

    @Test
    void shouldTellThatIndexerIsRateLimited() {
        indexerConfigMock.setState(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
        indexerConfigMock.setConfigComplete(true);
        indexerConfigMock.setDisabledUntil(Instant.now().plusSeconds(60).toEpochMilli());
        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        assertThat(testee.checkInternalAndNotEvenShown(indexer)).isFalse();

        when(indexer.getRateLimitedUntil(any())).thenReturn(Optional.of(Instant.now().plusSeconds(60)));

        assertThat(testee.checkInternalAndNotEvenShown(indexer)).isTrue();
        assertThat(testee.checkIndexerStatus(indexer)).isFalse();
        assertThat(testee.notSelectedIndersWithReason).containsEntry(indexer, "Rate limited by the indexer");
    }
}
