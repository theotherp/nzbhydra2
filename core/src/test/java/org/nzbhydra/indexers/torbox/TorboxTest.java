package org.nzbhydra.indexers.torbox;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.nzbhydra.config.BaseConfig;
import org.nzbhydra.config.BaseConfigHandler;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.config.indexer.IndexerConfig;
import org.nzbhydra.indexers.IndexerApiAccessEntityShortRepository;
import org.nzbhydra.indexers.IndexerApiAccessRepository;
import org.nzbhydra.indexers.IndexerEntity;
import org.nzbhydra.indexers.IndexerWebAccess;
import org.nzbhydra.indexers.QueryGenerator;
import org.nzbhydra.indexers.SearchRequestIdConverter;
import org.nzbhydra.indexers.exceptions.IndexerAccessException;
import org.nzbhydra.indexers.exceptions.IndexerUnreachableException;
import org.nzbhydra.indexers.torbox.mapping.TorboxSearchResponse;
import org.nzbhydra.searching.searchrequests.SearchRequest;
import org.nzbhydra.webaccess.WebAccessException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class TorboxTest {

    private static final int INSTANCES = 10;

    private final TorboxSearchExecutor searchExecutor = new TorboxSearchExecutor();

    @Mock
    private QueryGenerator queryGeneratorMock;
    @Mock
    private SearchRequestIdConverter searchRequestIdConverterMock;
    @Mock
    private IndexerWebAccess indexerWebAccessMock;

    @AfterEach
    public void tearDown() {
        searchExecutor.shutdown();
    }

    @Test
    public void shouldNotAccumulateSearchThreadsWhenInstancesAreReplaced() throws Exception {
        when(queryGeneratorMock.generateQueryIfApplicable(any(), any(), any())).thenReturn("query");
        when(indexerWebAccessMock.get(any(), any(), eq(TorboxSearchResponse.class))).thenThrow(new IndexerAccessException("mocked"));
        long threadsBefore = countSearchThreads();

        for (int i = 0; i < INSTANCES; i++) {
            // Like SearchModuleProvider.loadIndexers on every config save: a new instance replaces the old one
            Torbox torbox = createTorbox();
            assertThatThrownBy(() -> torbox.buildSearchUrlAndCall(mock(SearchRequest.class), 0, 100))
                .isInstanceOf(IndexerAccessException.class);
        }

        // A search runs two calls in parallel. Allow some slack for a thread that is still finishing when the next
        // search starts, but nowhere near two threads per discarded instance.
        assertThat(countSearchThreads() - threadsBefore).isLessThanOrEqualTo(4);
    }

    private Torbox createTorbox() {
        Torbox torbox = new Torbox(queryGeneratorMock, searchExecutor);
        ReflectionTestUtils.setField(torbox, "searchRequestIdConverter", searchRequestIdConverterMock);
        ReflectionTestUtils.setField(torbox, "indexerWebAccess", indexerWebAccessMock);
        IndexerConfig config = new IndexerConfig();
        config.setName("torbox");
        ReflectionTestUtils.setField(torbox, "config", config);
        return torbox;
    }

    private static long countSearchThreads() {
        return Thread.getAllStackTraces().keySet().stream()
            .filter(Thread::isAlive)
            .filter(thread -> thread.getName().startsWith(TorboxSearchExecutor.THREAD_NAME_PREFIX))
            .count();
    }

    @Test
    public void shouldSaveOneAccessPerRateLimitedCallAndNoneWithoutCall() throws Exception {
        when(queryGeneratorMock.generateQueryIfApplicable(any(), any(), any())).thenReturn("query");
        //Both calls must have been started before the first one is rejected
        CountDownLatch bothCalled = new CountDownLatch(2);
        when(indexerWebAccessMock.get(any(), any(), eq(TorboxSearchResponse.class))).thenAnswer(invocation -> {
            bothCalled.countDown();
            bothCalled.await(5, TimeUnit.SECONDS);
            throw new IndexerUnreachableException("Too many requests", new WebAccessException("Too many requests", null, 429, Duration.ofSeconds(30)));
        });
        IndexerApiAccessEntityShortRepository shortRepository = mock(IndexerApiAccessEntityShortRepository.class);
        ConfigProvider configProvider = mock(ConfigProvider.class);
        BaseConfig baseConfig = new BaseConfig();
        when(configProvider.getBaseConfig()).thenReturn(baseConfig);
        Torbox torbox = createTorbox();
        IndexerConfig config = torbox.getConfig();
        config.setName("rate limited torbox");
        ReflectionTestUtils.setField(torbox, "indexer", new IndexerEntity("rate limited torbox"));
        ReflectionTestUtils.setField(torbox, "configProvider", configProvider);
        ReflectionTestUtils.setField(torbox, "indexerApiAccessShortRepository", shortRepository);
        ReflectionTestUtils.setField(torbox, "indexerApiAccessRepository", mock(IndexerApiAccessRepository.class));
        ReflectionTestUtils.setField(torbox, "baseConfigHandler", mock(BaseConfigHandler.class));
        ReflectionTestUtils.setField(torbox, "eventPublisher", mock(ApplicationEventPublisher.class));

        torbox.search(mock(SearchRequest.class), 0, 100);

        verify(shortRepository, times(2)).save(any());
        assertThat(config.getState()).isEqualTo(IndexerConfig.State.DISABLED_SYSTEM_TEMPORARY);

        torbox.search(mock(SearchRequest.class), 0, 100);

        verify(shortRepository, times(2)).save(any());
        verify(indexerWebAccessMock, times(2)).get(any(), any(), eq(TorboxSearchResponse.class));
    }
}
