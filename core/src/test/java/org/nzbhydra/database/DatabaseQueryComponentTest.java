package org.nzbhydra.database;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.nzbhydra.NzbHydra;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.config.indexer.SearchModuleType;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.downloading.FileDownloadEntity;
import org.nzbhydra.downloading.FileDownloadRepository;
import org.nzbhydra.indexers.Indexer;
import org.nzbhydra.indexers.IndexerApiAccessEntityShort;
import org.nzbhydra.indexers.IndexerApiAccessEntityShortRepository;
import org.nzbhydra.indexers.IndexerApiAccessType;
import org.nzbhydra.indexers.IndexerEntity;
import org.nzbhydra.indexers.IndexerRepository;
import org.nzbhydra.indexers.IndexerSearchEntity;
import org.nzbhydra.indexers.IndexerSearchRepository;
import org.nzbhydra.indexers.IndexerSearchResultOccurrenceRepository;
import org.nzbhydra.indexers.IndexerSearchResultPersistor;
import org.nzbhydra.searching.IndexerForSearchSelector.IndexerForSearchSelection;
import org.nzbhydra.searching.IndexerSearchCacheEntry;
import org.nzbhydra.searching.SearchCacheEntry;
import org.nzbhydra.searching.SearchModuleConfigProvider;
import org.nzbhydra.searching.SearchModuleProvider;
import org.nzbhydra.searching.SearchPersister;
import org.nzbhydra.searching.cleanup.ShortIndexerApiAccessCleanup;
import org.nzbhydra.searching.db.SearchEntity;
import org.nzbhydra.searching.db.SearchRepository;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.nzbhydra.searching.dtoseventsenums.IndexerSearchResult;
import org.nzbhydra.searching.dtoseventsenums.SearchResultItem;
import org.nzbhydra.searching.searchrequests.SearchRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.function.IntFunction;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Checks the statements which the database code sends, so that full table scans and a statement per row don't creep
 * back in. Those only hurt on large databases, which the functional tests don't have.
 */
@SuppressWarnings("SpringJavaAutowiringInspection")
@SpringBootTest(classes = NzbHydra.class, properties = "spring.jpa.properties.hibernate.session_factory.statement_inspector=org.nzbhydra.database.RecordingStatementInspector")
class DatabaseQueryComponentTest {

    @Autowired
    private SearchModuleConfigProvider searchModuleConfigProvider;
    @Autowired
    private SearchModuleProvider searchModuleProvider;
    @Autowired
    private ConfigProvider configProvider;
    @Autowired
    private IndexerRepository indexerRepository;
    @Autowired
    private SearchRepository searchRepository;
    @Autowired
    private IndexerSearchRepository indexerSearchRepository;
    @Autowired
    private SearchResultRepository searchResultRepository;
    @Autowired
    private IndexerSearchResultOccurrenceRepository occurrenceRepository;
    @Autowired
    private FileDownloadRepository downloadRepository;
    @Autowired
    private IndexerApiAccessEntityShortRepository shortRepository;
    @Autowired
    private IndexerSearchResultPersistor persistor;
    @Autowired
    private SearchPersister searchPersister;
    @Autowired
    private ShortIndexerApiAccessCleanup shortIndexerApiAccessCleanup;
    @Autowired
    private JdbcTemplate jdbcTemplate;

    private Indexer<?> indexer;
    private IndexerEntity indexerEntity;
    private int nextItem;

    @BeforeEach
    void setUp() {
        deleteAllRows();
        configProvider.getBaseConfig().getMain().setKeepHistory(true);
        IndexerConfig indexerConfig = new IndexerConfig();
        indexerConfig.setName("indexer1");
        indexerConfig.setSearchModuleType(SearchModuleType.NEWZNAB);
        indexerConfig.setState(IndexerConfig.State.ENABLED);
        indexerConfig.setHost("somehost");
        searchModuleConfigProvider.setIndexers(List.of(indexerConfig));
        searchModuleProvider.loadIndexers(List.of(indexerConfig));
        indexer = searchModuleProvider.getIndexerByName("indexer1");
        indexerEntity = indexerRepository.findByName("indexer1");
    }

    @AfterEach
    void tearDown() {
        RecordingStatementInspector.stop();
        deleteAllRows();
    }

    private void deleteAllRows() {
        downloadRepository.deleteAll();
        occurrenceRepository.deleteAll();
        searchResultRepository.deleteAll();
        indexerSearchRepository.deleteAll();
        searchRepository.deleteAll();
        shortRepository.deleteAll();
    }

    @Test
    void shouldStartFromTheIndexerSearchesWhenLoadingTheOccurrencesOfASearch() {
        IndexerSearchEntity indexerSearch = indexerSearch();
        IndexerSearchResult searchResult = new IndexerSearchResult();
        persistor.persistSearchResults(indexer, items(3), searchResult);
        persistor.persistSearchResultOccurrences(indexerSearch, searchResult.getSearchResultIds());
        int searchId = indexerSearch.getSearchEntity().getId();

        RecordingStatementInspector.start();
        assertThat(occurrenceRepository.findByIndexerSearchSearchEntityId(searchId)).hasSize(3);
        List<String> statements = RecordingStatementInspector.stop();

        //A left join made H2 read the whole occurrence table and look up the indexer search of every row (#1133)
        String sql = statements.get(0);
        assertThat(sql).contains("from indexersearchresultoccurrence").doesNotContain("left join");
        String plan = jdbcTemplate.queryForObject("EXPLAIN " + sql.replace("?", String.valueOf(searchId)), String.class);
        assertThat(plan).contains("INDEXER_SEARCH_ID = ");
    }

    @Test
    void shouldNotLoadOccurrencesOneByOne() {
        assertThat(statementCount(this::loadOccurrences, 2)).isEqualTo(statementCount(this::loadOccurrences, 20));
    }

    @Test
    void shouldSetTheIndexerSearchOfAllResultsWithOneStatement() {
        //Two results are known from an earlier search, three are new
        persistor.persistSearchResults(indexer, items(2), new IndexerSearchResult());
        nextItem = 0;
        IndexerSearchResult searchResult = new IndexerSearchResult();
        persistor.persistSearchResults(indexer, items(5), searchResult);
        searchResult.setIndexer(indexer);
        searchResult.setWasSuccessful(true);
        IndexerSearchCacheEntry indexerSearchCacheEntry = new IndexerSearchCacheEntry(indexer);
        indexerSearchCacheEntry.addIndexerSearchResult(searchResult);
        SearchCacheEntry searchCacheEntry = new SearchCacheEntry(new SearchRequest(SearchSource.INTERNAL, SearchType.SEARCH, 0, 100), new IndexerForSearchSelection(), searchRepository.save(new SearchEntity()));
        searchCacheEntry.getIndexerCacheEntries().put("indexer1", indexerSearchCacheEntry);

        RecordingStatementInspector.start();
        searchPersister.persistNewIndexerSearchResults(searchCacheEntry);
        List<String> statements = RecordingStatementInspector.stop();

        assertThat(statements).filteredOn(x -> x.contains("searchresult ") && !x.contains("indexersearchresultoccurrence")).hasSize(1).allMatch(x -> x.startsWith("update searchresult"));
        int indexerSearchId = indexerSearchCacheEntry.getIndexerSearchEntity().getId();
        assertThat(jdbcTemplate.queryForList("SELECT INDEXERSEARCHENTITY FROM SEARCHRESULT", Integer.class)).hasSize(5).containsOnly(indexerSearchId);
        assertThat(occurrenceRepository.count()).isEqualTo(5);
    }

    @Test
    void shouldDeleteOldShortTermApiAccessesWithOneStatement() {
        IndexerApiAccessEntityShort recent = new IndexerApiAccessEntityShort(indexerEntity, true, IndexerApiAccessType.SEARCH);
        IndexerApiAccessEntityShort old1 = new IndexerApiAccessEntityShort(indexerEntity, true, IndexerApiAccessType.SEARCH);
        IndexerApiAccessEntityShort old2 = new IndexerApiAccessEntityShort(indexerEntity, false, IndexerApiAccessType.NZB);
        ReflectionTestUtils.setField(old1, "time", Instant.now().minus(3, ChronoUnit.DAYS));
        ReflectionTestUtils.setField(old2, "time", Instant.now().minus(3, ChronoUnit.DAYS));
        shortRepository.saveAll(List.of(recent, old1, old2));

        RecordingStatementInspector.start();
        shortIndexerApiAccessCleanup.deleteOldResults();
        List<String> statements = RecordingStatementInspector.stop();

        assertThat(statements).singleElement().satisfies(x -> assertThat(x).startsWith("delete from indexerapiaccess_short"));
        assertThat(shortRepository.findAll()).extracting(IndexerApiAccessEntityShort::getId).containsExactly(recent.getId());
    }

    @Test
    void shouldNotLoadTheResultsOfRecentDownloadsOneByOne() {
        IntFunction<Runnable> loadRecentDownloads = count -> {
            IndexerSearchResult searchResult = new IndexerSearchResult();
            persistor.persistSearchResults(indexer, items(count), searchResult);
            searchResult.getSearchResultEntities().forEach(x -> downloadRepository.save(new FileDownloadEntity(x, null, SearchSource.INTERNAL, null, null)));
            return () -> assertThat(downloadRepository.findByTimeAfterOrderByTimeDesc(Instant.now().minus(1, ChronoUnit.DAYS))).hasSize(count);
        };
        assertThat(statementCount(loadRecentDownloads, 2)).isEqualTo(statementCount(loadRecentDownloads, 20));
    }

    private Runnable loadOccurrences(int count) {
        IndexerSearchEntity indexerSearch = indexerSearch();
        IndexerSearchResult searchResult = new IndexerSearchResult();
        persistor.persistSearchResults(indexer, items(count), searchResult);
        persistor.persistSearchResultOccurrences(indexerSearch, searchResult.getSearchResultIds());
        int searchId = indexerSearch.getSearchEntity().getId();
        return () -> assertThat(occurrenceRepository.findByIndexerSearchSearchEntityId(searchId)).hasSize(count);
    }

    /**
     * Prepares data for the given number of rows with the given function, then counts the statements of the action it
     * returns. The database is emptied afterwards.
     */
    private int statementCount(IntFunction<Runnable> setUpAndReturnAction, int rows) {
        Runnable action = setUpAndReturnAction.apply(rows);
        RecordingStatementInspector.start();
        action.run();
        int count = RecordingStatementInspector.stop().size();
        deleteAllRows();
        return count;
    }

    private IndexerSearchEntity indexerSearch() {
        SearchEntity searchEntity = searchRepository.save(new SearchEntity());
        IndexerSearchEntity indexerSearchEntity = new IndexerSearchEntity();
        indexerSearchEntity.setIndexerEntity(indexerEntity);
        indexerSearchEntity.setSearchEntity(searchEntity);
        indexerSearchEntity.setSuccessful(true);
        return indexerSearchRepository.save(indexerSearchEntity);
    }

    private List<SearchResultItem> items(int count) {
        return IntStream.range(0, count).mapToObj(x -> item(nextItem++)).toList();
    }

    private SearchResultItem item(int number) {
        SearchResultItem item = new SearchResultItem();
        item.setIndexer(indexer);
        item.setTitle("title " + number);
        item.setIndexerGuid("guid " + number);
        item.setLink("link " + number);
        item.setDetails("details " + number);
        item.setDownloadType(DownloadType.NZB);
        item.setPubDate(Instant.now());
        return item;
    }
}
