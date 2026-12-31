package org.nzbhydra.indexers;

import com.google.common.base.Objects;
import com.google.common.base.Stopwatch;
import joptsimple.internal.Strings;
import lombok.Getter;
import lombok.extern.slf4j.Slf4j;
import org.nzbhydra.config.BaseConfigHandler;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.indexers.exceptions.IndexerAccessException;
import org.nzbhydra.indexers.exceptions.IndexerAuthException;
import org.nzbhydra.indexers.exceptions.IndexerErrorCodeException;
import org.nzbhydra.indexers.exceptions.IndexerNoIdConversionPossibleException;
import org.nzbhydra.indexers.exceptions.IndexerParsingException;
import org.nzbhydra.indexers.exceptions.IndexerRateLimitedException;
import org.nzbhydra.indexers.exceptions.IndexerSearchAbortedException;
import org.nzbhydra.indexers.exceptions.IndexerUnreachableException;
import org.nzbhydra.indexers.status.IndexerLimitRepository;
import org.nzbhydra.logging.LoggingMarkers;
import org.nzbhydra.mediainfo.InfoProvider;
import org.nzbhydra.notifications.IndexerDisabledNotificationEvent;
import org.nzbhydra.notifications.IndexerReenabledNotificationEvent;
import org.nzbhydra.searching.CategoryProvider;
import org.nzbhydra.searching.CustomQueryAndTitleMappingHandler;
import org.nzbhydra.searching.SearchResultAcceptor;
import org.nzbhydra.searching.SearchResultAcceptor.AcceptorResult;
import org.nzbhydra.searching.db.SearchResultRepository;
import org.nzbhydra.searching.dtoseventsenums.FallbackSearchInitiatedEvent;
import org.nzbhydra.searching.dtoseventsenums.IndexerSearchFinishedEvent;
import org.nzbhydra.searching.dtoseventsenums.IndexerSearchResult;
import org.nzbhydra.searching.dtoseventsenums.SearchMessageEvent;
import org.nzbhydra.searching.dtoseventsenums.SearchResultItem;
import org.nzbhydra.searching.searchrequests.InternalData.FallbackState;
import org.nzbhydra.searching.searchrequests.SearchRequest;
import org.nzbhydra.webaccess.WebAccessException;
import org.slf4j.Logger;
import org.slf4j.Marker;
import org.springframework.aot.hint.annotation.Reflective;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.AutowireCapableBeanFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@SuppressWarnings({"TypeParameterHidesVisibleType", "StringConcatenationArgumentToLogCall"})
@Reflective
@Component
public abstract class Indexer<T> {

    protected static final List<Integer> DISABLE_PERIODS = Arrays.asList(0, 5, 15, 30, 60, 3 * 60);

    private static final List<DateTimeFormatter> DATE_FORMATs = Arrays.asList(DateTimeFormatter.RFC_1123_DATE_TIME, DateTimeFormatter.ofPattern("EEE, dd MMM yyyy HH:mm:ss zzz", Locale.ENGLISH));

    /**
     * Locks for persisting search results, one per indexer name. They must not live on the instance because
     * {@link org.nzbhydra.searching.SearchModuleProvider#loadIndexers(List)} replaces all instances when the config is
     * changed while searches on the old instances may still be running. See #1112
     */
    private static final Map<String, Object> DB_LOCKS = new ConcurrentHashMap<>();

    /**
     * Indexers which returned "too many requests", by name. Static for the same reason as {@link #DB_LOCKS}. Needed in
     * addition to the disabled state in the config to tell a rate limit, which must be respected by all calls, from a
     * pause after any other error. Also used as lock for changes of the disabled state. The lock is shared by all
     * indexers, so events, whose listeners may be slow, must be published after releasing it.
     */
    static final Map<String, RateLimit> RATE_LIMITS = new ConcurrentHashMap<>();

    /**
     * Set by {@link #buildSearchUrlAndCall(SearchRequest, int, Integer)} while the indexer is called. A successful call
     * then doesn't save its API access right away but leaves it here, so that it is saved once, after the response was
     * processed. Otherwise a response that fails to be processed would be saved twice and count twice against the
     * indexer's API limit. Thread local because the indexer-specific {@link #getAndStoreResultToDatabase(URI, IndexerApiAccessType)}
     * sits between the two and the same instance is used by concurrent searches.
     */
    private static final ThreadLocal<PendingApiAccess> PENDING_SEARCH_ACCESS = new ThreadLocal<>();

    @Autowired
    protected ConfigProvider configProvider;
    @Autowired
    protected IndexerRepository indexerRepository;
    @Autowired
    protected SearchResultRepository searchResultRepository;
    @Autowired
    protected IndexerApiAccessRepository indexerApiAccessRepository;
    @Autowired
    protected IndexerApiAccessEntityShortRepository indexerApiAccessShortRepository;
    @Autowired
    protected IndexerWebAccess indexerWebAccess;
    @Autowired
    protected SearchResultAcceptor resultAcceptor;
    @Autowired
    protected CategoryProvider categoryProvider;
    @Autowired
    protected InfoProvider infoProvider;
    @Autowired
    private ApplicationEventPublisher eventPublisher;
    @Autowired
    private QueryGenerator queryGenerator;
    @Autowired
    private CustomQueryAndTitleMappingHandler titleMapping;
    @Autowired
    protected BaseConfigHandler baseConfigHandler;
    @Autowired
    private IndexerSearchResultPersistor searchResultPersistor;


    protected IndexerEntity indexer;
    @Getter
    protected IndexerConfig config;
    /**
     * Pattern built from {@code searching.removeTrailing}. {@code null} means not built yet, an empty optional means
     * there is nothing to remove. Built lazily by {@link #cleanUpTitle(String)} which runs on several search threads.
     * Config changes don't need to reset it because {@link org.nzbhydra.searching.SearchModuleProvider#loadIndexers(List)}
     * replaces all instances.
     */
    private volatile Optional<Pattern> cleanupPattern;

    protected AutowireCapableBeanFactory beanFactory;


    protected Indexer() {
    }


    public Indexer(ConfigProvider configProvider, IndexerRepository indexerRepository, SearchResultRepository searchResultRepository, IndexerApiAccessRepository indexerApiAccessRepository, IndexerApiAccessEntityShortRepository indexerApiAccessShortRepository, IndexerLimitRepository indexerStatusRepository, IndexerWebAccess indexerWebAccess, SearchResultAcceptor resultAcceptor, CategoryProvider categoryProvider, InfoProvider infoProvider, ApplicationEventPublisher eventPublisher, QueryGenerator queryGenerator, CustomQueryAndTitleMappingHandler titleMapping, BaseConfigHandler baseConfigHandler, IndexerSearchResultPersistor persistor) {
        this.configProvider = configProvider;
        this.indexerRepository = indexerRepository;
        this.searchResultRepository = searchResultRepository;
        this.indexerApiAccessRepository = indexerApiAccessRepository;
        this.indexerApiAccessShortRepository = indexerApiAccessShortRepository;
        this.indexerWebAccess = indexerWebAccess;
        this.resultAcceptor = resultAcceptor;
        this.categoryProvider = categoryProvider;
        this.infoProvider = infoProvider;
        this.eventPublisher = eventPublisher;
        this.queryGenerator = queryGenerator;
        this.titleMapping = titleMapping;
        this.baseConfigHandler = baseConfigHandler;
        this.searchResultPersistor = persistor;
    }


    public void initialize(IndexerConfig config, IndexerEntity indexer) {
        this.indexer = indexer;
        this.config = config;
        this.cleanupPattern = null;
        if (queryGenerator == null) {
            log.error("Indexer {} not properly initialized. No beans autowired.", config.getName());
        }
    }

    public IndexerSearchResult search(SearchRequest searchRequest, int offset, Integer limit) {
        IndexerSearchResult indexerSearchResult;
        try {
            indexerSearchResult = buildSearchUrlAndCall(searchRequest, offset, limit);

            if (isFallbackRequired(searchRequest, indexerSearchResult)) {
                info("No results found for ID based search. Will do a fallback search using a generated query");

                //Search should be shown as successful (albeit empty) and should result in the number of expected finished searches to be increased
                eventPublisher.publishEvent(new IndexerSearchFinishedEvent(searchRequest));
                eventPublisher.publishEvent(new SearchMessageEvent(searchRequest, "Indexer " + getName() + " did not return any results. Will do a fallback search", getName()));
                eventPublisher.publishEvent(new FallbackSearchInitiatedEvent(searchRequest));

                searchRequest.getInternalData().setFallbackStateByIndexer(getName(), FallbackState.REQUESTED);
                indexerSearchResult = buildSearchUrlAndCall(searchRequest, offset, limit);
                eventPublisher.publishEvent(new SearchMessageEvent(searchRequest, indexerSearchResult.getTotalResults() + " results via fallback search from " + getName(), getName()));
            } else {
                eventPublisher.publishEvent(new SearchMessageEvent(searchRequest, indexerSearchResult.getTotalResults() + " results via search from " + getName(), getName()));

            }

        } catch (IndexerNoIdConversionPossibleException e) {
            info(e.getMessage());
            indexerSearchResult = new IndexerSearchResult(this, e.getMessage());
            eventPublisher.publishEvent(new SearchMessageEvent(searchRequest, e.getMessage()));
        } catch (IndexerSearchAbortedException e) {
            warn("Unexpected error while preparing search: " + e.getMessage());
            indexerSearchResult = new IndexerSearchResult(this, e.getMessage());
            eventPublisher.publishEvent(new SearchMessageEvent(searchRequest, "Unexpected error while preparing search for indexer " + getName(), getName()));
        } catch (IndexerAccessException e) {
            handleIndexerAccessException(e, IndexerApiAccessType.SEARCH);
            indexerSearchResult = new IndexerSearchResult(this, e.getMessage());
            eventPublisher.publishEvent(new SearchMessageEvent(searchRequest, "Error while accessing indexer " + getName(), getName()));
        } catch (Exception e) {
            if (e.getCause() instanceof InterruptedException) {
                debug("Hydra was shut down, ignoring InterruptedException");
                indexerSearchResult = new IndexerSearchResult(this, e.getMessage());
            } else if (e.getCause() instanceof IndexerAccessException accessException) {
                //E.g. Binsearch and NzbKing call the indexer through Failsafe which wraps the checked exception
                handleIndexerAccessException(accessException, IndexerApiAccessType.SEARCH);
                indexerSearchResult = new IndexerSearchResult(this, accessException.getMessage());
                eventPublisher.publishEvent(new SearchMessageEvent(searchRequest, "Error while accessing indexer " + getName(), getName()));
            } else {
                //Probably a bug in Hydra and not the indexer's fault, so don't disable it
                error("Unexpected error while searching", e);
                eventPublisher.publishEvent(new SearchMessageEvent(searchRequest, "Unexpected error while searching indexer " + getName(), getName()));
                try {
                    saveApiAccess(IndexerApiAccessType.SEARCH, null, IndexerAccessResult.HYDRA_ERROR, true); //Save as success, it's our fault
                } catch (Exception e1) {
                    error("Error while saving API access to database", e1);
                }
                indexerSearchResult = new IndexerSearchResult(this, e.getMessage());
            }
        }
        eventPublisher.publishEvent(new IndexerSearchFinishedEvent(searchRequest));

        return indexerSearchResult;
    }

    private boolean isFallbackRequired(SearchRequest searchRequest, IndexerSearchResult indexerSearchResult) {
        final FallbackState fallbackStateByIndexer = searchRequest.getInternalData().getFallbackStateByIndexer(getName());
        if (indexerSearchResult.getTotalResults() != 0 || searchRequest.getIdentifiers().isEmpty() || fallbackStateByIndexer == FallbackState.USED) {
            return false;
        }
        return searchRequest.meets(configProvider.getBaseConfig().getSearching().getIdFallbackToQueryGeneration());
    }

    protected IndexerSearchResult buildSearchUrlAndCall(SearchRequest searchRequest, int offset, Integer limit) throws IndexerSearchAbortedException, IndexerAccessException {
        UriComponentsBuilder builder = buildSearchUrl(searchRequest, offset, limit);
        URI url = builder.build().encode().toUri();

        T response;
        Stopwatch stopwatch = Stopwatch.createStarted();
        info("Calling {}", url.toString());

        PendingApiAccess pendingAccess = new PendingApiAccess();
        PENDING_SEARCH_ACCESS.set(pendingAccess);
        try {
            response = getAndStoreResultToDatabase(url, IndexerApiAccessType.SEARCH);
        } catch (Throwable e) {
            //The indexer-specific code may throw after the call was made, e.g. for a newznab error response. Save the call as before
            savePendingApiAccess(pendingAccess);
            throw e;
        } finally {
            PENDING_SEARCH_ACCESS.remove();
        }

        IndexerSearchResult indexerSearchResult;
        try {
            indexerSearchResult = processSearchResponse(searchRequest, offset, limit, stopwatch, response);
        } catch (Throwable e) {
            if (!(e instanceof Exception) || e.getCause() instanceof InterruptedException) {
                //search() doesn't save an API access for these, so save the call that was made
                savePendingApiAccess(pendingAccess);
            }
            //Otherwise search() saves the call as HYDRA_ERROR. Saving it here, too, would count it twice
            throw e;
        }
        savePendingApiAccess(pendingAccess);
        return indexerSearchResult;
    }

    private void savePendingApiAccess(PendingApiAccess pendingAccess) {
        if (pendingAccess.isSet()) {
            saveApiAccess(pendingAccess.accessType, pendingAccess.responseTime, IndexerAccessResult.SUCCESSFUL, true);
        }
    }

    private static class PendingApiAccess {
        private IndexerApiAccessType accessType;
        private Long responseTime;

        private boolean isSet() {
            return accessType != null;
        }
    }

    protected IndexerSearchResult processSearchResponse(SearchRequest searchRequest, int offset, Integer limit, Stopwatch stopwatch, T response) throws IndexerParsingException {
        long responseTime = stopwatch.elapsed(TimeUnit.MILLISECONDS);

        stopwatch.reset();
        stopwatch.start();
        IndexerSearchResult indexerSearchResult = new IndexerSearchResult(this, true);
        List<SearchResultItem> searchResultItems = getSearchResultItems(response, searchRequest);
        for (SearchResultItem searchResultItem : searchResultItems) {
            try {
                titleMapping.mapSearchResult(searchResultItem, configProvider.getBaseConfig().getSearching().getCustomMappings());
            } catch (Exception e) {
                error("Error mapping search result title for " + searchResultItem.getTitle(), e);
            }
            overwriteNaCategoryWithSearchTypeCategory(searchRequest, searchResultItem);
        }

        indexerSearchResult.setPageSize(searchResultItems.size());
        //Needed to find the first result old enough for a minimum age, see MinAgeOffsetSearch
        indexerSearchResult.rememberResultDates(searchResultItems);
        debug(LoggingMarkers.PERFORMANCE, "Parsing of results took {}ms", stopwatch.elapsed(TimeUnit.MILLISECONDS));
        AcceptorResult acceptorResult = resultAcceptor.acceptResults(searchResultItems, searchRequest, config);
        searchResultItems = acceptorResult.getAcceptedResults();
        indexerSearchResult.setReasonsForRejection(acceptorResult.getReasonsForRejection());

        searchResultItems = persistSearchResults(searchResultItems, indexerSearchResult);
        indexerSearchResult.setSearchResultItems(searchResultItems);
        indexerSearchResult.setResponseTime(responseTime);

        completeIndexerSearchResult(response, indexerSearchResult, acceptorResult, searchRequest, offset, limit);
        info("Successfully executed search call in {}ms with {} total results", responseTime, indexerSearchResult.getTotalResults());

        int endIndex = Math.min(indexerSearchResult.getOffset() + indexerSearchResult.getPageSize(), indexerSearchResult.getOffset() + searchResultItems.size());
        endIndex = Math.min(indexerSearchResult.getTotalResults(), endIndex);
        debug("Returning results {}-{} of {} available ({} already rejected)", indexerSearchResult.getOffset(), endIndex, indexerSearchResult.getTotalResults(), acceptorResult.getNumberOfRejectedResults());

        return indexerSearchResult;
    }

    private void overwriteNaCategoryWithSearchTypeCategory(SearchRequest searchRequest, SearchResultItem searchResultItem) {
        if (!categoryProvider.getNotAvailable().equals(searchResultItem.getCategory()) || !configProvider.getBaseConfig().getCategoriesConfig().isOverwriteNaWithSearchCategory()) {
            debug(LoggingMarkers.CATEGORY_MAPPING, "Search result {} with category {} not N/A or overwriting disabled ", searchResultItem.getTitle(), searchResultItem.getCategory().getName());
            return;
        }
        if (searchRequest.getSearchType() == SearchType.SEARCH) {
            debug(LoggingMarkers.CATEGORY_MAPPING, "Search type is SEARCH so no overwriting possible");
            return;
        }

        debug(LoggingMarkers.CATEGORY_MAPPING, "Overwriting N/A category for {} with search category {}", searchResultItem.getTitle(), searchRequest.getCategory());
        searchResultItem.setCategory(searchRequest.getCategory());
    }

    /**
     * Responsible for filling the meta data of the IndexerSearchResult, e.g. number of available results and the used offset
     *
     * @param response            The web response from the indexer
     * @param indexerSearchResult The result to fill
     * @param acceptorResult      The result acceptor result
     * @param searchRequest       The original search request
     */
    protected abstract void completeIndexerSearchResult(T response, IndexerSearchResult indexerSearchResult, AcceptorResult acceptorResult, SearchRequest searchRequest, int offset, Integer limit);

    /**
     * Parse the given indexer web response and return the search result items
     *
     * @param searchRequestResponse The web response, e.g. an RssRoot or an HTML string
     * @param searchRequest         The request used for the search
     * @return A list of SearchResultItems or empty
     * @throws IndexerParsingException Thrown when the web response could not be parsed
     */
    protected abstract List<SearchResultItem> getSearchResultItems(T searchRequestResponse, SearchRequest searchRequest) throws IndexerParsingException;

    protected abstract UriComponentsBuilder buildSearchUrl(SearchRequest searchRequest, Integer offset, Integer limit) throws IndexerSearchAbortedException;

    public abstract NfoResult getNfo(String guid);

    public DetailsResult getDetails(String guid, long searchResultId) throws IndexerAccessException {
        return DetailsResult.unsuccessful("Unsupported");
    }

    //May be overwritten by specific indexer implementations
    protected String cleanupQuery(String query) {
        if (configProvider.getBaseConfig().getSearching().isReplaceUmlauts()) {
            return CustomQueryAndTitleMappingHandler.removeDiacriticalAndUmlauts(query);
        }
        return query;
    }


    protected List<SearchResultItem> persistSearchResults(List<SearchResultItem> searchResultItems, IndexerSearchResult indexerSearchResult) {
        Stopwatch stopwatch = Stopwatch.createStarted();
        Object dbLock = config == null || getName() == null ? this : DB_LOCKS.computeIfAbsent(getName(), x -> new Object());
        synchronized (dbLock) { //Locking per indexer prevents multiple threads trying to save the same "new" results to the database
            searchResultPersistor.persistSearchResults(this, searchResultItems, indexerSearchResult);
        }

        getLogger().debug(LoggingMarkers.PERFORMANCE, "Persisting {} search results took {}ms", searchResultItems.size(), stopwatch.elapsed(TimeUnit.MILLISECONDS));
        return searchResultItems;
    }

    protected void handleSuccess(IndexerApiAccessType accessType, Long responseTime) {
        reenableAfterSuccessfulCall();
        saveApiAccess(accessType, responseTime, IndexerAccessResult.SUCCESSFUL, true);
    }

    private void reenableAfterSuccessfulCall() {
        final IndexerReenabledNotificationEvent event;
        synchronized (RATE_LIMITS) {
            if (getRateLimitedUntil(IndexerApiAccessType.SEARCH).isPresent()) {
                //The successful call was made before or at the same time as the one that was rejected
                return;
            }
            event = reenable();
        }
        if (event != null) {
            eventPublisher.publishEvent(event);
        }
    }

    /**
     * @return The event to publish or null if the indexer had not failed before
     */
    private IndexerReenabledNotificationEvent reenable() {
        IndexerReenabledNotificationEvent event = null;
        //New state can only be enabled; if the user had disabled the indexer it wouldn't've been called
        if (getConfig().getDisabledLevel() > 0) {
            debug("Indexer was successfully called after {} failed attempts in a row", getConfig().getDisabledLevel());
            event = new IndexerReenabledNotificationEvent(getConfig().getName(), getConfig().getDisabledAt());
        }
        //Only save if anything changed, otherwise the config file would be rewritten after every successful call
        boolean configChanged = getConfig().getState() != IndexerConfig.State.ENABLED
            || getConfig().getLastError() != null
            || getConfig().getDisabledUntil() != null
            || getConfig().getDisabledLevel() != 0
            || getConfig().getDisabledAt() != null;
        if (configChanged) {
            getConfig().setState(IndexerConfig.State.ENABLED);
            getConfig().setLastError(null);
            getConfig().setDisabledUntil(null);
            getConfig().setDisabledLevel(0);
            getConfig().setDisabledAt(null);
            baseConfigHandler.save(false);
        }
        return event;
    }

    protected void handleFailure(String reason, Boolean disablePermanently, IndexerApiAccessType accessType, Long responseTime, IndexerAccessResult accessResult) {
        if (!disablePermanently && configProvider.getBaseConfig().getSearching().isIgnoreTemporarilyDisabled()) {
            return;
        }
        final IndexerConfig.State newState;
        synchronized (RATE_LIMITS) {
            newState = disableAfterFailure(reason, disablePermanently);
        }
        if (newState != null) {
            eventPublisher.publishEvent(new IndexerDisabledNotificationEvent(indexer.getName(), newState, reason));
        }

        saveApiAccess(accessType, responseTime, accessResult, false);
    }

    /**
     * @return The new state or null if it was not changed because the indexer is already paused
     */
    private IndexerConfig.State disableAfterFailure(String reason, boolean disablePermanently) {
        if (disablePermanently) {
            getLogger().warn("Because an unrecoverable error occurred {} will be permanently disabled until reenabled by the user", indexer.getName());
            getConfig().setState(IndexerConfig.State.DISABLED_SYSTEM);
        } else {
            if (getRateLimitedUntil(IndexerApiAccessType.SEARCH).isPresent()) {
                //Already paused, e.g. by a parallel call. Don't replace the time with a different one
                return null;
            }
            getConfig().setState(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
            getConfig().setDisabledLevel(getConfig().getDisabledLevel() + 1);
            long minutesToAdd = DISABLE_PERIODS.get(Math.min(DISABLE_PERIODS.size() - 1, getConfig().getDisabledLevel()));
            Instant disabledUntil = Instant.now().plus(minutesToAdd, ChronoUnit.MINUTES);
            getConfig().setDisabledUntil(disabledUntil.toEpochMilli());
            getLogger().warn("Because an error occurred {} will be temporarily disabled until {}. This is error number {} in a row", indexer.getName(), disabledUntil, getConfig().getDisabledLevel());
        }
        getConfig().setLastError(reason);
        getConfig().setDisabledAt(Instant.now());
        baseConfigHandler.save(false);
        return getConfig().getState();
    }

    /**
     * Pauses the indexer after it returned "too many requests". Doesn't save the API access.
     *
     * @param retryAfter How long the indexer asked to wait. If it did, that is no error of the indexer: the pause lasts
     *                   exactly that long and doesn't count as failure. If null the usual disable periods are used, but
     *                   several rejected calls during one pause only count once.
     */
    public void handleRateLimit(Duration retryAfter, String reason, IndexerApiAccessType accessType) {
        boolean disabledBecauseOfFailure = false;
        synchronized (RATE_LIMITS) {
            final IndexerConfig liveConfig = getLiveConfig();
            //Must be determined before the state is changed. Limits which the user overruled by reenabling the indexer are dropped
            final Instant previousLimit = getRateLimitedUntil(IndexerApiAccessType.SEARCH).orElse(null);
            final Instant previousDownloadsLimit = getRateLimitedUntil(IndexerApiAccessType.NZB).orElse(null);
            final Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
            //An indexer disabled by the user or permanently must stay that way. It may still be called for downloads
            final boolean canBePaused = liveConfig.getState() == IndexerConfig.State.ENABLED || liveConfig.getState() == IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY;
            Instant pausedUntil = null;
            if (liveConfig.getState() == IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY && liveConfig.getDisabledUntil() != null && liveConfig.getDisabledUntil() > now.toEpochMilli()) {
                pausedUntil = Instant.ofEpochMilli(liveConfig.getDisabledUntil());
            }

            final Instant limitedUntil;
            if (retryAfter != null) {
                limitedUntil = now.plus(retryAfter).truncatedTo(ChronoUnit.MILLIS);
            } else if (!canBePaused || configProvider.getBaseConfig().getSearching().isIgnoreTemporarilyDisabled()) {
                return;
            } else if (pausedUntil != null) {
                limitedUntil = pausedUntil;
            } else {
                liveConfig.setDisabledLevel(liveConfig.getDisabledLevel() + 1);
                liveConfig.setDisabledAt(now);
                limitedUntil = now.plus(DISABLE_PERIODS.get(Math.min(DISABLE_PERIODS.size() - 1, liveConfig.getDisabledLevel())), ChronoUnit.MINUTES);
                disabledBecauseOfFailure = true;
            }

            if (canBePaused) {
                liveConfig.setState(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);
                liveConfig.setDisabledUntil(latest(pausedUntil, limitedUntil).toEpochMilli());
                liveConfig.setLastError(reason);
                baseConfigHandler.save(false);
            }
            //Without a specified time the search may have used up the API hits, which often doesn't affect downloads
            final Instant downloadsLimitedUntil = retryAfter != null || accessType == IndexerApiAccessType.NZB ? limitedUntil : null;
            RATE_LIMITS.put(getName(), new RateLimit(latest(previousLimit, limitedUntil), latest(previousDownloadsLimit, downloadsLimitedUntil)));
            getLogger().warn("{} reported too many requests and will not be used until {}", getName(), limitedUntil);
        }
        if (disabledBecauseOfFailure) {
            eventPublisher.publishEvent(new IndexerDisabledNotificationEvent(getName(), IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY, reason));
        }
    }

    /**
     * @param accessType The type of the intended call
     * @return The time until which the indexer must not be called because it reported too many requests. Empty if it may be called.
     */
    public Optional<Instant> getRateLimitedUntil(IndexerApiAccessType accessType) {
        if (config == null || getName() == null) {
            return Optional.empty();
        }
        final RateLimit rateLimit = RATE_LIMITS.get(getName());
        if (rateLimit == null) {
            return Optional.empty();
        }
        final Instant until = accessType == IndexerApiAccessType.NZB ? rateLimit.downloadsUntil() : rateLimit.until();
        if (until == null || !until.isAfter(Instant.now())) {
            return Optional.empty();
        }
        final IndexerConfig liveConfig = getLiveConfig();
        final boolean reenabledByUser = switch (liveConfig.getState()) {
            case ENABLED -> true;
            case DISABLED_SYSTEM_TEMPORARY -> liveConfig.getDisabledUntil() == null || liveConfig.getDisabledUntil() < until.toEpochMilli();
            case DISABLED_SYSTEM, DISABLED_USER -> false;
        };
        return reenabledByUser ? Optional.empty() : Optional.of(until);
    }

    /**
     * The config of this instance is outdated if the config was changed while a search is running or results are cached.
     */
    private IndexerConfig getLiveConfig() {
        return configProvider.getBaseConfig().getIndexers().stream()
            .filter(x -> getName().equals(x.getName()))
            .findFirst()
            .orElse(config);
    }

    private static Instant latest(Instant a, Instant b) {
        if (a == null || b == null) {
            return a == null ? b : a;
        }
        return a.isAfter(b) ? a : b;
    }

    /**
     * @param until          No searches and other API calls until then
     * @param downloadsUntil No downloads until then. Null if downloads aren't limited
     */
    record RateLimit(Instant until, Instant downloadsUntil) {
    }

    private void saveApiAccess(IndexerApiAccessType accessType, Long responseTime, IndexerAccessResult accessResult, boolean successful) {
        IndexerApiAccessEntity apiAccess = new IndexerApiAccessEntity(indexer);
        apiAccess.setAccessType(accessType);
        apiAccess.setResponseTime(responseTime);
        apiAccess.setResult(accessResult);
        apiAccess.setTime(Instant.now());
        if (configProvider.getBaseConfig().getMain().isKeepHistory()) {
            indexerApiAccessRepository.save(apiAccess);
        }

        indexerApiAccessShortRepository.save(new IndexerApiAccessEntityShort(indexer, successful, accessType));
    }

    protected void handleIndexerAccessException(IndexerAccessException e, IndexerApiAccessType accessType) {
        boolean disablePermanently = false;
        IndexerAccessResult apiAccessResult;
        String message = e.getMessage();
        if (e instanceof IndexerRateLimitedException) {
            //The indexer was not called, so there's nothing to save
            debug(message);
            return;
        }
        final WebAccessException rateLimitCause = getRateLimitCause(e);
        if (rateLimitCause != null) {
            warn(message);
            handleRateLimit(rateLimitCause.getRetryAfter(), message, accessType);
            saveApiAccess(accessType, null, IndexerAccessResult.CONNECTION_ERROR, false);
            return;
        }
        if (e instanceof IndexerAuthException) {
            error("Indexer refused authentication");
            disablePermanently = true;
            apiAccessResult = IndexerAccessResult.AUTH_ERROR;
        } else if (e instanceof IndexerErrorCodeException) {
            error(message, e);
            apiAccessResult = IndexerAccessResult.API_ERROR;
        } else if (e instanceof IndexerUnreachableException) {
            message = e.getCause() != null ? e.getCause().getMessage() : e.getMessage();
            error(message, e);
            apiAccessResult = IndexerAccessResult.CONNECTION_ERROR;
        } else {
            //Anything else is probably a coding error, don't disable indexer
            saveApiAccess(accessType, null, IndexerAccessResult.HYDRA_ERROR, true); //Save as success, it's our fault
            error("An unexpected error occurred while communicating with the indexer: " + e.getMessage());
            return;
        }
        handleFailure(e.getMessage(), disablePermanently, accessType, null, apiAccessResult);
    }

    /**
     * @return The cause if the indexer returned "too many requests", otherwise null
     */
    protected static WebAccessException getRateLimitCause(IndexerAccessException e) {
        return e.getCause() instanceof WebAccessException webAccessException && webAccessException.getCode() == 429 ? webAccessException : null;
    }


    /**
     * Implementations should call {link #getAndStoreResultToDatabase(java.net.URI, java.lang.Class, org.nzbhydra.database.IndexerApiAccessType)} with the class of the response
     *
     * @param uri           Called URI
     * @param apiAccessType Access type
     * @return The response from the indexer
     */
    protected abstract T getAndStoreResultToDatabase(URI uri, IndexerApiAccessType apiAccessType) throws IndexerAccessException;

    /**
     * Makes a call to the URI, saves the access result to the database and returns the web call response
     *
     * @param uri           URI to call
     * @param responseType  The type to expect from the response (e.g. RssRoot.class or String.class)
     * @param apiAccessType The API access type, needed for the database entry
     * @param <T>           Type to expect from the call
     * @return The web response
     */
    protected <T> T getAndStoreResultToDatabase(URI uri, Class<T> responseType, IndexerApiAccessType apiAccessType) throws IndexerAccessException {
        final Optional<Instant> rateLimitedUntil = getRateLimitedUntil(apiAccessType);
        if (rateLimitedUntil.isPresent()) {
            throw new IndexerRateLimitedException("Not calling " + getName() + " because it's rate limited until " + rateLimitedUntil.get());
        }
        Stopwatch stopwatch = Stopwatch.createStarted();
        T result;
        try {
            result = callInderWebAccess(uri, responseType);
        } catch (IndexerAccessException e) {
            if (apiAccessType != IndexerApiAccessType.SEARCH && getRateLimitCause(e) != null) {
                //Failed searches are handled by search(), for the other calls nobody else would do it
                handleIndexerAccessException(e, apiAccessType);
            }
            throw e;
        }

        long responseTime = stopwatch.elapsed(TimeUnit.MILLISECONDS);
        debug(LoggingMarkers.PERFORMANCE, "Call to {} took {}ms", uri, responseTime);
        PendingApiAccess pendingAccess = PENDING_SEARCH_ACCESS.get();
        if (pendingAccess != null && !pendingAccess.isSet() && apiAccessType == IndexerApiAccessType.SEARCH) {
            //Saved by buildSearchUrlAndCall once the response was processed
            reenableAfterSuccessfulCall();
            pendingAccess.accessType = apiAccessType;
            pendingAccess.responseTime = responseTime;
        } else {
            handleSuccess(apiAccessType, responseTime);
        }
        return result;
    }

    <T> T callInderWebAccess(URI uri, Class<T> responseType) throws IndexerAccessException {
        return indexerWebAccess.get(uri, config, responseType);
    }

    protected String generateQueryIfApplicable(SearchRequest searchRequest, String query) throws IndexerSearchAbortedException {
        return queryGenerator.generateQueryIfApplicable(searchRequest, query, this);
    }

    public String getName() {
        return config.getName();
    }

    public IndexerEntity getIndexerEntity() {
        return indexer;
    }


    public String cleanUpTitle(String title) {
        if (Strings.isNullOrEmpty(title)) {
            return title;
        }
        title = title.trim().replace("&", "");

        Optional<Pattern> pattern = cleanupPattern;
        if (pattern == null) {
            pattern = buildCleanupPattern();
            cleanupPattern = pattern;
        }
        if (pattern.isEmpty()) {
            return title;
        }

        Matcher matcher = pattern.get().matcher(title);
        while (matcher.matches()) {
            title = matcher.replaceAll("$1").trim();
            matcher = pattern.get().matcher(title);
        }

        return title;
    }

    private Optional<Pattern> buildCleanupPattern() {
        List<String> removeTrailing = configProvider.getBaseConfig().getSearching().getRemoveTrailing().stream().map(x -> x.toLowerCase().trim()).toList();
        if (removeTrailing.isEmpty()) {
            return Optional.empty();
        }
        String allPattern = "^(?<keep>.*)(" + removeTrailing.stream().map(x -> x.replace("*", "WILDCARDXXX").replaceAll("[-\\[\\]{}()*+?.,\\\\\\\\^$|#]", "\\\\$0").replace("WILDCARDXXX", ".*") + "$").collect(Collectors.joining("|")) + ")";
        return Optional.of(Pattern.compile(allPattern, Pattern.CASE_INSENSITIVE));
    }


    public Optional<Instant> tryParseDate(String dateString) {
        for (DateTimeFormatter formatter : DATE_FORMATs) {
            try {
                Instant instant = Instant.from(formatter.parse(dateString));
                return Optional.of(instant);
            } catch (DateTimeParseException e) {
                debug("Unable to parse date string " + dateString);
            }
        }
        return Optional.empty();
    }


    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (o == null || getClass() != o.getClass()) {
            return false;
        }
        Indexer<?> that = (Indexer<?>) o;
        return Objects.equal(indexer.getName(), that.indexer.getName());
    }

    @Override
    public int hashCode() {
        return (getConfig() == null || getConfig().getName() == null) ? 0 : config.getName().hashCode();
    }

    @Override
    public String toString() {
        return config.getName();
    }

    protected void warn(String msg) {
        getLogger().warn(getName() + ": " + msg);
    }

    protected void error(String msg) {
        getLogger().error(getName() + ": " + msg);
    }

    protected void error(String msg, Throwable t) {
        getLogger().error(getName() + ": " + msg, t);
    }

    protected void info(String msg, Object... arguments) {
        getLogger().info(getName() + ": " + msg, arguments);
    }

    protected void debug(String msg, Object... arguments) {
        getLogger().debug(getName() + ": " + msg, arguments);
    }

    protected void debug(Marker marker, String msg, Object... arguments) {
        getLogger().debug(marker, getName() + ": " + msg, arguments);
    }


    protected abstract Logger getLogger();
}
