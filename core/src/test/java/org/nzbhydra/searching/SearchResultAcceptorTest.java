package org.nzbhydra.searching;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.google.common.collect.HashMultiset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.SearchSourceRestriction;
import org.nzbhydra.config.SearchingConfig;
import org.nzbhydra.config.category.Category;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.config.indexer.SearchModuleType;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.indexers.Indexer;
import org.nzbhydra.indexers.IndexerEntity;
import org.nzbhydra.indexers.Newznab;
import org.nzbhydra.searching.dtoseventsenums.SearchResultItem;
import org.nzbhydra.searching.searchrequests.InternalData;
import org.nzbhydra.searching.searchrequests.SearchRequest;
import org.slf4j.LoggerFactory;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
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
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@MockitoSettings(strictness = Strictness.LENIENT)
public class SearchResultAcceptorTest {

    @Mock
    private BaseConfig baseConfig;
    private SearchResultItem item;
    @Mock
    private SearchingConfig searchingConfig;
    @Mock
    private SearchRequest searchRequest;
    @Mock
    private IndexerConfig indexerConfig;
    @Mock
    private ConfigProvider configProvider;
    private InternalData internalData = new InternalData();
    private Category category = new Category();

    @InjectMocks
    private SearchResultAcceptor testee = new SearchResultAcceptor();

    @BeforeEach
    public void setUp() throws Exception {

        when(configProvider.getBaseConfig()).thenReturn(baseConfig);
        when(baseConfig.getSearching()).thenReturn(searchingConfig);
        when(searchingConfig.isIgnorePassworded()).thenReturn(false);
        when(indexerConfig.getHost()).thenReturn("someHost");
        when(searchRequest.getInternalData()).thenReturn(internalData);
        when(searchRequest.getCategory()).thenReturn(category);
        item = new SearchResultItem();
        item.setCategory(category);
        when(searchRequest.meets(any())).thenCallRealMethod();
    }

    @Test
    void shouldCheckForRequiredWords() throws Exception {
        internalData.getRequiredWords().clear();
        internalData.getRequiredWords().add("abc.def");
        item.setTitle("abc.def ghi");
        assertIsAccepted(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("abc.DEF ghi");
        assertIsAccepted(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("abc.dEF ghi");
        assertIsAccepted(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("abcdef ghi");
        assertIsRejected(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("abc def ghi");
        assertIsRejected(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));

        internalData.getRequiredWords().clear();
        internalData.getRequiredWords().add("abc");
        item.setTitle("abc def ghi");
        assertIsAccepted(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("abc.def ghi");
        assertIsAccepted(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("abcdef ghi");
        assertIsRejected(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("def ghi");
        assertIsRejected(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));

        internalData.getRequiredWords().add("def");
        item.setTitle("abc def ghi");
        assertIsAccepted(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("abc de");
        assertIsRejected(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));

        internalData.getRequiredWords().add("def");
        item.setTitle("abc def ghi");
        assertIsAccepted(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("abc DEF ghi");
        assertIsAccepted(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
        item.setTitle("abc dEF ghi");
        assertIsAccepted(testee.checkRequiredWords(HashMultiset.create(), internalData.getRequiredWords(), item, null, new HashMap<>()));
    }


    @Test
    void shouldCheckForForbiddenWords() throws Exception {
        internalData.getForbiddenWords().clear();
        internalData.getForbiddenWords().add("abc.def");
        item.setTitle("abc.def ghi");
        assertIsRejected(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
        item.setTitle("abc.DEF ghi");
        assertIsRejected(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
        item.setTitle("abc.dEF ghi");
        assertIsRejected(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));

        item.setTitle("abcdef ghi");
        assertIsAccepted(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
        item.setTitle("abc def ghi");
        assertIsAccepted(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));


        internalData.getForbiddenWords().clear();
        internalData.getForbiddenWords().add("abc");
        item.setTitle("abc def ghi");
        assertIsRejected(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
        item.setTitle("ABC def ghi");
        assertIsRejected(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
        item.setTitle("aBC def ghi");
        assertIsRejected(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
        item.setTitle("abcdef ghi");
        assertIsAccepted(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
        item.setTitle("def ghi");
        assertIsAccepted(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));

        internalData.getForbiddenWords().clear();
        internalData.getForbiddenWords().add(".DV.");
        item.setTitle("Hello.DV.1080p");
        assertIsRejected(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
        item.setTitle("Hello.DVD.1080p");
        assertIsAccepted(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));

        internalData.getForbiddenWords().clear();
        internalData.getForbiddenWords().add("DV");
        item.setTitle("Hello.DV.1080p");
        assertIsRejected(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
        item.setTitle("Hello.DVD.1080p");
        assertIsAccepted(testee.checkForForbiddenWords(indexerConfig, HashMultiset.create(), internalData.getForbiddenWords(), item, null, new HashMap<>()));
    }

    @Test
    void shouldCheckForPassword() throws Exception {
        when(searchingConfig.isIgnorePassworded()).thenReturn(false);
        SearchResultItem item = new SearchResultItem();

        item.setPassworded(false);
        assertIsAccepted(testee.checkForPassword(HashMultiset.create(), item));

        item.setPassworded(true);
        assertIsAccepted(testee.checkForPassword(HashMultiset.create(), item));

        when(searchingConfig.isIgnorePassworded()).thenReturn(true);
        item.setPassworded(false);
        assertIsAccepted(testee.checkForPassword(HashMultiset.create(), item));

        item.setPassworded(true);
        assertIsRejected(testee.checkForPassword(HashMultiset.create(), item));
    }

    @Test
    void shouldCheckForAge() {
        when(searchRequest.getMinage()).thenReturn(Optional.of(10));
        when(searchRequest.getMaxage()).thenReturn(Optional.of(100));
        SearchResultItem item = new SearchResultItem();

        item.setPubDate(Instant.now().minus(20, ChronoUnit.DAYS));
        assertIsAccepted(testee.checkForAge(searchRequest, HashMultiset.create(), item));

        item.setPubDate(Instant.now().minus(5, ChronoUnit.DAYS));
        assertIsRejected(testee.checkForAge(searchRequest, HashMultiset.create(), item));

        item.setPubDate(Instant.now().plus(105, ChronoUnit.DAYS));
        assertIsRejected(testee.checkForAge(searchRequest, HashMultiset.create(), item));
    }

    @Test
    void shouldCheckForSize() {
        when(searchRequest.getMinsize()).thenReturn(Optional.of(10));
        when(searchRequest.getMaxsize()).thenReturn(Optional.of(100));
        SearchResultItem item = new SearchResultItem();
        item.setCategory(category);

        item.setSize(50 * 1024 * 1024L);
        assertIsAccepted(testee.checkForSize(searchRequest, HashMultiset.create(), item));

        item.setSize(5 * 1024 * 1024L);
        assertIsRejected(testee.checkForSize(searchRequest, HashMultiset.create(), item));

        item.setSize(105 * 1024 * 1024L);
        assertIsRejected(testee.checkForSize(searchRequest, HashMultiset.create(), item));

        //Apply limits for API searches
        when(searchRequest.getMinsize()).thenReturn(Optional.empty());
        when(searchRequest.getMaxsize()).thenReturn(Optional.empty());

        category.setMaxSizePreset(1);
        category.setApplySizeLimitsToApi(true);
        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        assertIsRejected(testee.checkForSize(searchRequest, HashMultiset.create(), item));
        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        assertIsAccepted(testee.checkForSize(searchRequest, HashMultiset.create(), item));

        category.setMinSizePreset(null);
        category.setMinSizePreset(200);
        category.setApplySizeLimitsToApi(true);
        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        assertIsRejected(testee.checkForSize(searchRequest, HashMultiset.create(), item));
        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        assertIsAccepted(testee.checkForSize(searchRequest, HashMultiset.create(), item));
    }

    @Test
    void shouldCheckForForbiddenPoster() {
        when(searchingConfig.getForbiddenPosters()).thenReturn(Arrays.asList("spammer"));

        item.setPoster("niceGuy");
        assertIsAccepted(testee.checkForForbiddenPoster(HashMultiset.create(), item));

        item.setPoster(null);
        assertIsAccepted(testee.checkForForbiddenPoster(HashMultiset.create(), item));

        item.setPoster("spammer");
        assertIsRejected(testee.checkForForbiddenPoster(HashMultiset.create(), item));

        when(searchingConfig.getForbiddenPosters()).thenReturn(Arrays.asList());
        assertIsAccepted(testee.checkForForbiddenPoster(HashMultiset.create(), item));
    }

    @Test
    void shouldCheckForForbiddenGroup() {
        when(searchingConfig.getForbiddenGroups()).thenReturn(Arrays.asList("spammergroup"));

        item.setGroup("niceGroup");
        assertIsAccepted(testee.checkForForbiddenGroup(HashMultiset.create(), item));

        item.setGroup(null);
        assertIsAccepted(testee.checkForForbiddenGroup(HashMultiset.create(), item));

        item.setGroup("spammergroup");
        assertIsRejected(testee.checkForForbiddenGroup(HashMultiset.create(), item));

        when(searchingConfig.getForbiddenGroups()).thenReturn(Collections.emptyList());
        assertIsAccepted(testee.checkForForbiddenGroup(HashMultiset.create(), item));
    }

    @Test
    void shouldCheckForForbiddenCategory() {
        category.setIgnoreResultsFrom(SearchSourceRestriction.BOTH);

        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        assertIsRejected(testee.checkForCategoryShouldBeIgnored(searchRequest, HashMultiset.create(), item));
        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        assertIsRejected(testee.checkForCategoryShouldBeIgnored(searchRequest, HashMultiset.create(), item));

        category.setIgnoreResultsFrom(SearchSourceRestriction.API);

        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        assertIsAccepted(testee.checkForCategoryShouldBeIgnored(searchRequest, HashMultiset.create(), item));
        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        assertIsRejected(testee.checkForCategoryShouldBeIgnored(searchRequest, HashMultiset.create(), item));

        category.setIgnoreResultsFrom(SearchSourceRestriction.INTERNAL);

        when(searchRequest.getSource()).thenReturn(SearchSource.INTERNAL);
        assertIsRejected(testee.checkForCategoryShouldBeIgnored(searchRequest, HashMultiset.create(), item));
        when(searchRequest.getSource()).thenReturn(SearchSource.API);
        assertIsAccepted(testee.checkForCategoryShouldBeIgnored(searchRequest, HashMultiset.create(), item));
    }

    @Test
    void shouldCheckForCategoryDisabledForIndexer() {
        Indexer indexer = new Newznab();
        indexer.initialize(indexerConfig, new IndexerEntity());
        item.setIndexer(indexer);

        //All categories enabled
        when(indexerConfig.getEnabledCategories()).thenReturn(Collections.emptyList());
        assertIsAccepted(testee.checkForCategoryDisabledForIndexer(searchRequest, HashMultiset.create(), item));

        //Used category enabled
        when(indexerConfig.getEnabledCategories()).thenReturn(Arrays.asList(category.getName()));
        assertIsAccepted(testee.checkForCategoryDisabledForIndexer(searchRequest, HashMultiset.create(), item));

        //Only other category enabled
        when(indexerConfig.getEnabledCategories()).thenReturn(Arrays.asList("Other"));
        assertIsRejected(testee.checkForCategoryDisabledForIndexer(searchRequest, HashMultiset.create(), item));
    }

    @Test
    void shouldCheckRegexes() {
        item.setTitle("aabccd");
        assertIsAccepted(testee.checkRegexes(item, HashMultiset.create(), "", "", new HashMap<>()));
        assertIsAccepted(testee.checkRegexes(item, HashMultiset.create(), "a+b", "", new HashMap<>()));
        assertIsAccepted(testee.checkRegexes(item, HashMultiset.create(), "", "", new HashMap<>()));
        assertIsRejected(testee.checkRegexes(item, HashMultiset.create(), "a+b", "c+d", new HashMap<>()));
        assertIsRejected(testee.checkRegexes(item, HashMultiset.create(), "", "c+d", new HashMap<>()));

        item.setTitle("My.favorite.Show.s01e03.720p.HDTV.mkv");
        assertIsAccepted(testee.checkRegexes(item, HashMultiset.create(), "720p.HDTV", "", new HashMap<>()));
        assertIsAccepted(testee.checkRegexes(item, HashMultiset.create(), "", "SDTV", new HashMap<>()));
        assertIsRejected(testee.checkRegexes(item, HashMultiset.create(), "", "720p.HDTV", new HashMap<>()));
        assertIsRejected(testee.checkRegexes(item, HashMultiset.create(), "Show", "720p.HDTV", new HashMap<>()));

        item.setTitle("My.favorite.camera.Show.s01e03.720p.HDTV.mkv");
        assertIsAccepted(testee.checkRegexes(item, HashMultiset.create(), "", "\\.(SDTV|CAM)\\.", new HashMap<>()));
        assertIsAccepted(testee.checkRegexes(item, HashMultiset.create(), "(720p|1080p).*.mkv$", "", new HashMap<>()));
        item.setTitle("My.favorite.camera.Show.s01e03.720p.HDTV.avi");
        assertIsRejected(testee.checkRegexes(item, HashMultiset.create(), "(720p|1080p).*.mkv$", "", new HashMap<>()));
        item.setTitle("My.movie.about.mkv.avi");
        assertIsRejected(testee.checkRegexes(item, HashMultiset.create(), "\\.mkv$", "", new HashMap<>()));
    }

    @Test
    void shouldCompileRegexOnceAndReuseItForSeveralItems() {
        Map<String, Pattern> regexCache = new HashMap<>();
        SearchResultItem matchingItem = new SearchResultItem();
        matchingItem.setTitle("My.favorite.Show.s01e03.720P.HDTV.mkv");
        SearchResultItem otherItem = new SearchResultItem();
        otherItem.setTitle("My.favorite.Show.s01e03.1080p.WEB.mkv");
        HashMultiset<String> reasonsForRejection = HashMultiset.create();

        assertThat(testee.checkRegexes(matchingItem, reasonsForRejection, "720p", "", regexCache)).isTrue();
        Pattern compiledPattern = regexCache.get("720p");
        assertThat(testee.checkRegexes(otherItem, reasonsForRejection, "720p", "", regexCache)).isFalse();

        assertThat(regexCache).containsOnlyKeys("720p");
        assertThat(regexCache.get("720p")).isSameAs(compiledPattern);
        assertThat(compiledPattern.flags()).isEqualTo(Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
        assertThat(reasonsForRejection.count("Required regex doesn't match")).isEqualTo(1);
    }

    @Test
    void shouldApplyConfiguredRegexToEveryItemOfOneRun() {
        Indexer<?> indexerMock = prepareForAcceptanceRun();
        when(searchingConfig.getApplyRestrictions()).thenReturn(SearchSourceRestriction.BOTH);
        when(searchingConfig.getForbiddenRegex()).thenReturn(Optional.of("\\.cam\\."));
        Category regexCategory = new Category("regex");
        regexCategory.setIgnoreResultsFrom(SearchSourceRestriction.NONE);
        regexCategory.setApplyRestrictionsType(SearchSourceRestriction.BOTH);
        regexCategory.setRequiredRegex("720p");
        List<SearchResultItem> items = List.of(
            fillItem(new SearchResultItem(), "Show.s01e01.720p.CAM.mkv", indexerMock, regexCategory),
            fillItem(new SearchResultItem(), "Show.s01e02.720p.HDTV.mkv", indexerMock, regexCategory),
            fillItem(new SearchResultItem(), "Show.s01e03.1080p.HDTV.mkv", indexerMock, regexCategory),
            fillItem(new SearchResultItem(), "Show.s01e04.720p.WEB.mkv", indexerMock, regexCategory)
        );
        SearchRequest request = new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100);

        SearchResultAcceptor.AcceptorResult result = testee.acceptResults(items, request, indexerConfig);

        assertThat(result.getAcceptedResults()).extracting(SearchResultItem::getTitle)
            .containsExactly("Show.s01e02.720p.HDTV.mkv", "Show.s01e04.720p.WEB.mkv");
        assertThat(result.getReasonsForRejection().count("Forbidden regex matches")).isEqualTo(1);
        assertThat(result.getReasonsForRejection().count("Required regex doesn't match")).isEqualTo(1);
    }

    @Test
    void shouldStillFailOnInvalidRegex() {
        Indexer<?> indexerMock = prepareForAcceptanceRun();
        when(searchingConfig.getApplyRestrictions()).thenReturn(SearchSourceRestriction.BOTH);
        when(searchingConfig.getRequiredRegex()).thenReturn(Optional.of("(unclosed"));
        Category regexCategory = new Category("regex");
        regexCategory.setIgnoreResultsFrom(SearchSourceRestriction.NONE);
        regexCategory.setApplyRestrictionsType(SearchSourceRestriction.NONE);
        List<SearchResultItem> items = List.of(fillItem(new SearchResultItem(), "Show.s01e01.720p.mkv", indexerMock, regexCategory));
        SearchRequest request = new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100);

        assertThatThrownBy(() -> testee.acceptResults(items, request, indexerConfig)).isInstanceOf(PatternSyntaxException.class);
    }

    @Test
    void shouldKeepTheIndexersOrderOfAcceptedResults() {
        Indexer<?> indexerMock = prepareForAcceptanceRun();
        when(searchingConfig.getApplyRestrictions()).thenReturn(SearchSourceRestriction.NONE);
        Category orderCategory = new Category("order");
        orderCategory.setIgnoreResultsFrom(SearchSourceRestriction.NONE);
        orderCategory.setApplyRestrictionsType(SearchSourceRestriction.NONE);
        List<SearchResultItem> items = new ArrayList<>();
        List<String> expectedTitles = new ArrayList<>();
        for (int i = 50; i > 0; i--) {
            String title = "result number " + i;
            items.add(fillItem(new SearchResultItem(), title, indexerMock, orderCategory));
            expectedTitles.add(title);
        }
        SearchRequest request = new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100);

        SearchResultAcceptor.AcceptorResult result = testee.acceptResults(items, request, indexerConfig);

        assertThat(result.getAcceptedResults()).extracting(SearchResultItem::getTitle).containsExactlyElementsOf(expectedTitles);
    }

    private Indexer<?> prepareForAcceptanceRun() {
        when(searchingConfig.getLanguagesToKeep()).thenReturn(Collections.emptyList());
        when(indexerConfig.getEnabledCategories()).thenReturn(Collections.emptyList());
        when(indexerConfig.getName()).thenReturn("indexer");
        Indexer<?> indexerMock = mock(Newznab.class);
        when(indexerMock.getConfig()).thenReturn(indexerConfig);
        return indexerMock;
    }

    @Test
    void shouldAcceptWhenNoWhitelistConfigured() {
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Collections.emptyList());
        item.setTitle("Some result");

        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldRejectItemWithNoAttributesWhenWhitelistConfigured() {
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English"));
        item.setTitle("Some result");
        // item has no attributes set (empty map by default)

        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldAcceptItemMatchingSingleWhitelistEntry() {
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English"));
        item.setTitle("Some result");
        item.getAttributes().put("subs", "English");

        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldAcceptItemMatchingWhitelistEntryCaseInsensitive() {
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=english"));
        item.setTitle("Some result");
        item.getAttributes().put("SUBS", "ENGLISH");

        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldRejectItemNotMatchingWhitelistEntry() {
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English"));
        item.setTitle("Some result");
        item.getAttributes().put("subs", "French");

        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldAcceptItemMatchingAnyWhitelistEntryOrLogic() {
        // OR logic: accept if subs=English OR subs=French
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English", "subs=French"));
        item.setTitle("Some result");

        // English matches first entry
        item.getAttributes().put("subs", "English");
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // French matches second entry
        item.getAttributes().clear();
        item.getAttributes().put("subs", "French");
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // German doesn't match any
        item.getAttributes().clear();
        item.getAttributes().put("subs", "German");
        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldRequireAllValuesForCommaSeparatedAndLogic() {
        // AND logic for comma-separated: subs=English,French requires BOTH to be in the value
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English,French"));
        item.setTitle("Some result");

        // Value contains both English and French
        item.getAttributes().put("subs", "English French German");
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Value contains only English
        item.getAttributes().clear();
        item.getAttributes().put("subs", "English");
        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Value contains only French
        item.getAttributes().clear();
        item.getAttributes().put("subs", "French");
        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldCombineOrAndAndLogicCorrectly() {
        // Two entries: "subs=English,French" (requires both) OR "subs=Japanese"
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English,French", "subs=Japanese"));
        item.setTitle("Some result");

        // Match first entry (both English and French)
        item.getAttributes().put("subs", "English French");
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Match second entry (Japanese)
        item.getAttributes().clear();
        item.getAttributes().put("subs", "Japanese");
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Only English doesn't match either entry
        item.getAttributes().clear();
        item.getAttributes().put("subs", "English");
        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldKeepCombinedLanguageValueIfAnyLanguageIsWanted() {
        when(searchingConfig.getLanguagesToKeep()).thenReturn(Arrays.asList("Japanese"));
        item.setTitle("Some result");
        item.setLanguages(Arrays.asList("English", "Japanese"));
        assertIsAccepted(testee.checkForLanguage(HashMultiset.create(), item));

        item.setLanguages(Arrays.asList("English", "French"));
        assertIsRejected(testee.checkForLanguage(HashMultiset.create(), item));

        item.setLanguages(Arrays.asList("Japanese"));
        assertIsAccepted(testee.checkForLanguage(HashMultiset.create(), item));
    }

    @Test
    void shouldMatchLanguagesToKeepRegardlessOfNotation() {
        when(searchingConfig.getLanguagesToKeep()).thenReturn(Arrays.asList("English"));
        item.setTitle("Some result");
        item.setLanguages(Arrays.asList("en-US"));
        assertIsAccepted(testee.checkForLanguage(HashMultiset.create(), item));

        item.setLanguages(Arrays.asList("english"));
        assertIsAccepted(testee.checkForLanguage(HashMultiset.create(), item));

        item.setLanguages(Arrays.asList("de"));
        assertIsRejected(testee.checkForLanguage(HashMultiset.create(), item));
    }

    @Test
    void shouldRejectItemWithWrongAttribute() {
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English"));
        item.setTitle("Some result");
        // Item has a different attribute, not 'subs'
        item.getAttributes().put("language", "English");

        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldApplyWhitelistOnlyToConfiguredCategories() {
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English"));
        when(indexerConfig.getAttributeWhitelistCategories()).thenReturn(Arrays.asList("Movies"));
        item.setTitle("Some result");

        // Item in Movies category without matching attributes - should be rejected
        Category moviesCategory = new Category();
        moviesCategory.setName("Movies");
        item.setCategory(moviesCategory);
        item.getAttributes().put("subs", "French");
        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Item in Movies category with matching attributes - should be accepted
        item.getAttributes().clear();
        item.getAttributes().put("subs", "English");
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Item in TV category without matching attributes - should be accepted (category not in whitelist categories)
        Category tvCategory = new Category();
        tvCategory.setName("TV");
        item.setCategory(tvCategory);
        item.getAttributes().clear();
        item.getAttributes().put("subs", "French");
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldApplyWhitelistToAllCategoriesWhenNoCategoriesConfigured() {
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English"));
        when(indexerConfig.getAttributeWhitelistCategories()).thenReturn(Collections.emptyList());
        item.setTitle("Some result");

        // Item in any category without matching attributes - should be rejected
        Category moviesCategory = new Category();
        moviesCategory.setName("Movies");
        item.setCategory(moviesCategory);
        item.getAttributes().put("subs", "French");
        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Item with matching attributes - should be accepted
        item.getAttributes().clear();
        item.getAttributes().put("subs", "English");
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldAcceptItemWithNullCategoryWhenCategoriesConfigured() {
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English"));
        when(indexerConfig.getAttributeWhitelistCategories()).thenReturn(Arrays.asList("Movies"));
        item.setTitle("Some result");
        item.setCategory(null);
        item.getAttributes().put("subs", "French");

        // Item with null category should be accepted (skip filtering) when categories are configured
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldAcceptItemWithMultiValueAttributeSeparatedByDash() {
        // Real-world example: subs attribute with multiple languages separated by " - "
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English"));
        item.setTitle("Some result");
        item.getAttributes().put("subs", "English - Chinese - Czech - Danish - Dutch - Finnish - French - German - Hungarian - Italian - Norwegian - Polish - Portuguese - Romanian - Spanish - Swedish");

        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Should also work for a value in the middle
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=German"));
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Should reject when the required value is not in the list
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=Japanese"));
        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldRequireAllValuesForAndLogicWithDashSeparatedAttribute() {
        // AND logic (comma-separated whitelist) with dash-separated attribute value
        item.setTitle("Some result");
        item.getAttributes().put("subs", "English - Chinese - French - German");

        // Requires both English AND French - should match
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English,French"));
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Requires both English AND Japanese - should reject (Japanese not in value)
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English,Japanese"));
        assertIsRejected(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));

        // Requires English, French AND German - should match (all present)
        when(indexerConfig.getAttributeWhitelist()).thenReturn(Arrays.asList("subs=English,French,German"));
        assertIsAccepted(testee.checkAttributeWhitelist(indexerConfig, HashMultiset.create(), item));
    }

    @Test
    void shouldNameTheExpectedSeederCountAndTheIndexerInTheRightOrder() {
        ListAppender<ILoggingEvent> logAppender = new ListAppender<>();
        logAppender.start();
        ch.qos.logback.classic.Logger logbackLogger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(SearchResultAcceptor.class);
        logbackLogger.setLevel(Level.DEBUG);
        logbackLogger.addAppender(logAppender);
        try {
            when(indexerConfig.getSearchModuleType()).thenReturn(SearchModuleType.TORZNAB);
            when(indexerConfig.getName()).thenReturn("indexerName");
            when(indexerConfig.getMinSeeders()).thenReturn(5);
            item.setSeeders(2);
            HashMultiset<String> reasonsForRejection = HashMultiset.create();

            assertIsRejected(testee.checkMinSeeders(indexerConfig, reasonsForRejection, item));

            assertTrue(reasonsForRejection.contains("Not enough seeders"));
            String message = logAppender.list.stream()
                .map(ILoggingEvent::getFormattedMessage)
                .filter(x -> x.contains("seeders expected"))
                .reduce((first, second) -> second)
                .orElseThrow(() -> new AssertionError("No seeder log message was logged. Logged: " + logAppender.list));
            assertEquals("At least 5 seeders expected for results from indexer indexerName but has 2", message);
        } finally {
            logbackLogger.detachAppender(logAppender);
            logbackLogger.setLevel(null);
            logAppender.stop();
        }
    }

    /**
     * The title word cache used while checking required/forbidden words used to be a field of this singleton bean,
     * replaced with a plain {@link HashMap} by every acceptance run and guarded by a {@code synchronized} method. Two
     * searches running at the same time therefore shared one map and serialized on one instance-wide lock. The cache is
     * now local to a single {@code acceptResults} call, so a run that is parked while looking at a title must not hold
     * up a concurrent run, and both must produce exactly what they produce sequentially.
     */
    @Test
    void shouldNotLetConcurrentAcceptanceRunsInterfere() throws Exception {
        when(searchingConfig.getApplyRestrictions()).thenReturn(SearchSourceRestriction.NONE);
        when(searchingConfig.getLanguagesToKeep()).thenReturn(Collections.emptyList());
        when(indexerConfig.getEnabledCategories()).thenReturn(Collections.emptyList());
        when(indexerConfig.getName()).thenReturn("indexer");
        Indexer<?> indexerMock = mock(Newznab.class);
        when(indexerMock.getConfig()).thenReturn(indexerConfig);

        CountDownLatch parkedInTitleLookup = new CountDownLatch(1);
        CountDownLatch otherRunFinished = new CountDownLatch(1);
        GatedTitleItem gatedItem = new GatedTitleItem(parkedInTitleLookup, otherRunFinished);
        List<SearchResultItem> itemsAlpha = buildItemsForConcurrencyTest(indexerMock, gatedItem);
        List<SearchResultItem> itemsBeta = buildItemsForConcurrencyTest(indexerMock, null);
        SearchRequest requestAlpha = buildRequestRequiring("alpha");
        SearchRequest requestBeta = buildRequestRequiring("beta");

        List<String> expectedAlpha = acceptedTitles(testee.acceptResults(itemsAlpha, requestAlpha, indexerConfig));
        List<String> expectedBeta = acceptedTitles(testee.acceptResults(itemsBeta, requestBeta, indexerConfig));
        assertEquals(11, expectedAlpha.size());
        assertEquals(10, expectedBeta.size());

        ExecutorService executorService = Executors.newFixedThreadPool(2);
        try {
            gatedItem.arm();
            Future<List<String>> alphaFuture = executorService.submit(() -> acceptedTitles(testee.acceptResults(itemsAlpha, requestAlpha, indexerConfig)));
            assertTrue(parkedInTitleLookup.await(10, TimeUnit.SECONDS), "First run never reached the title word lookup");

            Future<List<String>> betaFuture = executorService.submit(() -> {
                List<String> titles = acceptedTitles(testee.acceptResults(itemsBeta, requestBeta, indexerConfig));
                otherRunFinished.countDown();
                return titles;
            });

            List<String> betaTitles;
            try {
                //Red before the fix: the second run blocks on the instance-wide lock held by the parked first run
                betaTitles = betaFuture.get(5, TimeUnit.SECONDS);
            } catch (TimeoutException e) {
                throw new AssertionError("Second acceptance run was blocked by the first run's title word lookup", e);
            }
            assertEquals(expectedBeta, betaTitles, "Concurrent run changed the second run's results");
            assertEquals(expectedAlpha, alphaFuture.get(10, TimeUnit.SECONDS), "Concurrent run changed the first run's results");
        } finally {
            otherRunFinished.countDown();
            executorService.shutdownNow();
        }
    }

    /**
     * Parks the thread once while its title is read, to let a second acceptance run overtake it.
     * {@code equals}/{@code hashCode} are identity based so that only the title word lookup trips the gate.
     */
    private static class GatedTitleItem extends SearchResultItem {

        private final CountDownLatch parked;
        private final CountDownLatch release;
        private final AtomicBoolean armed = new AtomicBoolean(false);

        GatedTitleItem(CountDownLatch parked, CountDownLatch release) {
            this.parked = parked;
            this.release = release;
        }

        void arm() {
            armed.set(true);
        }

        @Override
        public String getTitle() {
            //Bean validation reads the title as well, so only the acceptor's title word lookup may trip the gate
            if (isCalledFromTitleWordLookup() && armed.compareAndSet(true, false)) {
                parked.countDown();
                try {
                    release.await(10, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
            return super.getTitle();
        }

        private boolean isCalledFromTitleWordLookup() {
            return StackWalker.getInstance().walk(frames -> frames.anyMatch(frame -> frame.getClassName().equals(SearchResultAcceptor.class.getName())
                && frame.getMethodName().startsWith("getTitleWords")));
        }

        @Override
        public boolean equals(Object o) {
            return this == o;
        }

        @Override
        public int hashCode() {
            return System.identityHashCode(this);
        }
    }

    private List<SearchResultItem> buildItemsForConcurrencyTest(Indexer<?> indexerMock, GatedTitleItem gatedItem) {
        Category concurrencyCategory = new Category("concurrency");
        concurrencyCategory.setIgnoreResultsFrom(SearchSourceRestriction.NONE);
        concurrencyCategory.setApplyRestrictionsType(SearchSourceRestriction.NONE);
        List<SearchResultItem> items = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            items.add(fillItem(new SearchResultItem(), (i % 2 == 0 ? "alpha" : "beta") + " some shared title " + i, indexerMock, concurrencyCategory));
        }
        if (gatedItem != null) {
            items.add(fillItem(gatedItem, "alpha gated title", indexerMock, concurrencyCategory));
        }
        return items;
    }

    private SearchResultItem fillItem(SearchResultItem searchResultItem, String title, Indexer<?> indexerMock, Category itemCategory) {
        searchResultItem.setTitle(title);
        searchResultItem.setCategory(itemCategory);
        searchResultItem.setIndexer(indexerMock);
        searchResultItem.setIndexerGuid(title);
        searchResultItem.setIndexerScore(0);
        searchResultItem.setLink("http://127.0.0.1/" + title);
        searchResultItem.setPubDate(Instant.now().minus(1, ChronoUnit.DAYS));
        return searchResultItem;
    }

    private SearchRequest buildRequestRequiring(String requiredWord) {
        SearchRequest request = new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100);
        request.getInternalData().getRequiredWords().add(requiredWord);
        return request;
    }

    private List<String> acceptedTitles(SearchResultAcceptor.AcceptorResult acceptorResult) {
        return acceptorResult.getAcceptedResults().stream()
            .map(SearchResultItem::getTitle)
            .sorted()
            .toList();
    }

    private void assertIsAccepted(boolean value) {
        assertTrue(value);
    }

    private void assertIsRejected(boolean value) {
        assertFalse(value);
    }

}
