package org.nzbhydra.api;

import com.google.common.base.Stopwatch;
import com.google.common.base.Strings;
import com.google.common.base.Throwables;
import com.google.common.collect.Sets;
import com.google.common.primitives.Longs;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import lombok.AllArgsConstructor;
import lombok.Data;
import org.apache.catalina.connector.ClientAbortException;
import org.nzbhydra.auth.PublicEndpoint;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.config.category.CategoriesConfig;
import org.nzbhydra.config.downloading.DownloadType;
import org.nzbhydra.config.mediainfo.MediaIdType;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.downloading.DownloadIdentifier;
import org.nzbhydra.downloading.DownloadResult;
import org.nzbhydra.downloading.FileHandler;
import org.nzbhydra.downloading.InvalidSearchResultIdException;
import org.nzbhydra.indexers.DetailsResult;
import org.nzbhydra.indexers.NfoResult;
import org.nzbhydra.logging.LoggingMarkers;
import org.nzbhydra.mapping.newznab.ActionAttribute;
import org.nzbhydra.mapping.newznab.NewznabParameters;
import org.nzbhydra.mapping.newznab.NewznabResponse;
import org.nzbhydra.mapping.newznab.OutputType;
import org.nzbhydra.mapping.newznab.json.NewznabJsonError;
import org.nzbhydra.mapping.newznab.json.NewznabJsonItem;
import org.nzbhydra.mapping.newznab.xml.NewznabXmlError;
import org.nzbhydra.mapping.newznab.xml.NewznabXmlGuid;
import org.nzbhydra.mapping.newznab.xml.NewznabXmlItem;
import org.nzbhydra.mediainfo.Imdb;
import org.nzbhydra.searching.CategoryProvider;
import org.nzbhydra.searching.CustomQueryAndTitleMappingHandler;
import org.nzbhydra.searching.DetailsProvider;
import org.nzbhydra.searching.SearchResult;
import org.nzbhydra.searching.Searcher;
import org.nzbhydra.searching.dtoseventsenums.SearchResultItem;
import org.nzbhydra.searching.searchrequests.SearchRequest;
import org.nzbhydra.searching.searchrequests.SearchRequestFactory;
import org.nzbhydra.springnative.ReflectionMarker;
import org.nzbhydra.web.SessionStorage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Map.Entry;
import java.util.Objects;
import java.util.Optional;
import java.util.Random;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

@RestController
@Tag(name = "Newznab API", description = "The Newznab/Torznab API and the JSON stats and history endpoints under /api")
public class ExternalApi {

    private static final int MAX_CACHE_SIZE = 5;
    private static final int MAX_CACHE_AGE_HOURS = 24;

    private static final Logger logger = LoggerFactory.getLogger(ExternalApi.class);

    @Value("${nzbhydra.dev.noApiKey:false}")
    private boolean noApiKeyNeeded;

    @Autowired
    protected Searcher searcher;
    @Autowired
    protected SearchRequestFactory searchRequestFactory;
    @Autowired
    protected FileHandler fileHandler;
    @Autowired
    protected ConfigProvider configProvider;
    @Autowired
    private NewznabXmlTransformer newznabXmlTransformer;
    @Autowired
    private NewznabJsonTransformer newznabJsonTransformer;
    @Autowired
    private CategoryProvider categoryProvider;
    @Autowired
    private CapsGenerator capsGenerator;
    @Autowired
    private MockSearch mockSearch;
    @Autowired
    private CustomQueryAndTitleMappingHandler customQueryAndTitleMappingHandler;
    protected Clock clock = Clock.systemUTC();
    private final Random random = new Random();

    private final ConcurrentMap<String, CacheEntryValue> cache = new ConcurrentHashMap<>();

    //When enabled search results will be mocked instead of indexers actually being searched. Only for configuration of external tools
    private static boolean inMockingMode;
    @Autowired
    private DetailsProvider detailsProvider;

    /**
     * External API call.
     *
     * @param params      Parameters as defined in {@link NewznabParameters}.
     * @param indexerName If defined the name of a configured indexer that should be used for the search.
     * @param mock        If set to any value then the search should be mocked (will return a number of mocked results).
     * @return Newznab results.
     */
    @Operation(summary = "Newznab/Torznab search and NZB download API",
            description = """
                    The entry point download clients such as Sonarr, Radarr, Lidarr and Readarr call. It follows the \
                    Newznab specification (https://newznab.readthedocs.io/en/latest/misc/api/); /torznab/api is the \
                    Torznab variant and /rss the same call with an RSS style answer. Appending an indexer name \
                    (/api/{indexerName}) restricts the search to that one configured indexer.

                    The parameters are the Newznab ones, taken from the query string:
                    * apikey — the API key from the main configuration, required
                    * t — what to do: search, tvsearch, movie, book, audio, caps, get, details, getnfo, stats
                    * q — the search string
                    * cat — comma separated Newznab category IDs, e.g. 5030,5040
                    * o — the output format, xml (default) or json
                    * limit and offset — paging, limit defaults to 100
                    * minage, maxage — age of the results in days; minsize, maxsize — size in megabytes
                    * imdbid, tmdbid, tvdbid, rid, tvmazeid, season, ep, author, title — what to search for when \
                    not searching by query
                    * id — the GUID of a result for t=get, t=details and t=getnfo

                    The answer is the Newznab XML (or JSON) the specification describes, including its error \
                    format; this document does not repeat it.""")
    @PublicEndpoint(reason = "Newznab/Torznab API for external tools; checks the API key itself")
    @RequestMapping(value = {"/api", "/rss", "/torznab/api", "/torznab/api/{indexerName}", "/api/{indexerName}"}, consumes = MediaType.ALL_VALUE)
    public ResponseEntity<? extends Object> api(NewznabParameters params, @PathVariable(value = "indexerName", required = false) String indexerName, @PathVariable(value = "mock", required = false) String mock) throws Exception {
        int searchRequestId = random.nextInt(100000);
        if (params.getT() != null && params.getT().isSearch()) {
            MDC.put("SEARCH", String.valueOf(searchRequestId));
        }
        SessionStorage.outputType.set(params.getO());
        NewznabResponse.SearchType searchType = getSearchType();
        logger.info("Received external {} API call: {}", searchType.name().toLowerCase(), params);

        if (!noApiKeyNeeded && !Objects.equals(params.getApikey(), configProvider.getBaseConfig().getMain().getApiKey())) {
            logger.error("Received API call with wrong API key");
            throw new WrongApiKeyException("Wrong api key");
        }

        if (!params.getIndexers().isEmpty() && indexerName != null) {
            logger.error("Received call with parameters set in path and request variables");
            return errorResponse(params.getO(), "200", "Received call with parameters set in path and request variables");
        } else if (indexerName != null) {
            if (indexerName.equals("api")) {
                logger.warn("The URL to access the NZBHydra API is very likely wrong. Make sure that it does not end with /api");
            } else {
                params.setIndexers(Sets.newHashSet(indexerName));
                logger.info("Setting selected indexer {} from path variable", indexerName);
            }
        }

        if (params.getT() == ActionAttribute.CAPS) {
            return capsGenerator.getCaps(params.getO(), searchType);
        }
        if (params.getT() == ActionAttribute.GETNFO) {
            return getNfo(params);
        }
        if (params.getT() == ActionAttribute.DETAILS) {
            if (Strings.isNullOrEmpty(params.getId())) {
                throw new MissingParameterException("Missing ID/GUID");
            }
            Long searchResultId = Longs.tryParse(params.getId());
            if (searchResultId == null) {
                return errorResponse(params.getO(), "300", "Invalid or outdated search result ID");
            }
            DetailsResult details = detailsProvider.getDetails(searchResultId);
            NewznabResponse response;

            List<SearchResultItem> searchResultItems = Collections.singletonList(details.getSearchResultItem());
            if (details.isSuccessful()) {
                boolean isNzb = details.getSearchResultItem().getDownloadType() == DownloadType.NZB;
                if (params.getO() == OutputType.JSON) {
                    response = newznabJsonTransformer.transformToRoot(searchResultItems, 0, 0, isNzb);
                } else {
                    response = newznabXmlTransformer.getRssRoot(searchResultItems, 0, 0, isNzb);
                }
            } else {
                if (params.getO() == OutputType.JSON) {
                    response = new NewznabJsonError("100", details.getErrorMessage());
                } else {
                    response = new NewznabXmlError("100", details.getErrorMessage());
                }
            }
            return ResponseEntity.ok(response);
        }

        if (Stream.of(ActionAttribute.SEARCH, ActionAttribute.BOOK, ActionAttribute.TVSEARCH, ActionAttribute.MOVIE).anyMatch(x -> x == params.getT())) {
            if (inMockingMode) {
                logger.debug("Will mock results for this request");
                return new ResponseEntity<>(mockSearch.mockSearch(params, getSearchType() == NewznabResponse.SearchType.NEWZNAB), HttpStatus.OK);
            }

            if (params.getCachetime() != null || configProvider.getBaseConfig().getSearching().getGlobalCacheTimeMinutes().isPresent()) {
                return handleCachingSearch(params, searchType, searchRequestId);
            }

            NewznabResponse searchResult = search(params, searchRequestId);
            HttpHeaders httpHeaders = setSearchTypeAndGetHeaders(params, searchResult);
            return new ResponseEntity<>(searchResult, httpHeaders, HttpStatus.OK);
        }

        if (params.getT() == ActionAttribute.GET) {
            return getNzb(params);
        }


        logger.error("Incorrect API request: {}", params);
        return errorResponse(params.getO(), "200", "Unknown or incorrect parameter");
    }

    public static void setInMockingMode(boolean newValue) {
        inMockingMode = newValue;
    }

    private HttpHeaders setSearchTypeAndGetHeaders(NewznabParameters params, NewznabResponse newznabResponse) {
        HttpHeaders httpHeaders = new HttpHeaders();
        httpHeaders.set(HttpHeaders.CONTENT_TYPE, newznabResponse.getContentHeader());
        if (params.getO() != OutputType.JSON && newznabResponse.getSearchType() == null) {
            newznabResponse.setSearchType(getSearchType());
        }
        return httpHeaders;
    }

    protected ResponseEntity<?> handleCachingSearch(NewznabParameters params, NewznabResponse.SearchType searchType, int searchRequestId) {
        //Remove old entries
        cache.entrySet().removeIf(x -> x.getValue().getLastUpdate().isBefore(clock.instant().minus(MAX_CACHE_AGE_HOURS, ChronoUnit.HOURS)));

        CacheEntryValue cacheEntryValue;
        String cacheKey = params.cacheKey(searchType);
        if (cache.containsKey(cacheKey)) {
            cacheEntryValue = cache.get(cacheKey);
            int cachetime = params.getCachetime() == null ? configProvider.getBaseConfig().getSearching().getGlobalCacheTimeMinutes().get() : params.getCachetime();
            if (cacheEntryValue.getLastUpdate().isAfter(clock.instant().minus(cachetime, ChronoUnit.MINUTES))) {
                Instant nextUpdate = cacheEntryValue.getLastUpdate().plus(cachetime, ChronoUnit.MINUTES);
                logger.info("Returning cached search result. Next update of search will be done at {}", LocalDateTime.ofInstant(nextUpdate, ZoneId.systemDefault()));
                NewznabResponse searchResult = cacheEntryValue.getSearchResult();

                HttpHeaders httpHeaders = setSearchTypeAndGetHeaders(params, searchResult);
                return new ResponseEntity<>(searchResult, httpHeaders, HttpStatus.OK);
            } else {
                logger.info("Updating search because cache time is exceeded");
            }
        }
        //Remove oldest entry when max size is reached
        while (cache.size() >= MAX_CACHE_SIZE) {
            Optional<Entry<String, CacheEntryValue>> keyToEvict = cache.entrySet().stream().min(Comparator.comparing(o -> o.getValue().getLastUpdate()));
            if (keyToEvict.isEmpty()) {
                break;
            }
            logger.info("Removing oldest entry from cache because its limit of {} is reached", MAX_CACHE_SIZE);
            cache.remove(keyToEvict.get().getKey());
        }

        NewznabResponse searchResult = search(params, searchRequestId);
        logger.info("Putting search result into cache");
        cache.put(cacheKey, new CacheEntryValue(params, clock.instant(), searchResult));
        HttpHeaders httpHeaders = setSearchTypeAndGetHeaders(params, searchResult);
        return new ResponseEntity<>(searchResult, httpHeaders, HttpStatus.OK);
    }


    private ResponseEntity<?> getNfo(NewznabParameters params) throws MissingParameterException {
        if (Strings.isNullOrEmpty(params.getId())) {
            throw new MissingParameterException("Missing ID/GUID");
        }
        NfoResult result;
        try {
            long id = DownloadIdentifier.parse(params.getId(), false).searchResultId();
            result = fileHandler.getNfo(id, SearchSource.API);
        } catch (InvalidSearchResultIdException e) {
            return errorResponse(params.getO(), "300", "Invalid or outdated search result ID");
        }
        if (!result.isSuccessful()) {
            return errorResponse(params.getO(), "900", "Unable to retrieve NFO from indexer");
        }
        if (!result.isHasNfo()) {
            return errorResponse(params.getO(), "300", "No NFO available");
        }
        if (params.isRaw()) {
            return ResponseEntity.ok().contentType(new MediaType(MediaType.TEXT_PLAIN, StandardCharsets.UTF_8))
                    .body(result.getContent());
        }
        if (params.getO() == OutputType.JSON) {
            var root = newznabJsonTransformer.transformToRoot(Collections.emptyList(), 0, 1, true);
            NewznabJsonItem item = new NewznabJsonItem();
            item.setGuid(params.getId());
            item.setDescription(result.getContent());
            root.getChannel().getItem().add(item);
            return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(root);
        }
        var root = newznabXmlTransformer.getRssRoot(Collections.emptyList(), 0, 1, true);
        NewznabXmlItem item = new NewznabXmlItem();
        item.setRssGuid(new NewznabXmlGuid(params.getId(), false));
        item.setDescription(result.getContent());
        root.getRssChannel().getItems().add(item);
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_XML).body(root);
    }

    protected ResponseEntity<?> getNzb(NewznabParameters params) throws MissingParameterException, UnknownErrorException {
        if (Strings.isNullOrEmpty(params.getId())) {
            throw new MissingParameterException("Missing ID/GUID");
        }
        DownloadResult downloadResult;
        try {
            logger.debug("Download request for GUID {}", params.getId());
            downloadResult = fileHandler.getFileByGuid(params.getId(), SearchSource.API);
        } catch (InvalidSearchResultIdException e) {
            return errorResponse(params.getO(), "300", "Invalid or outdated search result ID");
        }
        if (!downloadResult.isSuccessful()) {
            if (downloadResult.getStatusCode().isSameCodeAs(HttpStatus.TOO_MANY_REQUESTS)) {
                return downloadResult.getAsResponseEntity();
            }
            throw new UnknownErrorException(downloadResult.getError());
        }

        return downloadResult.getAsResponseEntity();
    }

    protected NewznabResponse search(NewznabParameters params, int searchRequestId) {
        Stopwatch stopwatch = Stopwatch.createStarted();
        SearchRequest searchRequest = buildBaseSearchRequest(params, searchRequestId);
        if (getSearchType() == NewznabResponse.SearchType.TORZNAB) {
            searchRequest.setDownloadType(DownloadType.TORRENT);
        } else {
            searchRequest.setDownloadType(DownloadType.NZB);
        }
        SearchResult searchResult = searcher.search(searchRequest);

        NewznabResponse transformedResults = transformResults(searchResult, params, searchRequest);
        logger.info("Search took {}ms. Returning {} results", stopwatch.elapsed(TimeUnit.MILLISECONDS), searchResult.getSearchResultItems().size());
        return transformedResults;
    }

    private NewznabResponse.SearchType getSearchType() {
        boolean torznab = SessionStorage.requestUrl.get() != null && SessionStorage.requestUrl.get().toLowerCase().contains("/torznab");
        return torznab ? NewznabResponse.SearchType.TORZNAB : NewznabResponse.SearchType.NEWZNAB;
    }

    private ResponseEntity<Object> errorResponse(OutputType outputType, String code, String description) {
        if (outputType == OutputType.JSON) {
            return ResponseEntity.ok()
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(new NewznabJsonError(code, description));
        }
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_XML)
                .body(new NewznabXmlError(code, description));
    }

    @ExceptionHandler(value = ExternalApiException.class)
    public ResponseEntity<Object> handler(ExternalApiException e, HttpServletRequest request) {
        OutputType outputType = "json".equalsIgnoreCase(request.getParameter("o")) ? OutputType.JSON : OutputType.XML;
        return errorResponse(outputType, e.getStatusCode(), e.getMessage());
    }

    @ExceptionHandler(value = Exception.class)
    public ResponseEntity<?> handleUnexpectedError(Exception e, HttpServletRequest request) {
        if (e instanceof ClientAbortException || Throwables.getCausalChain(e).stream().anyMatch(x -> x instanceof ClientAbortException)) {
            logger.warn("Calling tool closed the connection before getting the results");
            return null; //Can't return anything because the connection is closed, obviously
        }
        OutputType outputType = "json".equalsIgnoreCase(request.getParameter("o")) ? OutputType.JSON : OutputType.XML;
        try {
            logger.error("Unexpected error while handling API request", e);
            if (configProvider.getBaseConfig().getSearching().isWrapApiErrors()) {
                logger.debug("Wrapping error in empty search result");
                if (outputType == OutputType.JSON) {
                    return ResponseEntity.status(200).body(newznabJsonTransformer.transformToRoot(Collections.emptyList(), 0, 0, false));
                }
                return ResponseEntity.status(200).body(newznabXmlTransformer.getRssRoot(Collections.emptyList(), 0, 0, false));
            } else {
                return errorResponse(outputType, "900", e.getMessage());
            }
        } catch (Exception e1) {
            return ResponseEntity.status(200)
                    .contentType(MediaType.APPLICATION_XML)
                    .body("<error code=\"900\" description=\"" + HtmlUtils.htmlEscape(String.valueOf(e.getMessage()), "UTF-8") + "\"/>");
        }
    }


    protected NewznabResponse transformResults(SearchResult searchResult, NewznabParameters params, SearchRequest searchRequest) {
        Stopwatch stopwatch = Stopwatch.createStarted();
        NewznabResponse response;
        int total = searchResult.getNumberOfTotalAvailableResults() - searchResult.getNumberOfRejectedResults() - searchResult.getNumberOfRemovedDuplicates();
        if (params.getO() == OutputType.JSON) {
            response = newznabJsonTransformer.transformToRoot(searchResult.getSearchResultItems(), params.getOffset(), total, searchRequest.getDownloadType() == DownloadType.NZB);
        } else {
            response = newznabXmlTransformer.getRssRoot(searchResult.getSearchResultItems(), params.getOffset(), total, searchRequest.getDownloadType() == DownloadType.NZB);
        }
        logger.debug(LoggingMarkers.PERFORMANCE, "Transforming results took {}ms", stopwatch.elapsed(TimeUnit.MILLISECONDS));
        return response;
    }


    private SearchRequest buildBaseSearchRequest(NewznabParameters params, int searchRequestId) {
        SearchType searchType = SearchType.valueOf(params.getT().name());
        SearchRequest searchRequest = searchRequestFactory.getSearchRequest(searchType, SearchSource.API, categoryProvider.fromSearchNewznabCategories(params.getCat(), CategoriesConfig.allCategory), searchRequestId, params.getOffset(), params.getLimit());
        logger.info("Executing new search");
        searchRequest.setQuery(params.getQ());
        searchRequest.setLimit(params.getLimit());
        searchRequest.setOffset(params.getOffset());
        searchRequest.setMinage(params.getMinage()); //Not part of spec
        searchRequest.setMaxage(params.getMaxage());
        searchRequest.setMinsize(params.getMinsize()); //Not part of spec
        searchRequest.setMaxsize(params.getMaxsize()); //Not part of spec
        searchRequest.setAuthor(params.getAuthor());
        searchRequest.setTitle(params.getTitle());
        searchRequest.setSeason(params.getSeason());
        searchRequest.setEpisode(params.getEp());
        if (params.getIndexers() != null && !params.getIndexers().isEmpty()) {
            searchRequest.setIndexers(params.getIndexers());
        }
        if (params.getCat() != null) {
            searchRequest.getInternalData().setNewznabCategories(params.getCat());
        }

        if (!Strings.isNullOrEmpty(params.getTvdbid())) {
            searchRequest.getIdentifiers().put(MediaIdType.TVDB, params.getTvdbid());
        }
        if (!Strings.isNullOrEmpty(params.getTvmazeid())) {
            searchRequest.getIdentifiers().put(MediaIdType.TVMAZE, params.getTvmazeid());
        }
        if (!Strings.isNullOrEmpty(params.getRid())) {
            searchRequest.getIdentifiers().put(MediaIdType.TVRAGE, params.getRid());
        }
        if (!Strings.isNullOrEmpty(params.getImdbid()) && searchType == SearchType.MOVIE) {
            searchRequest.getIdentifiers().put(MediaIdType.IMDB, Imdb.withTt(params.getImdbid()));
        }
        if (!Strings.isNullOrEmpty(params.getImdbid()) && searchType == SearchType.TVSEARCH) {
            searchRequest.getIdentifiers().put(MediaIdType.TVIMDB, Imdb.withTt(params.getImdbid()));
        }
        if (!Strings.isNullOrEmpty(params.getTmdbid())) {
            searchRequest.getIdentifiers().put(MediaIdType.TMDB, params.getTmdbid());
        }
        if (params.getPassword() != null && params.getPassword() == 1) {
            searchRequest.getInternalData().setIncludePasswords(true);
        }
        searchRequest = searchRequestFactory.extendWithSavedIdentifiers(searchRequest);
        searchRequest = customQueryAndTitleMappingHandler.mapSearchRequest(searchRequest);

        return searchRequest;
    }


    @Data
    @ReflectionMarker
    @AllArgsConstructor
    private static class CacheEntryValue {
        private final NewznabParameters params;
        private final Instant lastUpdate;
        private final NewznabResponse searchResult;

        @Override
        public boolean equals(Object o) {
            if (this == o) {
                return true;
            }
            if (o == null || getClass() != o.getClass()) {
                return false;
            }
            CacheEntryValue that = (CacheEntryValue) o;
            return com.google.common.base.Objects.equal(params, that.params) &&
                   com.google.common.base.Objects.equal(lastUpdate, that.lastUpdate) &&
                   com.google.common.base.Objects.equal(searchResult, that.searchResult);
        }

        @Override
        public int hashCode() {
            return com.google.common.base.Objects.hashCode(super.hashCode(), params, lastUpdate, searchResult);
        }
    }

}
