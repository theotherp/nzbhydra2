package org.nzbhydra.indexers;

import org.nzbhydra.searching.db.SearchResultEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.NativeQuery;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface IndexerSearchResultOccurrenceRepository extends JpaRepository<IndexerSearchResultOccurrenceEntity, Long> {

    List<IndexerSearchResultOccurrenceEntity> findBySearchResultOrderByIndexerSearchSearchEntityTimeDesc(SearchResultEntity searchResult);

    // Explicit inner joins: the derived queries used a left outer join on indexerSearch, which made H2 scan the whole
    // occurrence table instead of starting from the indexed INDEXERSEARCH.SEARCH_ENTITY_ID (see #1133).
    @Query("select o from IndexerSearchResultOccurrenceEntity o join o.indexerSearch s " +
           "where o.searchResult = :searchResult and s.searchEntity.id = :searchId")
    List<IndexerSearchResultOccurrenceEntity> findBySearchResultAndIndexerSearchSearchEntityId(@Param("searchResult") SearchResultEntity searchResult, @Param("searchId") int searchId);

    @Query("select o from IndexerSearchResultOccurrenceEntity o join fetch o.indexerSearch s join fetch o.searchResult " +
           "where s.searchEntity.id = :searchId")
    Collection<IndexerSearchResultOccurrenceEntity> findByIndexerSearchSearchEntityId(@Param("searchId") int searchId);

    // H2 MERGE is atomic, unlike a preceding existence check followed by an insert. Only inserts take a sequence value;
    // the short form (MERGE ... KEY ... VALUES) would take one for every call and rewrite the ID of existing rows.
    @Modifying
    @NativeQuery("MERGE INTO INDEXERSEARCHRESULTOCCURRENCE t " +
                 "USING (VALUES (CAST(:indexerSearchId AS INTEGER), CAST(:searchResultId AS BIGINT))) s(INDEXER_SEARCH_ID, SEARCH_RESULT_ID) " +
                 "ON t.INDEXER_SEARCH_ID = s.INDEXER_SEARCH_ID AND t.SEARCH_RESULT_ID = s.SEARCH_RESULT_ID " +
                 "WHEN NOT MATCHED THEN INSERT (ID, INDEXER_SEARCH_ID, SEARCH_RESULT_ID) " +
                 "VALUES (NEXT VALUE FOR INDEXERSEARCHRESULTOCCURRENCE_SEQ, s.INDEXER_SEARCH_ID, s.SEARCH_RESULT_ID)")
    void merge(@Param("indexerSearchId") int indexerSearchId, @Param("searchResultId") long searchResultId);
}
