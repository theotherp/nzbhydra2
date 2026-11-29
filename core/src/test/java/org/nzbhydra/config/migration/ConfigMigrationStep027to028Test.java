package org.nzbhydra.config.migration;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class ConfigMigrationStep027to028Test {

    private final ConfigMigrationStep027to028 testee = new ConfigMigrationStep027to028();

    private static Map<String, Object> config(List<String> languagesToKeep) {
        final Map<String, Object> searching = new HashMap<>();
        searching.put("languagesToKeep", new ArrayList<>(languagesToKeep));
        final Map<String, Object> map = new HashMap<>();
        map.put("searching", searching);
        return map;
    }

    @SuppressWarnings("unchecked")
    private static List<String> languagesToKeep(Map<String, Object> map) {
        return (List<String>) ((Map<String, Object>) map.get("searching")).get("languagesToKeep");
    }

    @Test
    void shouldNormalizeLanguagesToKeep() {
        final Map<String, Object> migrated = testee.migrate(config(List.of("english", "de", "French (FR)", "Klingon")));

        assertThat(languagesToKeep(migrated)).containsExactly("English", "German", "French", "Klingon");
    }

    @Test
    void shouldRemoveDuplicatesAndBlanks() {
        final Map<String, Object> migrated = testee.migrate(config(List.of("English", "en", "eng", " ", "en-US")));

        assertThat(languagesToKeep(migrated)).containsExactly("English");
    }

    @Test
    void shouldKeepEmptyList() {
        final Map<String, Object> migrated = testee.migrate(config(List.of()));

        assertThat(languagesToKeep(migrated)).isEmpty();
    }

    @Test
    void shouldIgnoreMissingSearchingSection() {
        final Map<String, Object> map = new HashMap<>();

        assertThat(testee.migrate(map)).isEmpty();
    }

    @Test
    void shouldBeForVersion27() {
        assertThat(testee.forVersion()).isEqualTo(27);
    }
}
