package org.nzbhydra.mediainfo;

import com.google.common.base.MoreObjects;
import lombok.Data;
import org.nzbhydra.config.mediainfo.MediaIdType;
import org.nzbhydra.springnative.ReflectionMarker;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;

import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

@Component
public class TvMazeHandler {

    private static final Logger logger = LoggerFactory.getLogger(TvMazeHandler.class);

    @Autowired
    protected RestTemplate restTemplate;

    //The system tests point this to the mockserver so that they don't depend on TVMaze being reachable
    @Value("${nzbhydra.tvmaze.apiBaseUrl:https://api.tvmaze.com}")
    protected String tvMazeApiBaseUrl = "https://api.tvmaze.com";


    TvMazeSearchResult getInfos(String id, MediaIdType idType) throws InfoProviderException {
        if (idType == MediaIdType.TVTITLE) {
            return fromTitle(id);
        }
        logger.info("Searching TVMaze for show with {} {}", idType, id);

        UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(tvMazeApiBaseUrl);
        builder = switch (idType) {
            case TVRAGE -> builder.pathSegment("lookup", "shows").queryParam("tvrage", id);
            case TVDB -> builder.pathSegment("lookup", "shows").queryParam("thetvdb", id);
            case TVIMDB, IMDB -> builder.pathSegment("lookup", "shows").queryParam("imdb", id.startsWith("tt") ? id : "tt" + id);
            case TVMAZE -> builder.pathSegment("shows", id);
            default -> throw new InfoProviderException("Unable to handle " + idType);
        };

        ResponseEntity<TvmazeShow> showLookupResponse;
        try {
            showLookupResponse = restTemplate.getForEntity(builder.build().encode().toUri(), TvmazeShow.class);
        } catch (HttpClientErrorException.NotFound e) {
            throw new InfoNotFoundException("TVMaze doesn't know " + idType.name() + " ID " + id);
        } catch (RestClientException e) {
            throw new InfoProviderException("Error while accessing TVMaze", e);
        }

        if (!showLookupResponse.getStatusCode().is2xxSuccessful()) {
            throw new InfoProviderException("TVMaze lookup returned wrong status: " + showLookupResponse.getStatusCode());
        }
        TvmazeShow show = showLookupResponse.getBody();
        logger.info("TVMaze found show {}", show);
        return getSearchResultFromShow(show);
    }

    private TvMazeSearchResult fromTitle(String title) throws InfoProviderException {
        logger.info("Searching TVMaze for show with title '{}", title);
        List<TvmazeShowSearch> shows = searchByTitle(title);
        TvmazeShow show = shows.get(0).getShow();
        logger.info("TVMaze found {} shows for title '{}'. Using first show {} with a confidence level of {}", shows.size(), title, show, shows.get(0).getScore());
        return getSearchResultFromShow(show);
    }

    private TvMazeSearchResult getSearchResultFromShow(TvmazeShow show) {
        Integer year = show.premiered != null ? Integer.valueOf(show.premiered.substring(0, 4)) : null;
        return new TvMazeSearchResult(String.valueOf(show.getId()), show.getExternals().getTvrage(), show.getExternals().getThetvdb(), show.getExternals().getImdb(), show.getName(), year, makePosterLinksSecure(show).getMediumPosterUrl());
    }

    List<TvMazeSearchResult> search(String title) throws InfoProviderException {
        logger.info("Searching TVMaze for shows with title '{}", title);
        List<TvmazeShowSearch> shows;
        try {
            shows = searchByTitle(title);
        } catch (InfoNotFoundException e) {
            logger.debug("TVMaze found no shows for title '{}'", title);
            return Collections.emptyList();
        }
        logger.info("TVMaze found {} shows for title '{}'", shows.size(), title);
        return shows.stream().map(showSearch -> getSearchResultFromShow(showSearch.getShow())).collect(Collectors.toList());
    }

    private List<TvmazeShowSearch> searchByTitle(String title) throws InfoProviderException {
        UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(tvMazeApiBaseUrl).pathSegment("search", "shows").queryParam("q", title);
        ParameterizedTypeReference<List<TvmazeShowSearch>> typeRef = new ParameterizedTypeReference<>() {
        };
        ResponseEntity<List<TvmazeShowSearch>> lookupResponse = restTemplate.exchange(builder.build().encode().toUri(), HttpMethod.GET, null, typeRef);
        if (!lookupResponse.getStatusCode().is2xxSuccessful()) {
            throw new InfoProviderException("TVMaze lookup returned wrong status: " + lookupResponse.getStatusCode());
        }
        List<TvmazeShowSearch> shows = lookupResponse.getBody();
        if (shows == null || shows.isEmpty()) {
            throw new InfoNotFoundException("TVMaze found no series with title " + title);
        }
        shows.forEach(x -> makePosterLinksSecure(x.getShow()));
        return shows;
    }

    private TvmazeShow makePosterLinksSecure(TvmazeShow show) {
        if (show.getImage() == null) {
            return show;
        }
        if (show.getImage().getMedium() != null && show.getImage().getMedium().startsWith("http://")) {
            show.getImage().setMedium(show.getImage().getMedium().replace("http://", "https://"));
        }
        if (show.getImage().getOriginal() != null && show.getImage().getOriginal().startsWith("http://")) {
            show.getImage().setOriginal(show.getImage().getOriginal().replace("http://", "https://"));
        }
        return show;
    }


    @Data
    @ReflectionMarker
    private static class TvmazeShowSearch { //Without static deserialization fails
        private Integer score;
        private TvmazeShow show;
    }

    @Data
    @ReflectionMarker
    private static class TvmazeShow { //Without static deserialization fails
        private Integer id;
        private String name;
        private String premiered;
        private TvmazeImage image;
        private TvmazeExternals externals;

        public String getMediumPosterUrl() {
            return getImage() != null ? getImage().getMedium() : null;
        }

        @Override
        public String toString() {
            return MoreObjects.toStringHelper(this)
                    .add("id", id)
                    .add("name", name)
                    .add("image", image)
                    .add("externals", externals)
                    .toString();
        }
    }

    @Data
    @ReflectionMarker
    private static class TvmazeExternals { //Without static deserialization fails
        private String tvrage;
        private String thetvdb;
        private String imdb;

        @Override
        public String toString() {
            return MoreObjects.toStringHelper(this)
                    .add("tvrage", tvrage)
                    .add("thetvdb", thetvdb)
                    .add("imdb", imdb)
                    .toString();
        }
    }

    @Data
    @ReflectionMarker
    private static class TvmazeImage { //Without static deserialization fails
        private String medium;
        private String original;

        @Override
        public String toString() {
            return MoreObjects.toStringHelper(this)
                    .add("medium", medium)
                    .toString();
        }
    }
}
