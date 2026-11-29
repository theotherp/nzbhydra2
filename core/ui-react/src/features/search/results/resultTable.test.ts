import {describe, expect, it, vi} from "vitest";

import type {GroupingOptions, QuickFilter} from "./resultTable";
import {
    actionsTrackWidth,
    activeFilterCount,
    ageInDays,
    blackHoleSlot,
    clearColumnFilter,
    defaultFilters,
    filterResults,
    formatResultDetails,
    formatResultSize,
    groupDownloadCounts,
    groupDownloadMark,
    groupResults,
    indexerColorsFromSafeConfig,
    isRecentResult,
    kify,
    loadMoreAmounts,
    pageOfGroups,
    preselectedQuickFilters,
    qualityIndicatorFromSafeConfig,
    quickFilterKey,
    quickFiltersFromSafeConfig,
    RECENT_RESULT_MAX_AGE_DAYS,
    resultsInSelectionOrder,
    selectedQuickFilterGroups,
    selectionAfterClick,
    selectionStatus,
    selectVisibleResults,
    tableColumnTracks,
    visibleGroupedResults,
    withoutHiddenColumnFilters,
} from "./resultTable";

const results = [
    {
        searchResultId: "1",
        title: "Movie WEB 1080p",
        indexer: "One",
        category: "Movies",
        size: 5 * 1024 * 1024,
        grabs: 3,
        epoch: 1_700_000_000,
    },
    {
        searchResultId: "2",
        title: "Movie BluRay 720p",
        indexer: "Two",
        category: "TV",
        size: 2 * 1024 * 1024,
        seeders: 8,
        epoch: 1_600_000_000,
    },
];

// #1128: "Mark groups with downloaded results".
describe("group download marks", () => {
    const titleOptions: GroupingOptions = {
        groupTorrentAndUsenet: false,
        groupEpisodes: false,
        groupTitles: true,
        episodeRequested: false,
    };
    const grouped = [
        {...results[0], searchResultId: "a", title: "Show", hash: 1},
        {...results[0], searchResultId: "b", title: "Show", hash: 1},
        {...results[0], searchResultId: "c", title: "Show", hash: 2},
        {...results[0], searchResultId: "d", title: "Other", hash: 3},
    ];
    const downloadedOf =
        (...ids: string[]) =>
        (result: {searchResultId: string}) =>
            ids.includes(result.searchResultId);

    it("should count members and downloads per title group and per duplicate group", () => {
        const counts = groupDownloadCounts(
            grouped,
            titleOptions,
            downloadedOf("b"),
        );
        const groups = groupResults(grouped, titleOptions);
        const show = groups.find((group) =>
            group.duplicateGroups[0].some((r) => r.searchResultId === "a"),
        );
        expect(show).toBeDefined();
        expect(counts.titles.get(show!.key)).toEqual({
            downloaded: 1,
            members: 3,
        });
        expect(counts.duplicates.get(`${show!.key}|hash:1`)).toEqual({
            downloaded: 1,
            members: 2,
        });
        expect(counts.duplicates.get(`${show!.key}|hash:2`)).toEqual({
            downloaded: 0,
            members: 1,
        });
    });

    it("should group like groupResults with title grouping off, so only duplicates share a group", () => {
        const options = {...titleOptions, groupTitles: false};
        const counts = groupDownloadCounts(grouped, options, downloadedOf("b"));
        expect(
            groupResults(grouped, options).map(
                (group) => counts.titles.get(group.key)?.members,
            ),
        ).toEqual([2, 1, 1]);
    });

    it("should mark a downloaded head as self and a head with downloaded members as member with their count", () => {
        expect(groupDownloadMark({downloaded: 2, members: 3}, true)).toEqual({
            kind: "self",
        });
        expect(groupDownloadMark({downloaded: 2, members: 3}, false)).toEqual({
            count: 2,
            kind: "member",
        });
    });

    it("should not mark a group without downloads or a group of one", () => {
        expect(
            groupDownloadMark({downloaded: 0, members: 3}, false),
        ).toBeUndefined();
        expect(
            groupDownloadMark({downloaded: 1, members: 1}, true),
        ).toBeUndefined();
        expect(groupDownloadMark(undefined, true)).toBeUndefined();
    });
});

describe("loadMoreAmounts", () => {
    it.each([
        [900, true, 1000, []],
        [9900, true, 1000, [5000]],
        [99900, true, 1000, [5000, 10000, 50000]],
        [5000, true, 1000, []],
        [300, false, 1000, [5000]],
        [undefined, false, 1000, [5000]],
        [undefined, true, 1000, []],
        [99900, true, 5000, [10000, 50000]],
    ])(
        "should offer for %s remaining (total known: %s, page %s) %j",
        (remaining, totalKnown, baseStep, expected) => {
            expect(loadMoreAmounts(remaining, totalKnown, baseStep)).toEqual(
                expected,
            );
        },
    );
});

describe("pageOfGroups", () => {
    const groups = ["a", "b", "c", "d", "e"].map((key) => ({
        key,
        duplicateGroups: [],
    }));
    const keys = (page: ReturnType<typeof pageOfGroups>) =>
        page.groups.map((group) => group.key);

    it("should return every group on one page without a page size", () => {
        const page = pageOfGroups(groups, 3, undefined);
        expect(page.groups).toBe(groups);
        expect(page).toMatchObject({page: 1, pageCount: 1});
    });

    it("should slice the requested page and a shorter last page", () => {
        expect(keys(pageOfGroups(groups, 2, 2))).toEqual(["c", "d"]);
        const last = pageOfGroups(groups, 3, 2);
        expect(keys(last)).toEqual(["e"]);
        expect(last).toMatchObject({page: 3, pageCount: 3});
    });

    it("should clamp a page that no longer exists", () => {
        const page = pageOfGroups(groups, 9, 2);
        expect(keys(page)).toEqual(["e"]);
        expect(page.page).toBe(3);
        expect(pageOfGroups(groups, 0, 2).page).toBe(1);
    });

    it("should report one empty page for no groups", () => {
        expect(pageOfGroups([], 2, 2)).toEqual({
            groups: [],
            page: 1,
            pageCount: 1,
        });
    });
});

describe("selectVisibleResults on a paged list", () => {
    const visible = [{searchResultId: "c"}, {searchResultId: "d"}].map(
        (result) => ({...result, title: "t", indexer: "i", category: "c"}),
    );
    const otherPages = new Set(["a", "b"]);

    it("should keep the other pages' selection for every bulk action", () => {
        const selected = new Set(["a", "c"]);
        expect(
            selectVisibleResults(selected, visible, "all", otherPages),
        ).toEqual(new Set(["a", "c", "d"]));
        expect(
            selectVisibleResults(selected, visible, "none", otherPages),
        ).toEqual(new Set(["a"]));
        expect(
            selectVisibleResults(selected, visible, "invert", otherPages),
        ).toEqual(new Set(["a", "d"]));
    });
});

// FM-181: the phone toolbar's refine badge, and the single answer to "is any
// filter active" that `refine-clear-all`'s disabled state is derived from.
describe("activeFilterCount", () => {
    const quickFilters: QuickFilter[] = [
        {
            group: "Resolution",
            id: "Resolution:1080p",
            label: "1080p",
            terms: ["1080p"],
        },
    ];
    const base = () => defaultFilters(results, quickFilters);

    it("should count nothing for the defaults the sidebar clears back to", () => {
        expect(activeFilterCount(base(), base())).toBe(0);
    });

    it("should ignore the order of a derived multi-select's own default", () => {
        const reversed = base();
        reversed.indexers = [...reversed.indexers].reverse();
        reversed.categories = [...reversed.categories].reverse();
        expect(activeFilterCount(reversed, base())).toBe(0);
    });

    it("should count each changed dimension once, however many values changed", () => {
        expect(activeFilterCount({...base(), title: "movie"}, base())).toBe(1);
        // Both indexers deselected is still one active dimension.
        expect(activeFilterCount({...base(), indexers: []}, base())).toBe(1);
        expect(
            activeFilterCount(
                {...base(), size: {min: "100", max: "900"}},
                base(),
            ),
        ).toBe(1);
        expect(
            activeFilterCount(
                {
                    ...base(),
                    quickFilters: {"custom|Resolution:1080p": true},
                },
                base(),
            ),
        ).toBe(1);
    });

    // Maintenance (performance): the defaults are a parameter rather than
    // re-derived from the results here, because all three call sites already
    // hold the one `filterDefaults` memo for the loaded results. This pins
    // that the count really is measured against the defaults it is handed.
    it("should compare against the defaults it is handed", () => {
        // Same categories, one different indexer: exactly one dimension of
        // `base()` differs from these defaults.
        const otherDefaults = defaultFilters(
            [results[0], {...results[1], indexer: "Elsewhere"}],
            quickFilters,
        );
        expect(activeFilterCount(base(), otherDefaults)).toBe(1);
        expect(activeFilterCount(otherDefaults, otherDefaults)).toBe(0);
    });

    it("should count every one of the eleven dimensions it covers", () => {
        expect(
            activeFilterCount(
                {
                    audioLanguages: ["English"],
                    subtitleLanguages: ["German"],
                    age: {min: "1", max: ""},
                    categories: ["Movies"],
                    downloadTypes: ["NZB"],
                    grabs: {min: "2", max: ""},
                    indexers: ["One"],
                    qualityRating: {min: "", max: "6"},
                    quickFilters: {"custom|Resolution:1080p": true},
                    size: {min: "", max: "3"},
                    title: "movie",
                },
                base(),
            ),
        ).toBe(11);
    });

    // FM-201: the quality rating range is one more range dimension.
    it("should count a quality rating bound as one active filter", () => {
        expect(
            activeFilterCount(
                {...base(), qualityRating: {min: "4", max: "8"}},
                base(),
            ),
        ).toBe(1);
    });
});

// Maintenance (performance): the selected quick filters are bucketed by group
// once per `filterResults` call rather than once per result, which is what the
// grouping actually depends on (the selection and the configured filters, not
// the result being tested).
describe("selectedQuickFilterGroups", () => {
    const quickFilters: QuickFilter[] = [
        {group: "Source", id: "Source:WEB", label: "WEB", terms: ["web"]},
        {group: "Source", id: "Source:DVD", label: "DVD", terms: ["dvd"]},
        {
            group: "Resolution",
            id: "Resolution:1080p",
            label: "1080p",
            terms: ["1080p"],
        },
        {group: null, id: "Mine", label: "Mine", terms: ["mine"]},
        {group: null, id: "Example", label: "Example", terms: ["example"]},
    ];

    it("should bucket only the selected filters, by group", () => {
        expect(
            selectedQuickFilterGroups(
                {
                    "custom|Source:WEB": true,
                    "custom|Source:DVD": true,
                    "custom|Resolution:1080p": false,
                },
                quickFilters,
            ).map((group) => group.map((filter) => quickFilterKey(filter))),
        ).toEqual([["custom|Source:WEB", "custom|Source:DVD"]]);
    });

    it("should bucket nothing when nothing is selected", () => {
        expect(selectedQuickFilterGroups({}, quickFilters)).toEqual([]);
    });

    it("should keep each group and each ungrouped filter separate so filterResults ANDs them", () => {
        expect(
            selectedQuickFilterGroups(
                {
                    "custom|Source:WEB": true,
                    "custom|Resolution:1080p": true,
                    "custom|Mine": true,
                    "custom|Example": true,
                },
                quickFilters,
            ).map((group) => group.map((filter) => quickFilterKey(filter))),
        ).toEqual([
            ["custom|Source:WEB"],
            ["custom|Resolution:1080p"],
            ["custom|Mine"],
            ["custom|Example"],
        ]);
    });

    it("should be computed once per filterResults scan, not once per result", () => {
        // Every read of a filter's `id` is a `quickFilterKey` call, and
        // `quickFilterKey` is only reached while the selection is being
        // bucketed -- so the read count is the direct evidence that the
        // bucketing does not run per result. Before this was hoisted out of
        // the per-result predicate it grew with the result count.
        let idReads = 0;
        const counted: QuickFilter[] = [
            {
                group: "Source",
                get id() {
                    idReads++;
                    return "Source:WEB";
                },
                label: "WEB",
                terms: ["web"],
            },
            {
                group: "Resolution",
                get id() {
                    idReads++;
                    return "Resolution:1080p";
                },
                label: "1080p",
                terms: ["1080p"],
            },
        ];
        const loaded = (count: number) =>
            Array.from({length: count}, (_, index) => ({
                searchResultId: String(index),
                title: "Example WEB 1080p",
                indexer: "One",
                category: "Movies",
                size: 1024 * 1024,
                grabs: 1,
                epoch: 1_700_000_000,
            }));
        const filters = {
            ...defaultFilters(loaded(1), counted),
            quickFilters: {
                "custom|Source:WEB": true,
                "custom|Resolution:1080p": true,
            },
        };

        idReads = 0;
        expect(filterResults(loaded(4), filters, counted)).toHaveLength(4);
        const readsForFour = idReads;
        idReads = 0;
        expect(filterResults(loaded(40), filters, counted)).toHaveLength(40);
        expect(idReads).toBe(readsForFour);
        expect(readsForFour).toBe(counted.length);
    });

    it("should OR selected filters within a group and AND everything else", () => {
        const titles = [
            "Example WEB 1080p",
            "Example DVD 1080p",
            "Example WEB 720p",
            "Example mine WEB 1080p",
        ];
        const loaded = titles.map((title, index) => ({
            searchResultId: String(index),
            title,
            indexer: "One",
            category: "Movies",
            size: 1024 * 1024,
            grabs: 1,
            epoch: 1_700_000_000,
        }));
        const base = defaultFilters(loaded, quickFilters);
        const matching = (selection: Record<string, boolean>) =>
            filterResults(
                loaded,
                {...base, quickFilters: selection},
                quickFilters,
            ).map((result) => result.title);
        // Within a group the selected filters are ORed ...
        expect(
            matching({"custom|Source:WEB": true, "custom|Source:DVD": true}),
        ).toEqual([
            "Example WEB 1080p",
            "Example DVD 1080p",
            "Example WEB 720p",
            "Example mine WEB 1080p",
        ]);
        // ... and across groups they are ANDed.
        expect(
            matching({
                "custom|Source:DVD": true,
                "custom|Resolution:1080p": true,
            }),
        ).toEqual(["Example DVD 1080p"]);
        // Ungrouped filters are ANDed with each other.
        expect(matching({"custom|Mine": true, "custom|Example": true})).toEqual(
            ["Example mine WEB 1080p"],
        );
        expect(matching({})).toHaveLength(titles.length);
    });

    // FM-198: legacy's `filterReasons.alreadyDownloaded` predicate
    // (`search-results-controller.js:719-722` at `3ce28441e^`) -- a
    // non-empty `downloadedAt` string, nothing else.
    it("should hide only results carrying a non-empty downloadedAt when hideDownloaded is true", () => {
        const loaded = [
            {...results[0], downloadedAt: "2026-09-19T00:00:00Z"},
            {...results[1], downloadedAt: undefined},
        ];
        const base = defaultFilters(loaded, quickFilters);
        expect(
            filterResults(loaded, base, quickFilters, true).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["2"]);
        // Off (the default) keeps both, whatever downloadedAt holds.
        expect(
            filterResults(loaded, base, quickFilters).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["1", "2"]);
        // `null` and `""` are not downloaded either -- only a non-empty
        // string is.
        const nullAndEmpty = [
            {...results[0], downloadedAt: null as unknown as undefined},
            {...results[1], downloadedAt: ""},
        ];
        expect(
            filterResults(nullAndEmpty, base, quickFilters, true).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["1", "2"]);
    });
});

describe("result table transformations", () => {
    it("should parse only enabled safe-config quick filters and preserve valid preselection", () => {
        const safeConfig = {
            searching: {
                showQuickFilterButtons: true,
                customQuickFilterButtons: [
                    "Required=movie !cam,/web.*/",
                    "invalid",
                ],
                preselectQuickFilterButtons: [
                    "source|web",
                    "custom|Required",
                    "custom|Missing",
                ],
            },
        };
        const quickFilters = quickFiltersFromSafeConfig(safeConfig);
        expect(quickFilters.map((filter) => filter.id)).toEqual(["Required"]);
        expect(preselectedQuickFilters(safeConfig, quickFilters)).toEqual({
            "custom|Required": true,
        });
        expect(
            quickFiltersFromSafeConfig({
                searching: {showQuickFilterButtons: false},
            }),
        ).toEqual([]);
    });

    it("should apply title, multi-select, numeric, and safe quick-filter matching", () => {
        const quickFilters = quickFiltersFromSafeConfig({
            searching: {
                showQuickFilterButtons: true,
                customQuickFilterButtons: ["Invalid=/[/"],
            },
        });
        const filters = defaultFilters(results, quickFilters);
        filters.title = "movie !web";
        filters.indexers = ["Two"];
        filters.categories = ["TV"];
        filters.size = {min: "1", max: "3"};
        filters.grabs = {min: "8", max: ""};
        expect(
            filterResults(results, filters, quickFilters).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["2"]);

        filters.quickFilters["custom|Invalid"] = true;
        expect(filterResults(results, filters, quickFilters)).toEqual([]);
        filters.size = {min: "", max: ""};
        expect(filterResults(results, filters, quickFilters)).toEqual([]);
    });

    it("should accept a JS-style /regex/ title filter typed verbatim, backslashes included", () => {
        const regexResults = [
            {...results[0], searchResultId: "1", title: "release.abc.1080p"},
            {...results[1], searchResultId: "2", title: "release.ac.720p"},
            {...results[0], searchResultId: "3", title: "release.abbc.1080p"},
        ];
        const filters = defaultFilters(regexResults, []);

        // "ab?c" -- the "b" is optional, so both "abc" and "ac" match but not "abbc".
        filters.title = "/ab?c/";
        expect(
            filterResults(regexResults, filters, []).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["1", "2"]);

        // "\S+" -- any non-whitespace run, i.e. every title here.
        filters.title = "/\\S+/";
        expect(
            filterResults(regexResults, filters, []).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["1", "2", "3"]);
    });

    it("should derive download-type filter options from loaded results rather than a hardcoded NZB/Torrent pair, and never discard an undefined downloadType", () => {
        const withTypes = [
            {...results[0], downloadType: "NZB"},
            {...results[1], downloadType: "TORBOX"},
            {
                ...results[0],
                searchResultId: "3",
                title: "Movie no type",
                downloadType: undefined,
            },
        ];
        const filters = defaultFilters(withTypes, []);
        // Derived, sorted, non-hardcoded: NZB and TORBOX both present, no
        // TORRENT entry invented, no undefined entry.
        expect(filters.downloadTypes).toEqual(["NZB", "TORBOX"]);

        // Restricting to only NZB still keeps the undefined-downloadType
        // result -- it is never governed by this filter dimension.
        filters.downloadTypes = ["NZB"];
        expect(
            filterResults(withTypes, filters, []).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["1", "3"]);

        // An empty selection excludes every typed result but still keeps the
        // undefined-downloadType one.
        filters.downloadTypes = [];
        expect(
            filterResults(withTypes, filters, []).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["3"]);

        // A result set with no downloadType values at all derives an empty
        // option list rather than inventing NZB/Torrent defaults.
        expect(defaultFilters(results, []).downloadTypes).toEqual([]);
    });

    it("should show only configured quick filters, with their group", () => {
        expect(
            quickFiltersFromSafeConfig({
                searching: {
                    showQuickFilterButtons: true,
                    customQuickFilterButtons: [
                        "Resolution:1080p=1080p",
                        "German=german",
                        "Source: WEB = /webrip|web-dl/",
                        ":Empty group=x",
                        "Resolution:=720p",
                    ],
                },
            }),
        ).toEqual([
            {
                group: "Resolution",
                id: "Resolution:1080p",
                label: "1080p",
                terms: ["1080p"],
            },
            {
                group: "Source",
                id: "Source: WEB",
                label: "WEB",
                terms: ["/webrip|web-dl/"],
            },
            {group: null, id: "German", label: "German", terms: ["german"]},
            {
                group: null,
                id: ":Empty group",
                label: ":Empty group",
                terms: ["x"],
            },
        ]);
        expect(
            quickFiltersFromSafeConfig({
                searching: {showQuickFilterButtons: true},
            }),
        ).toEqual([]);
    });

    it("should sort quick filters by group, keep config order within a group and put ungrouped ones last", () => {
        expect(
            quickFiltersFromSafeConfig({
                searching: {
                    showQuickFilterButtons: true,
                    customQuickFilterButtons: [
                        "free=1",
                        "b:x=1",
                        "Other:a=1",
                        "A:y=1",
                        "b:z=1",
                        "also free=1",
                    ],
                },
            }).map((filter) => filter.id),
        ).toEqual(["A:y", "b:x", "b:z", "Other:a", "free", "also free"]);
    });

    it("should match the default quick filters like the former built-in ones", () => {
        const quickFilters = quickFiltersFromSafeConfig({
            searching: {
                showQuickFilterButtons: true,
                customQuickFilterButtons: [
                    "Source:WEB=/webrip|web-dl|webdl/",
                    "Source:Blu-Ray=/bluray|blu-ray/",
                    "Resolution:720p=720p",
                    "Resolution:1080p=1080p",
                    "Other:x265=x265",
                    "Other:HEVC=hevc",
                ],
            },
        });
        const filters = defaultFilters(results, quickFilters);
        filters.quickFilters = Object.fromEntries(
            quickFilters.map((filter) => [quickFilterKey(filter), true]),
        );

        expect(
            filterResults(
                [
                    {...results[0], title: "Movie WEB-DL 1080p x265"},
                    {...results[1], title: "Movie BluRay 720p HEVC"},
                    {...results[1], title: "Movie DVD 480p 3D"},
                    {...results[1], title: "Movie WEBRip 2160p x265"},
                ],
                filters,
                quickFilters,
            ).map((result) => result.title),
        ).toEqual(["Movie WEB-DL 1080p x265", "Movie BluRay 720p HEVC"]);
    });

    it("should require every selected custom quick filter text and regex term", () => {
        const quickFilters = quickFiltersFromSafeConfig({
            searching: {
                showQuickFilterButtons: true,
                customQuickFilterButtons: [
                    "Movie=movie !cam",
                    "Web release=/web[- ]?dl/",
                ],
            },
        });
        const filters = defaultFilters(results, quickFilters);
        filters.quickFilters = Object.fromEntries(
            quickFilters.map((filter) => [quickFilterKey(filter), true]),
        );

        expect(
            filterResults(
                [
                    {...results[0], title: "Movie WEB-DL release"},
                    {...results[0], title: "Movie release"},
                    {...results[0], title: "Movie WEB-DL CAM release"},
                ],
                filters,
                quickFilters,
            ).map((result) => result.title),
        ).toEqual(["Movie WEB-DL release"]);
    });

    it("should distinguish the same label in different groups", () => {
        const quickFilters = quickFiltersFromSafeConfig({
            searching: {
                showQuickFilterButtons: true,
                customQuickFilterButtons: ["A:web=movie", "B:web=nomatch"],
            },
        });
        const filters = defaultFilters(results, quickFilters);
        filters.quickFilters["custom|A:web"] = true;

        expect(filters.quickFilters["custom|B:web"]).toBe(false);
        expect(
            filterResults(results, filters, quickFilters).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["1", "2"]);
    });

    it("should group normalized titles and duplicates while retaining torrent grouping choices", () => {
        const grouped = groupResults(
            [
                {
                    ...results[0],
                    searchResultId: "a",
                    title: "Example.Show",
                    hash: 1,
                },
                {
                    ...results[0],
                    searchResultId: "b",
                    title: "Example Show",
                    hash: 1,
                },
                {
                    ...results[0],
                    searchResultId: "c",
                    title: "Example_Show",
                    hash: 2,
                    downloadType: "TORRENT",
                },
                {
                    ...results[0],
                    searchResultId: "d",
                    title: "",
                    hash: undefined,
                },
            ],
            {
                groupTorrentAndUsenet: false,
                groupEpisodes: false,
                groupTitles: true,
                episodeRequested: false,
            },
        );
        expect(
            grouped.map((group) =>
                group.duplicateGroups.map((duplicates) =>
                    duplicates.map((result) => result.searchResultId),
                ),
            ),
        ).toEqual([[["a", "b"]], [["c"]], [["d"]]]);
        expect(
            groupResults(
                grouped.flatMap((group) => group.duplicateGroups.flat()),
                {
                    groupTorrentAndUsenet: true,
                    groupEpisodes: false,
                    groupTitles: true,
                    episodeRequested: false,
                },
            ),
        ).toHaveLength(2);
    });

    // Maintenance (performance): `groupResults` appends to each bucket with
    // `push` instead of rebuilding it (`[...bucket, result]`), which copied
    // every member already in a group for each further member. This pins the
    // output the rewrite has to keep identical: a group of more than two
    // members, in the order the results arrived, with the groups themselves in
    // first-seen order and each duplicate bucket in arrival order too (all
    // members share one indexer score here).
    it("should keep every member of a multi-member group in arrival order, groups in first-seen order", () => {
        const grouped = groupResults(
            [
                {...results[0], searchResultId: "a1", title: "Alpha", hash: 1},
                {...results[0], searchResultId: "b1", title: "Beta", hash: 3},
                {...results[0], searchResultId: "a2", title: "Alpha", hash: 1},
                {...results[0], searchResultId: "a3", title: "Alpha", hash: 1},
                {...results[0], searchResultId: "a4", title: "Alpha", hash: 2},
                {...results[0], searchResultId: "b2", title: "Beta", hash: 3},
                {...results[0], searchResultId: "a5", title: "Alpha", hash: 1},
            ],
            {
                groupTorrentAndUsenet: true,
                groupEpisodes: false,
                groupTitles: true,
                episodeRequested: false,
            },
        );
        expect(
            grouped.map((group) => [
                group.key,
                group.duplicateGroups.map((duplicates) =>
                    duplicates.map((result) => result.searchResultId),
                ),
            ]),
        ).toEqual([
            ["title:alpha", [["a1", "a2", "a3", "a5"], ["a4"]]],
            ["title:beta", [["b1", "b2"]]],
        ]);
    });

    // A collapsed duplicate bucket shows the result from the indexer with the
    // highest priority (`indexerscore`), as the AngularJS UI did, whatever the
    // sort. Equal scores keep the sorted order, and buckets and title groups
    // are placed by the position of the result they lead with.
    it("should lead each duplicate bucket with the highest indexer score", () => {
        const grouped = groupResults(
            [
                {
                    ...results[0],
                    searchResultId: "b1",
                    title: "Beta",
                    hash: 3,
                    indexerscore: 0,
                },
                {
                    ...results[0],
                    searchResultId: "a1",
                    title: "Alpha",
                    hash: 1,
                    indexerscore: 1,
                },
                {
                    ...results[0],
                    searchResultId: "a2",
                    title: "Alpha",
                    hash: 2,
                    indexerscore: 0,
                },
                {
                    ...results[0],
                    searchResultId: "a3",
                    title: "Alpha",
                    hash: 1,
                    indexerscore: 5,
                },
                {
                    ...results[0],
                    searchResultId: "a4",
                    title: "Alpha",
                    hash: 1,
                    indexerscore: 5,
                },
                {
                    ...results[0],
                    searchResultId: "b2",
                    title: "Beta",
                    hash: 3,
                    indexerscore: 2,
                },
            ],
            {
                groupTorrentAndUsenet: true,
                groupEpisodes: false,
                groupTitles: true,
                episodeRequested: false,
            },
        );
        expect(
            grouped.map((group) => [
                group.key,
                group.duplicateGroups.map((duplicates) =>
                    duplicates.map((result) => result.searchResultId),
                ),
            ]),
        ).toEqual([
            ["title:alpha", [["a2"], ["a3", "a4", "a1"]]],
            ["title:beta", [["b2", "b1"]]],
        ]);
        expect(
            visibleGroupedResults(grouped, new Set(), new Set()).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["a2", "b2"]);
    });

    // Owner (2026-09-18): "Group same titles" gates what was unconditional
    // title grouping. Off, results that merely share a title stay separate,
    // the same release reported twice (equal hash) still collapses into one
    // duplicate group, and episode grouping -- its own option -- is
    // untouched.
    it("should keep same-titled results apart when title grouping is off", () => {
        const grouped = groupResults(
            [
                {
                    ...results[0],
                    searchResultId: "a",
                    title: "Example.Show",
                    hash: 1,
                },
                {
                    ...results[0],
                    searchResultId: "b",
                    title: "Example Show",
                    hash: 2,
                },
                {
                    ...results[0],
                    searchResultId: "c",
                    title: "Example_Show",
                    hash: 1,
                },
                {
                    ...results[0],
                    searchResultId: "d",
                    title: "Example Show",
                    hash: undefined,
                },
            ],
            {
                groupTorrentAndUsenet: true,
                groupEpisodes: false,
                groupTitles: false,
                episodeRequested: false,
            },
        );
        expect(
            grouped.map((group) =>
                group.duplicateGroups.map((duplicates) =>
                    duplicates.map((result) => result.searchResultId),
                ),
            ),
        ).toEqual([[["a", "c"]], [["b"]], [["d"]]]);
    });

    it("should still group TV episodes while title grouping is off", () => {
        const tvResults = [
            {
                ...results[0],
                searchResultId: "one",
                title: "Show S01E01 WEB",
                category: "TV",
                showtitle: "Show",
                season: "1",
                episode: "1",
                hash: 1,
            },
            {
                ...results[0],
                searchResultId: "two",
                title: "Different release",
                category: "TV",
                showtitle: "Show",
                season: "1",
                episode: "1",
                hash: 2,
            },
        ];
        expect(
            groupResults(tvResults, {
                groupTorrentAndUsenet: false,
                groupEpisodes: true,
                groupTitles: false,
                episodeRequested: false,
            }),
        ).toHaveLength(1);
    });

    it("should group eligible TV episodes only when no episode was requested", () => {
        const tvResults = [
            {
                ...results[0],
                searchResultId: "one",
                title: "Show S01E01 WEB",
                category: "TV",
                showtitle: "Show",
                season: "1",
                episode: "1",
            },
            {
                ...results[0],
                searchResultId: "two",
                title: "Different release",
                category: "TV",
                showtitle: "Show",
                season: "1",
                episode: "1",
            },
            {
                ...results[0],
                searchResultId: "three",
                title: "No metadata",
                category: "TV",
            },
        ];
        expect(
            groupResults(tvResults, {
                groupTorrentAndUsenet: false,
                groupEpisodes: true,
                groupTitles: true,
                episodeRequested: false,
            }),
        ).toHaveLength(2);
        expect(
            groupResults(tvResults, {
                groupTorrentAndUsenet: false,
                groupEpisodes: true,
                groupTitles: true,
                episodeRequested: true,
            }),
        ).toHaveLength(3);
    });

    // Owner defect (2026-09-18, user screenshot): a torrent and an NZB were
    // grouped although "Group torrent and Usenet results" was off. The
    // download-type qualifier was appended on the title branch only, so the
    // episode branch -- which a TV search takes by default -- ignored the
    // option entirely. Legacy had the same defect
    // (`search-results-controller.js:getGroupingString`, where the suffix
    // sits in the `else`); this is a deliberate divergence from it.
    it("should split every grouping kind by download type while torrent and Usenet grouping is off", () => {
        const episodePair = [
            {
                ...results[0],
                searchResultId: "nzb",
                title: "Show S01E01 WEB",
                category: "TV",
                showtitle: "Show",
                season: "1",
                episode: "1",
                downloadType: "NZB",
            },
            {
                ...results[0],
                searchResultId: "torrent",
                title: "Show.S01E01.WEB",
                category: "TV",
                showtitle: "Show",
                season: "1",
                episode: "1",
                downloadType: "TORRENT",
            },
        ];
        const keys = (options: Omit<GroupingOptions, "episodeRequested">) =>
            groupResults(episodePair, {
                ...options,
                episodeRequested: false,
            }).map((group) => group.key);

        // Episode grouping, the branch the defect was in: one group per
        // download type off, one group across both on.
        expect(
            keys({
                groupTorrentAndUsenet: false,
                groupEpisodes: true,
                groupTitles: true,
            }),
        ).toEqual(["episode:show|1|1|NZB", "episode:show|1|1|TORRENT"]);
        expect(
            keys({
                groupTorrentAndUsenet: true,
                groupEpisodes: true,
                groupTitles: true,
            }),
        ).toEqual(["episode:show|1|1"]);
        // Title grouping off: the fallback key carries the qualifier too, so
        // the guarantee holds for every branch rather than only for the two
        // that group by something.
        expect(
            keys({
                groupTorrentAndUsenet: false,
                groupEpisodes: false,
                groupTitles: false,
            }),
        ).toEqual([
            "duplicate:result:nzb|NZB",
            "duplicate:result:torrent|TORRENT",
        ]);
    });

    it("should expose expanded group rows and select only current visible ordering", () => {
        const grouped = groupResults(
            [
                {...results[0], searchResultId: "one", hash: 1},
                {...results[0], searchResultId: "two", hash: 1},
                {
                    ...results[1],
                    searchResultId: "three",
                    title: "Another title",
                    hash: 2,
                },
            ],
            {
                groupTorrentAndUsenet: false,
                groupEpisodes: false,
                groupTitles: true,
                episodeRequested: false,
            },
        );
        const collapsed = visibleGroupedResults(grouped, new Set(), new Set());
        expect(collapsed.map((result) => result.searchResultId)).toEqual([
            "one",
            "three",
        ]);
        const expanded = visibleGroupedResults(
            grouped,
            new Set(),
            new Set([`${grouped[0].key}|hash:1`]),
        );
        expect(expanded.map((result) => result.searchResultId)).toEqual([
            "one",
            "two",
            "three",
        ]);
        expect(
            selectVisibleResults(new Set(["one"]), collapsed, "invert"),
        ).toEqual(new Set(["three"]));
        expect(
            selectionAfterClick(
                new Set(),
                expanded,
                "three",
                true,
                "one",
                true,
            ),
        ).toEqual(new Set(["one", "two", "three"]));
    });

    // #1106: a bulk send adds the results to the downloader in this order,
    // which must be the click order, not the order the results were loaded in.
    it("should return the selected results in the order they were selected", () => {
        const loaded = [
            {...results[0], searchResultId: "one"},
            {...results[1], searchResultId: "two"},
            {...results[0], searchResultId: "three"},
        ];
        let selected = selectionAfterClick(new Set(), loaded, "three", true);
        selected = selectionAfterClick(selected, loaded, "one", true);
        selected = selectionAfterClick(selected, loaded, "two", true);
        expect(
            resultsInSelectionOrder(selected, loaded).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["three", "one", "two"]);
        // An id whose result is no longer loaded is skipped.
        expect(
            resultsInSelectionOrder(new Set(["gone", "two"]), loaded).map(
                (result) => result.searchResultId,
            ),
        ).toEqual(["two"]);
    });

    it("should summarize none/some/all selection status over only the visible rows, driving the header tri-state checkbox", () => {
        const visible = [
            {...results[0], searchResultId: "one"},
            {...results[1], searchResultId: "two"},
        ];
        expect(selectionStatus(new Set(), visible)).toBe("none");
        expect(selectionStatus(new Set(["one"]), visible)).toBe("some");
        expect(selectionStatus(new Set(["one", "two"]), visible)).toBe("all");
        // A selected ID that is not currently visible (e.g. filtered out or
        // collapsed) never counts toward "some"/"all": the checkbox reflects
        // only what is presently rendered, not the whole selection set.
        expect(selectionStatus(new Set(["not-visible"]), visible)).toBe("none");
        expect(selectionStatus(new Set(["one", "not-visible"]), visible)).toBe(
            "some",
        );
        // No visible rows at all (e.g. every result filtered out) is "none",
        // never a vacuous "all".
        expect(selectionStatus(new Set(), [])).toBe("none");
        expect(selectionStatus(new Set(["one"]), [])).toBe("none");
    });

    it("should compute an age in days only from a result carrying an epoch", () => {
        withPinnedClock((now) => {
            expect(
                ageInDays({...results[0], epoch: undefined}),
            ).toBeUndefined();
            expect(ageInDays({...results[0], epoch: now})).toBe(0);
            expect(ageInDays({...results[0], epoch: now - 2 * 86_400})).toBe(2);
            // A future epoch (clock skew between the indexer and this host) is
            // clamped to "now" rather than reported as a negative age.
            expect(ageInDays({...results[0], epoch: now + 86_400})).toBe(0);
        });
    });

    it("should flag only results at most three days old as recent", () => {
        expect(RECENT_RESULT_MAX_AGE_DAYS).toBe(3);
        withPinnedClock((now) => {
            const atAge = (days: number) => ({
                ...results[0],
                epoch: now - Math.round(days * 86_400),
            });
            expect(isRecentResult(atAge(0))).toBe(true);
            expect(isRecentResult(atAge(2.9))).toBe(true);
            // Exactly at the threshold is still recent (the mock's `<= 3`).
            expect(isRecentResult(atAge(3))).toBe(true);
            expect(isRecentResult(atAge(3.1))).toBe(false);
            expect(isRecentResult(atAge(40))).toBe(false);
            // No epoch means no computable age, so never flagged -- the same
            // way an unknown age is treated by the age range filter.
            expect(isRecentResult({...results[0], epoch: undefined})).toBe(
                false,
            );
            // The threshold is overridable for callers that need a different
            // window, without changing the default the display preference uses.
            expect(isRecentResult(atAge(5), 7)).toBe(true);
        });
    });
});

// `ageInDays` reads `Date.now()` at sub-second precision, so an epoch derived
// from an unpinned `Math.floor(Date.now() / 1000)` lands a fraction of a day
// *past* the age it was meant to represent -- which would make the `<= 3`
// threshold's own boundary case untestable. Pinning the clock makes both exact.
function withPinnedClock(assertions: (nowInSeconds: number) => void): void {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-17T12:00:00.000Z"));
    try {
        assertions(Math.floor(Date.now() / 1_000));
    } finally {
        vi.useRealTimers();
    }
}

describe("indexerColorsFromSafeConfig", () => {
    it("should map indexer name to its rgb() colour", () => {
        expect(
            indexerColorsFromSafeConfig({
                indexers: [{name: "One", color: "rgb(10,20,30)"}],
            }),
        ).toEqual({One: "rgb(10,20,30)"});
    });

    it("should omit indexers with a null or missing colour", () => {
        expect(
            indexerColorsFromSafeConfig({
                indexers: [{name: "One", color: null}, {name: "Two"}],
            }),
        ).toEqual({});
    });

    it("should omit an indexer whose colour is not a valid rgb() string", () => {
        expect(
            indexerColorsFromSafeConfig({
                indexers: [
                    {name: "One", color: "not-a-colour"},
                    {name: "Two", color: "#ff0000"},
                    {name: "Three", color: "rgba(10,20,30,0.5)"},
                ],
            }),
        ).toEqual({});
    });

    it("should return an empty map for missing or malformed safe config", () => {
        expect(indexerColorsFromSafeConfig(undefined)).toEqual({});
        expect(indexerColorsFromSafeConfig({})).toEqual({});
        expect(indexerColorsFromSafeConfig({indexers: "not-an-array"})).toEqual(
            {},
        );
        expect(
            indexerColorsFromSafeConfig({indexers: [null, "not-a-record"]}),
        ).toEqual({});
    });
});

describe("formatResultSize", () => {
    // Legacy renders the Size cell as `{{ ::result.size | byteFmt: 2 }}`
    // (`core/ui-src/html/directives/search-result.html:51`). angular-filter's
    // `byteFmt` is 1024-based with `B`/`KB`/`MB`/... labels, and it returns a
    // *number* concatenated with the unit, so `convertToDecimal`'s trailing
    // zeros disappear: 2 decimals maximum, not exactly 2.
    it("matches legacy byteFmt for representative sizes", () => {
        expect(formatResultSize(0)).toBe("0 B");
        expect(formatResultSize(500)).toBe("500 B");
        expect(formatResultSize(1023)).toBe("1023 B");
        expect(formatResultSize(1024)).toBe("1 KB");
        expect(formatResultSize(1536)).toBe("1.5 KB");
        expect(formatResultSize(5 * 1024 * 1024)).toBe("5 MB");
        expect(formatResultSize(1024 ** 3)).toBe("1 GB");
        expect(formatResultSize(1_503_238_553)).toBe("1.4 GB");
        expect(formatResultSize(1024 ** 4)).toBe("1 TB");
    });

    it("rounds to at most two decimals and drops trailing zeros", () => {
        expect(formatResultSize(1024 ** 3 * 1.5)).toBe("1.5 GB");
        expect(formatResultSize(1024 ** 3 * 1.234)).toBe("1.23 GB");
        expect(formatResultSize(1024 ** 3 * 1.239)).toBe("1.24 GB");
    });

    // The raw byte integer is what this replaced; guard the actual defect.
    it("never renders the raw byte count", () => {
        expect(formatResultSize(1_503_238_553)).not.toBe("1503238553");
        expect(formatResultSize(1_503_238_553)).not.toContain("1503238553");
    });

    it("renders nothing for a missing size", () => {
        expect(formatResultSize(null)).toBe("");
        expect(formatResultSize(undefined)).toBe("");
    });

    // Legacy's byteFmt returns the string "NaN" here; showing a user "NaN"
    // in a size column is worse than showing nothing, so this deliberately
    // diverges and renders empty, matching the missing-size case.
    it("renders nothing for a non-finite size", () => {
        expect(formatResultSize(Number.NaN)).toBe("");
        expect(formatResultSize(Number.POSITIVE_INFINITY)).toBe("");
    });
});

describe("kify", () => {
    // Legacy's filter (`core/ui-src/js/nzbhydra.js:317-324`) switches at
    // *greater than* 1000, not at 1000 itself.
    it("matches legacy's boundary and rounding", () => {
        expect(kify(0)).toBe("0");
        expect(kify(1)).toBe("1");
        expect(kify(999)).toBe("999");
        expect(kify(1000)).toBe("1000");
        expect(kify(1001)).toBe("1k");
        expect(kify(1499)).toBe("1k");
        expect(kify(1500)).toBe("2k");
        expect(kify(12_345)).toBe("12k");
    });

    it("renders nothing for a missing or non-finite value", () => {
        expect(kify(null)).toBe("");
        expect(kify(undefined)).toBe("");
        expect(kify(Number.NaN)).toBe("");
    });
});

describe("formatResultDetails", () => {
    it("renders grabs, seeders, and peers together, as legacy's cell does", () => {
        expect(formatResultDetails({grabs: 12, seeders: 4, peers: 9})).toBe(
            "12 / 4 / 9",
        );
    });

    it("kify-formats every part", () => {
        expect(
            formatResultDetails({grabs: 12_000, seeders: 2500, peers: 1001}),
        ).toBe("12k / 3k / 1k");
    });

    it("renders grabs alone when there are no seeders", () => {
        expect(formatResultDetails({grabs: 3})).toBe("3");
    });

    it("renders the seeder pair alone when there are no grabs", () => {
        expect(formatResultDetails({seeders: 4, peers: 9})).toBe("4 / 9");
    });

    // Legacy would leave a dangling "4 / " here, because it pipes a missing
    // peers count through kify too.
    it("drops the peers separator when peers is missing", () => {
        expect(formatResultDetails({grabs: 3, seeders: 4})).toBe("3 / 4");
        expect(formatResultDetails({seeders: 4})).toBe("4");
    });

    it("renders nothing when the result carries no counts at all", () => {
        expect(formatResultDetails({})).toBe("");
    });

    // The defect this replaced: one collapsed `seeders ?? grabs` value.
    it("never collapses to a single number when both are present", () => {
        expect(formatResultDetails({grabs: 12, seeders: 4})).not.toBe("4");
        expect(formatResultDetails({grabs: 12, seeders: 4})).not.toBe("12");
    });

    it("keeps a zero grab count visible", () => {
        expect(formatResultDetails({grabs: 0, seeders: 0, peers: 0})).toBe(
            "0 / 0 / 0",
        );
    });
});

// FM-186: the Actions track is the row's icon inventory, so it grows by one
// 24px send button plus its 4px gap for every enabled downloader. Both of the
// table's width sets are derived from this one function -- the pixel tracks
// used at and above the 1280px basis, and the percentages below it, which are
// this width over the 936px basis table -- so a hand-written second set could
// not disagree with it at the basis.
describe("actions track width", () => {
    it("should keep FM-175's icon inventory with no downloader configured", () =>
        expect(actionsTrackWidth(0)).toBe(140));
    it("should add one 24px button and one 4px gap per enabled downloader", () => {
        expect(actionsTrackWidth(1)).toBe(168);
        expect(actionsTrackWidth(2)).toBe(196);
    });
    it("should agree with the narrow percentages at the 936px basis table", () => {
        for (const [count, percentage] of [
            [0, "14.96"],
            [1, "17.95"],
            [2, "20.94"],
            // FM-187's black hole slot is one more of the same 28px slots, so
            // the third count is the one a downloader plus the button reaches.
            [3, "23.93"],
        ] as const) {
            expect(((actionsTrackWidth(count) / 936) * 100).toFixed(2)).toBe(
                percentage,
            );
        }
    });
    it("should size a downloader plus FM-187's black hole slot alike", () =>
        expect(actionsTrackWidth(3)).toBe(224));
});

// FM-200: the `<colgroup>` is derived from the visible columns, and each
// track carries its own id and both widths, so hiding a middle column cannot
// hand a later column its neighbour's width the way the positional
// `nth-of-type` list could.
describe("table column tracks", () => {
    const ALL = ["title", "indexer", "category", "size", "grabs", "epoch"];

    function widthsById(visible: string[], slotCount = 0) {
        return Object.fromEntries(
            tableColumnTracks(visible, slotCount).map((track) => [
                track.id,
                [track.pixelWidth, track.narrowWidth],
            ]),
        );
    }

    it("should reproduce FM-175's tracks, Size and Age 1px wider for the sort glyph's gap, for the default column set", () => {
        expect(tableColumnTracks(ALL, 0)).toEqual([
            {id: "select", narrowWidth: 40, pixelWidth: 40},
            {id: "title", narrowWidth: undefined, pixelWidth: undefined},
            {id: "indexer", narrowWidth: "9.62%", pixelWidth: 90},
            {id: "category", narrowWidth: "10.47%", pixelWidth: 98},
            {id: "size", narrowWidth: "7.05%", pixelWidth: 66},
            {id: "grabs", narrowWidth: "9.62%", pixelWidth: 90},
            {id: "epoch", narrowWidth: "5.66%", pixelWidth: 53},
            {id: "actions", narrowWidth: "14.96%", pixelWidth: 140},
        ]);
    });

    it.each([
        ["Category", ["category"]],
        ["Details", ["grabs"]],
        ["both", ["category", "grabs"]],
    ])(
        "should keep every remaining column's own widths with %s hidden",
        (_, hidden) => {
            const all = widthsById(ALL, 1);
            const visible = ALL.filter((id) => !hidden.includes(id));
            const tracks = tableColumnTracks(visible, 1);
            expect(tracks.map((track) => track.id)).toEqual([
                "select",
                ...visible,
                "actions",
            ]);
            const remaining = widthsById(visible, 1);
            for (const id of Object.keys(remaining)) {
                expect(remaining[id]).toEqual(all[id]);
            }
            for (const id of hidden) {
                expect(remaining[id]).toBeUndefined();
            }
        },
    );

    it("should leave Title the only track without a width, so it absorbs what a hidden column frees", () => {
        const visible = ["title", "indexer", "size", "epoch"];
        const undeclared = tableColumnTracks(visible, 0).filter(
            (track) =>
                track.pixelWidth === undefined ||
                track.narrowWidth === undefined,
        );
        expect(undeclared.map((track) => track.id)).toEqual(["title"]);
        // At the 936px basis the pixel tracks leave Title 359px with every
        // column shown and 547px with Category and Details hidden.
        const declared = (ids: string[]) =>
            tableColumnTracks(ids, 0).reduce(
                (sum, track) => sum + (track.pixelWidth ?? 0),
                0,
            );
        expect(936 - declared(ALL)).toBe(359);
        expect(936 - declared(visible)).toBe(547);
    });

    // FM-201: the quality column sits between the checkbox and Title with its
    // own fixed track, which Title pays for; every other track is unchanged.
    it("should give the quality column its own fixed track left of Title", () => {
        const withQuality = ["quality", ...ALL];
        const tracks = tableColumnTracks(withQuality, 0);
        expect(tracks.map((track) => track.id)).toEqual([
            "select",
            ...withQuality,
            "actions",
        ]);
        expect(tracks[1]).toEqual({
            id: "quality",
            narrowWidth: "6.20%",
            pixelWidth: 58,
        });
        const all = widthsById(ALL);
        const remaining = widthsById(withQuality);
        for (const id of Object.keys(all)) {
            expect(remaining[id]).toEqual(all[id]);
        }
    });

    it("should grow the Actions track with the slot count whatever is hidden", () => {
        expect(widthsById(["title", "indexer"], 2).actions).toEqual([
            196,
            "20.94%",
        ]);
    });
});

describe("clear column filter", () => {
    const defaults = defaultFilters(results, []);

    it("should hold each hidden column's dimension at its default, and return the filters themselves with nothing hidden", () => {
        const filtered = {
            ...defaults,
            categories: ["TV"],
            grabs: {min: "5", max: ""},
        };
        expect(
            withoutHiddenColumnFilters(filtered, defaults, {
                category: false,
                grabs: false,
                quality: false,
            }),
        ).toBe(filtered);
        expect(
            withoutHiddenColumnFilters(filtered, defaults, {
                category: true,
                grabs: false,
                quality: false,
            }),
        ).toEqual({...filtered, categories: defaults.categories});
        expect(
            withoutHiddenColumnFilters(filtered, defaults, {
                category: true,
                grabs: true,
                quality: false,
            }),
        ).toEqual({
            ...filtered,
            categories: defaults.categories,
            grabs: defaults.grabs,
        });
    });

    // FM-201: an absent quality column holds its range at the default, so
    // a bound nobody can see never drops the unrated results.
    it("should empty the quality rating range while the quality column is absent", () => {
        const filtered = {
            ...defaults,
            qualityRating: {min: "7", max: ""},
            size: {min: "1", max: ""},
        };
        expect(
            withoutHiddenColumnFilters(filtered, defaults, {
                category: false,
                grabs: false,
                quality: true,
            }),
        ).toEqual({...filtered, qualityRating: {min: "", max: ""}});
        expect(clearColumnFilter(filtered, defaults, "quality")).toEqual({
            ...filtered,
            qualityRating: {min: "", max: ""},
        });
    });

    it("should reselect every loaded category for Category", () => {
        const filtered = {...defaults, categories: ["TV"], title: "keep"};
        expect(clearColumnFilter(filtered, defaults, "category")).toEqual({
            ...filtered,
            categories: defaults.categories,
        });
    });

    it("should empty the grabs range for Details, leaving the other ranges", () => {
        const filtered = {
            ...defaults,
            grabs: {min: "5", max: "9"},
            size: {min: "1", max: ""},
        };
        expect(clearColumnFilter(filtered, defaults, "grabs")).toEqual({
            ...filtered,
            grabs: {min: "", max: ""},
        });
    });
});

// FM-187: the black hole button's Actions slot is reserved from the loaded
// results *and* the black hole configuration, not from the configuration
// alone. `sendMagnetLinks` defaults to true, so a config-only rule would cost
// every stock NZB-only install 28px of Title for a button no row renders.
describe("black hole slot", () => {
    const settings = {
        saveNzbs: false,
        saveTorrents: false,
        sendMagnets: false,
    };
    it("should reserve nothing without results", () =>
        expect(blackHoleSlot([], {...settings, saveNzbs: true})).toBe(false));
    it("should reserve for an NZB result only with an NZB black hole", () => {
        expect(blackHoleSlot([{downloadType: "NZB"}], settings)).toBe(false);
        expect(
            blackHoleSlot([{downloadType: "NZB"}], {
                ...settings,
                saveNzbs: true,
            }),
        ).toBe(true);
    });
    it("should treat a result without a download type as an NZB, like legacy's directive", () => {
        expect(blackHoleSlot([{}], settings)).toBe(false);
        expect(blackHoleSlot([{}], {...settings, saveNzbs: true})).toBe(true);
    });
    it("should reserve for an NZB result on neither torrent setting", () => {
        expect(
            blackHoleSlot([{downloadType: "NZB"}], {
                saveNzbs: false,
                saveTorrents: true,
                sendMagnets: true,
            }),
        ).toBe(false);
    });
    it("should reserve for a torrent result on either torrent setting", () => {
        expect(blackHoleSlot([{downloadType: "TORRENT"}], settings)).toBe(
            false,
        );
        expect(
            blackHoleSlot([{downloadType: "TORRENT"}], {
                ...settings,
                saveTorrents: true,
            }),
        ).toBe(true);
        expect(
            blackHoleSlot([{downloadType: "TORRENT"}], {
                ...settings,
                sendMagnets: true,
            }),
        ).toBe(true);
    });
    it("should not reserve for a torrent result on the NZB setting", () =>
        expect(
            blackHoleSlot([{downloadType: "TORRENT"}], {
                ...settings,
                saveNzbs: true,
            }),
        ).toBe(false));
    it("should never reserve for a TORBOX result", () =>
        expect(
            blackHoleSlot([{downloadType: "TORBOX"}], {
                saveNzbs: true,
                saveTorrents: true,
                sendMagnets: true,
            }),
        ).toBe(false));
    it("should reserve as soon as one loaded result would render the button", () =>
        expect(
            blackHoleSlot(
                [
                    {downloadType: "TORBOX"},
                    {downloadType: "NZB"},
                    {downloadType: "TORRENT"},
                ],
                {...settings, sendMagnets: true},
            ),
        ).toBe(true));
    // The packet's own worked example: stock defaults (`sendMagnetLinks`
    // true, no black hole folder) over an NZB-only result set reserve nothing,
    // so the track stays FM-175's 140px.
    it("should leave an NZB-only result set at 140px under stock defaults", () => {
        const stock = {
            saveNzbs: false,
            saveTorrents: false,
            sendMagnets: true,
        };
        const slot = blackHoleSlot(
            [{downloadType: "NZB"}, {downloadType: "NZB"}],
            stock,
        );
        expect(slot).toBe(false);
        expect(actionsTrackWidth(0 + (slot ? 1 : 0))).toBe(140);
    });
});

// FM-201: the safe config flag the quality column is gated on
// (`SafeSearchingConfig.showQualityIndicator`).
describe("qualityIndicatorFromSafeConfig", () => {
    it.each([
        [{searching: {showQualityIndicator: true}}, true],
        [{searching: {showQualityIndicator: false}}, false],
        [{searching: {}}, false],
        [{searching: {showQualityIndicator: "true"}}, false],
        [{}, false],
        [undefined, false],
        [null, false],
    ])("reads %j as %s", (config, expected) => {
        expect(qualityIndicatorFromSafeConfig(config)).toBe(expected);
    });
});

// FM-201: the quality rating range, on the same terms as the size and grabs
// ranges: bounds are inclusive, and an unrated result passes only while
// neither bound is set.
describe("quality rating filter", () => {
    const rated = [
        {...results[0], searchResultId: "low", qualityRating: 3},
        {...results[0], searchResultId: "mid", qualityRating: 6},
        {...results[0], searchResultId: "high", qualityRating: 9},
        {...results[0], searchResultId: "unrated"},
    ];
    const defaults = defaultFilters(rated, []);
    const ids = (min: string, max: string) =>
        filterResults(rated, {...defaults, qualityRating: {min, max}}, []).map(
            (result) => result.searchResultId,
        );

    it("should keep every result, unrated included, with no bound", () => {
        expect(ids("", "")).toEqual(["low", "mid", "high", "unrated"]);
    });

    it("should apply inclusive bounds and exclude unrated results once one is set", () => {
        expect(ids("6", "")).toEqual(["mid", "high"]);
        expect(ids("", "6")).toEqual(["low", "mid"]);
        expect(ids("4", "8")).toEqual(["mid"]);
    });
});
