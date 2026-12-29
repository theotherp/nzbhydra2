package org.nzbhydra.web;

import com.google.common.annotations.VisibleForTesting;
import com.google.common.base.Strings;
import com.google.common.cache.Cache;
import com.google.common.cache.CacheBuilder;
import com.google.common.util.concurrent.ThreadFactoryBuilder;
import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.nzbhydra.config.ConfigProvider;
import org.nzbhydra.misc.UserAgentMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.UnaryOperator;

@Component
public class Interceptor implements HandlerInterceptor {

    private static final Logger logger = LoggerFactory.getLogger(Interceptor.class);
    @Autowired
    private ConfigProvider configProvider;
    @Autowired
    private UserAgentMapper userAgentMapper;

    private static final List<String> API_KEY_PATHS = List.of("/api", "/rss", "/torznab/api", "/getnzb/api", "/gettorrent/api");

    private static final int HOST_LOOKUP_CACHE_SIZE = 500;
    private static final int HOST_LOOKUP_THREADS = 2;
    private static final int HOST_LOOKUP_QUEUE_SIZE = 50;

    /**
     * Last known host name by IP (the IP itself if it has none). Doesn't expire so that clients which rarely send requests
     * are still mapped, {@link #recentHostLookups} decides when a name is looked up again.
     */
    private final Cache<String, String> hostByIp = CacheBuilder.newBuilder()
            .maximumSize(HOST_LOOKUP_CACHE_SIZE)
            .build();

    /**
     * IPs which don't need a new lookup yet because one was started within the last hour.
     */
    @VisibleForTesting
    final Cache<String, Boolean> recentHostLookups = CacheBuilder.newBuilder()
            .maximumSize(HOST_LOOKUP_CACHE_SIZE)
            .expireAfterWrite(1, TimeUnit.HOURS)
            .build();

    private final ThreadPoolExecutor hostLookupExecutor = new ThreadPoolExecutor(HOST_LOOKUP_THREADS, HOST_LOOKUP_THREADS,
            30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(HOST_LOOKUP_QUEUE_SIZE),
            new ThreadFactoryBuilder().setDaemon(true).setNameFormat("HostLookup-%d").build(),
            new ThreadPoolExecutor.AbortPolicy());

    @VisibleForTesting
    UnaryOperator<String> hostNameLookup = Interceptor::lookUpHostName;

    public Interceptor() {
        hostLookupExecutor.allowCoreThreadTimeOut(true);
    }

    @PreDestroy
    public void shutdownHostLookupExecutor() {
        hostLookupExecutor.shutdownNow();
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        //Reset because this thread may have been reused. Most will be overwritten below but perhaps not all, e.g. username.
        SessionStorage.username.remove();
        //originalIp and clientIp are set (and cleared) per request by the ForwardedForRecognizingFilter
        SessionStorage.IP.remove();
        SessionStorage.userAgent.remove();
        SessionStorage.requestUrl.remove();
        SessionStorage.outputType.remove();

        //Forwarding headers are only trusted when sent by a proxy in the local network, see ClientIpResolver
        String ip = ClientIpResolver.resolve(request);
        if (configProvider.getBaseConfig().getMain().getLogging().isMapIpToHost()) {
            ip = mapIpToHost(ip);
        }
        if (configProvider.getBaseConfig().getMain().getLogging().isLogIpAddresses()) {
            MDC.put("IPADDRESS", ip);
        }

        SessionStorage.IP.set(ip);

        if (request.getRemoteUser() != null) {
            SessionStorage.username.set(request.getRemoteUser());
        } else if (request.getParameter("username") != null && isApiKeyAuthenticatedPath(request)) {
            //Only for external tools (downloaders using links built by DownloadUrlBuilder, API clients) so that history entries can be attributed.
            //This is unauthenticated metadata and must never be used for authorization decisions. Web/internal requests never take it from the parameter.
            SessionStorage.username.set(request.getParameter("username"));
        }
        if (configProvider.getBaseConfig().getMain().getLogging().isLogUsername()) {
            if (!Strings.isNullOrEmpty(SessionStorage.username.get())) {
                MDC.put("USERNAME", SessionStorage.username.get());
            }
        }
        SessionStorage.userAgent.set(userAgentMapper.getUserAgent(request.getHeader("User-Agent")));
        SessionStorage.requestUrl.set(request.getRequestURI());

        return true;
    }

    static boolean isApiKeyAuthenticatedPath(HttpServletRequest request) {
        String requestUri = request.getRequestURI();
        if (requestUri == null) {
            return false;
        }
        String path = requestUri;
        String contextPath = request.getContextPath();
        if (!Strings.isNullOrEmpty(contextPath) && path.startsWith(contextPath)) {
            path = path.substring(contextPath.length());
        }
        final String relativePath = path;
        return API_KEY_PATHS.stream().anyMatch(prefix -> relativePath.equals(prefix) || relativePath.startsWith(prefix + "/"));
    }

    /**
     * Returns the last known host name or, if there is none yet, the IP. Never waits for a lookup, those run in the background.
     */
    private String mapIpToHost(String ip) {
        if (recentHostLookups.asMap().putIfAbsent(ip, true) == null) {
            startHostLookup(ip);
        }
        String host = hostByIp.getIfPresent(ip);
        return host == null ? ip : host;
    }

    private void startHostLookup(String ip) {
        try {
            hostLookupExecutor.execute(() -> {
                try {
                    hostByIp.put(ip, hostNameLookup.apply(ip));
                } catch (Exception e) {
                    logger.debug("Error mapping IP {} to host", ip, e);
                }
            });
        } catch (RejectedExecutionException e) {
            //Too many lookups queued (e.g. a slow DNS server). The next request from this IP tries again.
            logger.debug("Not mapping IP {} to host because too many lookups are pending", ip);
            recentHostLookups.invalidate(ip);
        }
    }

    private static String lookUpHostName(String ip) {
        try {
            return InetAddress.getByName(ip).getHostName();
        } catch (UnknownHostException e) {
            return ip;
        }
    }
}
