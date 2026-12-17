package org.nzbhydra.config.validation;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.downloading.DownloaderConfig;
import org.nzbhydra.config.downloading.RemoveFinishedDownloads;

import static org.assertj.core.api.Assertions.assertThat;

class DownloaderConfigValidatorTest {

    private final DownloaderConfigValidator testee = new DownloaderConfigValidator();
    private BaseConfig baseConfig;
    private DownloaderConfig downloaderConfig;

    @BeforeEach
    void setUp() {
        baseConfig = new BaseConfig();
        baseConfig.getDownloading().setUpdateStatuses(true);
        baseConfig.getMain().setKeepHistory(true);
        downloaderConfig = new DownloaderConfig();
        downloaderConfig.setName("sab");
        downloaderConfig.setEnabled(true);
        downloaderConfig.setRemoveFinishedDownloads(RemoveFinishedDownloads.ALWAYS);
    }

    @Test
    void shouldNotWarnWhenStatusesAreUpdated() {
        ConfigValidationResult result = testee.validateConfig(baseConfig, baseConfig, downloaderConfig);

        assertThat(result.getWarningMessages()).isEmpty();
    }

    @Test
    void shouldWarnWhenRemovingFinishedDownloadsWithoutStatusUpdates() {
        baseConfig.getDownloading().setUpdateStatuses(false);

        ConfigValidationResult result = testee.validateConfig(baseConfig, baseConfig, downloaderConfig);

        assertThat(result.getWarningMessages()).singleElement().asString().contains("\"sab\"", "remove finished downloads");
    }

    @Test
    void shouldWarnWhenRemovingFinishedDownloadsWithoutHistory() {
        baseConfig.getMain().setKeepHistory(false);

        ConfigValidationResult result = testee.validateConfig(baseConfig, baseConfig, downloaderConfig);

        assertThat(result.getWarningMessages()).hasSize(1);
    }

    @Test
    void shouldNotWarnWhenNotRemovingFinishedDownloads() {
        baseConfig.getDownloading().setUpdateStatuses(false);
        downloaderConfig.setRemoveFinishedDownloads(RemoveFinishedDownloads.NEVER);

        ConfigValidationResult result = testee.validateConfig(baseConfig, baseConfig, downloaderConfig);

        assertThat(result.getWarningMessages()).isEmpty();
    }
}
