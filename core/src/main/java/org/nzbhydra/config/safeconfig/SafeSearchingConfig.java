package org.nzbhydra.config.safeconfig;

import lombok.Getter;
import org.nzbhydra.config.SearchingConfig;
import org.nzbhydra.searching.LanguageNormalizer;

import java.util.List;


@Getter
public class SafeSearchingConfig {

    private final boolean ignoreTemporarilyDisabled;
    private final Integer coverSize;
    private final Integer maxAge;
    private final boolean showQuickFilterButtons;
    private final boolean alwaysShowQuickFilterButtons;
    private final List<String> customQuickFilterButtons;
    private final List<String> preselectQuickFilterButtons;
    private final boolean showQualityIndicator;
    private final List<String> languagesToDisplay;

    public SafeSearchingConfig(SearchingConfig searchingConfig) {
        coverSize = searchingConfig.getCoverSize();
        showQuickFilterButtons = searchingConfig.isShowQuickFilterButtons();
        alwaysShowQuickFilterButtons = searchingConfig.isAlwaysShowQuickFilterButtons();
        customQuickFilterButtons = searchingConfig.getCustomQuickFilterButtons();
        preselectQuickFilterButtons = searchingConfig.getPreselectQuickFilterButtons();
        maxAge = searchingConfig.getMaxAge().orElse(null);
        ignoreTemporarilyDisabled = searchingConfig.isIgnoreTemporarilyDisabled();
        showQualityIndicator = searchingConfig.isShowMovieQualityIndicator();
        languagesToDisplay = LanguageNormalizer.normalize(searchingConfig.getLanguagesToDisplay());
    }


}
