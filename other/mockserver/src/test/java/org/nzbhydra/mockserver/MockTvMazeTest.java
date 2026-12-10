package org.nzbhydra.mockserver;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class MockTvMazeTest {

    private final MockTvMaze testee = new MockTvMaze();

    @Test
    @SuppressWarnings("unchecked")
    void shouldFindDeterministicShowByTitle() {
        List<Map<String, Object>> results = testee.searchShows("lost");

        assertThat(results).hasSize(1);
        Map<String, Object> show = (Map<String, Object>) results.get(0).get("show");
        assertThat(show.get("id")).isEqualTo(123);
        assertThat(show.get("name")).isEqualTo("Lost");
        assertThat(show.get("premiered")).isEqualTo("2004-09-22");
    }

    @Test
    void shouldFindNoShowForOtherTitles() {
        assertThat(testee.searchShows("Something else")).isEmpty();
    }

    @Test
    void shouldReturnShowById() {
        assertThat(testee.getShow("123").get("name")).isEqualTo("Lost");
        assertThatThrownBy(() -> testee.getShow("1")).isInstanceOf(ResponseStatusException.class);
    }
}
