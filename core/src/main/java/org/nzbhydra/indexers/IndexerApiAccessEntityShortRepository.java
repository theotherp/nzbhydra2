package org.nzbhydra.indexers;


import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;

public interface IndexerApiAccessEntityShortRepository extends JpaRepository<IndexerApiAccessEntityShort, Integer> {

    //A derived delete would load every matching row and remove it one by one
    @Modifying
    @Query("delete from IndexerApiAccessEntityShort x where x.time < :before")
    int deleteByTimeBefore(@Param("before") Instant before);

}
