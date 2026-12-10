package org.nzbhydra.mockserver;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Answers the TVMaze requests of the system tests so that they don't depend on api.tvmaze.com being reachable. Only
 * knows the show "Lost", with the same IDs as on TVMaze.
 */
@RestController
public class MockTvMaze {

    private static final Logger logger = LoggerFactory.getLogger(MockTvMaze.class);

    public static final String DETERMINISTIC_SHOW_TITLE = "Lost";
    public static final int DETERMINISTIC_SHOW_TVMAZE_ID = 123;

    private static final Map<String, Object> LOST = Map.of(
        "id", DETERMINISTIC_SHOW_TVMAZE_ID,
        "name", DETERMINISTIC_SHOW_TITLE,
        "premiered", "2004-09-22",
        "externals", Map.of("tvrage", "4284", "thetvdb", "73739", "imdb", "tt0411008"));

    @GetMapping(value = "/tvmaze/search/shows", produces = MediaType.APPLICATION_JSON_VALUE)
    public List<Map<String, Object>> searchShows(@RequestParam("q") String query) {
        List<Map<String, Object>> result = DETERMINISTIC_SHOW_TITLE.equalsIgnoreCase(query)
            ? List.of(Map.of("score", 1, "show", LOST))
            : Collections.emptyList();
        logger.info("Returning {} TVMaze shows for query {}", result.size(), query);
        return result;
    }

    @GetMapping(value = "/tvmaze/shows/{id}", produces = MediaType.APPLICATION_JSON_VALUE)
    public Map<String, Object> getShow(@PathVariable("id") String id) {
        if (!String.valueOf(DETERMINISTIC_SHOW_TVMAZE_ID).equals(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown TVMaze ID " + id);
        }
        return LOST;
    }
}
