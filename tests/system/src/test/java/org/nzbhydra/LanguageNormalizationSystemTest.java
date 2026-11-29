package org.nzbhydra;

import org.junit.jupiter.api.Test;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.hydraconfigure.ConfigManager;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Language codes are mapped to names using the JDK's locale data (#1131), which a native image only contains if it
 * was included at build time. Without it "en" would silently stay "En" and never match "English".
 */
@SystemTest
public class LanguageNormalizationSystemTest {

    @Autowired
    private HydraClient hydraClient;
    @Autowired
    private ConfigManager configManager;

    @Test
    public void shouldNormalizeConfiguredLanguagesToDisplay() throws Exception {
        final BaseConfig baseConfig = configManager.getCurrentConfig();
        final List<String> previous = new ArrayList<>(baseConfig.getSearching().getLanguagesToDisplay());
        try {
            baseConfig.getSearching().setLanguagesToDisplay(List.of("en", "ger", "fr-FR", "Deutsch", "bn", "nb", "English (US)", "Klingon"));
            configManager.setConfig(baseConfig);

            final HydraResponse response = hydraClient.get("/internalapi/config/safe");

            assertThat(response.status()).isEqualTo(200);
            final JsonNode languages = Jackson.JSON_MAPPER.readTree(response.body()).get("searching").get("languagesToDisplay");
            final List<String> normalized = new ArrayList<>();
            languages.forEach(x -> normalized.add(x.asString()));
            assertThat(normalized).containsExactly("English", "German", "French", "Bengali", "Norwegian", "Klingon");
        } finally {
            final BaseConfig restored = configManager.getCurrentConfig();
            restored.getSearching().setLanguagesToDisplay(previous);
            configManager.setConfig(restored);
        }
    }

}
