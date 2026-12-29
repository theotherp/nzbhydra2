package org.nzbhydra.web;

import com.google.common.util.concurrent.Uninterruptibles;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Answers;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.misc.UserAgentMapper;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.equalTo;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

@ExtendWith(MockitoExtension.class)
class InterceptorTest {

    @InjectMocks
    private Interceptor testee;
    @Mock(answer = Answers.RETURNS_DEEP_STUBS, strictness = Mock.Strictness.LENIENT)
    private ConfigProvider configProvider;
    @Mock
    private UserAgentMapper userAgentMapper;

    @BeforeEach
    void setUp() {
        SessionStorage.username.remove();
        SessionStorage.IP.remove();
    }

    @AfterEach
    void tearDown() {
        SessionStorage.username.remove();
        SessionStorage.IP.remove();
        testee.shutdownHostLookupExecutor();
    }

    private MockHttpServletRequest request(String uri, String remoteUser, String usernameParam) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", uri);
        request.setRequestURI(uri);
        request.setRemoteUser(remoteUser);
        if (usernameParam != null) {
            request.setParameter("username", usernameParam);
        }
        return request;
    }

    @Test
    void shouldIgnoreUsernameParameterForInternalApi() throws Exception {
        testee.preHandle(request("/internalapi/history/searches/forsearching", null, "alice"), new MockHttpServletResponse(), new Object());

        assertThat(SessionStorage.username.get()).isNull();
    }

    @Test
    void shouldIgnoreUsernameParameterForWebPages() throws Exception {
        testee.preHandle(request("/", null, "alice"), new MockHttpServletResponse(), new Object());

        assertThat(SessionStorage.username.get()).isNull();
    }

    @Test
    void shouldIgnoreUsernameParameterOnPathsMerelyStartingWithApiPrefix() throws Exception {
        testee.preHandle(request("/apiary", null, "alice"), new MockHttpServletResponse(), new Object());

        assertThat(SessionStorage.username.get()).isNull();
    }

    @Test
    void shouldHonourUsernameParameterForApiKeyDownloadPaths() throws Exception {
        testee.preHandle(request("/getnzb/api/123", null, "alice"), new MockHttpServletResponse(), new Object());
        assertThat(SessionStorage.username.get()).isEqualTo("alice");

        testee.preHandle(request("/gettorrent/api/123", null, "bob"), new MockHttpServletResponse(), new Object());
        assertThat(SessionStorage.username.get()).isEqualTo("bob");
    }

    @Test
    void shouldHonourUsernameParameterForApi() throws Exception {
        testee.preHandle(request("/api", null, "alice"), new MockHttpServletResponse(), new Object());

        assertThat(SessionStorage.username.get()).isEqualTo("alice");
    }

    @Test
    void shouldNeverOverrideRealRemoteUser() throws Exception {
        testee.preHandle(request("/getnzb/api/123", "bob", "alice"), new MockHttpServletResponse(), new Object());

        assertThat(SessionStorage.username.get()).isEqualTo("bob");
    }

    @Test
    void shouldNotTakeIpFromForwardedForSentByPublicClient() throws Exception {
        MockHttpServletRequest request = request("/", null, null);
        request.setRemoteAddr("203.0.113.7");
        request.addHeader("X-Forwarded-For", "198.51.100.1");

        testee.preHandle(request, new MockHttpServletResponse(), new Object());

        assertThat(SessionStorage.IP.get()).isEqualTo("203.0.113.7");
    }

    @Test
    void shouldTakeIpFromForwardedForSentByLocalProxy() throws Exception {
        MockHttpServletRequest request = request("/", null, null);
        request.setRemoteAddr("127.0.0.1");
        request.addHeader("X-Forwarded-For", "198.51.100.1, 203.0.113.7");

        testee.preHandle(request, new MockHttpServletResponse(), new Object());

        assertThat(SessionStorage.IP.get()).isEqualTo("203.0.113.7");
    }

    @Test
    void shouldUseIpResolvedByFilter() throws Exception {
        MockHttpServletRequest request = request("/", null, null);
        request.setRemoteAddr("198.51.100.1");
        request.setAttribute(ClientIpResolver.CLIENT_IP_ATTRIBUTE, "203.0.113.7");

        testee.preHandle(request, new MockHttpServletResponse(), new Object());

        assertThat(SessionStorage.IP.get()).isEqualTo("203.0.113.7");
    }

    @Test
    void shouldUseIpWithoutWaitingUntilHostIsKnown() throws Exception {
        enableMapIpToHost();
        CountDownLatch release = new CountDownLatch(1);
        testee.hostNameLookup = ip -> {
            Uninterruptibles.awaitUninterruptibly(release, 30, TimeUnit.SECONDS);
            return "client.example.org";
        };

        try {
            //No lookup finishes before it's released. Many IPs so that even a short wait per request would add up to more than the timeout.
            assertTimeoutPreemptively(Duration.ofSeconds(5), () -> {
                for (int i = 1; i <= 40; i++) {
                    String ip = "203.0.113." + i;
                    assertThat(getMappedIp(ip)).isEqualTo(ip);
                }
            });
        } finally {
            release.countDown();
        }

        await().untilAsserted(() -> assertThat(getMappedIp()).isEqualTo("client.example.org"));
    }

    @Test
    void shouldLookUpHostOnlyOnceForSameIp() throws Exception {
        enableMapIpToHost();
        AtomicInteger lookups = new AtomicInteger();
        testee.hostNameLookup = ip -> {
            lookups.incrementAndGet();
            return "client.example.org";
        };

        await().untilAsserted(() -> assertThat(getMappedIp()).isEqualTo("client.example.org"));
        assertThat(getMappedIp()).isEqualTo("client.example.org");

        assertThat(lookups.get()).isEqualTo(1);
    }

    @Test
    void shouldCacheUnknownHost() throws Exception {
        enableMapIpToHost();
        AtomicInteger lookups = new AtomicInteger();
        testee.hostNameLookup = ip -> {
            lookups.incrementAndGet();
            return ip;
        };

        assertThat(getMappedIp()).isEqualTo("203.0.113.7");
        await().untilAtomic(lookups, equalTo(1));
        assertThat(getMappedIp()).isEqualTo("203.0.113.7");

        assertThat(testee.recentHostLookups.asMap()).containsOnlyKeys("203.0.113.7");
        assertThat(lookups.get()).isEqualTo(1);
    }

    @Test
    void shouldKeepUsingOldHostWhileItIsLookedUpAgain() throws Exception {
        enableMapIpToHost();
        testee.hostNameLookup = ip -> "old.example.org";
        await().untilAsserted(() -> assertThat(getMappedIp()).isEqualTo("old.example.org"));

        CountDownLatch release = new CountDownLatch(1);
        testee.hostNameLookup = ip -> {
            Uninterruptibles.awaitUninterruptibly(release, 30, TimeUnit.SECONDS);
            return "new.example.org";
        };
        //Same as the entry expiring
        testee.recentHostLookups.invalidateAll();

        try {
            assertThat(getMappedIp()).isEqualTo("old.example.org");
        } finally {
            release.countDown();
        }
        await().untilAsserted(() -> assertThat(getMappedIp()).isEqualTo("new.example.org"));
    }

    @Test
    void shouldNotLookUpHostWhenMappingDisabled() throws Exception {
        AtomicInteger lookups = new AtomicInteger();
        testee.hostNameLookup = ip -> {
            lookups.incrementAndGet();
            return "client.example.org";
        };

        testee.preHandle(requestFromIp("203.0.113.7"), new MockHttpServletResponse(), new Object());

        assertThat(SessionStorage.IP.get()).isEqualTo("203.0.113.7");
        assertThat(lookups.get()).isZero();
    }

    private String getMappedIp() throws Exception {
        return getMappedIp("203.0.113.7");
    }

    private String getMappedIp(String ip) throws Exception {
        testee.preHandle(requestFromIp(ip), new MockHttpServletResponse(), new Object());
        return SessionStorage.IP.get();
    }

    private void enableMapIpToHost() {
        Mockito.when(configProvider.getBaseConfig().getMain().getLogging().isMapIpToHost()).thenReturn(true);
    }

    private MockHttpServletRequest requestFromIp(String ip) {
        MockHttpServletRequest request = request("/", null, null);
        request.setRemoteAddr(ip);
        return request;
    }
}
