package org.nzbhydra.downloading.nzbs;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.SearchSource;
import org.nzbhydra.downloading.DownloadResult;
import org.nzbhydra.downloading.FileHandler;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class NzbHandlingWebTest {

    @Mock
    private FileHandler fileHandler;
    @Mock
    private ConfigProvider configProvider;

    @InjectMocks
    private NzbHandlingWeb testee;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() throws Exception {
        BaseConfig baseConfig = new BaseConfig();
        baseConfig.getMain().setApiKey("apikey");
        when(configProvider.getBaseConfig()).thenReturn(baseConfig);
        DownloadResult result = mock(DownloadResult.class);
        when(result.getAsResponseEntity()).thenReturn(ResponseEntity.ok().build());
        when(fileHandler.getFileByGuid(any(), eq(SearchSource.API), any())).thenReturn(result);
        mockMvc = MockMvcBuilders.standaloneSetup(testee).build();
    }

    @Test
    void shouldPassTheTokenOfALinkSentToADownloaderToTheFileHandler() throws Exception {
        //The link as DownloadUrlBuilder builds it for a downloader, see DownloadUrlBuilderTest
        mockMvc.perform(get("/getnzb/api/123?hydraAddToken=token&apikey=apikey"))
                .andExpect(status().isOk());

        verify(fileHandler).getFileByGuid("123", SearchSource.API, "token");
    }

    @Test
    void shouldServeALinkWithoutToken() throws Exception {
        mockMvc.perform(get("/getnzb/api/123?apikey=apikey"))
                .andExpect(status().isOk());

        verify(fileHandler).getFileByGuid(eq("123"), eq(SearchSource.API), isNull());
    }
}
