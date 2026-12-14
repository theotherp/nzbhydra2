package org.nzbhydra.searching;

import com.google.common.base.Stopwatch;
import com.google.common.collect.Lists;
import com.google.common.collect.Multiset;
import com.releaseparser.analyzer.QualityAnalyzer;
import com.releaseparser.model.ReleaseInfo;
import com.releaseparser.parser.ReleaseParser;
import org.apache.commons.lang3.ObjectUtils;
import org.nzbhydra.cache.ProxyImageUrlSigner;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.downloading.DownloadIdentifier;
import org.nzbhydra.downloading.FileDownloadEntity;
import org.nzbhydra.downloading.FileDownloadRepository;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.downloading.Infohash;
import org.nzbhydra.downloading.downloadurls.DownloadUrlBuilder;
import org.nzbhydra.indexers.status.IndexerStatusesAndLimits;
import org.nzbhydra.logging.LoggingMarkers;
import org.nzbhydra.searching.dtoseventsenums.IndexerSearchMetaData;
import org.nzbhydra.searching.dtoseventsenums.IndexerSearchResult;
import org.nzbhydra.searching.dtoseventsenums.SearchResultItem;
import org.nzbhydra.searching.dtoseventsenums.SearchResultWebTO;
import org.nzbhydra.searching.dtoseventsenums.SearchResultWebTO.SearchResultWebTOBuilder;
import org.nzbhydra.web.UrlCalculator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.text.DecimalFormat;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Map.Entry;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

import static org.nzbhydra.misc.NumberParsing.parseFloatOrNull;

@Component
public class InternalSearchResultProcessor {

    private static final Logger logger = LoggerFactory.getLogger(InternalSearchResultProcessor.class);
    private static final ReleaseParser releaseParser = new ReleaseParser();
    private static final QualityAnalyzer qualityAnalyzer = new QualityAnalyzer();
    static final int DOWNLOAD_LOOKUP_CHUNK_SIZE = 1000;

    @Autowired
    private FileHandler nzbHandler;
    @Autowired
    private ConfigProvider configProvider;

    @Autowired
    private FileDownloadRepository fileDownloadRepository;
    @Autowired
    private UrlCalculator urlCalculator;
    @Autowired
    private DownloadUrlBuilder downloadUrlBuilder;
    @Autowired
    private IndexerStatusesAndLimits indexerStatusesAndLimits;
    @Autowired
    private ProxyImageUrlSigner proxyImageUrlSigner;

    public SearchResponse createSearchResponse(org.nzbhydra.searching.SearchResult searchResult) {
        Stopwatch stopwatch = Stopwatch.createStarted();
        SearchResponse searchResponse = new SearchResponse();

        searchResponse.setNumberOfAvailableResults(searchResult.getNumberOfTotalAvailableResults());
        searchResponse.setNumberOfRejectedResults(searchResult.getNumberOfRejectedResults());
        searchResponse.setRejectedReasonsMap(searchResult.getReasonsForRejection().entrySet().stream().collect(Collectors.toMap(Multiset.Entry::getElement, Multiset.Entry::getCount)));
        searchResponse.setIndexerSearchMetaDatas(createIndexerSearchMetaDatas(searchResult));
        searchResponse.setIndexerLimitWarnings(createIndexerLimitWarnings(searchResponse.getIndexerSearchMetaDatas()));
        searchResponse.setNotPickedIndexersWithReason(searchResult.getIndexerSelectionResult().getNotPickedIndexersWithReason().entrySet().stream().collect(Collectors.toMap(x -> x.getKey().getName(), Entry::getValue)));
        searchResponse.setNumberOfProcessedResults(searchResult.getNumberOfProcessedResults());
        searchResponse.setNumberOfAcceptedResults(searchResult.getNumberOfAcceptedResults());
        searchResponse.setNumberOfDuplicateResults(searchResult.getNumberOfFoundDuplicates());

        List<SearchResultWebTO> transformedSearchResults = transformSearchResults(searchResult.getSearchResultItems());
        searchResponse.setSearchResults(transformedSearchResults);
        searchResponse.setOffset(searchResult.getOffset());
        searchResponse.setLimit(searchResult.getLimit());

        logger.debug(LoggingMarkers.PERFORMANCE, "Creating web response for search results took {}ms", stopwatch.elapsed(TimeUnit.MILLISECONDS));
        return searchResponse;
    }

    private List<String> createIndexerLimitWarnings(List<IndexerSearchMetaData> indexerSearchMetaDatas) {
        BaseConfig baseConfig = configProvider.getBaseConfig();
        Set<String> searchedIndexerNames = indexerSearchMetaDatas.stream()
                .map(IndexerSearchMetaData::getIndexerName)
                .collect(Collectors.toSet());

        List<String> warnings = new ArrayList<>();
        for (IndexerStatusesAndLimits.IndexerStatus status : indexerStatusesAndLimits.getSortedStatuses(searchedIndexerNames)) {
            addLimitWarning(warnings, status.getIndexer(), status.getApiHitLimit(), status.getApiHits(),
                    baseConfig.getNotificationConfig().getIndexerHitLimitWarningThreshold(), "API hits");
            addLimitWarning(warnings, status.getIndexer(), status.getDownloadHitLimit(), status.getDownloadHits(),
                    baseConfig.getNotificationConfig().getIndexerDownloadLimitWarningThreshold(), "downloads");
        }
        return warnings;
    }

    private void addLimitWarning(List<String> warnings, String indexerName, Integer limit, Integer used, int threshold, String limitType) {
        if (limit == null || used == null) {
            return;
        }
        int remaining = limit - used;
        if (remaining >= 0 && remaining <= threshold) {
            warnings.add(String.format("%s has %d %s left.", indexerName, remaining, limitType));
        }
    }

    private List<IndexerSearchMetaData> createIndexerSearchMetaDatas(org.nzbhydra.searching.SearchResult searchResult) {
        List<IndexerSearchMetaData> indexerSearchMetaDatas = new ArrayList<>();
        for (IndexerSearchResult indexerSearchResult : searchResult.getIndexerSearchResults()) {
            IndexerSearchMetaData indexerSearchMetaData = new IndexerSearchMetaData();
            indexerSearchMetaData.setDidSearch(true); //LATER
            indexerSearchMetaData.setErrorMessage(indexerSearchResult.getErrorMessage());
            indexerSearchMetaData.setHasMoreResults(indexerSearchResult.isHasMoreResults());
            indexerSearchMetaData.setIndexerName(indexerSearchResult.getIndexer().getName());
            indexerSearchMetaData.setNumberOfAvailableResults(indexerSearchResult.getTotalResults());
            indexerSearchMetaData.setNumberOfFoundResults(indexerSearchResult.getSearchResultItems().size());
            indexerSearchMetaData.setOffset(indexerSearchResult.getOffset());
            indexerSearchMetaData.setResponseTime(indexerSearchResult.getResponseTime());
            indexerSearchMetaData.setTotalResultsKnown(indexerSearchResult.isTotalResultsKnown());
            indexerSearchMetaData.setWasSuccessful(indexerSearchResult.isWasSuccessful());
            indexerSearchMetaDatas.add(indexerSearchMetaData);
        }
        indexerSearchMetaDatas.sort(Comparator.comparing(IndexerSearchMetaData::getIndexerName));
        return indexerSearchMetaDatas;
    }

    List<SearchResultWebTO> transformSearchResults(List<SearchResultItem> searchResultItems) {
        List<SearchResultWebTO> transformedSearchResults = new ArrayList<>();

        final Map<Long, FileDownloadEntity> downloadsBySearchResultHash = findDownloadsBySearchResultHash(searchResultItems);

        DecimalFormat df = new DecimalFormat();
        df.setMaximumFractionDigits(0);
        for (SearchResultItem item : searchResultItems) {
            BaseConfig baseConfig = configProvider.getBaseConfig();
            SearchResultWebTOBuilder builder = SearchResultWebTO.builder()
                    .category(baseConfig.getSearching().isUseOriginalCategories() ? item.getOriginalCategory() : item.getCategory().getName())
                    .categorySubtype(item.getCategory().getSubtype().name())
                    .categorySearchType(item.getCategory().getSearchType() == null ? null : item.getCategory().getSearchType().name())
                    .comments(item.getCommentsCount())
                    .comments_link(ObjectUtils.firstNonNull(item.getCommentsLink(), item.getDetails()))
                    .cover(item.getCover().map(proxyImageUrlSigner::toProxiedUrlIfEnabled).orElse(null))
                    .details_link(item.getDetails())
                    .downloadType(item.getDownloadType().name())
                    .files(item.getFiles())
                    .grabs(item.getGrabs())
                    .seeders(item.getSeeders())
                    .peers(item.getPeers())
                    .hasNfo(item.getHasNfo().name())
                    .hash(item.getDuplicateIdentifier())
                    .indexer(item.getIndexer().getName())
                    .indexerguid(item.getIndexerGuid())
                    .indexerscore(item.getIndexer().getConfig().getScore())
                    .link(downloadUrlBuilder.getDownloadLinkForResults(item.getSearchResultId(), item.getSearchId(), true, item.getDownloadType()))
                    .originalCategory(item.getOriginalCategory())
                    //The poster is the usenet uploader, not an image
                    .poster(item.getPoster().orElse(null))
                    .searchResultId(item.getSearchResultId().toString())
                    .downloadId(new DownloadIdentifier(item.getSearchResultId(), item.getSearchId()).toString())
                    .size(item.getSize())
                    .title(item.getTitle())
                .source(item.getSource().orElse(null))
                .audioLanguages(LanguageNormalizer.normalize(item.getLanguages()))
                .subtitleLanguages(LanguageNormalizer.normalize(item.getSubs()))
                .infohash(Infohash.fromAttributesOrLink(item.getAttributes(), item.getLink()));
            builder = setSearchResultDateRelatedValues(builder, item);
            if (item.getAttributes().containsKey("season")) {
                builder.season(item.getAttributes().get("season"));
            }
            if (item.getAttributes().containsKey("episode")) {
                builder.episode(item.getAttributes().get("episode"));
            }
            if (item.getAttributes().containsKey("showtitle")) {
                builder.showtitle(item.getAttributes().get("showtitle"));
            }
            final Float dlFactor = parseFloatOrNull(item.getAttributes().get("downloadvolumefactor"));
            final Float ulFactor = parseFloatOrNull(item.getAttributes().get("uploadvolumefactor"));
            if (dlFactor != null && ulFactor != null) {
                final float dl = dlFactor;
                final float ul = ulFactor;
                if (Float.compare(dl, 0F) == 0) {
                    builder.torrentDownloadFactor("Freelech");
                } else {
                    int ratio = (int) (100F / (ul / dl));
                    if (ratio != 100) {
                        builder.torrentDownloadFactor(df.format(ratio) + "%");
                    }
                }
            }

            final FileDownloadEntity matchingDownload = downloadsBySearchResultHash.get(item.getSearchResultId());
            if (matchingDownload != null) {
                builder.downloadedAt(DATE_TIME_FORMATTER.format(LocalDateTime.ofInstant(matchingDownload.getTime(), ZoneId.of("UTC"))));
            }

            // Add quality analysis for movie results if enabled
            if (baseConfig.getSearching().isShowMovieQualityIndicator()
                && item.getCategory().getSearchType() == SearchType.MOVIE) {
                ReleaseInfo releaseInfo = releaseParser.parse(item.getTitle());
                int rating = qualityAnalyzer.getQualityRating(releaseInfo);

                // Combine quality factors and warnings into a single list with prefixes
                List<String> qualityInfo = new ArrayList<>();

                // Add rating explanation (what the release has)
                List<String> explanations = qualityAnalyzer.getRatingExplanation(releaseInfo);
                for (String explanation : explanations) {
                    qualityInfo.add("[QUALITY] " + explanation);
                }

                // Add warnings/issues
                qualityAnalyzer.analyze(releaseInfo).forEach(w ->
                        qualityInfo.add("[" + w.severity().name() + "] " + w.message())
                );

                builder.qualityRating(rating);
                builder.qualityWarnings(qualityInfo);
            }

            transformedSearchResults.add(builder.build());
        }


        transformedSearchResults.sort(Comparator.comparingLong(SearchResultWebTO::getEpoch).reversed());
        return transformedSearchResults;
    }

    /**
     * Loads the downloads of the given results in chunks so that a large result list doesn't produce a huge IN clause.
     * When several downloads exist for one search result the first one returned by the database wins, as before.
     */
    private Map<Long, FileDownloadEntity> findDownloadsBySearchResultHash(List<SearchResultItem> searchResultItems) {
        final List<Long> guids = searchResultItems.stream().map(SearchResultItem::getGuid).collect(Collectors.toList());
        final Map<Long, FileDownloadEntity> downloadsBySearchResultHash = new HashMap<>();
        for (List<Long> chunk : Lists.partition(guids, DOWNLOAD_LOOKUP_CHUNK_SIZE)) {
            for (FileDownloadEntity download : fileDownloadRepository.findBySearchResult_HashIn(chunk)) {
                downloadsBySearchResultHash.putIfAbsent(download.getSearchResult().getHash(), download);
            }
        }
        return downloadsBySearchResultHash;
    }

    private static final DateTimeFormatter DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("dd-MM-yyyy HH:mm");
    private static final DateTimeFormatter DATE_FORMATTER = DateTimeFormatter.ofPattern("dd-MM-yyyy");


    protected SearchResultWebTOBuilder setSearchResultDateRelatedValues(SearchResultWebTOBuilder builder, SearchResultItem item) {
        Instant date = item.getBestDate();
        long ageInDays = date.until(Instant.now(), ChronoUnit.DAYS);
        if (ageInDays > 0) {
            builder.age(ageInDays + "d");
        } else {
            long ageInHours = date.until(Instant.now(), ChronoUnit.HOURS);
            if (ageInHours > 0) {
                builder.age(ageInHours + "h");
            } else {
                long ageInMinutes = date.until(Instant.now(), ChronoUnit.MINUTES);
                builder.age(ageInMinutes + "m");
            }
        }
        builder = builder
                .age_precise(item.isAgePrecise())
                .date(LocalDateTime.ofInstant(date, ZoneId.of("UTC")).format(item.isAgePrecise() ? DATE_TIME_FORMATTER : DATE_FORMATTER))
                .epoch(date.getEpochSecond());
        return builder;
    }
}
