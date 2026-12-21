package org.nzbhydra.downloading.check;

import com.google.common.base.Strings;
import org.nzbhydra.Jackson;
import org.nzbhydra.config.category.Category;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.downloading.DownloadCheckFinding;
import org.nzbhydra.downloading.DownloadCheckFinding.Source;
import org.nzbhydra.searching.CategoryProvider;
import org.nzbhydra.webaccess.WebAccess;
import org.nzbhydra.webaccess.WebAccessException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;

/**
 * Asks Sonarr and Radarr whether the releases selected for download are already on disk. Each tool is only asked if
 * both its URL and its API key are set in the environment. Release titles are matched by the tools' own parse
 * endpoint, which only returns a series or movie if it's in their library. The releases are checked in parallel, and
 * whatever isn't answered within {@link #TOTAL_TIMEOUT} counts as not on disk, so the user never waits long.
 */
@Component
public class MediaLibraryCheckService implements DisposableBean {

    static final String SONARR_URL_PROPERTY = "nzbhydra.downloadCheck.sonarr.url";
    static final String SONARR_API_KEY_PROPERTY = "nzbhydra.downloadCheck.sonarr.apiKey";
    static final String RADARR_URL_PROPERTY = "nzbhydra.downloadCheck.radarr.url";
    static final String RADARR_API_KEY_PROPERTY = "nzbhydra.downloadCheck.radarr.apiKey";

    private static final Logger logger = LoggerFactory.getLogger(MediaLibraryCheckService.class);
    private static final int TIMEOUT_SECONDS = 5;
    private static final Duration TOTAL_TIMEOUT = Duration.ofSeconds(10);
    private static final int THREADS = 4;

    @Autowired
    private Environment environment;
    @Autowired
    private WebAccess webAccess;
    @Autowired
    private CategoryProvider categoryProvider;

    Duration totalTimeout = TOTAL_TIMEOUT;

    ExecutorService executor = Executors.newFixedThreadPool(THREADS, new ThreadFactory() {
        private final AtomicInteger counter = new AtomicInteger();

        @Override
        public Thread newThread(Runnable runnable) {
            Thread thread = new Thread(runnable, "media-library-check-" + counter.incrementAndGet());
            thread.setDaemon(true);
            return thread;
        }
    });

    public record Release(String title, String category) {
    }

    private record Tool(Source source, String url, String apiKey) {
    }

    public boolean isEnabled() {
        return getTool(Source.SONARR).isPresent() || getTool(Source.RADARR).isPresent();
    }

    @Override
    public void destroy() {
        executor.shutdownNow();
    }

    /**
     * Returns a finding for each release that's completely on disk according to Sonarr or Radarr. A tool that can't
     * be reached is not asked again for the remaining releases. Errors never fail the check.
     */
    public List<DownloadCheckFinding> check(List<Release> releases) {
        Set<Source> unreachableTools = ConcurrentHashMap.newKeySet();
        List<Callable<Optional<DownloadCheckFinding>>> tasks = releases.stream()
                .filter(release -> !Strings.isNullOrEmpty(release.title()))
                .<Callable<Optional<DownloadCheckFinding>>>map(release -> () -> checkWithTools(release, unreachableTools))
                .toList();
        if (tasks.isEmpty()) {
            return List.of();
        }
        List<Future<Optional<DownloadCheckFinding>>> futures;
        try {
            //Cancels whatever isn't done in time
            futures = executor.invokeAll(tasks, totalTimeout.toMillis(), TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return List.of();
        }
        List<DownloadCheckFinding> findings = new ArrayList<>();
        int unanswered = 0;
        for (Future<Optional<DownloadCheckFinding>> future : futures) {
            try {
                future.get().ifPresent(findings::add);
            } catch (CancellationException e) {
                unanswered++;
            } catch (ExecutionException e) {
                logger.warn("Unable to check whether a release is already on disk: {}", e.getCause().getMessage());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        if (unanswered > 0) {
            logger.warn("Sonarr or Radarr didn't answer within {} for {} release(s). They are assumed not to be on disk", totalTimeout, unanswered);
        }
        return findings;
    }

    private Optional<DownloadCheckFinding> checkWithTools(Release release, Set<Source> unreachableTools) {
        for (Tool tool : getToolsFor(release)) {
            if (unreachableTools.contains(tool.source())) {
                continue;
            }
            try {
                Optional<String> onDiskMessage = askTool(tool, release.title());
                if (onDiskMessage.isPresent()) {
                    logger.info("Result \"{}\" is already on disk according to {}: {}", DownloadCheckService.forLog(release.title()), tool.source(), onDiskMessage.get());
                    return Optional.of(new DownloadCheckFinding(tool.source(), release.title(), onDiskMessage.get()));
                }
            } catch (Exception e) {
                logger.warn("Unable to check with {} whether \"{}\" is already on disk: {}", tool.source(), DownloadCheckService.forLog(release.title()), e.getMessage());
                if (isUnreachable(e)) {
                    unreachableTools.add(tool.source());
                }
            }
        }
        return Optional.empty();
    }

    /**
     * A connection error or timeout means the tool is down, so it's not asked again. An error response is about one
     * title only.
     */
    private static boolean isUnreachable(Exception e) {
        if (e instanceof WebAccessException webAccessException) {
            return webAccessException.getCode() == 0;
        }
        return e instanceof IOException;
    }

    private List<Tool> getToolsFor(Release release) {
        Category category = categoryProvider.getByInternalName(release.category());
        SearchType searchType = category == null ? null : category.getSearchType();
        List<Source> sources;
        if (searchType == SearchType.MOVIE) {
            sources = List.of(Source.RADARR);
        } else if (searchType == SearchType.TVSEARCH) {
            sources = List.of(Source.SONARR);
        } else {
            sources = List.of(Source.SONARR, Source.RADARR);
        }
        return sources.stream()
                .map(this::getTool)
                .flatMap(Optional::stream)
                .toList();
    }

    private Optional<Tool> getTool(Source source) {
        String url = environment.getProperty(source == Source.SONARR ? SONARR_URL_PROPERTY : RADARR_URL_PROPERTY);
        String apiKey = environment.getProperty(source == Source.SONARR ? SONARR_API_KEY_PROPERTY : RADARR_API_KEY_PROPERTY);
        if (Strings.isNullOrEmpty(url) || Strings.isNullOrEmpty(apiKey)) {
            return Optional.empty();
        }
        return Optional.of(new Tool(source, url.replaceAll("/+$", ""), apiKey));
    }

    private Optional<String> askTool(Tool tool, String title) throws Exception {
        String url = tool.url() + "/api/v3/parse?title=" + URLEncoder.encode(title, StandardCharsets.UTF_8);
        String body = webAccess.callUrl(url, Map.of("X-Api-Key", tool.apiKey()), TIMEOUT_SECONDS);
        JsonNode parseResult = Jackson.JSON_MAPPER.readTree(body);
        return tool.source() == Source.RADARR ? checkMovie(parseResult) : checkEpisodes(parseResult);
    }

    /**
     * Radarr only includes the movie if the release matched one in its library. The movie has no hasFile flag here,
     * so the file is used. Paths are not included in the message: they're shown to users.
     */
    private Optional<String> checkMovie(JsonNode parseResult) {
        JsonNode movie = parseResult.path("movie");
        if (!movie.isObject()) {
            return Optional.empty();
        }
        JsonNode movieFile = movie.path("movieFile");
        if (movie.path("movieFileId").asLong(0) <= 0 && !movieFile.isObject()) {
            return Optional.empty();
        }
        return Optional.of(movie.path("title").asString("") + " (" + movie.path("year").asInt(0) + ") is already on disk");
    }

    /**
     * Sonarr only includes the series if the release matched one in its library, together with every episode the
     * release contains (all episodes of the season for a season pack). The release counts as on disk if all of them
     * have a file.
     */
    private Optional<String> checkEpisodes(JsonNode parseResult) {
        JsonNode series = parseResult.path("series");
        JsonNode episodes = parseResult.path("episodes");
        if (!series.isObject() || !episodes.isArray() || episodes.isEmpty()) {
            return Optional.empty();
        }
        List<JsonNode> episodeList = StreamSupport.stream(episodes.spliterator(), false).toList();
        if (!episodeList.stream().allMatch(episode -> episode.path("hasFile").asBoolean(false))) {
            return Optional.empty();
        }
        return Optional.of(series.path("title").asString("") + " " + describeEpisodes(episodeList) + " is already on disk");
    }

    private static String describeEpisodes(List<JsonNode> episodes) {
        if (episodes.size() == 1) {
            JsonNode episode = episodes.get(0);
            return String.format("S%02dE%02d", episode.path("seasonNumber").asInt(), episode.path("episodeNumber").asInt());
        }
        Set<Integer> seasons = episodes.stream().map(episode -> episode.path("seasonNumber").asInt()).collect(Collectors.toSet());
        if (seasons.size() == 1) {
            return String.format("S%02d (%d episodes)", seasons.iterator().next(), episodes.size());
        }
        return "(" + episodes.size() + " episodes)";
    }
}
