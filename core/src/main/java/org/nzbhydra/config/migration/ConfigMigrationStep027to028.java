package org.nzbhydra.config.migration;

import org.nzbhydra.searching.LanguageNormalizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Rewrites the entries of {@code searching.languagesToKeep} to the English language names that indexer languages are
 * now compared as (#1131), e.g. "english" or "en" become "English". Duplicates resulting from that are removed.
 */
public class ConfigMigrationStep027to028 implements ConfigMigrationStep {

    private static final Logger logger = LoggerFactory.getLogger(ConfigMigrationStep027to028.class);

    @Override
    public int forVersion() {
        return 27;
    }

    @Override
    public Map<String, Object> migrate(Map<String, Object> toMigrate) {
        final Map<String, Object> searching = getFromMap(toMigrate, "searching");
        if (searching == null || !(searching.get("languagesToKeep") instanceof List<?> list)) {
            return toMigrate;
        }
        final List<String> languages = new ArrayList<>();
        for (Object entry : list) {
            if (entry instanceof String string) {
                languages.add(string);
            }
        }
        final List<String> normalized = LanguageNormalizer.normalize(languages);
        if (!normalized.equals(languages)) {
            logger.info("Normalized languages to keep from {} to {}", languages, normalized);
        }
        searching.put("languagesToKeep", normalized);
        return toMigrate;
    }

}
