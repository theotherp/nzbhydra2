package org.nzbhydra.downloading.check;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.nzbhydra.config.category.Category;
import org.nzbhydra.config.searching.SearchType;
import org.nzbhydra.downloading.DownloadCheckFinding;
import org.nzbhydra.downloading.DownloadCheckFinding.Source;
import org.nzbhydra.downloading.check.MediaLibraryCheckService.Release;
import org.nzbhydra.searching.CategoryProvider;
import org.nzbhydra.webaccess.WebAccess;
import org.nzbhydra.webaccess.WebAccessException;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.IOException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class MediaLibraryCheckServiceTest {

    private static final String SONARR_PARSE = "http://sonarr:8989/api/v3/parse?title=";
    private static final String RADARR_PARSE = "http://radarr:7878/api/v3/parse?title=";

    //Shapes as returned by Sonarr 4.0 and Radarr 7.0, reduced to the relevant fields
    private static final String RADARR_MOVIE_ON_DISK = """
            {"title":"The.Matrix.1999.2160p","movie":{"id":1,"title":"The Matrix","year":1999,"path":"/media/movies/The Matrix (1999)","movieFileId":1,
            "movieFile":{"id":1,"path":"/media/movies/The Matrix (1999)/The.Matrix.1999.1080p.mkv"}}}""";
    private static final String RADARR_MOVIE_NOT_ON_DISK = """
            {"title":"The.Matrix.1999.2160p","movie":{"id":1,"title":"The Matrix","year":1999,"path":"/media/movies/The Matrix (1999)","movieFileId":0}}""";
    private static final String RADARR_UNKNOWN = """
            {"title":"Unknown.Movie.2020.1080p","parsedMovieInfo":{}}""";
    private static final String SONARR_SEASON_ON_DISK = """
            {"title":"Fawlty.Towers.S01.1080p","series":{"title":"Fawlty Towers","path":"/media/tv/Fawlty Towers (1975)"},
            "episodes":[{"seasonNumber":1,"episodeNumber":1,"hasFile":true},{"seasonNumber":1,"episodeNumber":2,"hasFile":true}]}""";
    private static final String SONARR_SEASON_PARTLY_ON_DISK = """
            {"title":"Fawlty.Towers.S02.1080p","series":{"title":"Fawlty Towers","path":"/media/tv/Fawlty Towers (1975)"},
            "episodes":[{"seasonNumber":2,"episodeNumber":1,"hasFile":true},{"seasonNumber":2,"episodeNumber":2,"hasFile":false}]}""";
    private static final String SONARR_EPISODE_ON_DISK = """
            {"title":"Fawlty.Towers.S01E03.1080p","series":{"title":"Fawlty Towers","path":"/media/tv/Fawlty Towers (1975)"},
            "episodes":[{"seasonNumber":1,"episodeNumber":3,"hasFile":true}]}""";
    private static final String SONARR_UNKNOWN = """
            {"title":"Breaking.Bad.S01E01.720p","episodes":[]}""";

    @Mock
    private WebAccess webAccess;
    @Mock
    private CategoryProvider categoryProvider;

    @InjectMocks
    private MediaLibraryCheckService testee;

    private MockEnvironment environment;

    @BeforeEach
    void setUp() {
        environment = new MockEnvironment()
                .withProperty(MediaLibraryCheckService.SONARR_URL_PROPERTY, "http://sonarr:8989/")
                .withProperty(MediaLibraryCheckService.SONARR_API_KEY_PROPERTY, "sonarrkey")
                .withProperty(MediaLibraryCheckService.RADARR_URL_PROPERTY, "http://radarr:7878")
                .withProperty(MediaLibraryCheckService.RADARR_API_KEY_PROPERTY, "radarrkey");
        ReflectionTestUtils.setField(testee, "environment", environment);
        //One thread makes the order of calls deterministic
        testee.executor = Executors.newSingleThreadExecutor();
        when(categoryProvider.getByInternalName("Movies")).thenReturn(category(SearchType.MOVIE));
        when(categoryProvider.getByInternalName("TV")).thenReturn(category(SearchType.TVSEARCH));
        when(categoryProvider.getByInternalName("All")).thenReturn(category(SearchType.SEARCH));
    }

    @AfterEach
    void tearDown() {
        testee.executor.shutdownNow();
    }

    @Test
    void shouldBeDisabledWithoutUrlOrApiKey() throws Exception {
        environment = new MockEnvironment()
                .withProperty(MediaLibraryCheckService.SONARR_URL_PROPERTY, "http://sonarr:8989")
                .withProperty(MediaLibraryCheckService.RADARR_API_KEY_PROPERTY, "radarrkey");
        ReflectionTestUtils.setField(testee, "environment", environment);

        assertThat(testee.isEnabled()).isFalse();
        assertThat(testee.check(List.of(new Release("Fawlty.Towers.S01E03.1080p", "TV")))).isEmpty();
        verify(webAccess, never()).callUrl(anyString(), anyMap(), anyInt());
    }

    @Test
    void shouldBeEnabledWithOnlyOneToolConfigured() {
        environment = new MockEnvironment()
                .withProperty(MediaLibraryCheckService.RADARR_URL_PROPERTY, "http://radarr:7878")
                .withProperty(MediaLibraryCheckService.RADARR_API_KEY_PROPERTY, "radarrkey");
        ReflectionTestUtils.setField(testee, "environment", environment);

        assertThat(testee.isEnabled()).isTrue();
    }

    @Test
    void shouldFindMovieOnDisk() throws Exception {
        when(webAccess.callUrl(eq(RADARR_PARSE + "The.Matrix.1999.2160p"), eq(Map.of("X-Api-Key", "radarrkey")), anyInt())).thenReturn(RADARR_MOVIE_ON_DISK);

        List<DownloadCheckFinding> findings = testee.check(List.of(new Release("The.Matrix.1999.2160p", "Movies")));

        assertThat(findings).containsExactly(new DownloadCheckFinding(Source.RADARR, "The.Matrix.1999.2160p",
                "The Matrix (1999) is already on disk"));
        verify(webAccess, never()).callUrl(startsWith(SONARR_PARSE), anyMap(), anyInt());
    }

    @Test
    void shouldNotFindMovieWithoutFile() throws Exception {
        when(webAccess.callUrl(startsWith(RADARR_PARSE), anyMap(), anyInt())).thenReturn(RADARR_MOVIE_NOT_ON_DISK);

        assertThat(testee.check(List.of(new Release("The.Matrix.1999.2160p", "Movies")))).isEmpty();
    }

    @Test
    void shouldNotFindMovieNotInLibrary() throws Exception {
        when(webAccess.callUrl(startsWith(RADARR_PARSE), anyMap(), anyInt())).thenReturn(RADARR_UNKNOWN);

        assertThat(testee.check(List.of(new Release("Unknown.Movie.2020.1080p", "Movies")))).isEmpty();
    }

    @Test
    void shouldFindEpisodeOnDisk() throws Exception {
        when(webAccess.callUrl(eq(SONARR_PARSE + "Fawlty.Towers.S01E03.1080p"), eq(Map.of("X-Api-Key", "sonarrkey")), anyInt())).thenReturn(SONARR_EPISODE_ON_DISK);

        List<DownloadCheckFinding> findings = testee.check(List.of(new Release("Fawlty.Towers.S01E03.1080p", "TV")));

        assertThat(findings).containsExactly(new DownloadCheckFinding(Source.SONARR, "Fawlty.Towers.S01E03.1080p",
                "Fawlty Towers S01E03 is already on disk"));
        verify(webAccess, never()).callUrl(startsWith(RADARR_PARSE), anyMap(), anyInt());
    }

    @Test
    void shouldFindSeasonPackWithAllEpisodesOnDisk() throws Exception {
        when(webAccess.callUrl(startsWith(SONARR_PARSE), anyMap(), anyInt())).thenReturn(SONARR_SEASON_ON_DISK);

        List<DownloadCheckFinding> findings = testee.check(List.of(new Release("Fawlty.Towers.S01.1080p", "TV")));

        assertThat(findings).extracting(DownloadCheckFinding::getMessage)
                .containsExactly("Fawlty Towers S01 (2 episodes) is already on disk");
    }

    @Test
    void shouldNotFindSeasonPackWithSomeEpisodesMissing() throws Exception {
        when(webAccess.callUrl(startsWith(SONARR_PARSE), anyMap(), anyInt())).thenReturn(SONARR_SEASON_PARTLY_ON_DISK);

        assertThat(testee.check(List.of(new Release("Fawlty.Towers.S02.1080p", "TV")))).isEmpty();
    }

    @Test
    void shouldAskBothToolsForOtherCategories() throws Exception {
        when(webAccess.callUrl(startsWith(SONARR_PARSE), anyMap(), anyInt())).thenReturn(SONARR_UNKNOWN);
        when(webAccess.callUrl(startsWith(RADARR_PARSE), anyMap(), anyInt())).thenReturn(RADARR_MOVIE_ON_DISK);

        List<DownloadCheckFinding> findings = testee.check(List.of(new Release("The.Matrix.1999.2160p", "All")));

        assertThat(findings).extracting(DownloadCheckFinding::getSource).containsExactly(Source.RADARR);
    }

    @Test
    void shouldNotAskUnreachableToolAgain() throws Exception {
        when(webAccess.callUrl(startsWith(SONARR_PARSE), anyMap(), anyInt())).thenThrow(new IOException("Connection refused"));

        List<DownloadCheckFinding> findings = testee.check(List.of(
                new Release("Fawlty.Towers.S01E01.1080p", "TV"),
                new Release("Fawlty.Towers.S01E02.1080p", "TV")));

        assertThat(findings).isEmpty();
        verify(webAccess, times(1)).callUrl(startsWith(SONARR_PARSE), anyMap(), anyInt());
    }

    @Test
    void shouldKeepAskingToolAfterErrorResponseForOneTitle() throws Exception {
        when(webAccess.callUrl(eq(SONARR_PARSE + "Bad.Title"), anyMap(), anyInt())).thenThrow(new WebAccessException("Internal Server Error", "", 500));
        when(webAccess.callUrl(eq(SONARR_PARSE + "Fawlty.Towers.S01E03.1080p"), anyMap(), anyInt())).thenReturn(SONARR_EPISODE_ON_DISK);

        List<DownloadCheckFinding> findings = testee.check(List.of(
                new Release("Bad.Title", "TV"),
                new Release("Fawlty.Towers.S01E03.1080p", "TV")));

        assertThat(findings).extracting(DownloadCheckFinding::getResultTitle).containsExactly("Fawlty.Towers.S01E03.1080p");
    }

    @Test
    void shouldIgnoreUnparsableResponse() throws Exception {
        when(webAccess.callUrl(startsWith(SONARR_PARSE), anyMap(), anyInt())).thenReturn("<html>Login</html>");
        when(webAccess.callUrl(startsWith(RADARR_PARSE), anyMap(), anyInt())).thenReturn(RADARR_MOVIE_ON_DISK);

        List<DownloadCheckFinding> findings = testee.check(List.of(new Release("The.Matrix.1999.2160p", "All")));

        assertThat(findings).extracting(DownloadCheckFinding::getSource).containsExactly(Source.RADARR);
    }

    @Test
    void shouldSkipReleaseWithoutTitle() throws Exception {
        assertThat(testee.check(List.of(new Release(null, "TV"), new Release("", "Movies")))).isEmpty();

        verify(webAccess, never()).callUrl(anyString(), anyMap(), anyInt());
    }

    @Test
    void shouldFindMovieWithFileIdButNoFileObject() throws Exception {
        when(webAccess.callUrl(startsWith(RADARR_PARSE), anyMap(), anyInt())).thenReturn("""
                {"movie":{"title":"The Matrix","year":1999,"movieFileId":5}}""");

        assertThat(testee.check(List.of(new Release("The.Matrix.1999.2160p", "Movies"))))
                .extracting(DownloadCheckFinding::getMessage).containsExactly("The Matrix (1999) is already on disk");
    }

    @Test
    void shouldNotWaitLongerThanTotalTimeout() throws Exception {
        testee.totalTimeout = Duration.ofMillis(200);
        when(webAccess.callUrl(startsWith(RADARR_PARSE), anyMap(), anyInt())).thenAnswer(invocation -> {
            Thread.sleep(5000);
            return RADARR_MOVIE_ON_DISK;
        });

        long start = System.currentTimeMillis();
        List<DownloadCheckFinding> findings = testee.check(List.of(new Release("The.Matrix.1999.2160p", "Movies")));

        assertThat(findings).isEmpty();
        assertThat(System.currentTimeMillis() - start).isLessThan(3000);
    }

    @Test
    void shouldEncodeTitle() throws Exception {
        when(webAccess.callUrl(startsWith(SONARR_PARSE), anyMap(), anyInt())).thenReturn(SONARR_UNKNOWN);

        testee.check(List.of(new Release("Show & Tell S01E01", "TV")));

        verify(webAccess).callUrl(eq(SONARR_PARSE + "Show+%26+Tell+S01E01"), anyMap(), anyInt());
    }

    private static Category category(SearchType searchType) {
        Category category = new Category();
        category.setSearchType(searchType);
        return category;
    }
}
