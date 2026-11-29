import * as path from "node:path";

import {
    clearUserPreferences,
    csrfHeaders,
    DEFAULT_QUICK_FILTER_BUTTONS,
    dismissWelcomeDialog,
    expect,
    expectStoredUserPreferences,
    searchForResult,
    seedUserPreferences,
    test,
    testEnvironment,
} from "./fixtures";
import {captureVisualRegion, expectVisualGeometry, prepareVisualEvidence, visualEvidencePath, visualViewports,} from "./visualEvidence";

test.describe("Search results", () => {
    test.beforeEach(async ({hydra, page}) => {
        await hydra.configureMockIndexers(["1", "2"]);
        // FM-091: pre-raise the one-time group-episodes help flag so none of
        // this file's other tests -- most of which run TV-category searches
        // with grouping on by default -- unexpectedly trip a dialog they
        // never accounted for (an open MUI dialog intercepts pointer events
        // for the rest of the page). Only the dedicated FM-091 test below
        // resets the flag to exercise the dialog itself, and restores it
        // afterward.
        await page.request.put(
            "/internalapi/genericstorage/isGroupEpisodesHelpShown?forUser=true",
            {data: true, headers: await csrfHeaders(page)},
        );
        // FM-095: with the legacy shell and its selector gone this is simply
        // the application's root. It reached here through
        // `ui/react?redirect=/` while two shells existed, so that every test
        // below stated which one it was about; there is only one now.
        await page.goto("/");
        await dismissWelcomeDialog(page);
        await expect(page.getByTestId("search-query")).toBeVisible();
    });

    // FM-094: retargeted from the legacy shell, whose sort header reported
    // `ascending`/`descending`. React's own per-column sort test below covers
    // one direction per column only, so the both-directions toggle would have
    // been lost with the legacy shell; it is kept here against React instead.
    test("should sort results by title in both directions", async ({page}) => {
        await searchForUiTestResults(page);

        const titleSort = page.getByTestId("sort-title");
        await expect(titleSort).toHaveAttribute("data-sort-direction", "none");
        await titleSort.click();
        await expect(titleSort).toHaveAttribute("data-sort-direction", "asc");
        await expectVisibleResultTitles(
            page,
            [...testEnvironment.uiTestResultTitles].sort(),
        );

        await titleSort.click();
        await expect(titleSort).toHaveAttribute("data-sort-direction", "desc");
        await expectVisibleResultTitles(
            page,
            [...testEnvironment.uiTestResultTitles].sort().reverse(),
        );
    });

    // FM-094: the legacy "should filter titles and sizes through result
    // controls" test is gone with the legacy shell. It drove legacy's inline
    // per-column header filters (`freetext-filter-title`,
    // `filter-toggle-size`, `number-filter-{min,max,apply}-size`), a surface
    // React deliberately does not have: ADR-0009 replaced it with the single
    // refine sidebar, and `expectNoInlineFilterControls` below asserts the
    // inline controls stay absent. The filtering behaviour itself is covered
    // against React by "should sort and filter deterministic results in the
    // React shell" (title text filter, invalid-regex non-match, size minimum)
    // and by "should sort every column and filter deterministic React results"
    // (indexer, category, grabs and age filters plus the quick filters).
    test("should match x265 and HEVC quick filters without matching near misses", async ({
        hydra,
        page,
    }) => {
        const config = await hydra.getConfig();
        const searching = config.searching as Record<string, unknown>;
        searching.showQuickFilterButtons = true;
        searching.alwaysShowQuickFilterButtons = true;
        searching.preselectQuickFilterButtons = [];
        await hydra.saveConfig(config);
        await page.reload();

        await page.getByTestId("search-query").fill("movies");
        await page.getByTestId("search-submit").click();
        await expect(page.getByTestId("search-status-modal")).toBeHidden();
        // FM-094: retargeted from the legacy shell. The near-miss rule itself
        // (an `x265` quick filter must not match `HEVC` and vice versa) is a
        // real React behaviour with no other coverage -- the React per-column
        // test only asserts preselected quick filters against titles that
        // carry both tokens -- so it is kept rather than deleted. Under
        // ADR-0009 the quick filters live in the refine sidebar, not in a
        // toolbar row, hence the extra open.
        await openRefineSidebar(page);
        const resultTitles = page.getByTestId("search-result-title");
        await page.getByRole("button", {name: "x265", exact: true}).click();
        await expect
            .poll(async () => {
                const titles = await resultTitles.allTextContents();
                return (
                    titles.length > 0 &&
                    titles.every((title) =>
                        title.toLowerCase().includes("x265"),
                    )
                );
            })
            .toBe(true);

        await page.getByRole("button", {name: "x265", exact: true}).click();
        await page.getByRole("button", {name: "HEVC", exact: true}).click();
        await expect
            .poll(async () => {
                const titles = await resultTitles.allTextContents();
                return (
                    titles.length > 0 &&
                    titles.every((title) =>
                        title.toLowerCase().includes("hevc"),
                    )
                );
            })
            .toBe(true);
    });

    // FM-094: moved here from `search.spec.ts`, where it ran against the legacy
    // shell. Under ADR-0009 the quick filters are part of the refine sidebar,
    // so the test belongs with this file's sidebar helpers; the extra
    // `openRefineSidebar` is the only change its body needed. The rule it pins
    // -- switching one preselected family's filter off leaves the remaining
    // families still filtering -- has no other coverage: the React per-column
    // test below switches all four families off at once.
    test("should apply later quick filters after deselecting quality and other filters", async ({
        hydra,
        page,
    }) => {
        const config = await hydra.getConfig();
        const searching = config.searching as Record<string, unknown>;
        searching.showQuickFilterButtons = true;
        searching.alwaysShowQuickFilterButtons = true;
        searching.customQuickFilterButtons = [
            ...DEFAULT_QUICK_FILTER_BUTTONS,
            "BLURAY=bluray",
        ];
        searching.preselectQuickFilterButtons = [
            "custom|Resolution:720p",
            "custom|Other:3D",
            "custom|BLURAY",
        ];
        await hydra.saveConfig(config);
        await page.reload();
        await expect(page.getByTestId("search-query")).toBeVisible();

        await page.getByTestId("search-query").fill("movies");
        await page.getByTestId("search-submit").click();

        await expect(page.getByTestId("search-status-modal")).toBeHidden();
        await openRefineSidebar(page);
        await page.getByRole("button", {name: "720p", exact: true}).click();

        const resultTitles = page.getByTestId("search-result-title");
        await expect
            .poll(async () => {
                const titles = await resultTitles.allTextContents();
                return (
                    titles.length > 0 &&
                    titles.every((title) =>
                        title.toLowerCase().includes("3d bluray"),
                    )
                );
            })
            .toBe(true);

        await page.getByRole("button", {name: "3D", exact: true}).click();
        await expect
            .poll(async () => {
                const titles = await resultTitles.allTextContents();
                return (
                    titles.length > 0 &&
                    titles.every((title) =>
                        title.toLowerCase().includes("bluray"),
                    )
                );
            })
            .toBe(true);
    });

    test("should treat invalid title and quick-filter regexes as non-matches", async ({
        hydra,
        page,
    }) => {
        const config = await hydra.getConfig();
        const searching = config.searching as Record<string, unknown>;
        searching.showQuickFilterButtons = true;
        searching.alwaysShowQuickFilterButtons = true;
        searching.customQuickFilterButtons = ["Invalid regex=/[/"];
        searching.preselectQuickFilterButtons = ["custom|Invalid regex"];
        await hydra.saveConfig(config);
        await page.reload();

        await page
            .getByTestId("search-query")
            .fill(testEnvironment.uiTestQuery);
        await page.getByTestId("search-submit").click();
        await expect(page.getByTestId("search-status-modal")).toBeHidden();
        await expect(page.getByTestId("search-result-row")).toHaveCount(0);

        // FM-094: retargeted from the legacy shell. The invalid *title* regex
        // half is also covered by "should sort and filter deterministic
        // results in the React shell", but the invalid *quick-filter* regex
        // half -- a preselected custom quick filter whose pattern does not
        // compile must reject every result until it is switched off -- has no
        // other coverage, so the test is kept and repointed rather than
        // deleted. The title filter moves from legacy's inline column control
        // to the refine sidebar's `refine-filter-title` (ADR-0009).
        await openRefineSidebar(page);
        await page
            .getByRole("button", {name: "Invalid regex", exact: true})
            .click();
        await expectVisibleResultTitles(
            page,
            testEnvironment.uiTestResultTitles,
        );
        await page.getByTestId("refine-filter-title").fill("/[/");
        await expect(page.getByTestId("search-result-row")).toHaveCount(0);
    });

    // FM-094: retargeted from the legacy shell with the `beforeEach` above.
    // Nothing here is shell-specific -- it rewrites one real backend result's
    // title to `null` and asserts the table renders the remaining four -- and
    // the rule it pins (a malformed result must not abort the render) is one
    // React must honour too, so it is kept rather than deleted.
    test("should discard titleless results without interrupting rendering", async ({
        page,
    }) => {
        await page.route("**/internalapi/search", async (route) => {
            const response = await route.fetch();
            const body = (await response.json()) as {
                searchResults: Array<{title: string | null}>;
            };
            body.searchResults[0].title = null;
            await route.fulfill({response, json: body});
        });

        await searchForResult(
            page,
            testEnvironment.uiTestQuery,
            "indexer1-result2",
        );
        await expect(page.getByTestId("search-result-row")).toHaveCount(4);
    });

    // FM-094: the legacy "should clear every filtered-out selection" test is
    // gone with the legacy shell, and this behaviour is deliberately not
    // reproduced rather than merely unimplemented. Legacy's
    // `search-results-controller.js` dropped a row's selection as soon as a
    // filter hid it; React models the selection as a stable set of
    // `searchResultId`s that result-side filters never mutate -- see
    // `SearchResults.tsx`'s `selected` state, whose only pruning is the
    // post-download one, and the component test "should reset every
    // result-side filter via refine-clear-all while leaving sorting,
    // grouping, and selection untouched"
    // (`SearchResults.test.tsx`), which pins exactly that rule. Retargeting
    // this test would therefore assert the opposite of React's designed
    // behaviour. See the handoff's Follow-Up Work for the one open parity
    // question this leaves (whether a bulk send should skip selected rows the
    // active filters hide).

    // FM-094: the legacy "should retain the configured title-group page size
    // after recalculation" test is gone with the legacy shell. It pinned
    // legacy's own display page size: `search-results-controller.js:9` reads
    // `searching.loadLimitInternal` into `$scope.limitTo` and paginates the
    // rendered title groups by it. React has no such client-side page size --
    // retargeting the test would assert a surface that deliberately does not
    // exist here; verified by running it against React, which renders all 10
    // rows the search returned rather than 1. React's own result paging is
    // covered by "should load more and all React results from advancing cache
    // offsets" and "should stop React load-more after a non-advancing
    // terminal cursor". `loadLimitInternal` no longer governs internal
    // searches: a first internal request (`SearchPage.tsx`) queries every
    // indexer once and returns everything it got, ignoring the setting
    // entirely; `SearchRequestFactory.java` only substitutes a limit for a
    // continuation that does not name one, `INTERNAL_LOAD_MORE_LIMIT` (1000),
    // which is independent of this config field. `loadLimitInternal` and
    // `loadAllCachedOnInternal` stay readable and writable in config files,
    // but Config > Searching's UI no longer renders either field, and the
    // safe config no longer carries `loadLimitInternal`.

    test("should sort and filter deterministic results in the React shell", async ({
        page,
    }) => {
        await page.goto("/");
        await page
            .getByTestId("search-query")
            .fill(testEnvironment.uiTestQuery);
        await page.getByTestId("search-submit").click();
        await expectVisibleResultTitles(
            page,
            testEnvironment.uiTestResultTitles,
        );

        const titleSort = page.getByTestId("sort-title");
        await titleSort.click();
        await expect(titleSort).toHaveAttribute("data-sort-direction", "asc");
        await expectVisibleResultTitles(
            page,
            [...testEnvironment.uiTestResultTitles].sort(),
        );

        // FM-045 made the refine-sidebar the single filter surface at every
        // viewport: the mobile-only `results-filters` row this test used to
        // drive (`freetext-filter-title`, the bare `number-filter-*-size`
        // fields) is gone, and so is the pre-existing failure that came from
        // reaching into that below-`sm`-only row at a desktop viewport.
        await openRefineSidebar(page);
        const titleFilter = page.getByTestId("refine-filter-title");
        await titleFilter.fill("indexer2 !result3");
        await expectVisibleResultTitles(
            page,
            testEnvironment.uiTestResultTitles.slice(3, 5),
        );
        await titleFilter.fill("/[/");
        await expect(page.getByTestId("search-result-row")).toHaveCount(0);
        await titleFilter.fill("");

        await page.getByTestId("number-filter-min-refine-size").fill("4");
        await expectVisibleResultTitles(
            page,
            testEnvironment.uiTestResultTitles.slice(3),
        );
        await page.getByTestId("number-filter-clear-refine-size").click();
        await expectVisibleResultTitles(
            page,
            [...testEnvironment.uiTestResultTitles].sort(),
        );
    });

    // FM-188: the Indexer section's Invert / All / None row, against a real
    // search rather than a routed one -- the point is that the actions drive
    // the same `ResultFilters` the rows do, over options this page derived
    // from what the two mock indexers actually returned. `Mock1` is the
    // indexer behind `indexer1-result1..3` (see `fixtures.ts`'s note on what a
    // disabled `Mock1` removes from a `uitest` search).
    test("should invert and restore the refine sidebar's indexer selection", async ({
        page,
    }) => {
        await searchForUiTestResults(page);
        await openRefineSidebar(page);

        const mock1 = refineOption(page, "refine-indexer-option", "Mock1");
        const mock2 = refineOption(page, "refine-indexer-option", "Mock2");
        await expect(page.getByTestId("refine-indexer-option")).toHaveCount(2);
        await expect(mock1).toHaveAttribute("aria-pressed", "true");
        await expect(mock2).toHaveAttribute("aria-pressed", "true");

        await mock2.click();
        await expect(mock2).toHaveAttribute("aria-pressed", "false");
        await expectVisibleResultTitles(
            page,
            testEnvironment.uiTestResultTitles.slice(0, 3),
        );

        // Every row's pressed state flips, and what remains visible is
        // exactly the results of the indexer that was just deselected.
        await page.getByTestId("refine-indexer-invert").click();
        await expect(mock1).toHaveAttribute("aria-pressed", "false");
        await expect(mock2).toHaveAttribute("aria-pressed", "true");
        await expectVisibleResultTitles(
            page,
            testEnvironment.uiTestResultTitles.slice(3),
        );

        // None empties the visible list, exactly as deselecting every row by
        // hand does on this page (`filterResults` keeps only what is
        // selected).
        await page.getByTestId("refine-indexer-none").click();
        await expect(mock1).toHaveAttribute("aria-pressed", "false");
        await expect(mock2).toHaveAttribute("aria-pressed", "false");
        await expect(page.getByTestId("search-result-row")).toHaveCount(0);

        await page.getByTestId("refine-indexer-all").click();
        await expect(mock1).toHaveAttribute("aria-pressed", "true");
        await expect(mock2).toHaveAttribute("aria-pressed", "true");
        await expectVisibleResultTitles(
            page,
            testEnvironment.uiTestResultTitles,
        );
    });

    test("should expand grouped React results and select visible rows", async ({
        page,
    }) => {
        await mockGroupedResults(page);
        await page.goto("/");
        await searchForGroupedResults(page);

        await assertGroupExpansionAndBulkSelection(page);
    });

    // FM-198: the mocked-route leg -- `mockGroupedResults`'s shape, one
    // fixture given a `downloadedAt` -- for the label's count, the chip
    // raised with no send having happened, and the entry (addressed by its
    // testid, since its label carries a count) hiding that row and only
    // that row.
    test("should count, chip, and filter a result carrying a persisted downloadedAt", async ({
        page,
    }) => {
        await mockResultsWithDownloadedAt(page);
        await page.goto("/");
        await searchForGroupedResults(page);

        const rows = page.getByTestId("search-result-row");
        await expect(rows).toHaveCount(2);

        const hideDownloadedEntry = page.getByTestId(
            "display-option-hide-downloaded",
        );
        await openDisplayOptions(page);
        const label = await page
            .locator(
                'label:has([data-testid="display-option-hide-downloaded"])',
            )
            .textContent();
        expect(label?.trim()).toBe("Hide downloaded results (1)");
        await expect(hideDownloadedEntry).not.toBeChecked();
        await closeDisplayOptions(page);

        const downloadedRow = rows.filter({hasText: "Downloaded Release"});
        await expect(
            downloadedRow.getByRole("img", {name: "Downloaded"}),
        ).toBeVisible();

        await openDisplayOptions(page);
        await hideDownloadedEntry.click();
        await closeDisplayOptions(page);

        await expect(rows).toHaveCount(1);
        await expect(page.getByText("Downloaded Release")).toHaveCount(0);
        await expect(page.getByText("Fresh Release")).toBeVisible();
    });

    // FM-198's own Visual Gate strip: the popover at a non-zero count, the
    // table with the option off (one visible row carrying a persisted
    // chip) and on (that row gone), and the popover reopened from the
    // compact toolbar at the mobile viewport.
    test("should provide deterministic hide-downloaded-results visual evidence across desktop and mobile", async ({
        page,
    }) => {
        await mockResultsWithDownloadedAt(page);

        await prepareVisualEvidence(page, "desktop", async () => {
            await page.goto("/");
            await searchForGroupedResults(page);
        });

        const table = page.getByTestId("search-results-table");
        const hideDownloadedEntry = page.getByTestId(
            "display-option-hide-downloaded",
        );

        // Popover at a non-zero count.
        await openDisplayOptions(page);
        await expectDisplayMenuSurface(page);
        await captureVisualRegion(
            displayOptionsPaper(page),
            "F-SEARCH-RESULTS",
            "hide-downloaded-popover-desktop",
        );
        await closeDisplayOptions(page);

        // The table with the option off: both rows are visible, and the
        // persisted-download row carries its chip.
        await expect(page.getByTestId("search-result-row")).toHaveCount(2);
        await captureVisualRegion(
            table,
            "F-SEARCH-RESULTS",
            "hide-downloaded-off-desktop",
        );

        // The table with the option on: the persisted-download row is gone.
        await openDisplayOptions(page);
        await hideDownloadedEntry.click();
        await closeDisplayOptions(page);
        await expect(page.getByTestId("search-result-row")).toHaveCount(1);
        await captureVisualRegion(
            table,
            "F-SEARCH-RESULTS",
            "hide-downloaded-on-desktop",
        );

        // The popover reopened from the compact toolbar at the mobile
        // viewport.
        await prepareVisualEvidence(page, "mobile", async () => {
            await page.goto("/");
            await searchForGroupedResults(page);
        });
        await openDisplayOptions(page);
        await expectDisplayMenuSurface(page);
        await captureVisualRegion(
            displayOptionsPaper(page),
            "F-SEARCH-RESULTS",
            "hide-downloaded-popover-mobile",
        );
        await closeDisplayOptions(page);
    });

    // #1128: "Mark groups with downloaded results" puts a filled check on a
    // downloaded group head and an outlined one on a head whose group holds
    // another downloaded result; a result heading no group stays unmarked.
    test("should mark group heads whose group holds a downloaded result", async ({
        page,
    }) => {
        await mockResultsWithDownloadedGroupMembers(page);
        await page.goto("/");
        await searchForGroupedResults(page);

        const rows = page.getByTestId("search-result-row");
        await expect(rows).toHaveCount(3);
        const marks = page.getByTestId("search-result-group-download-mark");
        await expect(marks).toHaveCount(0);

        await toggleDisplayOption(page, "Mark groups with downloaded results");

        await expect(marks).toHaveCount(2);
        const memberMark = rows
            .filter({hasText: "Member Downloaded"})
            .getByTestId("search-result-group-download-mark");
        await expect(memberMark).toHaveAttribute("data-mark", "member");
        await expect(memberMark).toHaveAccessibleName(
            "1 other result in this group downloaded",
        );
        await expect(
            rows
                .filter({hasText: "Head Downloaded"})
                .getByTestId("search-result-group-download-mark"),
        ).toHaveAttribute("data-mark", "self");
        await expect(
            rows
                .filter({hasText: "Single Release"})
                .getByTestId("search-result-group-download-mark"),
        ).toHaveCount(0);
        // The unmarked row keeps the marker's slot, so every title starts at
        // the same x.
        const titleStarts = await rows
            .getByTestId("search-result-title")
            .evaluateAll((cells) =>
                cells.map((cell) =>
                    Math.round(
                        (
                            cell.querySelector(
                                ":scope > div > div:last-child",
                            ) ?? cell
                        ).getBoundingClientRect().left,
                    ),
                ),
            );
        expect(new Set(titleStarts).size).toBe(1);
        await page.getByTestId("search-results-table").screenshot({
            path: test.info().outputPath("mark-downloaded-groups.png"),
        });
    });

    // FM-094: the legacy "should expand grouped legacy results and select
    // visible rows" test and its `assertLegacyGroupExpansionAndBulkSelection`
    // helper are gone with the legacy shell. Both drove legacy-only DOM
    // (`.duplicate-expand-toggle`, `#search-results-selection-button` and its
    // `.selection-button-*` dropdown entries) over the same mocked grouped
    // payload the React sibling directly above uses; that sibling asserts the
    // identical capability -- expand duplicates, select all, invert selection
    // -- through React's own affordances, so no behaviour loses coverage.

    test("should sort every column and filter deterministic React results", async ({
        hydra,
        page,
    }) => {
        const config = await hydra.getConfig();
        const searching = config.searching as Record<string, unknown>;
        searching.showQuickFilterButtons = true;
        searching.alwaysShowQuickFilterButtons = true;
        searching.customQuickFilterButtons = [
            ...DEFAULT_QUICK_FILTER_BUTTONS,
            "Preferred=x265",
        ];
        searching.preselectQuickFilterButtons = [
            "custom|Source:WEB",
            "custom|Resolution:1080p",
            "custom|Other:x265",
            "custom|Preferred",
        ];
        await hydra.saveConfig(config);

        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha WEB-DL 1080p x265",
                            indexer: "Beta",
                            category: "TV",
                            size: 5 * 1024 * 1024,
                            seeders: 10,
                            epoch: now - 86_400,
                            age: "1 day",
                        },
                        {
                            searchResultId: "2",
                            title: "Bravo BluRay 720p HEVC",
                            indexer: "Alpha",
                            category: "Movies",
                            size: 2 * 1024 * 1024,
                            grabs: 3,
                            epoch: now - 5 * 86_400,
                            age: "5 days",
                        },
                        {
                            searchResultId: "3",
                            title: "Charlie WEB 2160p x265",
                            indexer: "Gamma",
                            category: "Movies",
                            size: 7 * 1024 * 1024,
                            seeders: 7,
                            epoch: now - 3 * 86_400,
                            age: "3 days",
                        },
                    ],
                    indexerSearchMetaDatas: [],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 3,
                    numberOfRejectedResults: 0,
                },
            }),
        );
        await page.goto("/");
        await page.getByTestId("search-query").fill("deterministic filters");
        await page.getByTestId("search-submit").click();
        await expect(page.getByTestId("search-status-modal")).toBeHidden();
        // Every filter dimension this test exercises now lives in the
        // refine-sidebar only (FM-045); the quick filters included.
        await openRefineSidebar(page);

        for (const name of ["WEB", "1080p", "x265", "Preferred"]) {
            await expect(
                page.getByRole("button", {name, exact: true}),
            ).toHaveAttribute("aria-pressed", "true");
        }
        await expectVisibleResultTitles(page, ["Alpha WEB-DL 1080p x265"]);
        for (const name of ["WEB", "1080p", "x265", "Preferred"]) {
            await page.getByRole("button", {name, exact: true}).click();
        }
        await expectVisibleResultTitles(page, [
            "Alpha WEB-DL 1080p x265",
            "Charlie WEB 2160p x265",
            "Bravo BluRay 720p HEVC",
        ]);

        for (const [column, direction, firstTitle] of [
            ["title", "asc", "Alpha WEB-DL 1080p x265"],
            ["indexer", "asc", "Bravo BluRay 720p HEVC"],
            ["category", "asc", "Bravo BluRay 720p HEVC"],
            ["size", "desc", "Charlie WEB 2160p x265"],
            ["grabs", "desc", "Alpha WEB-DL 1080p x265"],
            ["epoch", "desc", "Alpha WEB-DL 1080p x265"],
        ]) {
            const sort = page.getByTestId(`sort-${column}`);
            await sort.click();
            const headerCell = sort.locator(
                "xpath=ancestor::*[self::th or self::td][1]",
            );
            await expect(headerCell).toHaveAttribute(
                "aria-sort",
                direction === "asc" ? "ascending" : "descending",
            );
            await expect(sort).toHaveAttribute(
                "data-sort-direction",
                direction,
            );
            await expect(
                page
                    .getByTestId("search-results-table")
                    .getByTestId("search-result-row")
                    .first(),
            ).toHaveAttribute("data-result-title", firstTitle);
        }

        const betaIndexer = refineOption(page, "refine-indexer-option", "Beta");
        await expect(betaIndexer).toHaveAttribute("aria-pressed", "true");
        await betaIndexer.click();
        await expect(betaIndexer).toHaveAttribute("aria-pressed", "false");
        await expectVisibleResultTitles(page, [
            "Charlie WEB 2160p x265",
            "Bravo BluRay 720p HEVC",
        ]);
        await betaIndexer.click();
        await expect(betaIndexer).toHaveAttribute("aria-pressed", "true");

        const tvCategory = refineOption(page, "refine-category-option", "TV");
        await tvCategory.click();
        await expect(tvCategory).toHaveAttribute("aria-pressed", "false");
        await expectVisibleResultTitles(page, [
            "Charlie WEB 2160p x265",
            "Bravo BluRay 720p HEVC",
        ]);
        await tvCategory.click();
        await expect(tvCategory).toHaveAttribute("aria-pressed", "true");

        await page.getByTestId("number-filter-min-refine-grabs").fill("8");
        await expectVisibleResultTitles(page, ["Alpha WEB-DL 1080p x265"]);
        await page.getByTestId("number-filter-clear-refine-grabs").click();

        await page.getByTestId("number-filter-max-refine-age").fill("2");
        await expectVisibleResultTitles(page, ["Alpha WEB-DL 1080p x265"]);
        await page.getByTestId("number-filter-clear-refine-age").click();
        await expectVisibleResultTitles(page, [
            "Alpha WEB-DL 1080p x265",
            "Charlie WEB 2160p x265",
            "Bravo BluRay 720p HEVC",
        ]);
    });

    test("should load more and all React results from advancing cache offsets", async ({
        page,
    }) => {
        const requests: Array<Record<string, unknown>> = [];
        await page.route("**/internalapi/search", async (route) => {
            const request = route.request().postDataJSON() as Record<
                string,
                unknown
            >;
            requests.push(request);
            const offset =
                typeof request.offset === "number" ? request.offset : 0;
            const loadAll = request.loadAll === true;
            const result = (id: string) => ({
                searchResultId: id,
                title: `Paged result ${id}`,
                indexer: "Mock",
                category: "All",
            });
            await route.fulfill({
                json: {
                    searchResults: loadAll
                        ? [result("one"), result("two"), result("three")]
                        : offset === 0
                          ? [result("one")]
                          : [result("one"), result("two")],
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: loadAll ? true : offset < 1,
                            totalResultsKnown: true,
                        },
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 3,
                    numberOfRejectedResults: 0,
                    numberOfProcessedResults: loadAll ? 3 : offset + 1,
                    numberOfAcceptedResults: loadAll ? 3 : offset + 1,
                    offset: loadAll ? 0 : offset,
                    limit: loadAll ? 0 : 1,
                },
            });
        });
        await page.goto("/");
        await page.getByTestId("search-query").fill("paging");
        await page.getByTestId("search-submit").click();
        await expectVisibleResultTitles(page, ["Paged result one"]);

        await page.getByRole("button", {name: "Load 1000 more"}).click();
        await expectVisibleResultTitles(page, [
            "Paged result one",
            "Paged result two",
        ]);
        await page.getByRole("button", {name: "Load all results"}).click();
        await expectVisibleResultTitles(page, [
            "Paged result one",
            "Paged result two",
            "Paged result three",
        ]);
        expect(requests.slice(1)).toEqual([
            expect.objectContaining({offset: 1, loadAll: false}),
            expect.objectContaining({offset: 2, limit: 1, loadAll: true}),
        ]);
    });

    test("should stop React load-more after a non-advancing terminal cursor", async ({
        page,
    }) => {
        const requests: Array<Record<string, unknown>> = [];
        await page.route("**/internalapi/search", async (route) => {
            const request = route.request().postDataJSON() as Record<
                string,
                unknown
            >;
            requests.push(request);
            const continuation = request.offset === 1;
            await route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "Paged result one",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: true,
                            totalResultsKnown: true,
                        },
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 2,
                    numberOfRejectedResults: 0,
                    numberOfProcessedResults: 1,
                    numberOfAcceptedResults: 1,
                    offset: 0,
                    limit: continuation ? 0 : 1,
                },
            });
        });
        await page.goto("/");
        await page.getByTestId("search-query").fill("non-advancing paging");
        await page.getByTestId("search-submit").click();
        await expectVisibleResultTitles(page, ["Paged result one"]);

        await page.getByRole("button", {name: "Load 1000 more"}).click();
        await expect(
            page.getByText(
                "The server did not advance the search cache position.",
            ),
        ).toBeVisible();
        const loadMore = page.getByRole("button", {name: "Load 1000 more"});
        const loadAll = page.getByRole("button", {name: "Load all results"});
        await expect(loadMore).toBeDisabled();
        await expect(loadAll).toBeDisabled();
        await loadMore.click({force: true});
        await loadAll.click({force: true});
        expect(requests).toHaveLength(2);
        expect(requests[1]).toMatchObject({offset: 1, loadAll: false});
    });

    test("should offer round Load more amounts and load the requested one", async ({
        page,
    }) => {
        const requests: Array<Record<string, unknown>> = [];
        const result = (id: string) => ({
            searchResultId: id,
            title: `Bulk result ${id}`,
            indexer: "Mock",
            category: "All",
        });
        await page.route("**/internalapi/search", async (route) => {
            const request = route.request().postDataJSON() as Record<
                string,
                unknown
            >;
            requests.push(request);
            const limit = typeof request.limit === "number" ? request.limit : 0;
            if (limit === 5000) {
                // The indexer comes up short of the requested amount, which
                // is the deterministic branch to assert: 300 results is
                // cheap to fulfil and to render, unlike actually returning
                // 5000 rows.
                await route.fulfill({
                    json: {
                        searchResults: Array.from({length: 300}, (_, i) =>
                            result(`bulk-${i}`),
                        ),
                        indexerSearchMetaDatas: [
                            {
                                indexerName: "Mock",
                                wasSuccessful: true,
                                hasMoreResults: true,
                                totalResultsKnown: true,
                            },
                        ],
                        indexerLimitWarnings: [],
                        rejectedReasonsMap: {},
                        notPickedIndexersWithReason: {},
                        numberOfAvailableResults: 20100,
                        numberOfRejectedResults: 0,
                        // The server counts only this page's accepted
                        // results plus everything rejected.
                        numberOfProcessedResults: 300,
                        numberOfAcceptedResults: 400,
                        offset: 100,
                        limit: 300,
                    },
                });
                return;
            }
            await route.fulfill({
                json: {
                    searchResults: Array.from({length: 100}, (_, i) =>
                        result(`initial-${i}`),
                    ),
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: true,
                            totalResultsKnown: true,
                        },
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 20100,
                    numberOfRejectedResults: 0,
                    numberOfProcessedResults: 100,
                    numberOfAcceptedResults: 100,
                    offset: 0,
                    limit: 100,
                },
            });
        });
        await page.setViewportSize({width: 1440, height: 900});
        await page.goto("/");
        await page.getByTestId("search-query").fill("bulk paging");
        await page.getByTestId("search-submit").click();
        await expect(page.getByTestId("search-results-table")).toBeVisible();
        await expect(page.getByTestId("search-results-summary")).toContainText(
            "100 of 100 loaded",
        );

        // remaining = 20100 - 100 = 20000: 5000 and 10000 both qualify
        // (< 20000, and > the plain button's 1000-result step), 50000 does
        // not, so the two offered are exactly those.
        const toolbar = page.getByTestId("results-toolbar");
        await toolbar.getByTestId("results-load-more-options").click();
        const menu = page.getByRole("menu");
        await expect(menu).toBeVisible();
        for (const amount of [5000, 10000]) {
            await expect(
                page.getByTestId(`results-load-amount-${amount}`),
            ).toHaveText(`Load ${amount} more`);
        }
        await expect(page.getByTestId("results-load-amount-50000")).toHaveCount(
            0,
        );

        const requestPromise = page.waitForRequest(
            (req) =>
                req.url().includes("/internalapi/search") &&
                (req.postDataJSON() as Record<string, unknown>).limit === 5000,
        );
        await page.getByTestId("results-load-amount-5000").click();
        const continuationRequest = await requestPromise;
        expect(continuationRequest.postDataJSON()).toMatchObject({
            limit: 5000,
            loadAll: false,
        });

        // The indexer only returned 300 of the requested 5000, so the
        // shortfall toast is the deterministic signal (rendering 5000 fresh
        // rows to count them is not).
        await expect(
            page.getByText("Loaded 300 of 5000 requested results."),
        ).toBeVisible();
        await expect(page.getByTestId("search-results-summary")).toContainText(
            "400 of 400 loaded",
        );
        expect(requests[1]).toMatchObject({
            offset: 100,
            limit: 5000,
            loadAll: false,
        });

        // Same split control, now in the phone footer, its menu opening
        // upwards -- and the page still fits without horizontal scroll.
        // remaining is now 20100 - 400 = 19700, so 5000 and 10000 still
        // qualify.
        await page.setViewportSize({width: 390, height: 844});
        const footer = page.getByTestId("results-paging-footer");
        await footer.scrollIntoViewIfNeeded();
        await expect(footer.getByTestId("results-load-more")).toBeVisible();
        await footer.getByTestId("results-load-more-options").click();
        const mobileMenu = page.getByRole("menu");
        await expect(mobileMenu).toBeVisible();
        await expect(
            page.getByTestId("results-load-amount-5000"),
        ).toBeVisible();
        expect(
            await page
                .locator("html")
                .evaluate(
                    (element) => element.scrollWidth <= element.clientWidth,
                ),
        ).toBe(true);
        await page.keyboard.press("Escape");
    });

    test("should provide deterministic React results visual evidence across desktop and mobile", async ({
        page,
    }) => {
        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "Visual Evidence Example Show S01E01",
                            indexer: "Alpha",
                            category: "TV",
                            size: 4 * 1024 * 1024,
                            seeders: 12,
                            epoch: now - 86_400,
                            age: "1 day",
                            hash: 1,
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "two",
                            title: "Visual Evidence Example Show S01E01",
                            indexer: "Beta",
                            category: "TV",
                            size: 3 * 1024 * 1024,
                            seeders: 8,
                            epoch: now - 2 * 86_400,
                            age: "2 days",
                            hash: 1,
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "three",
                            title: "Visual Evidence Another Release",
                            indexer: "Gamma",
                            category: "Movies",
                            size: 6 * 1024 * 1024,
                            seeders: 5,
                            epoch: now - 3 * 86_400,
                            age: "3 days",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "Alpha", wasSuccessful: true},
                        {indexerName: "Beta", wasSuccessful: true},
                        {indexerName: "Gamma", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 3,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        for (const [viewport, minimumWidth] of Object.entries({
            desktop: 600,
            mobile: 300,
        }) as Array<[keyof typeof visualViewports, number]>) {
            await prepareVisualEvidence(page, viewport, async () => {
                await page.goto("/");
                await page
                    .getByTestId("search-query")
                    .fill("visual evidence results");
                await page.getByTestId("search-submit").click();
                await expect(
                    page.getByTestId("search-status-modal"),
                ).toBeHidden();
                await expect(
                    page.getByTestId("search-results-table"),
                ).toBeVisible();
            });

            const toolbar = page.getByTestId("results-toolbar");
            const resultsTable = page.getByTestId("search-results-table");
            await expectVisualGeometry(page, {
                region: `results-toolbar-${viewport}`,
                locator: toolbar,
                minimumWidth,
            });
            await expectVisualGeometry(page, {
                region: `search-results-table-${viewport}`,
                locator: resultsTable,
                minimumWidth,
            });

            const [toolbarBox, tableBox] = await Promise.all([
                toolbar.boundingBox(),
                resultsTable.boundingBox(),
            ]);
            expect(toolbarBox).not.toBeNull();
            expect(tableBox).not.toBeNull();
            if (!toolbarBox || !tableBox) {
                throw new Error(
                    "Toolbar and table require deterministic geometry",
                );
            }
            expect(toolbarBox.y + toolbarBox.height).toBeLessThanOrEqual(
                tableBox.y + 1,
            );

            const directDownload = page
                .getByTestId("search-result-row")
                .first()
                .getByTestId("download-nzb");
            await expect(directDownload).toBeVisible();

            if (viewport === "desktop") {
                const titleCell = page
                    .getByTestId("sort-title")
                    .locator("xpath=ancestor::*[self::th or self::td][1]");
                const indexerCell = page
                    .getByTestId("sort-indexer")
                    .locator("xpath=ancestor::*[self::th or self::td][1]");
                const [titleCellBox, indexerCellBox] = await Promise.all([
                    titleCell.boundingBox(),
                    indexerCell.boundingBox(),
                ]);
                expect(titleCellBox).not.toBeNull();
                expect(indexerCellBox).not.toBeNull();
                if (!titleCellBox || !indexerCellBox) {
                    throw new Error(
                        "Header cells require deterministic geometry",
                    );
                }
                expect(titleCellBox.width).toBeGreaterThan(
                    indexerCellBox.width * 2,
                );

                const sizeHeaderCell = page
                    .getByTestId("sort-size")
                    .locator("xpath=ancestor::*[self::th or self::td][1]");
                const sizeHeaderAlign = await sizeHeaderCell.evaluate(
                    (element) => getComputedStyle(element).textAlign,
                );
                expect(sizeHeaderAlign).toBe("right");

                for (const column of [
                    "title",
                    "indexer",
                    "category",
                    "size",
                    "grabs",
                    "epoch",
                ]) {
                    const noHeaderOverflow = await page
                        .getByTestId(`sort-${column}`)
                        .evaluate(
                            (element) =>
                                element.scrollWidth <= element.clientWidth + 1,
                        );
                    expect(noHeaderOverflow).toBe(true);
                }

                // FM-160: the direct-download anchor carries `target="_blank"`
                // (legacy parity), so the click opens a popup tab rather than
                // transferring in this page. Unlike `downloads.spec.ts`
                // (real backend content, observed via
                // `page.context().waitForEvent("download")`), this test's
                // search results are route-mocked with fake IDs
                // (`searchResultId: "one"`/`"two"`/`"three"`) that the backend
                // doesn't recognise, so `getnzb/user/<id>` answers a real 500
                // error page here, not file content -- exactly the "errors
                // open in a disposable tab instead of downloading" case the
                // packet restores, so no `"download"` event ever fires. Wait
                // for the popup instead and close it, the same disposal a real
                // error tab gets; the downloaded checkmark below is driven by the
                // anchor's own `onClick`, independent of what the popup loads.
                const [popup] = await Promise.all([
                    page.waitForEvent("popup"),
                    directDownload.click(),
                ]);
                await popup.close();
                // The mark is a checkmark glyph now (owner request
                // 2026-11-07), not a labelled chip, so there is no text left
                // that could be clipped -- being shown is the whole check.
                const downloadedMark = page
                    .getByTestId("search-result-row")
                    .first()
                    .getByRole("img", {name: "Downloaded"});
                await expect(downloadedMark).toBeVisible();
            } else {
                const cellDisplay = await directDownload
                    .locator("xpath=ancestor::td[1]")
                    .evaluate((element) => getComputedStyle(element).display);
                expect(cellDisplay).toBe("flex");
            }
        }

        await page.setViewportSize(visualViewports.desktop);
        const rows = page.getByTestId("search-result-row");
        await expect(rows).toHaveCount(2);
        // FM-176: the duplicate control is opt-in ("Show duplicate expand
        // controls", off by default), so it has to be enabled before a
        // duplicate group can be expanded at all.
        await toggleDisplayOption(page, "Show duplicate expand controls");
        await page.getByRole("button", {name: "Expand duplicates"}).click();
        await expect(rows).toHaveCount(3);

        const [parentPaddingLeft, childPaddingLeft] = await Promise.all([
            rows
                .nth(0)
                .getByTestId("search-result-title")
                .evaluate((element) =>
                    parseFloat(getComputedStyle(element).paddingLeft),
                ),
            rows
                .nth(1)
                .getByTestId("search-result-title")
                .evaluate((element) =>
                    parseFloat(getComputedStyle(element).paddingLeft),
                ),
        ]);
        // FM-175: the title cell's expand controls are the same 16px glyph in
        // a 24px button as the Actions cell's icons, so a group's chevron no
        // longer sets the row's height on its own. Measured on the parent's
        // control and on the spacer the collapsed sibling reserves, which has
        // to keep the identical box for titles to share a start x.
        expect(
            await rows
                .nth(0)
                .getByTestId("search-result-title")
                .evaluate((cell) =>
                    [...cell.querySelectorAll(".MuiIconButton-root")].map(
                        (button) => [
                            Math.round(button.getBoundingClientRect().width),
                            Math.round(
                                button
                                    .querySelector("svg")
                                    ?.getBoundingClientRect().width ?? 0,
                            ),
                        ],
                    ),
                ),
        ).toEqual([[24, 16]]);

        // FM-175 re-based both numbers: a nesting-0 title cell now starts at
        // the 8px every body cell got, not MUI's 16px, so its first child
        // lines up with the "TITLE" header label above it. One nesting level
        // is still 16px, which is the property this pin was written for and
        // the one a `toBeGreaterThan` alone would have let drift to 1px.
        expect(parentPaddingLeft).toBe(8);
        expect(childPaddingLeft - parentPaddingLeft).toBe(16);

        const [parentBackground, childBackground] = await Promise.all([
            rows
                .nth(0)
                .evaluate(
                    (element) => getComputedStyle(element).backgroundColor,
                ),
            rows
                .nth(1)
                .evaluate(
                    (element) => getComputedStyle(element).backgroundColor,
                ),
        ]);
        expect(childBackground).not.toBe(parentBackground);

        // The refine-sidebar is the only filter surface since FM-045, and it
        // is reachable at this desktop viewport, which is what resolves this
        // test's pre-existing `freetext-filter-title` visibility failure.
        await openRefineSidebar(page);
        await page.getByTestId("refine-filter-title").fill("Another");
        await expect(page.getByTestId("search-result-row")).toHaveCount(1);
        await expect(page.getByTestId("search-results-summary")).toContainText(
            "2 filtered",
        );
    });

    test("should provide deterministic refine-sidebar visual evidence across desktop and mobile", async ({
        page,
    }) => {
        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "Refine Sidebar Evidence Alpha",
                            indexer: "Alpha",
                            category: "TV",
                            size: 4 * 1024 * 1024,
                            seeders: 12,
                            epoch: now - 86_400,
                            age: "1 day",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "two",
                            title: "Refine Sidebar Evidence Bravo",
                            indexer: "Beta",
                            category: "Movies",
                            size: 6 * 1024 * 1024,
                            seeders: 5,
                            epoch: now - 2 * 86_400,
                            age: "2 days",
                            downloadType: "TORBOX",
                        },
                        {
                            // No downloadType: must never be silently
                            // discarded by the Type filter's default
                            // selection.
                            searchResultId: "three",
                            title: "Refine Sidebar Evidence Charlie",
                            indexer: "Gamma",
                            category: "Movies",
                            size: 3 * 1024 * 1024,
                            seeders: 9,
                            epoch: now - 3 * 86_400,
                            age: "3 days",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "Alpha", wasSuccessful: true},
                        {indexerName: "Beta", wasSuccessful: true},
                        {indexerName: "Gamma", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 3,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        // Desktop: expanded by default ("persistent left column ... at sm
        // and up").
        await prepareVisualEvidence(page, "desktop", async () => {
            await page.goto("/");
            await page
                .getByTestId("search-query")
                .fill("refine sidebar evidence");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        const sidebar = page.getByTestId("refine-sidebar");
        const table = page.getByTestId("search-results-table");
        const toggle = page.getByTestId("refine-sidebar-toggle");
        await expect(toggle).toHaveAttribute("aria-expanded", "true");

        await expectVisualGeometry(page, {
            region: "refine-sidebar-expanded-desktop",
            locator: sidebar,
            minimumWidth: 200,
        });
        await expectVisualGeometry(page, {
            region: "search-results-table-refine-expanded-desktop",
            locator: table,
        });

        const [sidebarBoxExpanded, tableBoxExpanded] = await Promise.all([
            sidebar.boundingBox(),
            table.boundingBox(),
        ]);
        expect(sidebarBoxExpanded).not.toBeNull();
        expect(tableBoxExpanded).not.toBeNull();
        if (!sidebarBoxExpanded || !tableBoxExpanded) {
            throw new Error("Sidebar and table require deterministic geometry");
        }
        // The sidebar's right edge sits at or left of the table's left edge.
        expect(
            sidebarBoxExpanded.x + sidebarBoxExpanded.width,
        ).toBeLessThanOrEqual(tableBoxExpanded.x + 1);

        const titleHeaderCell = page
            .getByTestId("sort-title")
            .locator("xpath=ancestor::*[self::th or self::td][1]");
        const indexerHeaderCell = page
            .getByTestId("sort-indexer")
            .locator("xpath=ancestor::*[self::th or self::td][1]");
        const [titleHeaderBox, indexerHeaderBox] = await Promise.all([
            titleHeaderCell.boundingBox(),
            indexerHeaderCell.boundingBox(),
        ]);
        expect(titleHeaderBox).not.toBeNull();
        expect(indexerHeaderBox).not.toBeNull();
        if (!titleHeaderBox || !indexerHeaderBox) {
            throw new Error("Header cells require deterministic geometry");
        }
        expect(titleHeaderBox.width).toBeGreaterThan(
            indexerHeaderBox.width * 2,
        );

        // FM-045 state `refine-sidebar-only-surface`: no inline filter
        // control renders in the table header, and the simplified header row
        // is measurably shorter than it was before this task at the same
        // viewport.
        await expectNoInlineFilterControls(page);
        const desktopHeaderHeight = await headerRowHeight(page);
        expect(desktopHeaderHeight).toBeLessThan(
            BASELINE_HEADER_ROW_HEIGHT_DESKTOP,
        );
        expect(desktopHeaderHeight).toBeLessThanOrEqual(52);

        // FM-045 state `refine-toggle-row-category-indexer`: every Category
        // and Indexer entry is one clickable non-checkbox row carrying its
        // own label, loaded-result count, and pressed state, with no
        // scrollWidth overflow of the row.
        for (const [listTestId, optionTestId] of [
            ["refine-category-list", "refine-category-option"],
            ["refine-indexer-list", "refine-indexer-option"],
        ]) {
            const list = page.getByTestId(listTestId);
            await expect(list).toBeVisible();
            expect(await list.locator('input[type="checkbox"]').count()).toBe(
                0,
            );
            const rows = list.getByTestId(optionTestId);
            const rowCount = await rows.count();
            expect(rowCount).toBeGreaterThan(0);
            for (let index = 0; index < rowCount; index++) {
                const row = rows.nth(index);
                await expect(row).toHaveText(/\S/);
                await expect(row).toHaveAttribute("aria-pressed", "true");
                const rowShape = await row.evaluate((element) => ({
                    noOverflow: element.scrollWidth <= element.clientWidth + 1,
                    tagName: element.tagName,
                }));
                expect(rowShape).toEqual({noOverflow: true, tagName: "BUTTON"});
            }
        }

        // A selected row's computed background differs measurably from an
        // unselected one's.
        const betaRow = refineOption(page, "refine-indexer-option", "Beta");
        const selectedBackground = await betaRow.evaluate(
            (element) => getComputedStyle(element).backgroundColor,
        );
        await betaRow.click();
        await expect(betaRow).toHaveAttribute("aria-pressed", "false");
        const unselectedBackground = await betaRow.evaluate(
            (element) => getComputedStyle(element).backgroundColor,
        );
        expect(unselectedBackground).not.toBe(selectedBackground);
        await expect(page.getByTestId("search-result-row")).toHaveCount(2);
        await betaRow.click();
        await expect(betaRow).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByTestId("search-result-row")).toHaveCount(3);

        await captureVisualRegion(
            sidebar,
            "F-SEARCH-SORT-FILTER",
            "toggle-row-sidebar-desktop",
        );

        // FM-188: both sections carry the Invert / All / None row above their
        // first entry, and the three buttons sit on one line inside the 216px
        // inner width of the docked column -- the measurement that decides
        // whether this row is usable at all here.
        for (const prefix of ["refine-category", "refine-indexer"]) {
            const list = page.getByTestId(`${prefix}-list`);
            const actionBoxes = [];
            for (const action of ["invert", "all", "none"]) {
                const button = page.getByTestId(`${prefix}-${action}`);
                await expect(button).toBeVisible();
                const box = await button.boundingBox();
                expect(box).not.toBeNull();
                if (!box) {
                    throw new Error(
                        `${prefix}-${action} requires deterministic geometry`,
                    );
                }
                actionBoxes.push(box);
            }
            for (const box of actionBoxes) {
                expect(box.y).toBe(actionBoxes[0].y);
            }
            const listBox = await list.boundingBox();
            expect(listBox).not.toBeNull();
            if (!listBox) {
                throw new Error(
                    `${prefix}-list requires deterministic geometry`,
                );
            }
            const last = actionBoxes[actionBoxes.length - 1];
            expect(last.x + last.width).toBeLessThanOrEqual(
                listBox.x + listBox.width + 1,
            );
            // The row sits above the first entry row, not beside the caption.
            const firstOption = page.getByTestId(`${prefix}-option`).first();
            const firstOptionBox = await firstOption.boundingBox();
            expect(firstOptionBox).not.toBeNull();
            if (!firstOptionBox) {
                throw new Error(
                    `${prefix}-option requires deterministic geometry`,
                );
            }
            expect(actionBoxes[0].y).toBeLessThan(firstOptionBox.y);
        }
        await captureVisualRegion(
            sidebar,
            "F-SEARCH-SORT-FILTER",
            "refine-selection-actions-desktop",
        );

        // Type is a chip group derived from the loaded results' actual
        // downloadType values (never a hardcoded NZB/Torrent pair), and the
        // result with no downloadType is never silently discarded.
        const typeChips = page.getByTestId("refine-type-chips");
        await expect(
            typeChips.getByRole("button", {name: "NZB"}),
        ).toBeVisible();
        await expect(
            typeChips.getByRole("button", {name: "TORBOX"}),
        ).toBeVisible();
        await expect(
            typeChips.getByRole("button", {name: "TORRENT"}),
        ).toHaveCount(0);
        await expect(page.getByTestId("search-result-row")).toHaveCount(3);

        // Collapsing the sidebar increases the table's bounding-box width,
        // leaves no residual gap, and is reflected by the toggle's
        // aria-expanded.
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expectVisualGeometry(page, {
            region: "refine-sidebar-collapsed-desktop",
            locator: sidebar,
        });
        const [sidebarBoxCollapsed, tableBoxCollapsed] = await Promise.all([
            sidebar.boundingBox(),
            table.boundingBox(),
        ]);
        expect(sidebarBoxCollapsed).not.toBeNull();
        expect(tableBoxCollapsed).not.toBeNull();
        if (!sidebarBoxCollapsed || !tableBoxCollapsed) {
            throw new Error("Sidebar and table require deterministic geometry");
        }
        expect(tableBoxCollapsed.width).toBeGreaterThan(tableBoxExpanded.width);
        expect(
            tableBoxCollapsed.x -
                (sidebarBoxCollapsed.x + sidebarBoxCollapsed.width),
        ).toBeLessThanOrEqual(17);
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");

        // A fresh mobile load starts with no stored preference.
        await clearUserPreferences(page);

        await prepareVisualEvidence(page, "mobile", async () => {
            await page.goto("/");
            await page
                .getByTestId("search-query")
                .fill("refine sidebar evidence");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        // FM-045 state `refine-sidebar-mobile-drawer`: below `sm` no docked
        // column competes with the table for width -- the sidebar only
        // exists while its drawer is open -- and the retired mobile
        // `results-filters` / `results-quick-filters` rows are gone.
        const mobileToggle = page.getByTestId("refine-sidebar-toggle");
        await expect(mobileToggle).toBeVisible();
        await expect(mobileToggle).toHaveAttribute("aria-expanded", "false");
        await expect(sidebar).toHaveCount(0);
        await expect(page.getByTestId("results-filters")).toHaveCount(0);
        await expect(page.getByTestId("results-quick-filters")).toHaveCount(0);
        await expectNoInlineFilterControls(page);
        const closedTableBox = await table.boundingBox();
        expect(closedTableBox).not.toBeNull();
        if (!closedTableBox) {
            throw new Error("Table requires deterministic geometry");
        }

        await mobileToggle.click();
        await expect(mobileToggle).toHaveAttribute("aria-expanded", "true");
        await expect(sidebar).toBeVisible();
        for (const testId of [
            "refine-clear-all",
            "refine-filter-title",
            "refine-category-list",
            "refine-indexer-list",
            "filter-toggle-refine-size",
            "filter-toggle-refine-age",
            "filter-toggle-refine-grabs",
            "refine-type-chips",
        ]) {
            await expect(sidebar.getByTestId(testId)).toBeVisible();
        }
        await expectVisualGeometry(page, {
            region: "refine-sidebar-mobile-drawer",
            locator: sidebar,
        });
        await captureVisualRegion(
            sidebar,
            "F-SEARCH-SORT-FILTER",
            "refine-sidebar-mobile-drawer",
        );

        // FM-188: the same row is reachable in the bottom sheet, and its
        // actions drive the shared filter state from here too.
        for (const prefix of ["refine-category", "refine-indexer"]) {
            for (const action of ["invert", "all", "none"]) {
                await expect(
                    sidebar.getByTestId(`${prefix}-${action}`),
                ).toBeVisible();
            }
        }
        await captureVisualRegion(
            sidebar,
            "F-SEARCH-SORT-FILTER",
            "refine-selection-actions-mobile",
        );
        await sidebar.getByTestId("refine-indexer-none").click();
        await expect(page.getByTestId("search-result-row")).toHaveCount(0);
        await sidebar.getByTestId("refine-indexer-all").click();
        await expect(page.getByTestId("search-result-row")).toHaveCount(3);

        // The title filter and one list filter drive the same shared
        // ResultFilters state from the mobile-opened sidebar, so no
        // filtering capability became unreachable at this viewport.
        const mobileTitleFilter = sidebar.getByTestId("refine-filter-title");
        await mobileTitleFilter.fill("Bravo");
        await expect(page.getByTestId("search-result-row")).toHaveCount(1);
        await mobileTitleFilter.fill("");
        await expect(page.getByTestId("search-result-row")).toHaveCount(3);
        const gammaRow = refineOption(page, "refine-indexer-option", "Gamma");
        await gammaRow.click();
        await expect(gammaRow).toHaveAttribute("aria-pressed", "false");
        await expect(page.getByTestId("search-result-row")).toHaveCount(2);
        await gammaRow.click();
        await expect(page.getByTestId("search-result-row")).toHaveCount(3);

        // Closing restores the table to its full mobile width with no
        // residual gap and no page horizontal overflow.
        await page.getByTestId("refine-sidebar-close").click();
        await expect(sidebar).toHaveCount(0);
        await expect(mobileToggle).toHaveAttribute("aria-expanded", "false");
        const reopenedTableBox = await table.boundingBox();
        expect(reopenedTableBox).not.toBeNull();
        if (!reopenedTableBox) {
            throw new Error("Table requires deterministic geometry");
        }
        expect(reopenedTableBox.width).toBe(closedTableBox.width);
        expect(reopenedTableBox.x).toBe(closedTableBox.x);
        expect(
            await page
                .locator("html")
                .evaluate(
                    (element) => element.scrollWidth <= element.clientWidth,
                ),
        ).toBe(true);
    });

    // FM-089: the refine sidebar's Category and Indexer sections persist
    // their own expand/collapse state through the same `searchResults`
    // preferences (ADR-0057) the docked-column preference already uses,
    // independently of one another. Re-runs the search after
    // `page.reload()` (the sidebar only renders with results present)
    // instead of trusting a reload alone.
    test("should persist the refine sidebar's Category/Indexer collapse state across a reload", async ({
        page,
    }) => {
        // The `beforeEach` already selected the React shell (FM-094); this
        // navigation is kept because the test needs a freshly loaded page
        // whose persisted sidebar state comes from this test's own reload
        // cycle below.
        await page.goto("/");
        await searchForUiTestResults(page);

        const categoryToggle = page.getByTestId("refine-category-toggle");
        const indexerToggle = page.getByTestId("refine-indexer-toggle");
        await expect(categoryToggle).toHaveAttribute("aria-expanded", "true");
        await expect(indexerToggle).toHaveAttribute("aria-expanded", "true");

        await categoryToggle.click();
        await expect(categoryToggle).toHaveAttribute("aria-expanded", "false");
        await expect(indexerToggle).toHaveAttribute("aria-expanded", "true");

        await expectStoredUserPreferences(page, "searchResults", {
            refineCategoryOpen: false,
            refineIndexerOpen: true,
        });

        await page.reload();
        await searchForUiTestResults(page);

        await expect(categoryToggle).toHaveAttribute("aria-expanded", "false");
        await expect(indexerToggle).toHaveAttribute("aria-expanded", "true");
    });

    // ADR-0057: the display options are stored per user on the server, so a
    // second browser -- another machine, or the same one after its storage was
    // cleared -- renders the results with the options chosen in the first.
    test("should apply display options chosen in one browser in another", async ({
        page,
        browser,
    }) => {
        await page.goto("/");
        await searchForUiTestResults(page);
        await toggleDisplayOption(page, "Compact rows");
        await expect(page.getByTestId("search-results-table")).toHaveAttribute(
            "data-compact-rows",
            "true",
        );
        await expectStoredUserPreferences(page, "searchResults", {
            compactRows: true,
        });

        const context = await browser.newContext({
            baseURL: testEnvironment.playwrightBaseUrl,
        });
        try {
            const other = await context.newPage();
            await other.goto("/");
            await dismissWelcomeDialog(other);
            await searchForUiTestResults(other);
            await expect(
                other.getByTestId("search-results-table"),
            ).toHaveAttribute("data-compact-rows", "true");
            expect(await displayOptionChecked(other, "Compact rows")).toBe(
                true,
            );
        } finally {
            await context.close();
        }
    });

    // FM-189: the owner reported "Group TV episodes" coming back checked
    // after every new search -- `SearchPage` drops `state.data` on submit and
    // remounts `SearchResults`, which used to fall back to bare `useState`
    // defaults. Both grouping options now ride the same `searchResults`
    // preferences as the other display options, so a second search (the
    // defect's own path, no reload involved) keeps them.
    test("should keep both grouping options across a new search and across a reload", async ({
        page,
    }) => {
        // As in the FM-089 case above: a freshly loaded page, so the payload
        // asserted below is written by this test alone.
        await page.goto("/");
        await searchForUiTestResults(page);

        expect(await displayOptionChecked(page, "Group TV episodes")).toBe(
            true,
        );
        expect(
            await displayOptionChecked(
                page,
                "Group torrent and Usenet results",
            ),
        ).toBe(false);

        await toggleDisplayOption(page, "Group TV episodes");
        await toggleDisplayOption(page, "Group torrent and Usenet results");

        await expectStoredUserPreferences(page, "searchResults", {
            groupEpisodes: false,
            groupTorrentAndUsenet: true,
        });

        // The owner's exact path: a second search in the same document.
        await searchForUiTestResults(page);
        expect(await displayOptionChecked(page, "Group TV episodes")).toBe(
            false,
        );
        expect(
            await displayOptionChecked(
                page,
                "Group torrent and Usenet results",
            ),
        ).toBe(true);

        // And across a reload.
        await page.reload();
        await searchForUiTestResults(page);
        expect(await displayOptionChecked(page, "Group TV episodes")).toBe(
            false,
        );
        expect(
            await displayOptionChecked(
                page,
                "Group torrent and Usenet results",
            ),
        ).toBe(true);
    });

    test("should provide deterministic bulk-actions-bar visual evidence across desktop and mobile", async ({
        hydra,
        page,
    }) => {
        await hydra.configureSabnzbdMock();
        // FM-197: `configureSabnzbdMock()` sets `downloading.nzbAccessType`
        // to `"PROXY"`, which `SafeDownloadingConfig.java` derives into
        // `fileDownloadAccessType`, so `downloadSettings().zip`
        // (core/ui-react/src/domain/downloads/actions.ts) is true against
        // this real backend and the ZIP action's disabled-until-selected
        // gate is exercised end-to-end below, alongside "Send to
        // downloader".
        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "Bulk Actions Evidence Alpha",
                            indexer: "Alpha",
                            category: "TV",
                            size: 4 * 1024 * 1024,
                            seeders: 12,
                            epoch: now - 86_400,
                            age: "1 day",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "two",
                            title: "Bulk Actions Evidence Bravo",
                            indexer: "Beta",
                            category: "Movies",
                            size: 6 * 1024 * 1024,
                            seeders: 5,
                            epoch: now - 2 * 86_400,
                            age: "2 days",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "Alpha", wasSuccessful: true},
                        {indexerName: "Beta", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 2,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        // Desktop, no selection: both primary actions render disabled
        // (native semantics, not merely a toast or opacity), the header
        // tri-state checkbox is unchecked and not indeterminate, and the
        // bar has no horizontal overflow.
        await prepareVisualEvidence(page, "desktop", async () => {
            await page.goto("/");
            await page
                .getByTestId("search-query")
                .fill("bulk actions evidence");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        const bar = page.getByTestId("results-bulk-actions");
        const send = page.getByTestId("send-to-downloader");
        // FM-197: joins `send` as a second primary action this real,
        // PROXY-configured backend renders (see the note above `configure
        // SabnzbdMock()`).
        const zip = bar.getByRole("button", {
            name: "Download selected NZBs as ZIP",
        });
        const headerMenu = page.getByTestId("header-selection-menu");
        const headerCheckbox = headerMenu.getByRole("checkbox", {
            name: "Select all visible results",
        });

        await expect(send).toBeDisabled();
        await expect(zip).toBeDisabled();
        await expect(headerCheckbox).not.toBeChecked();
        await expect(headerCheckbox).toHaveAttribute(
            "data-indeterminate",
            "false",
        );
        await expectVisualGeometry(page, {
            region: "bulk-actions-no-selection-desktop",
            locator: bar,
        });
        await captureVisualRegion(
            bar,
            "F-SEARCH-GROUP-SELECTION",
            "bulk-actions-desktop",
        );

        // The bar's bottom edge stays at or above the results table's top
        // edge (preserving F-SEARCH-RESULTS's existing toolbar-above-table
        // check), and it does not overlap the refine-sidebar at desktop.
        const table = page.getByTestId("search-results-table");
        const sidebar = page.getByTestId("refine-sidebar");
        const [barBox, tableBox, sidebarBox] = await Promise.all([
            bar.boundingBox(),
            table.boundingBox(),
            sidebar.boundingBox(),
        ]);
        expect(barBox).not.toBeNull();
        expect(tableBox).not.toBeNull();
        expect(sidebarBox).not.toBeNull();
        if (!barBox || !tableBox || !sidebarBox) {
            throw new Error("Bar/table/sidebar require deterministic geometry");
        }
        expect(barBox.y + barBox.height).toBeLessThanOrEqual(tableBox.y + 1);
        const overlapsSidebar =
            barBox.x < sidebarBox.x + sidebarBox.width &&
            barBox.x + barBox.width > sidebarBox.x &&
            barBox.y < sidebarBox.y + sidebarBox.height &&
            barBox.y + barBox.height > sidebarBox.y;
        expect(overlapsSidebar).toBe(false);

        // Selecting one row of several: header checkbox indeterminate, the
        // reachable primary action enabled, selected count shown with no
        // scrollWidth overflow of its own box.
        const rows = page.getByTestId("search-result-row");
        await expect(rows).toHaveCount(2);
        await rows.nth(0).getByRole("checkbox").check();
        await expect(headerCheckbox).not.toBeChecked();
        await expect(headerCheckbox).toHaveAttribute(
            "data-indeterminate",
            "true",
        );
        await expect(send).toBeEnabled();
        await expect(zip).toBeEnabled();
        // FM-055: the selected count is rendered once, inside
        // `search-results-summary` (the former `results-selected-count`
        // duplicate in this row is gone).
        const summary = page.getByTestId("search-results-summary");
        await expect(summary).toContainText("· 1 selected");
        expect(
            await summary.evaluate(
                (element) => element.scrollWidth <= element.clientWidth,
            ),
        ).toBe(true);
        await expectVisualGeometry(page, {
            region: "bulk-actions-partial-selection-desktop",
            locator: bar,
        });

        // The open selection menu (opened via the header's caret) renders
        // fully within the viewport with no page horizontal overflow.
        const caret = headerMenu.getByRole("button", {
            name: "Selection options",
        });
        await caret.click();
        const menu = page.getByRole("menu");
        await expect(menu).toBeVisible();
        const menuBox = await menu.boundingBox();
        const desktopViewport = page.viewportSize();
        expect(menuBox).not.toBeNull();
        expect(desktopViewport).not.toBeNull();
        if (!menuBox || !desktopViewport) {
            throw new Error("Menu requires deterministic geometry");
        }
        expect(menuBox.x).toBeGreaterThanOrEqual(0);
        expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(
            desktopViewport.width,
        );
        expect(menuBox.y).toBeGreaterThanOrEqual(0);
        expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(
            desktopViewport.height,
        );
        expect(
            await page
                .locator("html")
                .evaluate(
                    (element) => element.scrollWidth <= element.clientWidth,
                ),
        ).toBe(true);

        // "Select all" produces exactly selectVisibleResults's "all"
        // outcome, asserted by the resulting selection state.
        await page
            .getByRole("menuitem", {name: "Select all", exact: true})
            .click();
        await expect(headerCheckbox).toBeChecked();
        await expect(headerCheckbox).toHaveAttribute(
            "data-indeterminate",
            "false",
        );
        await expect(summary).toContainText("· 2 selected");
        await expectVisualGeometry(page, {
            region: "bulk-actions-all-selected-desktop",
            locator: bar,
        });

        // Mobile: a fresh load starts with no stored preference.
        await clearUserPreferences(page);
        await prepareVisualEvidence(page, "mobile", async () => {
            await page.goto("/");
            await page
                .getByTestId("search-query")
                .fill("bulk actions evidence");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        // FM-181: below 768px `results-bulk-actions` is a *selection* row --
        // with nothing selected it does not exist at all, so neither does the
        // send button whose disabled state the desktop half above asserts.
        // The idle sticky bar is row 1 alone.
        const mobileToolbar = page.getByTestId("results-toolbar");
        await expect(page.getByTestId("results-bulk-actions")).toHaveCount(0);
        await expect(page.getByTestId("send-to-downloader")).toHaveCount(0);
        await expectVisualGeometry(page, {
            region: "bulk-actions-no-selection-mobile",
            locator: mobileToolbar,
        });

        // Below 768px the responsive card layout hides `thead` entirely, so
        // the header's selection menu is unreachable there; row 1 carries a
        // second, functionally-identical copy -- reachable *before* anything
        // is selected, which row 2 could not have been.
        await expect(
            page.getByTestId("header-selection-menu"),
        ).not.toBeVisible();
        const toolbarMenu = page.getByTestId("toolbar-selection-menu");
        await expect(toolbarMenu).toBeVisible();
        await toolbarMenu
            .getByRole("button", {name: "Selection options (mobile)"})
            .click();
        const mobileMenu = page.getByRole("menu");
        await expect(mobileMenu).toBeVisible();
        const mobileMenuBox = await mobileMenu.boundingBox();
        const mobileViewport = page.viewportSize();
        expect(mobileMenuBox).not.toBeNull();
        expect(mobileViewport).not.toBeNull();
        if (!mobileMenuBox || !mobileViewport) {
            throw new Error("Menu requires deterministic geometry");
        }
        expect(mobileMenuBox.x).toBeGreaterThanOrEqual(0);
        expect(mobileMenuBox.x + mobileMenuBox.width).toBeLessThanOrEqual(
            mobileViewport.width,
        );
        expect(
            await page
                .locator("html")
                .evaluate(
                    (element) => element.scrollWidth <= element.clientWidth,
                ),
        ).toBe(true);
        await page
            .getByRole("menuitem", {name: "Select all", exact: true})
            .click();
        // Selecting brings row 2 with it, carrying the count and the primary
        // action -- enabled, because something is selected.
        const mobileBar = page.getByTestId("results-bulk-actions");
        await expect(mobileBar).toBeVisible();
        await expect(
            mobileBar.getByTestId("results-selection-count"),
        ).toHaveText("2 selected");
        await expect(mobileBar.getByTestId("send-to-downloader")).toBeEnabled();
        await expect(mobileBar.getByTestId("send-to-downloader")).toHaveText(
            "Send to downloader",
        );
        await expectVisualGeometry(page, {
            region: "bulk-actions-all-selected-mobile",
            locator: mobileBar,
        });
        await captureVisualRegion(
            mobileToolbar,
            "F-SEARCH-GROUP-SELECTION",
            "bulk-actions-mobile",
        );
        // FM-197: the compact overflow menu's ZIP entry, first above "Send
        // selected to black hole".
        await mobileBar.getByTestId("results-more-actions").click();
        const mobileMoreMenu = page.getByTestId("results-more-actions-menu");
        await expect(
            mobileMoreMenu.getByRole("menuitem", {
                name: "Download selected NZBs as ZIP",
            }),
        ).toBeVisible();
        await captureVisualRegion(
            mobileMoreMenu,
            "F-SEARCH-DOWNLOADS",
            "results-more-actions-menu-zip-entry",
        );
        await page.keyboard.press("Escape");
        await expect(
            toolbarMenu.getByRole("checkbox", {
                name: "Select all visible results (mobile)",
            }),
        ).toBeChecked();
    });

    // FM-046: remediates FM-040's structure (reused unchanged, per this
    // task's own boundary rationale) to the mock's palette and density.
    // States: `toolbar-mock-density` (a flat, borderless results-toolbar at
    // the mock's own 16px 0 14px padding), `tri-state-checkbox-mock-square`
    // (the select-all checkbox's 17x17px, 5px-radius control at both its
    // unchecked and checked states), and `bulk-actions-mock-buttons` (the
    // primary/secondary bulk-action buttons' enabled-vs-disabled color
    // contrast and the caret menu's mock popover surface).
    test("should render the results toolbar and bulk-actions bar at the mock's density with a square tri-state checkbox and styled buttons", async ({
        hydra,
        page,
    }) => {
        await hydra.configureSabnzbdMock();
        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "Toolbar Mock Density Alpha",
                            indexer: "Alpha",
                            category: "TV",
                            size: 4 * 1024 * 1024,
                            seeders: 12,
                            epoch: now - 86_400,
                            age: "1 day",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "two",
                            title: "Toolbar Mock Density Bravo",
                            indexer: "Beta",
                            category: "Movies",
                            size: 6 * 1024 * 1024,
                            seeders: 5,
                            epoch: now - 2 * 86_400,
                            age: "2 days",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "Alpha", wasSuccessful: true},
                        {indexerName: "Beta", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 2,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        await prepareVisualEvidence(page, "desktop", async () => {
            await page.goto("/");
            await page.getByTestId("search-query").fill("toolbar mock density");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        // `toolbar-mock-density`: no elevated Paper surface/border/shadow,
        // the mock's own 16px 0 14px padding, no horizontal overflow.
        const toolbar = page.getByTestId("results-toolbar");
        await expectVisualGeometry(page, {
            region: "toolbar-mock-density-desktop",
            locator: toolbar,
        });
        const toolbarStyle = await toolbar.evaluate((element) => {
            const style = getComputedStyle(element);
            return {
                borderWidth: style.borderTopWidth,
                boxShadow: style.boxShadow,
                paddingBottom: style.paddingBottom,
                paddingTop: style.paddingTop,
            };
        });
        expect(toolbarStyle.boxShadow).toBe("none");
        expect(toolbarStyle.borderWidth).toBe("0px");
        expect(toolbarStyle.paddingTop).toBe("16px");
        expect(toolbarStyle.paddingBottom).toBe("14px");
        await captureVisualRegion(
            toolbar,
            "F-SEARCH-GROUP-SELECTION",
            "toolbar-mock-density-desktop",
        );

        // `tri-state-checkbox-mock-square`: the header's select-all checkbox
        // renders within a few pixels of the mock's 17x17px target, unchecked
        // and checked, with no scrollWidth overflow of its own box.
        const headerMenu = page.getByTestId("header-selection-menu");
        const headerCheckbox = headerMenu.getByRole("checkbox", {
            name: "Select all visible results",
        });
        const expectSquareCheckboxGeometry = async () => {
            const box = await headerCheckbox.boundingBox();
            expect(box).not.toBeNull();
            if (!box) {
                throw new Error("Checkbox requires deterministic geometry");
            }
            expect(box.width).toBeGreaterThanOrEqual(14);
            expect(box.width).toBeLessThanOrEqual(20);
            expect(box.height).toBeGreaterThanOrEqual(14);
            expect(box.height).toBeLessThanOrEqual(20);
            expect(
                await headerCheckbox.evaluate(
                    (element) => element.scrollWidth <= element.clientWidth + 1,
                ),
            ).toBe(true);
        };
        await expectSquareCheckboxGeometry();
        await headerCheckbox.check();
        await expectSquareCheckboxGeometry();

        // The `search-results-summary`'s `· N selected` fragment renders
        // once something is selected.
        await expect(page.getByTestId("search-results-summary")).toContainText(
            "2 selected",
        );

        // `bulk-actions-mock-buttons`: the enabled "Send to downloader"
        // button's computed background differs measurably from both its own
        // disabled-state background and the page background.
        const send = page.getByTestId("send-to-downloader");
        await expect(send).toBeEnabled();
        const enabledBackground = await send.evaluate(
            (element) => getComputedStyle(element).backgroundColor,
        );
        const pageBackground = await page
            .locator("body")
            .evaluate((element) => getComputedStyle(element).backgroundColor);
        await headerCheckbox.uncheck();
        await expect(send).toBeDisabled();
        const disabledBackground = await send.evaluate(
            (element) => getComputedStyle(element).backgroundColor,
        );
        expect(enabledBackground).not.toBe(disabledBackground);
        expect(enabledBackground).not.toBe(pageBackground);
        expect(disabledBackground).not.toBe(pageBackground);
        await captureVisualRegion(
            page.getByTestId("results-bulk-actions"),
            "F-SEARCH-GROUP-SELECTION",
            "toolbar-mock-density-desktop-bulk-actions",
        );

        // The caret menu renders on the mock's popover surface, fully within
        // the viewport with no page horizontal overflow.
        const caret = headerMenu.getByRole("button", {
            name: "Selection options",
        });
        await caret.click();
        const menu = page.getByRole("menu");
        await expect(menu).toBeVisible();
        const menuSurface = await menu.evaluate((element) => {
            const paper = element.closest(".MuiPaper-root");
            return paper ? getComputedStyle(paper).backgroundColor : null;
        });
        expect(menuSurface).toBe("rgb(42, 49, 51)");
        const menuBox = await menu.boundingBox();
        const desktopViewport = page.viewportSize();
        expect(menuBox).not.toBeNull();
        expect(desktopViewport).not.toBeNull();
        if (!menuBox || !desktopViewport) {
            throw new Error("Menu requires deterministic geometry");
        }
        expect(menuBox.x).toBeGreaterThanOrEqual(0);
        expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(
            desktopViewport.width,
        );
        expect(menuBox.y).toBeGreaterThanOrEqual(0);
        expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(
            desktopViewport.height,
        );
        expect(
            await page
                .locator("html")
                .evaluate(
                    (element) => element.scrollWidth <= element.clientWidth,
                ),
        ).toBe(true);
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();

        // Mobile: the same toolbar renders overflow-free at the mock's
        // density, the toolbar's mobile-reachable checkbox copy renders at
        // the same square target, and its caret menu stays fully within the
        // narrower viewport.
        await clearUserPreferences(page);
        await prepareVisualEvidence(page, "mobile", async () => {
            await page.goto("/");
            await page.getByTestId("search-query").fill("toolbar mock density");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        const mobileToolbar = page.getByTestId("results-toolbar");
        await expectVisualGeometry(page, {
            region: "toolbar-mock-density-mobile",
            locator: mobileToolbar,
        });
        // FM-181: the phone's own box -- 8px above and below, against the
        // desktop 16/14 asserted at the top of this test. A sticky region is
        // paid for in rows of results it covers.
        const mobileToolbarStyle = await mobileToolbar.evaluate((element) => {
            const style = getComputedStyle(element);
            return {
                paddingBottom: style.paddingBottom,
                paddingTop: style.paddingTop,
            };
        });
        expect(mobileToolbarStyle.paddingTop).toBe("8px");
        expect(mobileToolbarStyle.paddingBottom).toBe("8px");
        await captureVisualRegion(
            mobileToolbar,
            "F-SEARCH-GROUP-SELECTION",
            "toolbar-mock-density-mobile",
        );

        const toolbarMenu = page.getByTestId("toolbar-selection-menu");
        const toolbarCheckbox = toolbarMenu.getByRole("checkbox", {
            name: "Select all visible results (mobile)",
        });
        const mobileBox = await toolbarCheckbox.boundingBox();
        expect(mobileBox).not.toBeNull();
        if (!mobileBox) {
            throw new Error("Checkbox requires deterministic geometry");
        }
        expect(mobileBox.width).toBeGreaterThanOrEqual(14);
        expect(mobileBox.width).toBeLessThanOrEqual(20);
        expect(mobileBox.height).toBeGreaterThanOrEqual(14);
        expect(mobileBox.height).toBeLessThanOrEqual(20);

        await toolbarMenu
            .getByRole("button", {name: "Selection options (mobile)"})
            .click();
        const mobileMenu = page.getByRole("menu");
        await expect(mobileMenu).toBeVisible();
        const mobileMenuBox = await mobileMenu.boundingBox();
        const mobileViewport = page.viewportSize();
        expect(mobileMenuBox).not.toBeNull();
        expect(mobileViewport).not.toBeNull();
        if (!mobileMenuBox || !mobileViewport) {
            throw new Error("Menu requires deterministic geometry");
        }
        expect(mobileMenuBox.x).toBeGreaterThanOrEqual(0);
        expect(mobileMenuBox.x + mobileMenuBox.width).toBeLessThanOrEqual(
            mobileViewport.width,
        );
        expect(
            await page
                .locator("html")
                .evaluate(
                    (element) => element.scrollWidth <= element.clientWidth,
                ),
        ).toBe(true);
    });

    // FM-041: the display-options popover and the two opt-in row treatments it
    // turns on. States: `display-menu-open`, `compact-rows-enabled`,
    // `recent-highlight-enabled`, and `sidebar-shortcut-toggled` (the popover's
    // "Show refine sidebar" entry as a second entry point to whichever
    // per-viewport refine-surface mechanism is live).
    test("should provide deterministic display-options, compact-row, recency, and sidebar-shortcut visual evidence across desktop and mobile", async ({
        page,
    }) => {
        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "Display Options Recent One",
                            indexer: "Alpha",
                            category: "Movies",
                            size: 4 * 1024 * 1024,
                            seeders: 12,
                            epoch: now - 86_400,
                            age: "1 day",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "two",
                            title: "Display Options Recent Two",
                            indexer: "Beta",
                            category: "Movies",
                            size: 6 * 1024 * 1024,
                            seeders: 5,
                            epoch: now - 2 * 86_400,
                            age: "2 days",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "three",
                            title: "Display Options Recent Three",
                            indexer: "Gamma",
                            category: "Movies",
                            size: 3 * 1024 * 1024,
                            seeders: 9,
                            // Deliberately just inside the three-day window
                            // rather than exactly on it: `ageInDays` reads
                            // `Date.now()` at sub-second precision, so an
                            // epoch exactly three days old lands a fraction of
                            // a day past the `<= 3` threshold.
                            epoch: now - 3 * 86_400 + 3_600,
                            age: "3 days",
                            downloadType: "NZB",
                        },
                        {
                            // This block's deliberately older result, so the
                            // recency distinction is assertable at all.
                            searchResultId: "four",
                            title: "Display Options Older Release",
                            indexer: "Alpha",
                            category: "Movies",
                            size: 5 * 1024 * 1024,
                            seeders: 2,
                            epoch: now - 40 * 86_400,
                            age: "40 days",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "Alpha", wasSuccessful: true},
                        {indexerName: "Beta", wasSuccessful: true},
                        {indexerName: "Gamma", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 4,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        await prepareVisualEvidence(page, "desktop", async () => {
            await page.goto("/");
            await page.getByTestId("search-query").fill("display options");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        const table = page.getByTestId("search-results-table");
        const sidebar = page.getByTestId("refine-sidebar");
        const sidebarToggle = page.getByTestId("refine-sidebar-toggle");
        const menuToggle = page.getByTestId("display-options-toggle");
        const rows = page.getByTestId("search-result-row");
        await expect(rows).toHaveCount(4);

        // `display-menu-open`: the toggle advertises its popover, and the open
        // popover renders on the mock's `#2a3133`/220px surface at the
        // theme's own raised-paper radius, fully inside the viewport with no
        // page horizontal overflow.
        await expect(menuToggle).toHaveAttribute("aria-haspopup", "true");
        await expect(menuToggle).toHaveAttribute("aria-expanded", "false");
        await expect(page.getByTestId("display-options")).toHaveCount(0);
        await openDisplayOptions(page);
        await expectDisplayMenuSurface(page);
        await captureVisualRegion(
            displayOptionsPaper(page),
            "F-SEARCH-RESULTS",
            "display-options-desktop",
        );

        // Every entry exposes an accessible name and a checked state, and both
        // new preferences default off, so the default rendering is unchanged.
        for (const [name, checked] of [
            ["Group TV episodes", true],
            ["Group same titles", true],
            ["Group torrent and Usenet results", false],
            ["Expand groups by default", false],
            ["Compact rows", false],
            ["Highlight recent", false],
            ["Show duplicate expand controls", false],
            ["Show languages", false],
            // FM-197: this instance's baseline config
            // (`tests/system/data/nzbhydra.yml:320`) sets
            // `nzbAccessType: "PROXY"`, so the capability holds and the
            // entry renders, checked by its own default.
            ["Show button to download results as ZIP", true],
            // FM-199: shown by default (owner, 2026-09-26).
            ["Show indexer summary", true],
            // FM-200: the "Columns" subsection, both shown by default.
            ["Category", true],
            ["Details", true],
            ["Show refine sidebar", true],
        ] as Array<[string, boolean]>) {
            const entry = page.getByRole("checkbox", {name, exact: true});
            await expect(entry).toBeVisible();
            if (checked) {
                await expect(entry).toBeChecked();
            } else {
                await expect(entry).not.toBeChecked();
            }
        }

        // `sidebar-shortcut-toggled` at desktop: the entry's checked state
        // matches the live `refine-sidebar-toggle`'s `aria-expanded`, and
        // toggling it from the menu produces the same rendered outcome the live
        // toggle produces.
        await expect(sidebarToggle).toHaveAttribute("aria-expanded", "true");
        await closeDisplayOptions(page);
        const expandedMetrics = await refineSurfaceMetrics(page);

        await toggleRefineSurfaceFromMenu(page);
        await expect(sidebarToggle).toHaveAttribute("aria-expanded", "false");
        expect(await displayOptionChecked(page, "Show refine sidebar")).toBe(
            false,
        );
        const menuCollapsedMetrics = await refineSurfaceMetrics(page);
        expect(menuCollapsedMetrics.sidebarWidth).toBeLessThan(
            expandedMetrics.sidebarWidth,
        );
        // The table takes back exactly the width the sidebar gave up, with no
        // residual gap between the two.
        expect(
            menuCollapsedMetrics.tableWidth - expandedMetrics.tableWidth,
        ).toBeCloseTo(
            expandedMetrics.sidebarWidth - menuCollapsedMetrics.sidebarWidth,
            0,
        );
        expect(menuCollapsedMetrics.gap).toBeLessThanOrEqual(17);

        // Back through the menu, then the same round trip through the live
        // toggle: both produce the identical rendered geometry.
        await toggleRefineSurfaceFromMenu(page);
        await expect(sidebarToggle).toHaveAttribute("aria-expanded", "true");
        expect(await refineSurfaceMetrics(page)).toEqual(expandedMetrics);
        await sidebarToggle.click();
        await expect(sidebarToggle).toHaveAttribute("aria-expanded", "false");
        expect(await refineSurfaceMetrics(page)).toEqual(menuCollapsedMetrics);
        expect(await displayOptionChecked(page, "Show refine sidebar")).toBe(
            false,
        );
        await sidebarToggle.click();
        await expect(sidebarToggle).toHaveAttribute("aria-expanded", "true");
        expect(await displayOptionChecked(page, "Show refine sidebar")).toBe(
            true,
        );

        // `compact-rows-enabled`: with both preferences off the body cells
        // carry exactly the 6px vertical padding FM-045 established before this
        // task, so the default row density is unchanged; enabling Compact rows
        // moves it to 4px and measurably shortens the table for the same
        // visible row count, and switching it back restores the original
        // height exactly.
        await expect(table).toHaveAttribute("data-compact-rows", "false");
        expect(await bodyCellPaddingY(page)).toEqual({
            paddingBottom: "6px",
            paddingTop: "6px",
        });
        const defaultTableHeight = await tableHeight(page);
        await expectNoTitleCellOverflow(page);

        // FM-175's row density, measured here because every one of its
        // numbers is a rendered geometry a jsdom test cannot resolve: the
        // `<colgroup>` tracks, the 8px body padding, and the two x
        // alignments between the header row and the rows beneath it. This is
        // the 1280x800 docked-sidebar basis the tracks were sized against.
        const density = await rowDensityGeometry(page);
        // The Title column's usable width is the whole point of the pass, and
        // 340px is the floor it was given; the exact value depends on the
        // sidebar's own width, so it is a floor here rather than an equality.
        expect(density.titleContentWidth).toBeGreaterThanOrEqual(340);
        expect({...density, titleContentWidth: undefined}).toEqual({
            actionIconBox: 24,
            actionIconGlyph: 16,
            // Both alignments the owner asked for, as offsets from the header
            // element each row element has to line up with.
            checkboxOffset: 0,
            titleContentWidth: undefined,
            titleStartOffset: 0,
        });

        await toggleDisplayOption(page, "Compact rows");
        await expect(table).toHaveAttribute("data-compact-rows", "true");
        expect(await bodyCellPaddingY(page)).toEqual({
            paddingBottom: "4px",
            paddingTop: "4px",
        });
        const compactTableHeight = await tableHeight(page);
        expect(compactTableHeight).toBeLessThan(defaultTableHeight);
        await expect(rows).toHaveCount(4);
        await expectNoTitleCellOverflow(page);
        await expectVisualGeometry(page, {
            region: "compact-rows-desktop",
            locator: table,
        });
        await captureCompactRows(page);

        await toggleDisplayOption(page, "Compact rows");
        await expect(table).toHaveAttribute("data-compact-rows", "false");
        expect(await tableHeight(page)).toBe(defaultTableHeight);

        // `recent-highlight-enabled`: a result at most three days old differs
        // from the older one in two properties, not by hue alone -- an
        // accent-teal age-column text color and a left-edge accent stripe the
        // older row does not draw -- and adds no overflow to the row.
        const recent = resultRow(page, "Display Options Recent One");
        const older = resultRow(page, "Display Options Older Release");
        expect(await recencyTreatment(recent)).toEqual(
            await recencyTreatment(older),
        );

        await toggleDisplayOption(page, "Highlight recent");
        const recentTreatment = await recencyTreatment(recent);
        const olderTreatment = await recencyTreatment(older);
        expect(recentTreatment.ageColor).not.toBe(olderTreatment.ageColor);
        expect(recentTreatment.stripe).toContain("inset");
        expect(olderTreatment.stripe).not.toContain("inset");
        expect(recentTreatment.noRowOverflow).toBe(true);
        for (const title of [
            "Display Options Recent Two",
            "Display Options Recent Three",
        ]) {
            expect(
                (await recencyTreatment(resultRow(page, title))).stripe,
            ).toContain("inset");
        }
        await expectVisualGeometry(page, {
            region: "recent-highlight-desktop",
            locator: table,
        });

        // Mobile: a deliberately stored *expanded* docked preference must not
        // pop the drawer open over the results, because the below-`sm` surface
        // is a transient overlay rather than that persisted preference.
        await seedUserPreferences(page, "searchResults", {
            sidebarCollapsed: false,
        });
        await prepareVisualEvidence(page, "mobile", async () => {
            await page.goto("/");
            await page.getByTestId("search-query").fill("display options");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        const drawerTrigger = page.getByTestId("refine-sidebar-toggle");
        await expect(drawerTrigger).toHaveAttribute("aria-expanded", "false");
        await expect(sidebar).toHaveCount(0);
        await expect(page.getByTestId("refine-sidebar-drawer")).toHaveCount(0);

        await openDisplayOptions(page);
        await expectDisplayMenuSurface(page);
        await expect(
            page.getByRole("checkbox", {
                name: "Show refine sidebar",
                exact: true,
            }),
        ).not.toBeChecked();
        await closeDisplayOptions(page);
        const closedTableBox = await table.boundingBox();
        expect(closedTableBox).not.toBeNull();
        if (!closedTableBox) {
            throw new Error("Table requires deterministic geometry");
        }

        // The menu entry opens the same drawer FM-045's trigger opens, and the
        // closed table's box returns to exactly its previous value after each
        // of the four open/close operations a real user can reach here, with no
        // page horizontal overflow after any of them.
        //
        // Only four, and only in this pairing: below `sm` the refine surface is
        // a modal `Drawer`, so while it is open its backdrop legitimately
        // intercepts pointer events for everything beneath it -- including both
        // the display-options toggle and FM-045's own `refine-sidebar-toggle`.
        // The reachable operations are therefore {menu entry, trigger} to open
        // and `refine-sidebar-close` to close. The entry's *closing* direction
        // is exercised at desktop above (no modal there) and, at this viewport,
        // by `SearchResults.test.tsx`, which drives the same state without a
        // real pointer.
        await toggleRefineSurfaceFromMenu(page);
        await expect(drawerTrigger).toHaveAttribute("aria-expanded", "true");
        await expect(page.getByTestId("refine-sidebar-drawer")).toBeVisible();
        await expect(sidebar).toBeVisible();
        await expectNoPageOverflow(page);

        await page.getByTestId("refine-sidebar-close").click();
        await expect(drawerTrigger).toHaveAttribute("aria-expanded", "false");
        await expect(sidebar).toHaveCount(0);
        await expectSameClosedTableBox(page, closedTableBox);
        // The entry's checked state still answers "is the refine surface shown"
        // after the round trip, matching the live trigger's own aria-expanded.
        expect(await displayOptionChecked(page, "Show refine sidebar")).toBe(
            false,
        );

        await drawerTrigger.click();
        await expect(drawerTrigger).toHaveAttribute("aria-expanded", "true");
        await expect(sidebar).toBeVisible();
        await expectNoPageOverflow(page);
        await page.getByTestId("refine-sidebar-close").click();
        await expect(drawerTrigger).toHaveAttribute("aria-expanded", "false");
        await expect(sidebar).toHaveCount(0);
        await expectSameClosedTableBox(page, closedTableBox);
        expect(await displayOptionChecked(page, "Show refine sidebar")).toBe(
            false,
        );

        // Both row treatments stay overflow-free at the narrow viewport too.
        await toggleDisplayOption(page, "Compact rows");
        await toggleDisplayOption(page, "Highlight recent");
        await expect(table).toHaveAttribute("data-compact-rows", "true");
        await expectNoTitleCellOverflow(page);
        expect(
            (
                await recencyTreatment(
                    resultRow(page, "Display Options Recent One"),
                )
            ).stripe,
        ).toContain("inset");
        await expectNoPageOverflow(page);
        await expectVisualGeometry(page, {
            region: "compact-rows-mobile",
            locator: table,
        });
    });

    // FM-042: the results toolbar and table header stay pinned while the
    // document scrolls, matching the mock's own `position:sticky;top:0`
    // toolbar and `position:sticky;top:51px` header row directly beneath
    // it. `results-toolbar` (since FM-055 the whole consolidated region:
    // the summary/paging/display row and the merged results-bulk-actions
    // row) is the sticky
    // element, not its individual children -- a real browser scroll (not a
    // jsdom component test) is what caught that a per-child sticky design
    // detaches early, because each child's containing block would then be
    // `results-toolbar`'s own short box rather than the outer Stack that
    // also contains the table. States: `scrolled-sticky-toolbar-and-header`,
    // `scrolled-popover-above-sticky`.
    test("should keep the toolbar and header pinned while scrolled without overlap, with a derived offset and reachable popovers", async ({
        hydra,
        page,
    }) => {
        await hydra.configureSabnzbdMock();
        const now = Math.floor(Date.now() / 1_000);
        // FM-175 raised this fixture from 24 results to 40. Nothing about
        // what the test asserts changed; what changed is the row height it
        // buys its scrollable content with. FM-175's density took ~22px off
        // every row (the checkbox and the action icons stopped being the
        // tallest things in it), which took this fixture's desktop page from
        // 1945px to 1421px against an 800px viewport -- so the 40% scroll
        // below landed at 91% of the available scroll, where the docked
        // sidebar has legitimately reached the bottom of its own sticky
        // container and is no longer pinned to the toolbar. 40 results
        // restore the headroom the "scroll proportionally" note below
        // assumes, and denser rows can only make more of them necessary, not
        // fewer.
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: Array.from({length: 40}, (_, index) => ({
                        searchResultId: `sticky-${index}`,
                        title: `Sticky Evidence Result ${String(
                            index + 1,
                        ).padStart(2, "0")}`,
                        indexer: index % 2 === 0 ? "Alpha" : "Beta",
                        category: index % 3 === 0 ? "TV" : "Movies",
                        size: (index + 1) * 1024 * 1024,
                        seeders: index + 1,
                        epoch: now - index * 86_400,
                        age: `${index} days`,
                        downloadType: "NZB",
                    })),
                    indexerSearchMetaDatas: [
                        {indexerName: "Alpha", wasSuccessful: true},
                        {indexerName: "Beta", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 40,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        // FM-042 (ADR-0011 `Human Decision` item 3): `desktop-wide`
        // (1900x1000) evidences `scrolled-sticky-toolbar-and-header` and
        // `scrolled-popover-above-sticky` in addition to the retained
        // `desktop` (1280x800), which stays the width under the most
        // pressure and so keeps every other geometry assertion below.
        for (const viewport of ["desktop", "desktop-wide", "mobile"] as const) {
            await prepareVisualEvidence(page, viewport, async () => {
                await page.goto("/");
                await page.getByTestId("search-query").fill("sticky evidence");
                await page.getByTestId("search-submit").click();
                await expect(
                    page.getByTestId("search-status-modal"),
                ).toBeHidden();
                await expect(
                    page.getByTestId("search-results-table"),
                ).toBeVisible();
            });
            // FM-162: the table body is window-virtualized, so how many rows
            // are *mounted* is a function of the viewport, not of the result
            // set. The assertion's meaning here -- this fixture's 40 results
            // all reached the table -- is read off the table's own
            // `data-row-count`, with rows confirmed to be rendered below it.
            await expect(
                page.getByTestId("search-results-table"),
            ).toHaveAttribute("data-row-count", "40");
            await expect(
                page.getByTestId("search-result-row").first(),
            ).toBeVisible();

            const toolbar = page.getByTestId("results-toolbar");

            // Unscrolled, the toolbar renders at its normal in-flow height
            // -- this is the "toolbar's actual rendered height" the header
            // offset must be derived from, measured fresh against this
            // fixture (a configured downloader plus 24 rows) rather than
            // assumed as a constant.
            const toolbarBox0 = await toolbar.boundingBox();
            expect(toolbarBox0).not.toBeNull();
            if (!toolbarBox0) {
                throw new Error("Toolbar requires deterministic geometry");
            }
            const expectedHeaderTop = toolbarBox0.height;

            // Scroll proportionally to the page's own content height rather
            // than a fixed pixel amount, so this holds regardless of exact
            // row/toolbar heights: far enough that several rows pass
            // beneath the sticky regions, with rows still visible below.
            const scrollHeight = await page.evaluate(
                () => document.body.scrollHeight,
            );
            await page.evaluate(
                (y) => window.scrollTo(0, y),
                Math.floor(scrollHeight * 0.4),
            );

            const toolbarBox = await toolbar.boundingBox();
            expect(toolbarBox).not.toBeNull();
            if (!toolbarBox) {
                throw new Error("Toolbar requires deterministic geometry");
            }
            // The toolbar pins at the viewport's top edge, matching the
            // mock's own `position:sticky;top:0`, and its rendered height is
            // unchanged by scrolling.
            expect(toolbarBox.y).toBeCloseTo(0, 0);
            expect(toolbarBox.height).toBeCloseTo(toolbarBox0.height, 0);
            const stickyRegionBottom = toolbarBox.y + toolbarBox.height;

            // Every region inside the pinned toolbar renders within the
            // pinned box, not scrolled away underneath it. Since FM-055 that
            // is exactly the two rows: the summary (with its paging and
            // display controls) and the merged action row. FM-181: below
            // 768px the paging controls are in a footer under the last card
            // instead (asserted in that branch below), and the action row
            // does not exist while nothing is selected, so only the summary
            // is pinned there.
            for (const testId of viewport === "mobile"
                ? ["search-results-summary"]
                : [
                      "search-results-summary",
                      "results-bulk-actions",
                      "results-load-more",
                      "results-load-all",
                  ]) {
                const box = await page.getByTestId(testId).boundingBox();
                expect(box).not.toBeNull();
                if (box) {
                    expect(box.y).toBeGreaterThanOrEqual(-1);
                    expect(box.y + box.height).toBeLessThanOrEqual(
                        stickyRegionBottom + 1,
                    );
                }
            }

            if (viewport !== "mobile") {
                // `desktop` and `desktop-wide` are both above the stacking
                // breakpoint, so both render a docked sidebar and a pinned
                // column header; the same assertions apply to each.
                // The header row's top sits at or below the toolbar's
                // bottom edge, and its computed `top` offset equals the
                // toolbar's own measured height -- derived, not a
                // hardcoded constant (a different fixture/viewport would
                // measure a different value here).
                const headerCell = page
                    .getByTestId("sort-title")
                    .locator("xpath=ancestor::*[self::th][1]");
                const headerBox = await headerCell.boundingBox();
                expect(headerBox).not.toBeNull();
                if (!headerBox) {
                    throw new Error(
                        "Header cell requires deterministic geometry",
                    );
                }
                expect(headerBox.y).toBeGreaterThanOrEqual(
                    stickyRegionBottom - 1,
                );
                expect(headerBox.y).toBeCloseTo(expectedHeaderTop, 0);
                const headerTopStyle = await headerCell.evaluate((element) =>
                    parseFloat(getComputedStyle(element).top),
                );
                expect(headerTopStyle).toBeCloseTo(expectedHeaderTop, 0);

                // No data row's top edge sits above the header row's bottom
                // edge while scrolled, and several rows have scrolled out
                // from under the sticky regions with visible rows remaining
                // beneath the header. A row's own DOM position does not
                // move -- it is the sticky regions that paint over it -- so
                // continuous scrolling can freeze mid-transition on a row
                // whose box straddles the header's bottom edge (bottom > 0
                // but top still less than it): such a row is entirely
                // hidden behind the opaque sticky regions, not "visible" in
                // the sense this check means. Filtering directly on "top at
                // or past the header's bottom edge" (rather than filtering
                // on generic viewport visibility and then asserting the
                // same relationship as a separate step) folds the
                // no-row-above-the-header invariant into the definition of
                // "visible below the header", so a straddling row is
                // correctly excluded instead of failing the assertion.
                const rowRects = await visibleRowRects(page);
                const stickyRegionBottomDesktop =
                    headerBox.y + headerBox.height;
                const scrolledPastCount = rowRects.filter(
                    (rect) => rect.bottom <= stickyRegionBottomDesktop,
                ).length;
                expect(scrolledPastCount).toBeGreaterThanOrEqual(3);
                const visibleRows = rowRects.filter(
                    (rect) =>
                        rect.top >= stickyRegionBottomDesktop - 1 &&
                        rect.top < (page.viewportSize()?.height ?? 0),
                );
                expect(visibleRows.length).toBeGreaterThan(0);

                // The docked refine-sidebar is not overlapped by or hidden
                // behind the sticky regions. `results-toolbar` spans the
                // full page width, above *both* columns (it is a sibling
                // of, not scoped to, the sidebar+table row below it), so
                // its own `x` is not the relevant boundary here -- the
                // existing unscrolled-state contract's own phrasing
                // ("the sidebar's right edge sits at or left of the table's
                // left edge", `FEATURES.yaml:222`/`:269`) is: the sidebar
                // stays left of the table column, scrolled or not.
                //
                // FM-055: the sidebar is itself pinned now, directly beneath
                // the sticky toolbar and no longer scrolling away with the
                // rows. Asserted here rather than assumed: while scrolled it
                // sits at the toolbar's bottom edge, its box fits within the
                // remaining viewport height, and it is its own scroll
                // container (`overflow-y: auto`) rather than a scrolling
                // ancestor of the table.
                const sidebar = page.getByTestId("refine-sidebar");
                const sidebarBox = await sidebar.boundingBox();
                const tableBox = await page
                    .getByTestId("search-results-table")
                    .boundingBox();
                expect(sidebarBox).not.toBeNull();
                expect(tableBox).not.toBeNull();
                if (sidebarBox && tableBox) {
                    expect(sidebarBox.x + sidebarBox.width).toBeLessThanOrEqual(
                        tableBox.x + 1,
                    );
                    expect(sidebarBox.y).toBeCloseTo(stickyRegionBottom, 0);
                    expect(
                        sidebarBox.y + sidebarBox.height,
                    ).toBeLessThanOrEqual(
                        (page.viewportSize()?.height ?? 0) + 1,
                    );
                }
                const sidebarStyle = await sidebar.evaluate((element) => {
                    const style = getComputedStyle(element);
                    return {
                        overflowY: style.overflowY,
                        position: style.position,
                        top: style.top,
                    };
                });
                expect(sidebarStyle.position).toBe("sticky");
                expect(sidebarStyle.overflowY).toBe("auto");
                expect(parseFloat(sidebarStyle.top)).toBeCloseTo(
                    expectedHeaderTop,
                    0,
                );

                if (viewport === "desktop") {
                    // ADR-0011's `box-shadow`-on-`<th>` remedy for a sticky
                    // header's bottom edge under `border-collapse: collapse`
                    // (rather than switching to `separate`, which would
                    // disturb FM-041's inset recency stripe): verified here,
                    // while scrolled, against this Chromium build rather than
                    // assumed from folklore. The recency stripe itself is
                    // checked further below, after `Highlight recent` is
                    // switched on.
                    const shadowCheck = await page.evaluate(() => {
                        const table = document.querySelector(
                            '[data-testid="search-results-table"]',
                        );
                        const th = document
                            .querySelector('[data-testid="sort-title"]')
                            ?.closest("th");
                        if (!table || !th) {
                            return null;
                        }
                        return {
                            borderCollapse:
                                getComputedStyle(table).borderCollapse,
                            thBoxShadow: getComputedStyle(th).boxShadow,
                        };
                    });
                    expect(shadowCheck).not.toBeNull();
                    expect(shadowCheck?.borderCollapse).toBe("collapse");
                    expect(shadowCheck?.thBoxShadow).not.toBe("none");
                }

                // `scrolled-popover-above-sticky`: FM-046's header caret
                // selection menu, opened while scrolled, is fully clickable
                // (Playwright's real actionability checks fail if a
                // higher-stacked sticky region actually covered it) and
                // fully within the viewport.
                const headerMenu = page.getByTestId("header-selection-menu");
                await headerMenu
                    .getByRole("button", {name: "Selection options"})
                    .click();
                const menu = page.getByRole("menu");
                await expect(menu).toBeVisible();
                await expectMenuFullyInViewport(page, menu);
                await menu
                    .getByRole("menuitem", {name: "Select all", exact: true})
                    .click();
                await expect(headerMenu.getByRole("checkbox")).toBeChecked();

                // FM-041's display-options menu, opened while scrolled, is
                // likewise fully clickable and within the viewport.
                await openDisplayOptions(page);
                await expectMenuFullyInViewport(
                    page,
                    displayOptionsPaper(page),
                );
                await page
                    .getByRole("checkbox", {
                        name: "Compact rows",
                        exact: true,
                    })
                    .click();
                // FM-041's `Highlight recent` opt-in, toggled on here (its
                // own default-off state is unaffected -- this is a
                // scrolled-state-only check) so the box-shadow remedy above
                // can be confirmed against a real recency-flagged row's
                // inset stripe, not only against the header's own shadow.
                await page
                    .getByRole("checkbox", {
                        name: "Highlight recent",
                        exact: true,
                    })
                    .click();
                await closeDisplayOptions(page);
                await expect(
                    page.getByTestId("search-results-table"),
                ).toHaveAttribute("data-compact-rows", "true");

                if (viewport === "desktop") {
                    // `Sticky Evidence Result 01` (index 0, `epoch: now`) is
                    // within FM-041's three-day recency window. Its own
                    // visibility is irrelevant here (it has very likely
                    // scrolled out from under the sticky regions by now,
                    // same as any other early row) -- the stripe is a
                    // computed style on its first cell, checked directly
                    // rather than through a bounding box.
                    const stripeBoxShadow = await page.evaluate(() => {
                        const row = document.querySelector(
                            '[data-result-title="Sticky Evidence Result 01"]',
                        );
                        const firstCell = row?.querySelector("td");
                        return firstCell
                            ? getComputedStyle(firstCell).boxShadow
                            : null;
                    });
                    expect(stripeBoxShadow).not.toBeNull();
                    expect(stripeBoxShadow).not.toBe("none");
                }
            } else {
                // Below `sm` the responsive table styling hides `thead`
                // entirely, so only the toolbar sticks; the sticky region is
                // at most 40% of the 390x844 viewport with at least two rows
                // visible beneath it.
                expect(stickyRegionBottom).toBeLessThanOrEqual(
                    (page.viewportSize()?.height ?? 0) * 0.4,
                );
                // See the desktop branch's identical comment above: filter
                // directly on "top at or past the sticky region's bottom
                // edge" rather than on generic viewport visibility, so a row
                // whose box straddles that edge (hidden behind the opaque
                // sticky toolbar, not actually visible) is excluded rather
                // than failing a separate assertion.
                //
                // Polled rather than read once: FM-162's virtualizer seeds
                // every unmounted row with a 44px estimate and replaces it
                // with the measured height as the row mounts, and at 390px a
                // stacked card is nearer 250px. The document therefore grows
                // under the scroll offset that was computed from the
                // estimate, and the first reading after `scrollTo` can catch
                // the list mid-settle with a single row below the bar.
                await expect
                    .poll(
                        async () =>
                            (await visibleRowRects(page)).filter(
                                (rect) =>
                                    rect.top >= stickyRegionBottom - 1 &&
                                    rect.top <
                                        (page.viewportSize()?.height ?? 0),
                            ).length,
                    )
                    .toBeGreaterThanOrEqual(2);

                // FM-181: the paging controls are under the last card, not
                // in the sticky region -- so they scroll with the results
                // instead of costing a permanent line of a 390px viewport.
                const footer = page.getByTestId("results-paging-footer");
                await expect(footer).toHaveCount(1);
                expect(
                    await page.evaluate(() => {
                        const toolbar = document.querySelector(
                            "[data-testid='results-toolbar']",
                        );
                        const paging = document.querySelector(
                            "[data-testid='results-paging-footer']",
                        );
                        const table = document.querySelector(
                            "[data-testid='search-results-table']",
                        );
                        return {
                            insideToolbar:
                                toolbar && paging
                                    ? toolbar.contains(paging)
                                    : null,
                            afterTable:
                                table && paging
                                    ? Boolean(
                                          table.compareDocumentPosition(
                                              paging,
                                          ) & Node.DOCUMENT_POSITION_FOLLOWING,
                                      )
                                    : null,
                        };
                    }),
                ).toEqual({insideToolbar: false, afterTable: true});
                for (const testId of [
                    "results-load-more",
                    "results-load-all",
                ]) {
                    await expect(footer.getByTestId(testId)).toHaveCount(1);
                }

                // The display-options menu (reachable below 768px, since the
                // header and its caret menu are hidden entirely) stays
                // clickable and within the viewport while scrolled.
                await openDisplayOptions(page);
                await expectMenuFullyInViewport(
                    page,
                    displayOptionsPaper(page),
                );
                await closeDisplayOptions(page);
            }

            await expectNoPageOverflow(page);
            // A viewport-clipped page screenshot (not `captureVisualRegion`'s
            // element screenshot, which would scroll to capture the full
            // scrollable element rather than the current scrolled state):
            // this is deliberately evidence of what the scrolled viewport
            // itself renders -- the pinned toolbar/header plus the rows
            // visible beneath them.
            await page.screenshot({
                path: visualEvidencePath(
                    "F-SEARCH-RESULTS",
                    `sticky-header-${viewport}`,
                ),
            });
        }
    });

    // FM-042 (ADR-0011): the re-proportioned `<colgroup>` and the mock's
    // header-label typography are only "aligned work" if every labelled
    // header genuinely fits -- this is the check that makes that
    // measurable rather than aspirational, at both evidence viewports and
    // both sidebar states, plus the ancestor-overflow-chain check that
    // proves no scrolling ancestor exists between a sticky `<th>` and the
    // document (the mechanism the whole Option E scroll model rests on).
    // Realistic, not synthetic, indexer/category values -- longer than a
    // single short word -- since ADR-0011 flags a long metadata value's fit
    // as unmeasured.
    /**
     * #1088: Page Up and Page Down used to move by the browser's own page
     * distance, which counts the area the sticky toolbar and the pinned
     * column header cover -- so roughly three rows slid under that chrome and
     * were never read. `SearchResults` handles both keys itself and moves by
     * the part of the viewport where rows are actually visible.
     *
     * This has its own fixture rather than riding on the sticky-evidence test
     * above: that one's 40 results leave less scroll room than one page, so
     * the browser clamps the move and the assertion below cannot tell a
     * correct page from a broken one. 200 results give several full pages of
     * headroom at every evidence viewport.
     */
    test("should page the results by the viewport left below the sticky chrome, without skipping rows", async ({
        page,
    }) => {
        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: Array.from({length: 200}, (_, index) => ({
                        age: `${index} days`,
                        category: "Movies",
                        downloadType: "NZB",
                        epoch: now - index * 86_400,
                        indexer: "Alpha",
                        searchResultId: `paging-${index}`,
                        seeders: index + 1,
                        size: (index + 1) * 1024 * 1024,
                        title: `Paging Result ${String(index + 1).padStart(
                            3,
                            "0",
                        )}`,
                    })),
                    indexerLimitWarnings: [],
                    indexerSearchMetaDatas: [
                        {indexerName: "Alpha", wasSuccessful: true},
                    ],
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 200,
                    numberOfRejectedResults: 0,
                    rejectedReasonsMap: {},
                },
            }),
        );
        await page.goto("/");
        await dismissWelcomeDialog(page);
        await page.getByTestId("search-query").fill("paging");
        await page.getByTestId("search-submit").click();
        await expect(page.getByTestId("search-status-modal")).toBeHidden();
        await expect(page.getByTestId("search-results-table")).toBeVisible();

        const viewportHeight = page.viewportSize()?.height ?? 0;
        // The sticky region's bottom edge, read live from the pinned header
        // *cells*. `<thead>` itself is not sticky -- `ResultsTable` pins each
        // `<th>` -- so the row group's own box is the unstuck header row, far
        // above the viewport once scrolled. Measuring the wrong one is exactly
        // the defect this test exists for: it left the edge row inside the
        // viewport but underneath the header, where it reads as skipped, so
        // "visible" here has to mean "visible below the chrome".
        const stickyBottom = () =>
            page.evaluate(() => {
                const toolbar = document.querySelector(
                    '[data-testid="results-toolbar"]',
                );
                const table = document.querySelector<HTMLTableElement>(
                    '[data-testid="search-results-table"]',
                );
                return Math.max(
                    toolbar?.getBoundingClientRect().bottom ?? 0,
                    ...Array.from(
                        table?.tHead?.querySelectorAll("th") ?? [],
                    ).map((cell) => cell.getBoundingClientRect().bottom),
                    0,
                );
            });
        const visibleTitles = async () =>
            page.evaluate(
                ({sticky, viewportBottom}) =>
                    Array.from(
                        document.querySelectorAll<HTMLElement>(
                            '[data-testid="search-result-row"]',
                        ),
                    )
                        .filter((row) => {
                            const box = row.getBoundingClientRect();
                            return (
                                box.top >= sticky - 1 &&
                                box.bottom <= viewportBottom + 1
                            );
                        })
                        .map((row) => row.dataset.resultTitle),
                {sticky: await stickyBottom(), viewportBottom: viewportHeight},
            );
        const settle = () =>
            page.evaluate(
                () =>
                    new Promise<void>((resolve) =>
                        requestAnimationFrame(() =>
                            requestAnimationFrame(() => resolve()),
                        ),
                    ),
            );

        // Far enough in that the toolbar and header are pinned and a whole
        // page still fits below; a move the browser clamps at the end of the
        // document proves nothing.
        await page.evaluate(() => {
            const body = document.querySelector(
                '[data-testid="search-results-table"] tbody',
            );
            if (body) {
                window.scrollTo(
                    0,
                    body.getBoundingClientRect().top + window.scrollY + 400,
                );
            }
        });
        await settle();
        await page.getByTestId("display-options-toggle").focus();

        // The declaration itself: the scrollport's optimal viewing region
        // starts below the sticky chrome, which is what keeps every browser
        // scrolling operation -- paging, Space, Home/End, `scrollIntoView`,
        // in-page anchors -- out from under it. Asserted here rather than
        // before the scroll: unpinned, the header's distance from the
        // viewport top is wherever the page happens to sit, and only once
        // the chrome is actually stuck does it equal the declared padding.
        expect(
            await page.evaluate(
                () =>
                    getComputedStyle(document.documentElement).scrollPaddingTop,
            ),
        ).toBe(`${Math.round(await stickyBottom())}px`);

        // Every snapshot below is taken only once the scroll has come to
        // rest. A virtualized table mounts and measures its new rows over the
        // next frames, so the row set moves for a moment after the key is
        // pressed; sampling on "something changed" caught those intermediate
        // states and compared two different pages against each other.
        const settleScroll = async () => {
            let previous = Number.NaN;
            await expect
                .poll(
                    async () => {
                        const y = await page.evaluate(() => window.scrollY);
                        const stable = y === previous;
                        previous = y;
                        return stable;
                    },
                    {intervals: [100, 100, 100, 100, 100, 200, 200]},
                )
                .toBe(true);
        };
        const pageWith = async (key: string) => {
            const before = await page.evaluate(() => window.scrollY);
            await page.keyboard.press(key);
            await expect
                .poll(() => page.evaluate(() => window.scrollY))
                .not.toBe(before);
            await settleScroll();
            return visibleTitles();
        };

        const beforeDown = await visibleTitles();
        expect(beforeDown.length).toBeGreaterThan(3);
        const bottomEdgeRow = beforeDown.at(-1);

        const afterDown = await pageWith("PageDown");
        // Nothing between the two pages was passed over: the row that sat on
        // the previous bottom edge is still readable, below the chrome rather
        // than buried under it.
        //
        // *How much* overlap a page keeps is the engine's own policy and is
        // deliberately not asserted: Chromium advances by 87.5% of the padded
        // scrollport (so it re-shows ~3 rows at 1080p and ~5 at 2160p), while
        // Gecko keeps a small fixed overlap. Both are correct -- a repeated
        // row costs a glance, a skipped row costs a result. Pinning a bound
        // here would only pin one engine's constant.
        expect(afterDown).toContain(bottomEdgeRow);
        expect(afterDown.at(-1)).not.toBe(bottomEdgeRow);

        // The inverse invariant: the row that sat on the new page's top edge
        // is still readable after paging back up.
        const afterUp = await pageWith("PageUp");
        expect(afterUp).toContain(afterDown[0]);

        // Space and Shift+Space page as well -- they are the keys most people
        // reach for, and nothing here intercepts them, so they inherit the
        // same corrected distance. Space is also an activation key, so it
        // only pages with nothing focused; the focused-button case is
        // asserted after the round trip.
        await page.evaluate(() =>
            (document.activeElement as HTMLElement | null)?.blur(),
        );
        const beforeSpace = await visibleTitles();
        const afterSpace = await pageWith("Space");
        expect(afterSpace).toContain(beforeSpace.at(-1));
        expect(afterSpace.at(-1)).not.toBe(beforeSpace.at(-1));

        const afterShiftSpace = await pageWith("Shift+Space");
        expect(afterShiftSpace).toContain(afterSpace[0]);

        // ...and Space still belongs to a focused control rather than to the
        // page: it opens the display-options menu instead of scrolling. The
        // scroll offset is the probe rather than the visible row set, because
        // the menu that proves the point is an overlay -- it locks the body
        // and changes which rows are unobstructed, which says nothing about
        // whether the page moved.
        await page.getByTestId("display-options-toggle").focus();
        // Sampled after focusing, not before: moving focus is itself allowed
        // to scroll, and the claim under test is only about what the Space
        // keypress does.
        const scrollBeforeButtonSpace = await page.evaluate(
            () => window.scrollY,
        );
        await page.keyboard.press("Space");
        await expect(page.getByTestId("display-options")).toBeVisible();
        expect(await page.evaluate(() => window.scrollY)).toBe(
            scrollBeforeButtonSpace,
        );
    });

    test("should render every column header's full label without scrollWidth overflow, and no scrolling ancestor between a sticky header and the document, at both evidence viewports and sidebar states", async ({
        page,
    }) => {
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "fit-0",
                            title: "Fit.Check.Result.0.1080p.WEB-DL.x265-GROUP",
                            indexer: "DrunkenSlug",
                            category: "Movies/HD",
                            size: 10 * 1024 * 1024 * 1024,
                            seeders: 987,
                            epoch: Math.floor(Date.now() / 1_000) - 20 * 86_400,
                            age: "3 weeks",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "fit-1",
                            title: "Fit.Check.Result.1.1080p.WEB-DL.x265-GROUP",
                            indexer: "omgwtfnzbs",
                            category: "TV/x264/HD",
                            size: 700 * 1024 * 1024,
                            seeders: 12,
                            epoch: Math.floor(Date.now() / 1_000) - 86_400,
                            age: "1 day",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "DrunkenSlug", wasSuccessful: true},
                        {indexerName: "omgwtfnzbs", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 2,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        for (const viewport of ["desktop", "desktop-wide"] as const) {
            await prepareVisualEvidence(page, viewport, async () => {
                await page.goto("/");
                await page.getByTestId("search-query").fill("fit check");
                await page.getByTestId("search-submit").click();
                await expect(
                    page.getByTestId("search-status-modal"),
                ).toBeHidden();
                await expect(
                    page.getByTestId("search-results-table"),
                ).toBeVisible();
            });

            for (const sidebarCollapsed of [false, true]) {
                const toggle = page.getByTestId("refine-sidebar-toggle");
                const expanded =
                    (await toggle.getAttribute("aria-expanded")) === "true";
                if (expanded === sidebarCollapsed) {
                    await toggle.click();
                }
                await expect(toggle).toHaveAttribute(
                    "aria-expanded",
                    sidebarCollapsed ? "false" : "true",
                );

                const fit = await measureHeaderFit(page);
                for (const cell of fit.cells) {
                    expect(
                        cell.cellScrollWidth,
                        `${cell.label} cell at ${viewport}, sidebar ${
                            sidebarCollapsed ? "collapsed" : "expanded"
                        }`,
                    ).toBeLessThanOrEqual(cell.cellClientWidth);
                    expect(
                        cell.targetScrollWidth,
                        `${cell.label} target at ${viewport}, sidebar ${
                            sidebarCollapsed ? "collapsed" : "expanded"
                        }`,
                    ).toBeLessThanOrEqual(cell.targetClientWidth);
                    expect(cell.text?.startsWith(cell.expectedLabel)).toBe(
                        true,
                    );
                }
                expect(fit.tableScrollWidth).toBeLessThanOrEqual(
                    fit.tableClientWidth,
                );
                await expectNoPageOverflow(page);

                // No element between a sticky header `<th>` and
                // `documentElement` has a non-`visible` computed
                // `overflow-x`/`overflow-y` -- proof, not inference from
                // `AppShell.tsx`/`router.tsx`, that Option E's deleted
                // `overflowX: "auto"` wrapper left no scrolling ancestor.
                const ancestorOverflows = await page.evaluate(() => {
                    const th = document
                        .querySelector('[data-testid="sort-title"]')
                        ?.closest("th");
                    const overflows: Array<{
                        tag: string;
                        overflowX: string;
                        overflowY: string;
                    }> = [];
                    let node: Element | null = th?.parentElement ?? null;
                    while (node) {
                        const style = getComputedStyle(node);
                        overflows.push({
                            tag: node.tagName,
                            overflowX: style.overflowX,
                            overflowY: style.overflowY,
                        });
                        node = node.parentElement;
                    }
                    return overflows;
                });
                expect(ancestorOverflows.length).toBeGreaterThan(0);
                for (const ancestor of ancestorOverflows) {
                    expect(ancestor.overflowX, ancestor.tag).toBe("visible");
                    expect(ancestor.overflowY, ancestor.tag).toBe("visible");
                }
            }
        }
    });

    // FM-042 (ADR-0011, sub-decision E-title (i)): `fluid-table-title-
    // collapse`. A long, dot-separated (no spaces) release title wraps
    // across multiple lines via `overflow-wrap: anywhere` instead of
    // ellipsizing or spilling, at the viewport that puts it under pressure
    // (1280x800); captured again at 1900x1000, where the same title is
    // expected not to need wrapping, so the collapse behavior is evidenced
    // at both ends per this task's Acceptance.
    test("should wrap a long dot-separated title across multiple lines without truncating it, and not need to at 1900x1000", async ({
        page,
    }) => {
        const longTitle =
            // Measured (see the handoff) to wrap across two line boxes at
            // 1280x800's title column width and render on a single line at
            // 1900x1000's, so the same fixture value evidences both ends of
            // the collapse behavior the two viewports are captured for.
            "A.Somewhat.Long.Release.Name.1080p.WEB-DL.x265-GROUP";
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "collapse-0",
                            title: longTitle,
                            indexer: "DrunkenSlug",
                            category: "Movies/HD",
                            size: 5 * 1024 * 1024,
                            seeders: 3,
                            epoch: Math.floor(Date.now() / 1_000),
                            age: "0 days",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "DrunkenSlug", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 1,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        for (const viewport of ["desktop", "desktop-wide"] as const) {
            await prepareVisualEvidence(page, viewport, async () => {
                await page.goto("/");
                await page.getByTestId("search-query").fill("title collapse");
                await page.getByTestId("search-submit").click();
                await expect(
                    page.getByTestId("search-status-modal"),
                ).toBeHidden();
                await expect(
                    page.getByTestId("search-results-table"),
                ).toBeVisible();
            });

            const titleCell = page.getByTestId("search-result-title");
            await expect(titleCell).toBeVisible();
            const row = page.getByTestId("search-result-row");
            await expect(row).toHaveAttribute("data-result-title", longTitle);
            expect(await titleCell.getAttribute("title")).toBeNull();

            // The row's own height is set by the tallest cell in the row
            // (checkbox, action buttons, etc.), not by the title text alone
            // -- confirmed by measurement: a single-word title's cell is
            // already far taller than one line box. So "did this title
            // wrap" has to be read off the title's own inner text box (the
            // Stack's Box that renders `column.value(result)`, the only
            // child once the group/duplicate expand buttons are absent),
            // not off the `<td>`'s rendered height.
            const geometry = await titleCell.evaluate((element) => {
                const stack = element.firstElementChild;
                const box = stack?.lastElementChild;
                if (!box) {
                    throw new Error("Title cell's inner Box not found");
                }
                return {
                    scrollWidth: element.scrollWidth,
                    clientWidth: element.clientWidth,
                    boxHeight: box.getBoundingClientRect().height,
                    lineHeight: parseFloat(getComputedStyle(box).lineHeight),
                };
            });
            expect(geometry.scrollWidth).toBeLessThanOrEqual(
                geometry.clientWidth,
            );
            if (viewport === "desktop") {
                // 1280x800: the title is under enough pressure to need more
                // than one line box.
                expect(geometry.boxHeight).toBeGreaterThan(
                    geometry.lineHeight * 1.5,
                );
            } else {
                // 1900x1000: the design target width, where this title is
                // expected not to need wrapping.
                expect(geometry.boxHeight).toBeLessThanOrEqual(
                    geometry.lineHeight * 1.5,
                );
            }

            await expectNoPageOverflow(page);
            await page.screenshot({
                path: visualEvidencePath(
                    "F-SEARCH-RESULTS",
                    `fluid-table-title-collapse-${viewport}`,
                ),
            });
        }
    });

    // FM-042 (ADR-0011, `useCompactRefineSurface()`): the table's stacked-
    // card breakpoint and the sidebar's docked/drawer breakpoint move
    // together, off `sm` (600px) to the shared raw-768px threshold. Evidence
    // both sides: a few pixels below renders stacked cards with no docked
    // sidebar, a few pixels above renders a table with a pinned header and
    // a docked sidebar.
    test("should switch the table and sidebar between stacked/drawer and table/docked together, at the same width", async ({
        page,
    }) => {
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "bp-0",
                            title: "Breakpoint.Check.Result.1080p.WEB-DL-GROUP",
                            indexer: "DrunkenSlug",
                            category: "Movies",
                            size: 5 * 1024 * 1024,
                            seeders: 3,
                            epoch: Math.floor(Date.now() / 1_000),
                            age: "0 days",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "DrunkenSlug", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 1,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        for (const width of [758, 780]) {
            await page.setViewportSize({width, height: 800});
            await page.goto("/");
            await page.getByTestId("search-query").fill("breakpoint check");
            await page.getByTestId("search-submit").click();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();

            const thead = page.locator(
                '[data-testid="search-results-table"] thead',
            );
            const stacked = !(await thead.isVisible());
            const dockedSidebar = await page
                .getByTestId("refine-sidebar")
                .isVisible();
            const drawerTrigger = page.getByTestId("refine-sidebar-toggle");

            if (width < 768) {
                expect(stacked).toBe(true);
                expect(dockedSidebar).toBe(false);
                await expect(drawerTrigger).toHaveAttribute(
                    "aria-expanded",
                    "false",
                );
            } else {
                expect(stacked).toBe(false);
                expect(dockedSidebar).toBe(true);
            }
            await expectNoPageOverflow(page);
        }
    });

    // FM-055: the consolidated two-row toolbar and the viewport-pinned refine
    // sidebar. Six evidenced states across the two evidence viewports: the
    // toolbar with rejected results, popover closed and open; the toolbar
    // without rejected results; the sidebar taller than the viewport, with its
    // own scrollbar; the sidebar fitting the viewport and staying fully
    // visible while the results scroll; and the mobile refine drawer,
    // unregressed.
    test("should consolidate the results toolbar and pin the refine sidebar, with reachable rejection reasons", async ({
        hydra,
        page,
    }) => {
        await hydra.configureSabnzbdMock();
        const now = Math.floor(Date.now() / 1_000);
        // One interception, re-aimed between states through this mutable
        // fixture selector, so no route ever has to be unregistered.
        // `spread` is how many distinct indexers/categories the refine
        // sidebar's two toggle lists have to render, which is what decides
        // whether the sidebar is taller than the space the sticky toolbar
        // leaves it.
        const fixture = {rejected: true, spread: 12, withDownloadType: true};
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: Array.from({length: 28}, (_, index) => {
                        const suffix = String.fromCharCode(
                            65 + (index % fixture.spread),
                        );
                        return {
                            searchResultId: `fm055-${index}`,
                            title: `FM055 Toolbar Evidence ${String(
                                index + 1,
                            ).padStart(2, "0")}`,
                            indexer: `Indexer ${suffix}`,
                            category: `Category ${suffix}`,
                            size: (index + 1) * 1024 * 1024,
                            seeders: index + 1,
                            epoch: now - index * 86_400,
                            age: `${index} days`,
                            ...(fixture.withDownloadType
                                ? {downloadType: "NZB"}
                                : {}),
                        };
                    }),
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Alpha",
                            wasSuccessful: true,
                            hasMoreResults: true,
                            totalResultsKnown: false,
                        },
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: fixture.rejected
                        ? {
                              "Duplicate of another result": 61,
                              "Too small: 12 MB < 50 MB": 24,
                              "Forbidden word: x264": 13,
                          }
                        : {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 500,
                    numberOfRejectedResults: fixture.rejected ? 98 : 0,
                    numberOfProcessedResults: 28,
                    pagingState: "ready",
                    offset: 0,
                    limit: 28,
                },
            }),
        );
        const search = async (
            viewport: "desktop" | "mobile",
            options: Partial<typeof fixture> = {},
        ) => {
            Object.assign(fixture, options);
            await prepareVisualEvidence(page, viewport, async () => {
                await page.goto("/");
                await page
                    .getByTestId("search-query")
                    .fill("fm055 toolbar evidence");
                await page.getByTestId("search-submit").click();
                await expect(
                    page.getByTestId("search-status-modal"),
                ).toBeHidden();
                await expect(
                    page.getByTestId("search-results-table"),
                ).toBeVisible();
            });
        };

        const toolbar = page.getByTestId("results-toolbar");
        const summary = page.getByTestId("search-results-summary");
        const sidebar = page.getByTestId("refine-sidebar");

        for (const viewport of ["desktop", "mobile"] as const) {
            // --- consolidated toolbar, with rejected results ---------------
            await search(viewport, {rejected: true});

            // Two rows at desktop, in FM-055's order; one on a phone, where
            // FM-181 made row 2 a selection row.
            const rowCount = await toolbar.evaluate(
                (element) => element.firstElementChild?.childElementCount ?? 0,
            );
            expect(rowCount).toBe(viewport === "mobile" ? 1 : 2);
            await expect(summary).toContainText(
                viewport === "mobile"
                    ? "28 / 28 · 98 rejected"
                    : "28 of 28 loaded (>500 available) · 98 rejected",
            );
            await expect(
                page.getByTestId("display-options-toggle"),
            ).toBeVisible();
            if (viewport === "mobile") {
                // FM-181: paging is under the last card, and the phrase the
                // desktop summary carries in its "(N available)" clause is
                // beside the buttons that act on it.
                const footer = page.getByTestId("results-paging-footer");
                await expect(footer).toContainText(">500 available");
                await expect(
                    footer.getByTestId("results-load-more"),
                ).toBeVisible();
                await expect(
                    footer.getByTestId("results-load-all"),
                ).toBeVisible();
                await expect(
                    page.getByTestId("results-bulk-actions"),
                ).toHaveCount(0);
                // Selecting brings the action row, whose two menus hold every
                // capability the desktop row spreads across the bar.
                await page
                    .getByTestId("search-result-row")
                    .first()
                    .getByRole("checkbox")
                    .check();
                const mobileActions = page.getByTestId("results-bulk-actions");
                await expect(
                    mobileActions.getByTestId("results-selection-count"),
                ).toHaveText("1 selected");
                await expect(
                    mobileActions.getByTestId("send-to-downloader"),
                ).toBeVisible();
                // One configured downloader, so the send menu offers the
                // category group alone -- the same reduction the desktop row
                // makes by hiding the downloader `Select`.
                await mobileActions
                    .getByTestId("send-to-downloader-options")
                    .click();
                const sendMenu = page.getByTestId("send-to-downloader-menu");
                await expect(sendMenu).toBeVisible();
                await expect(sendMenu).toContainText("Category");
                await expect(sendMenu).not.toContainText("Downloader");
                // Exactly one category is current, whichever it is: this
                // instance's SABnzbd mock carries a configured
                // `defaultCategory`, which FM-114 preselects over "Use
                // downloader default", so naming the expected option here
                // would assert the fixture rather than the radio semantics.
                await expect(
                    sendMenu.locator(
                        '[role="menuitemradio"][aria-checked="true"]',
                    ),
                ).toHaveCount(1);
                await expect(
                    sendMenu.getByRole("menuitemradio", {
                        name: "Use downloader default",
                    }),
                ).toBeVisible();
                await page.keyboard.press("Escape");
                await mobileActions.getByTestId("results-more-actions").click();
                const moreMenu = page.getByTestId("results-more-actions-menu");
                // FM-197: the compact overflow entry stays first, above
                // "Send selected to black hole".
                for (const name of [
                    "Download selected NZBs as ZIP",
                    "Send selected to black hole",
                    "Copy selected links",
                ]) {
                    await expect(
                        moreMenu.getByRole("menuitem", {name}),
                    ).toBeVisible();
                }
                await page.keyboard.press("Escape");
                // Save search is in row 1, reachable without a selection.
                await expect(
                    toolbar.locator("#save-search"),
                ).toHaveAccessibleName("Save search");
                await page
                    .getByTestId("search-result-row")
                    .first()
                    .getByRole("checkbox")
                    .uncheck();
                await expect(
                    page.getByTestId("results-bulk-actions"),
                ).toHaveCount(0);
            }
            if (viewport !== "mobile") {
                await expect(
                    page.getByTestId("results-load-more"),
                ).toBeVisible();
                await expect(
                    page.getByTestId("results-load-all"),
                ).toBeVisible();
                // Every merged row-2 capability stays reachable, none behind an
                // overflow menu.
                const actions = page.getByTestId("results-bulk-actions");
                await expect(
                    actions.getByTestId("send-to-downloader"),
                ).toBeVisible();
                // Both `Select`s moved into this row -- except the downloader
                // select itself, which this instance's single configured
                // downloader (`Deterministic SABnzbd`) makes redundant: it's
                // already the only option, so it's hidden entirely, leaving just
                // the downloader-category select. It's addressed by its rendered
                // input root rather than by accessible name: MUI applies a
                // `Select`'s `aria-label` to the hidden native input, not to the
                // visible `role="combobox"` node, so it carries no queryable name
                // (a pre-existing gap this task does not touch --
                // `focus-indication.spec.ts` addresses the same control the same
                // way).
                const selects = actions.locator(".MuiInputBase-root");
                await expect(selects).toHaveCount(1);
                // FM-197: `configureSabnzbdMock()` makes this a
                // PROXY-configured instance, so the ZIP button joins the
                // rest of the merged row.
                for (const name of [
                    "Download selected NZBs as ZIP",
                    "Send selected to black hole",
                    "Copy selected links",
                    "Save search",
                ]) {
                    await expect(
                        actions.getByRole("button", {name}),
                    ).toBeVisible();
                }
            }
            // The removed ids are gone everywhere in the document.
            for (const removed of [
                "results-bulk-actions-summary",
                "results-selected-count",
                "results-selection-actions",
                "results-download-actions",
            ]) {
                await expect(page.getByTestId(removed)).toHaveCount(0);
            }
            await expectVisualGeometry(page, {
                region: `fm055-toolbar-rejected-${viewport}`,
                locator: toolbar,
            });
            await captureVisualRegion(
                toolbar,
                "F-SEARCH-RESULTS",
                `fm055-toolbar-rejected-closed-${viewport}`,
            );

            // The rejection-reason breakdown, restoring legacy parity.
            const trigger = summary.getByTestId("results-rejected-trigger");
            await expect(trigger).toHaveText("98 rejected");
            await expect(trigger).toHaveAttribute("aria-expanded", "false");
            await trigger.click();
            const popover = page.getByTestId("results-rejected-popover");
            await expect(popover).toBeVisible();
            await expect(trigger).toHaveAttribute("aria-expanded", "true");
            expect(
                await popover.evaluate((element) =>
                    [...element.querySelectorAll("li")].map(
                        (item) => item.textContent ?? "",
                    ),
                ),
            ).toEqual([
                "61Duplicate of another result",
                "24Too small: 12 MB < 50 MB",
                "13Forbidden word: x264",
            ]);
            await page.screenshot({
                path: visualEvidencePath(
                    "F-SEARCH-RESULTS",
                    `fm055-toolbar-rejected-open-${viewport}`,
                ),
            });
            await page.keyboard.press("Escape");
            await expect(popover).toHaveCount(0);
            await expectNoPageOverflow(page);

            if (viewport === "desktop") {
                // --- sidebar taller than the viewport ----------------------
                await openRefineSidebar(page);
                const tall = await sidebar.evaluate((element) => ({
                    clientHeight: element.clientHeight,
                    overflowY: getComputedStyle(element).overflowY,
                    scrollHeight: element.scrollHeight,
                }));
                // Its own scroll container, not the document's.
                expect(tall.overflowY).toBe("auto");
                expect(tall.scrollHeight).toBeGreaterThan(tall.clientHeight);
                await sidebar.evaluate((element) => {
                    element.scrollTop = element.scrollHeight;
                });
                expect(
                    await sidebar.evaluate((element) => element.scrollTop),
                ).toBeGreaterThan(0);
                await page.screenshot({
                    path: visualEvidencePath(
                        "F-SEARCH-SORT-FILTER",
                        "fm055-sidebar-taller-than-viewport-desktop",
                    ),
                });
                await expectNoPageOverflow(page);

                // --- sidebar that fits the viewport ------------------------
                // The refine sidebar's fixed sections alone (title, size, age,
                // grabs) nearly fill an 800px-tall viewport, so this state is
                // produced deliberately: no configured quick filters, a single
                // indexer/category, no download-type chips, and both toggle
                // lists collapsed.
                const config = await hydra.getConfig();
                const searching = config.searching as Record<string, unknown>;
                const quickFilterConfigBefore = {
                    showQuickFilterButtons: searching.showQuickFilterButtons,
                    alwaysShowQuickFilterButtons:
                        searching.alwaysShowQuickFilterButtons,
                    preselectQuickFilterButtons:
                        searching.preselectQuickFilterButtons,
                };
                searching.showQuickFilterButtons = false;
                searching.alwaysShowQuickFilterButtons = false;
                searching.preselectQuickFilterButtons = [];
                await hydra.saveConfig(config);
                await search("desktop", {spread: 1, withDownloadType: false});
                await openRefineSidebar(page);
                await page.getByTestId("refine-category-toggle").click();
                await page.getByTestId("refine-indexer-toggle").click();
                await expect(
                    page.getByTestId("refine-category-list"),
                ).toBeHidden();
                await expect(
                    page.getByTestId("refine-indexer-list"),
                ).toBeHidden();
                await expect
                    .poll(() =>
                        sidebar.evaluate(
                            (element) =>
                                element.scrollHeight - element.clientHeight,
                        ),
                    )
                    .toBeLessThanOrEqual(1);

                // It stays entirely on screen while the results scroll past.
                const scrollHeight = await page.evaluate(
                    () => document.body.scrollHeight,
                );
                await page.evaluate(
                    (y) => window.scrollTo(0, y),
                    Math.floor(scrollHeight * 0.5),
                );
                const pinnedBox = await sidebar.boundingBox();
                expect(pinnedBox).not.toBeNull();
                if (!pinnedBox) {
                    throw new Error("Sidebar requires deterministic geometry");
                }
                expect(pinnedBox.y).toBeGreaterThanOrEqual(0);
                expect(pinnedBox.y + pinnedBox.height).toBeLessThanOrEqual(
                    visualViewports.desktop.height + 1,
                );
                await expect(
                    sidebar.getByTestId("refine-filter-title"),
                ).toBeVisible();
                await expect(
                    page.getByTestId("refine-clear-all"),
                ).toBeVisible();
                await page.screenshot({
                    path: visualEvidencePath(
                        "F-SEARCH-SORT-FILTER",
                        "fm055-sidebar-fits-scrolled-desktop",
                    ),
                });
                await expectNoPageOverflow(page);
                fixture.spread = 12;
                fixture.withDownloadType = true;
                // The three quick-filter keys go back to what this instance
                // had: left at `false`/`[]` they changed the refine sidebar
                // every later test in the run saw (FM-181 review finding).
                const restored = await hydra.getConfig();
                Object.assign(
                    restored.searching as Record<string, unknown>,
                    quickFilterConfigBefore,
                );
                await hydra.saveConfig(restored);
            } else {
                // --- mobile drawer, unregressed ----------------------------
                await expect(sidebar).toHaveCount(0);
                await page.getByTestId("refine-sidebar-toggle").click();
                await expect(
                    page.getByTestId("refine-sidebar-drawer"),
                ).toBeVisible();
                await expect(
                    sidebar.getByTestId("refine-filter-title"),
                ).toBeVisible();
                expect(
                    await sidebar.evaluate(
                        (element) => getComputedStyle(element).position,
                    ),
                ).not.toBe("sticky");
                await page.screenshot({
                    path: visualEvidencePath(
                        "F-SEARCH-SORT-FILTER",
                        "fm055-mobile-refine-drawer",
                    ),
                });
                await page.getByTestId("refine-sidebar-close").click();
                await expectNoPageOverflow(page);
            }

            // --- consolidated toolbar, without rejected results ------------
            await search(viewport, {rejected: false});
            await expect(summary).toContainText(
                viewport === "mobile" ? "28 / 28" : "28 of 28 loaded",
            );
            await expect(summary).not.toContainText("rejected");
            await expect(
                page.getByTestId("results-rejected-trigger"),
            ).toHaveCount(0);
            await expectVisualGeometry(page, {
                region: `fm055-toolbar-no-rejected-${viewport}`,
                locator: toolbar,
            });
            await captureVisualRegion(
                toolbar,
                "F-SEARCH-RESULTS",
                `fm055-toolbar-no-rejected-${viewport}`,
            );
        }
    });

    // FM-181 (owner request 2026-09-03): the phone chrome, measured. The
    // owner's 390px screenshot showed the desktop toolbar wrapped into seven
    // rows with "Refine" scrolled away below the sticky region; this pins
    // what replaced it -- one sticky row idle, a second only while something
    // is selected, both bars bounded, and paging under the last card rather
    // than above the first. Also the visual-gate strip for that state.
    test("should render the phone results chrome as one sticky bar, a selection row, and a paging footer", async ({
        hydra,
        page,
    }) => {
        await hydra.configureSabnzbdMock();
        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: Array.from({length: 6}, (_, index) => ({
                        searchResultId: `phone-${index}`,
                        title: `Phone Chrome Result ${String(
                            index + 1,
                        ).padStart(2, "0")}`,
                        indexer: index % 2 === 0 ? "Alpha" : "Beta",
                        category: index % 2 === 0 ? "Movies" : "TV",
                        size: (index + 1) * 1024 * 1024,
                        seeders: index + 1,
                        epoch: now - index * 86_400,
                        age: `${index} days`,
                        downloadType: "NZB",
                    })),
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Alpha",
                            wasSuccessful: true,
                            hasMoreResults: true,
                            totalResultsKnown: false,
                        },
                        {indexerName: "Beta", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 500,
                    numberOfRejectedResults: 0,
                    numberOfProcessedResults: 6,
                    pagingState: "ready",
                    offset: 0,
                    limit: 6,
                },
            }),
        );

        await prepareVisualEvidence(page, "mobile", async () => {
            await page.goto("/");
            await page.getByTestId("search-query").fill("phone chrome");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        const toolbar = page.getByTestId("results-toolbar");
        const summary = page.getByTestId("search-results-summary");

        // --- idle: one row, one line, and every phone control on it -------
        await expect(summary).toHaveText("6 / 6");
        await expect(page.getByTestId("results-bulk-actions")).toHaveCount(0);
        for (const testId of [
            "toolbar-selection-menu",
            // FM-182: the phone's only sort control, between the count and
            // Display.
            "results-sort-toggle",
            "display-options-toggle",
            "refine-sidebar-toggle",
        ]) {
            await expect(toolbar.getByTestId(testId)).toHaveCount(1);
            await expect(page.getByTestId(testId)).toHaveCount(1);
        }
        await expect(toolbar.locator("#save-search")).toHaveCount(1);
        await expect(page.locator("#save-search")).toHaveCount(1);
        // No paging control in the sticky region.
        await expect(toolbar.getByTestId("results-load-more")).toHaveCount(0);
        const idleBox = await toolbar.boundingBox();
        expect(idleBox).not.toBeNull();
        if (!idleBox) {
            throw new Error("Toolbar requires deterministic geometry");
        }
        expect(idleBox.height).toBeLessThanOrEqual(56);
        await expectVisualGeometry(page, {
            region: "fm181-phone-bar-idle",
            locator: toolbar,
        });
        await captureVisualRegion(
            toolbar,
            "F-SEARCH-RESULTS",
            "fm181-phone-bar-idle",
        );

        // --- the paging footer, under the last card -----------------------
        const footer = page.getByTestId("results-paging-footer");
        await expect(footer).toContainText(">500 available");
        const lastCard = page.getByTestId("search-result-row").last();
        const [footerBox, lastCardBox] = await Promise.all([
            footer.boundingBox(),
            lastCard.boundingBox(),
        ]);
        expect(footerBox).not.toBeNull();
        expect(lastCardBox).not.toBeNull();
        if (!footerBox || !lastCardBox) {
            throw new Error("Footer requires deterministic geometry");
        }
        expect(footerBox.y).toBeGreaterThanOrEqual(
            lastCardBox.y + lastCardBox.height - 1,
        );
        // Both controls share the row equally, so neither is the small
        // target. With amounts to offer, "Load more" is a split button whose
        // half of the row includes its caret.
        const [loadMoreBox, loadAllBox] = await Promise.all([
            footer.getByTestId("results-load-more-group").boundingBox(),
            footer.getByTestId("results-load-all").boundingBox(),
        ]);
        expect(loadMoreBox).not.toBeNull();
        expect(loadAllBox).not.toBeNull();
        if (!loadMoreBox || !loadAllBox) {
            throw new Error("Paging buttons require deterministic geometry");
        }
        expect(Math.abs(loadMoreBox.width - loadAllBox.width)).toBeLessThan(2);
        await footer.scrollIntoViewIfNeeded();
        await page.screenshot({
            path: visualEvidencePath(
                "F-SEARCH-RESULTS",
                "fm181-phone-paging-footer",
            ),
        });
        await page.evaluate(() => window.scrollTo(0, 0));

        // --- selecting: the second row appears, both bars bounded ---------
        await page
            .getByTestId("search-result-row")
            .first()
            .getByRole("checkbox")
            .check();
        const bar = page.getByTestId("results-bulk-actions");
        await expect(bar.getByTestId("results-selection-count")).toHaveText(
            "1 selected",
        );
        const selectedBox = await toolbar.boundingBox();
        expect(selectedBox).not.toBeNull();
        if (!selectedBox) {
            throw new Error("Toolbar requires deterministic geometry");
        }
        expect(selectedBox.height).toBeLessThanOrEqual(104);
        await expectVisualGeometry(page, {
            region: "fm181-phone-bar-selected",
            locator: toolbar,
        });
        await captureVisualRegion(
            toolbar,
            "F-SEARCH-RESULTS",
            "fm181-phone-bar-selected",
        );

        // The send menu carries what the desktop row's two selects do.
        await bar.getByTestId("send-to-downloader-options").click();
        const sendMenu = page.getByTestId("send-to-downloader-menu");
        await expect(sendMenu).toBeVisible();
        await expectMenuFullyInViewport(page, sendMenu);
        await page.screenshot({
            path: visualEvidencePath(
                "F-SEARCH-DOWNLOADS",
                "fm181-phone-send-menu",
            ),
        });
        await page.keyboard.press("Escape");
        await expect(sendMenu).toBeHidden();
        await expectNoPageOverflow(page);

        // --- the refine sheet, with a badge -------------------------------
        const refineToggle = page.getByTestId("refine-sidebar-toggle");
        await expect(refineToggle).toHaveAttribute("aria-haspopup", "dialog");
        await refineToggle.click();
        const sheet = page.getByTestId("refine-sidebar");
        await expect(sheet).toBeVisible();
        await sheet.getByTestId("refine-filter-title").fill("Result 01");
        await expect(page.getByTestId("refine-sidebar-done")).toHaveText(
            "Show 1 result",
        );
        await expect(page.getByTestId("refine-clear-all")).toBeEnabled();
        // The sheet is anchored to the bottom and leaves the page visible.
        const [sheetBox, viewport] = [
            await sheet.boundingBox(),
            page.viewportSize(),
        ];
        expect(sheetBox).not.toBeNull();
        expect(viewport).not.toBeNull();
        if (!sheetBox || !viewport) {
            throw new Error("Sheet requires deterministic geometry");
        }
        expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(
            viewport.height + 1,
        );
        expect(sheetBox.height).toBeLessThanOrEqual(viewport.height * 0.85 + 1);
        await page.screenshot({
            path: visualEvidencePath(
                "F-SEARCH-SORT-FILTER",
                "fm181-phone-refine-sheet",
            ),
        });
        await page.getByTestId("refine-sidebar-done").click();
        await expect(sheet).toHaveCount(0);
        // One active filter, on the trigger's badge.
        await expect(
            refineToggle.locator("xpath=ancestor::span[1]"),
        ).toContainText("1");
        await expectNoPageOverflow(page);
    });

    // FM-182: below 768px `thead` is hidden and with it the only sort
    // control, so `results-sort-toggle` is the phone's entry point to the
    // same `sorting` state the desktop headers write. A pick here has to
    // reorder the cards immediately and agree with the matching desktop
    // header's `aria-sort` once the viewport widens back past 768px.
    test("should sort the phone card layout from the Sort menu, agreeing with the desktop header after a viewport change", async ({
        page,
    }) => {
        await page.setViewportSize(visualViewports.mobile);
        // Disables the Menu's fade/grow transition so a screenshot taken
        // right after a click never catches it mid-animation.
        await page.emulateMedia({reducedMotion: "reduce"});
        await searchForUiTestResults(page);

        const sortToggle = page.getByTestId("results-sort-toggle");
        await expect(sortToggle).toHaveAttribute("aria-haspopup", "menu");
        await sortToggle.click();
        const sortMenu = page.getByTestId("results-sort-menu");
        await expect(sortMenu).toBeVisible();
        await expect(sortMenu.getByRole("menuitemradio")).toHaveText([
            "Title",
            "Indexer",
            "Category",
            "Size",
            "Details",
            "Age",
            "Ascending",
            "Descending",
        ]);
        // A brief settle window: the Menu's own enter transition can still
        // be mid-fade the instant its content becomes queryable, which would
        // leave a screenshot taken immediately after capturing it partially
        // transparent.
        await page.waitForTimeout(300);
        await page.screenshot({
            path: visualEvidencePath(
                "F-SEARCH-SORT-FILTER",
                "fm182-phone-sort-menu",
            ),
        });

        // The default sort (Age, descending) is already active, so picking
        // Size keeps that direction -- the column-pick rule the component
        // tests also cover directly, including the no-sort-active branch
        // that falls back to `column.getAutoSortDir()`.
        await sortMenu.getByRole("menuitemradio", {name: "Size"}).click();
        await expect(sortMenu).toBeHidden();
        await expectVisibleResultTitles(page, [
            "indexer2-result2",
            "indexer2-result1",
            "indexer1-result3",
            "indexer1-result2",
            "indexer1-result1",
        ]);
        await expect(sortToggle).toHaveAttribute("aria-expanded", "false");
        await page.screenshot({
            path: visualEvidencePath(
                "F-SEARCH-SORT-FILTER",
                "fm182-phone-cards-size-sorted",
            ),
        });

        // Picking Title while a sort is active keeps the current (descending)
        // direction; picking Ascending afterward keeps Title and only flips
        // the direction. Both pick rules go through the same `setSorting`.
        await sortToggle.click();
        await expect(
            sortMenu.getByRole("menuitemradio", {name: "Size"}),
        ).toHaveAttribute("aria-checked", "true");
        await expect(
            sortMenu.getByRole("menuitemradio", {name: "Descending"}),
        ).toHaveAttribute("aria-checked", "true");
        await sortMenu.getByRole("menuitemradio", {name: "Title"}).click();
        await sortToggle.click();
        await expect(
            sortMenu.getByRole("menuitemradio", {name: "Title"}),
        ).toHaveAttribute("aria-checked", "true");
        await expect(
            sortMenu.getByRole("menuitemradio", {name: "Descending"}),
        ).toHaveAttribute("aria-checked", "true");
        await sortMenu.getByRole("menuitemradio", {name: "Ascending"}).click();
        await expectVisibleResultTitles(
            page,
            testEnvironment.uiTestResultTitles,
        );

        // The desktop header, after widening past 768px, carries the exact
        // same choice -- the phone menu never disagrees with it.
        await page.setViewportSize(visualViewports.desktop);
        await expect(sortToggle).toHaveCount(0);
        const titleSort = page.getByTestId("sort-title");
        await expect(titleSort).toHaveAttribute("data-sort-direction", "asc");
        await expect(
            titleSort.locator("xpath=ancestor::*[self::th or self::td][1]"),
        ).toHaveAttribute("aria-sort", "ascending");
        await page.screenshot({
            path: visualEvidencePath(
                "F-SEARCH-SORT-FILTER",
                "fm182-desktop-unchanged-headers",
            ),
        });
    });

    // --- FM-082: per-result detail links, Details cell, and NFO viewer -----

    test("should render every row's detail surfaces against real indexer results", async ({
        page,
    }) => {
        await page.goto("/");
        await searchForUiTestResults(page);

        // FM-198: on the real-backend instance the restored entry is
        // present, unchecked (the owner's off-by-default), and its label
        // ends in a parenthesised count -- it renders unconditionally,
        // regardless of whether anything loaded actually carries a
        // `downloadedAt`.
        await openDisplayOptions(page);
        const hideDownloadedEntry = page.getByTestId(
            "display-option-hide-downloaded",
        );
        await expect(hideDownloadedEntry).toBeVisible();
        await expect(hideDownloadedEntry).not.toBeChecked();
        const hideDownloadedLabel = await page
            .locator(
                'label:has([data-testid="display-option-hide-downloaded"])',
            )
            .textContent();
        expect(hideDownloadedLabel?.trim()).toMatch(
            /^Hide downloaded results \(\d+\)$/,
        );
        await closeDisplayOptions(page);

        // `hasNfo` comes straight from the mock indexer's `nfo` attribute:
        // result1 sends `0` (NO), result2 sends `1` (YES), and every other
        // result sends none at all, which the backend defaults to MAYBE.
        await expectNfoState(page, "indexer1-result1", {
            enabled: false,
            tooltip: "No NFO available",
        });
        await expectNfoState(page, "indexer1-result2", {
            enabled: true,
            tooltip: "Show NFO",
        });
        await expectNfoState(page, "indexer1-result3", {
            enabled: true,
            tooltip: "Try to load NFO (may not be available)",
        });

        // The full Details cell: these results carry grabs but no seeders.
        for (const [title, details] of [
            ["indexer1-result1", "1"],
            ["indexer1-result2", "2"],
            ["indexer1-result3", "3"],
            ["indexer2-result1", "4"],
            ["indexer2-result2", "5"],
        ] as const) {
            await expect(
                resultRow(page, title).getByTestId("search-result-details"),
            ).toHaveText(details);
        }

        // This instance configures no dereferer, so an href is the target
        // itself. The mock's details link is its comments link without the
        // `#comments` fragment (`Newznab.java:541`).
        const withComments = resultRow(page, "indexer1-result3");
        await expect(
            withComments.getByTestId("result-comments-link"),
        ).toHaveAttribute("href", "http://localhost/commentsLink#comments");
        await expect(
            withComments.getByTestId("result-comments-link"),
        ).toHaveAttribute("target", "_blank");
        await expect(
            withComments.getByTestId("result-comments-link"),
        ).toHaveAttribute("rel", "noopener");
        await expect(
            withComments.getByTestId("result-details-link"),
        ).toHaveAttribute("href", "http://localhost/commentsLink");

        // Only result3 carries a comment count, so every other row's comments
        // link is disabled rather than pointing at a page with nothing on it.
        const withoutComments = resultRow(page, "indexer1-result1");
        await expect(
            withoutComments.getByTestId("result-comments-link"),
        ).toBeDisabled();
        await expect(
            withoutComments.getByTestId("result-details-link"),
        ).toHaveAttribute("href", "http://some.comments/details");

        // None of these results carries a `source` attribute, so no row
        // offers Binsearch; the mocked-source case is covered below.
        await expect(page.getByTestId("result-binsearch-link")).toHaveCount(0);
    });

    test("should build the Binsearch link from a result source", async ({
        page,
    }) => {
        // The mock indexers send no `source` attribute at all, so this one
        // field is supplied at the response level.
        await mockSourcedResult(page);
        await page.goto("/");
        await page.getByTestId("search-query").fill("binsearch source");
        await page.getByTestId("search-submit").click();
        await expect(page.getByTestId("search-status-modal")).toBeHidden();

        await expect(page.getByTestId("result-binsearch-link")).toHaveAttribute(
            "href",
            "http://binsearch.info/?q=alt.binaries.test&max=100&adv_age=3000&server=",
        );
        await expect(page.getByTestId("result-binsearch-link")).toHaveAttribute(
            "target",
            "_blank",
        );
        await expect(page.getByTestId("result-binsearch-link")).toHaveAttribute(
            "rel",
            "noopener",
        );
        await expect(page.getByTestId("search-result-details")).toHaveText(
            "12k / 4 / 9",
        );
    });

    test("should show a real NFO in the viewer, as inert text", async ({
        page,
    }) => {
        await page.goto("/");
        await searchForUiTestResults(page);

        await resultRow(page, "indexer1-result2")
            .getByTestId("result-nfo")
            .click();

        const dialog = page.getByTestId("nfo-dialog");
        await expect(dialog).toBeVisible();
        const content = page.getByTestId("nfo-dialog-content");
        // The mock indexer answers `t=getnfo` with this description.
        await expect(content).toContainText("NFO for NZB with ID");
        // Rendered as one text node: nothing on this path interprets the
        // indexer's answer as markup.
        expect(
            await content.evaluate((element) => element.childElementCount),
        ).toBe(0);

        await dialog.getByRole("button", {name: "Close"}).click();
        await expect(dialog).toBeHidden();
    });

    test("should report the two non-NFO responses without opening the viewer", async ({
        page,
    }) => {
        await page.goto("/");
        await searchForUiTestResults(page);
        const action = resultRow(page, "indexer1-result3").getByTestId(
            "result-nfo",
        );

        await page.route("**/internalapi/nfo/*", (route) =>
            route.fulfill({
                json: {successful: true, hasNfo: false, content: null},
            }),
        );
        await action.click();
        const infoToast = page.getByRole("alert").filter({
            hasText: "No NFO available",
        });
        await expect(infoToast).toBeVisible();
        await expect(page.getByTestId("nfo-dialog")).toHaveCount(0);
        await infoToast.getByRole("button", {name: "Close"}).click();
        await expect(infoToast).toBeHidden();

        await page.route("**/internalapi/nfo/*", (route) =>
            route.fulfill({
                json: {
                    successful: false,
                    hasNfo: false,
                    content: "Indexer refused the NFO request",
                },
            }),
        );
        await action.click();
        await expect(
            page.getByRole("alert").filter({
                hasText: "Indexer refused the NFO request",
            }),
        ).toBeVisible();
        await expect(page.getByTestId("nfo-dialog")).toHaveCount(0);
    });

    test("should hide the external links from a session without the details permission", async ({
        page,
    }) => {
        // `maySeeDetailsDl` is a server-rendered bootstrap flag, and this
        // shared instance runs without authentication (so the server always
        // sends `true`). Rewriting the flag in the served shell exercises the
        // restricted session without reconfiguring authentication on an
        // instance every other spec shares.
        // The React shell is selected first, then reloaded with the rewrite
        // installed, because only the final document carries the bootstrap.
        // That second load is `page.reload()` rather than a second `goto`
        // because only a reload is guaranteed to re-request the document with
        // the rewrite already installed. FM-094 also proved the negative: any
        // redirect hop in front of it leaves the rewrite unapplied, since
        // Playwright routes only a navigation's initial request ("the shell
        // was never requested"). FM-095 removed the selector hop entirely.
        await page.goto("/");
        const rewrite = await withRestrictedDetailsBootstrap(page);
        await page.reload();
        expect(
            rewrite.applied(),
            `the served shell must carry a maySeeDetailsDl flag to rewrite; served: ${rewrite.servedBootstrap()}`,
        ).toBe(true);
        await dismissWelcomeDialog(page);
        await searchForUiTestResults(page);

        await expect(page.getByTestId("result-nfo").first()).toBeVisible();
        await expect(page.getByTestId("result-binsearch-link")).toHaveCount(0);
        await expect(page.getByTestId("result-comments-link")).toHaveCount(0);
        await expect(page.getByTestId("result-details-link")).toHaveCount(0);
    });

    test("captures the result detail links and the NFO viewer", async ({
        page,
    }) => {
        for (const viewport of ["desktop", "mobile"] as const) {
            await prepareVisualEvidence(page, viewport, async () => {
                await page.goto("/");
                await dismissWelcomeDialog(page);
                await searchForUiTestResults(page);
            });

            const links = resultRow(page, "indexer1-result3").getByTestId(
                "result-links",
            );
            await expectVisualGeometry(page, {
                region: `fm082-result-links-${viewport}`,
                locator: links,
            });
            await captureVisualRegion(
                links,
                "F-SEARCH-RESULTS",
                `fm082-result-links-${viewport}`,
            );

            await resultRow(page, "indexer1-result2")
                .getByTestId("result-nfo")
                .click();
            await expect(page.getByTestId("nfo-dialog")).toBeVisible();
            await captureVisualRegion(
                page.getByTestId("nfo-dialog"),
                "F-SEARCH-RESULTS",
                `fm082-nfo-dialog-${viewport}`,
            );
            await page
                .getByTestId("nfo-dialog")
                .getByRole("button", {name: "Close"})
                .click();
            await expectNoPageOverflow(page);

            // The same cell for a session that may not see details and
            // downloads: the NFO action alone.
            const rewrite = await withRestrictedDetailsBootstrap(page);
            await prepareVisualEvidence(page, viewport, async () => {
                // FM-094: a reload rather than a bare `page.goto("/")`, for
                // the reason given in the sibling test above.
                await page.reload();
                expect(
                    rewrite.applied(),
                    `the served shell must carry a maySeeDetailsDl flag to rewrite; served: ${rewrite.servedBootstrap()}`,
                ).toBe(true);
                await dismissWelcomeDialog(page);
                await searchForUiTestResults(page);
            });
            await expect(page.getByTestId("result-details-link")).toHaveCount(
                0,
            );
            const restricted = resultRow(page, "indexer1-result3").getByTestId(
                "result-links",
            );
            await expectVisualGeometry(page, {
                region: `fm082-result-links-restricted-${viewport}`,
                locator: restricted,
            });
            await captureVisualRegion(
                restricted,
                "F-SEARCH-RESULTS",
                `fm082-result-links-restricted-${viewport}`,
            );
            await page.unrouteAll({behavior: "ignoreErrors"});
        }
    });

    // FM-091: legacy's one-time "Sorting of TV episodes" help dialog
    // (`search-results-controller.js:175-191`), keyed by the server-backed,
    // per-user `isGroupEpisodesHelpShown` flag this shared instance already
    // carries across specs -- explicitly reset to "not shown" first, and its
    // end state asserted afterward, so this test neither depends on nor
    // silently changes whatever another spec left behind. FM-162 additionally
    // pins the eligibility source: the searched category, not the returned
    // results' categories.
    test("should show the group-episodes help dialog once for a searched TV category, never for an All search, and record it as shown", async ({
        page,
    }) => {
        await page.request.put(
            "/internalapi/genericstorage/isGroupEpisodesHelpShown?forUser=true",
            {data: false, headers: await csrfHeaders(page)},
        );

        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "tv-one",
                            title: "Group Episodes Help Show S01E01",
                            indexer: "Alpha",
                            category: "TV",
                            showtitle: "Group Episodes Help Show",
                            season: "1",
                            episode: "1",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "Alpha", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 1,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        // FM-162: eligibility follows the *searched* category, as legacy's
        // own predicate did. So the same TV-categorized results reached
        // through a plain "All" search must show nothing -- the defect the
        // owner saw live on 2026-08-31 -- and the flag must stay unwritten.
        await page.goto("/");
        await page.getByTestId("search-query").fill("group episodes help");
        await page.getByTestId("search-submit").click();
        await expect(page.getByTestId("search-status-modal")).toBeHidden();
        await expect(page.getByTestId("search-results-table")).toBeVisible();
        await expect(
            page.getByTestId("group-episodes-help-dialog"),
        ).toBeHidden();
        const afterAllSearch = await page.request.get(
            "/internalapi/genericstorage/isGroupEpisodesHelpShown?forUser=true",
        );
        expect((await afterAllSearch.text()).trim()).not.toBe("true");

        // Searching the TV category itself is what makes the same results
        // eligible.
        await prepareVisualEvidence(page, "desktop", async () => {
            await page.goto("/");
            await page.getByTestId("search-category-control").click();
            await page.getByTestId("search-category-option-TV").click();
            await page.getByTestId("search-query").fill("group episodes help");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("group-episodes-help-dialog"),
            ).toBeVisible();
        });

        const dialog = page.getByTestId("group-episodes-help-dialog");
        await expect(dialog.getByText("Sorting of TV episodes")).toBeVisible();
        await expect(
            dialog.getByText(/automatically grouped by episodes/),
        ).toBeVisible();
        await captureVisualRegion(
            page.locator("body"),
            "F-SEARCH-SORT-FILTER",
            "group-episodes-help-dialog-desktop",
        );

        // Not written yet: the dialog is still open.
        const stillUnshown = await page.request.get(
            "/internalapi/genericstorage/isGroupEpisodesHelpShown?forUser=true",
        );
        expect((await stillUnshown.text()).trim()).not.toBe("true");

        await dialog.getByRole("button", {name: "OK"}).click();
        await expect(dialog).toBeHidden();

        await expect
            .poll(async () => {
                const shown = await page.request.get(
                    "/internalapi/genericstorage/isGroupEpisodesHelpShown?forUser=true",
                );
                return (await shown.text()).trim();
            })
            .toBe("true");

        // A follow-up TV search in the same load shows no second dialog.
        await page.getByTestId("search-query").fill("group episodes help two");
        await page.getByTestId("search-submit").click();
        await expect(page.getByTestId("search-status-modal")).toBeHidden();
        await expect(
            page.getByTestId("group-episodes-help-dialog"),
        ).toHaveCount(0);

        await page.unrouteAll({behavior: "ignoreErrors"});
    });

    // FM-096: a real search against a mock indexer configured with a colour,
    // proving the value the config dialog round-trips (`config-indexers.spec.ts`)
    // now actually renders somewhere -- and only on the rows of the indexer it
    // was set for.
    test("should show a swatch only on the rows of the indexer with a configured colour", async ({
        hydra,
        page,
    }) => {
        const config = await hydra.getConfig();
        const indexers = config.indexers as Record<string, unknown>[];
        const mock1 = indexers.find((indexer) => indexer.name === "Mock1");
        if (mock1 === undefined) {
            throw new Error("Expected a configured 'Mock1' indexer");
        }
        mock1.color = "rgb(116,18,18)";
        await hydra.saveConfig(config);
        // This navigation is not about picking a shell -- since FM-095 there
        // is only one. It is still required: it re-seeds
        // the page's `SafeConfigContext` query (ADR-0017) with the colour just
        // saved, because a save through this direct API call, unlike one
        // through the config UI, never invalidates that already-mounted query
        // on its own.
        await page.goto("/");
        await dismissWelcomeDialog(page);
        await searchForUiTestResults(page);

        const colouredRow = resultRow(page, "indexer1-result1");
        const swatch = colouredRow.getByTestId("search-result-indexer-swatch");
        await expect(swatch).toBeVisible();
        await expect(swatch).toHaveAttribute("aria-hidden");
        expect(
            await swatch.evaluate(
                (element) => getComputedStyle(element).backgroundColor,
            ),
        ).toBe("rgb(116, 18, 18)");

        const uncolouredRow = resultRow(page, "indexer2-result1");
        await expect(
            uncolouredRow.getByTestId("search-result-indexer-swatch"),
        ).toHaveCount(0);

        // The name text is never dropped -- colour decorates, it does not
        // replace the row's actual carrier of the information.
        await expect(colouredRow).toContainText("Mock1");
        await expect(uncolouredRow).toContainText("Mock2");
    });

    // FM-096 visual gate: a dark colour, a saturated colour, and no colour
    // side by side, plus a recency-flagged row to prove the swatch and the
    // FM-054 teal stripe coexist without either changing the other.
    test("should provide deterministic indexer-colour visual evidence across desktop and mobile", async ({
        hydra,
        page,
    }) => {
        const config = await hydra.getConfig();
        const indexers = config.indexers as Record<string, unknown>[];
        indexers.push(
            {
                name: "Dark Indexer",
                host: testEnvironment.mockserverInternalUrl,
                apiPath: "/api",
                apiKey: "dark",
                backend: "NEWZNAB",
                allCapsChecked: true,
                supportedSearchTypes: ["SEARCH"],
                supportedSearchIds: [],
                color: "rgb(20,20,20)",
            },
            {
                name: "Saturated Indexer",
                host: testEnvironment.mockserverInternalUrl,
                apiPath: "/api",
                apiKey: "saturated",
                backend: "NEWZNAB",
                allCapsChecked: true,
                supportedSearchTypes: ["SEARCH"],
                supportedSearchIds: [],
                color: "rgb(255,45,120)",
            },
            // Deliberately no config entry for "Uncoloured Indexer" -- an
            // indexer absent from the map renders no swatch, the same as one
            // present with a null colour.
        );
        await hydra.saveConfig(config);

        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "dark",
                            title: "Indexer Colour Dark Result",
                            indexer: "Dark Indexer",
                            category: "Movies",
                            size: 4 * 1024 * 1024,
                            seeders: 12,
                            epoch: now - 86_400,
                            age: "1 day",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "saturated",
                            title: "Indexer Colour Saturated Result",
                            indexer: "Saturated Indexer",
                            category: "Movies",
                            size: 5 * 1024 * 1024,
                            seeders: 7,
                            epoch: now - 40 * 86_400,
                            age: "40 days",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "uncoloured",
                            title: "Indexer Colour Uncoloured Result",
                            indexer: "Uncoloured Indexer",
                            category: "Movies",
                            size: 3 * 1024 * 1024,
                            seeders: 3,
                            epoch: now - 40 * 86_400,
                            age: "40 days",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "Dark Indexer", wasSuccessful: true},
                        {
                            indexerName: "Saturated Indexer",
                            wasSuccessful: true,
                        },
                        {
                            indexerName: "Uncoloured Indexer",
                            wasSuccessful: true,
                        },
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 3,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        await prepareVisualEvidence(page, "desktop", async () => {
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await page.getByTestId("search-query").fill("indexer colour");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        await toggleDisplayOption(page, "Highlight recent");

        const darkRow = resultRow(page, "Indexer Colour Dark Result");
        const saturatedRow = resultRow(page, "Indexer Colour Saturated Result");
        const uncolouredRow = resultRow(
            page,
            "Indexer Colour Uncoloured Result",
        );

        await expect(
            darkRow.getByTestId("search-result-indexer-swatch"),
        ).toHaveCSS("background-color", "rgb(20, 20, 20)");
        await expect(
            saturatedRow.getByTestId("search-result-indexer-swatch"),
        ).toHaveCSS("background-color", "rgb(255, 45, 120)");
        await expect(
            uncolouredRow.getByTestId("search-result-indexer-swatch"),
        ).toHaveCount(0);
        // The recency stripe (FM-054) and the FM-096 swatch coexist on the
        // same row without either changing.
        expect((await recencyTreatment(darkRow)).stripe).toContain("inset");

        await captureVisualRegion(
            page.getByTestId("search-results-table"),
            "F-SEARCH-RESULTS",
            "indexer-colour-desktop",
        );

        await prepareVisualEvidence(page, "mobile", async () => {
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await page.getByTestId("search-query").fill("indexer colour");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });
        await expect(
            darkRow.getByTestId("search-result-indexer-swatch"),
        ).toHaveCSS("background-color", "rgb(20, 20, 20)");
        await captureVisualRegion(
            page.getByTestId("search-results-table"),
            "F-SEARCH-RESULTS",
            "indexer-colour-mobile",
        );

        await page.unrouteAll({behavior: "ignoreErrors"});
    });

    // FM-176: the duplicate expand control is opt-in and the two controls sit
    // in fixed slots. Three title groups make both rules observable at once:
    // one that can only expand its title group, one that can only expand
    // duplicates, and one that can do both.
    test("should gate the duplicate expand control behind its display option and keep both controls in fixed slots", async ({
        page,
    }) => {
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "alpha-one",
                            title: "Slot Alpha Release",
                            indexer: "One",
                            category: "TV",
                            hash: 1,
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "alpha-two",
                            title: "Slot Alpha Release",
                            indexer: "Two",
                            category: "TV",
                            hash: 2,
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "bravo-one",
                            title: "Slot Bravo Release",
                            indexer: "Three",
                            category: "TV",
                            hash: 3,
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "bravo-two",
                            title: "Slot Bravo Release",
                            indexer: "Four",
                            category: "TV",
                            hash: 3,
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "charlie-one",
                            title: "Slot Charlie Release",
                            indexer: "Five",
                            category: "TV",
                            hash: 4,
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "charlie-two",
                            title: "Slot Charlie Release",
                            indexer: "Six",
                            category: "TV",
                            hash: 4,
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "charlie-three",
                            title: "Slot Charlie Release",
                            indexer: "Seven",
                            category: "TV",
                            hash: 5,
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {indexerName: "One", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 7,
                    numberOfRejectedResults: 0,
                },
            }),
        );

        await prepareVisualEvidence(page, "desktop", async () => {
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await page.getByTestId("search-query").fill("duplicate slots");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        // Option off: no duplicate control exists anywhere in the document,
        // the duplicate groups stay folded into their first row, and only the
        // title-group slot is reserved.
        await expect(page.getByTestId("search-result-row")).toHaveCount(3);
        await expect(
            page.getByRole("button", {name: /(Expand|Collapse) duplicates/}),
        ).toHaveCount(0);
        expect(await expandSlotsOf(page, "Slot Alpha Release")).toEqual([
            "Expand group",
        ]);
        expect(await expandSlotsOf(page, "Slot Bravo Release")).toEqual([
            "spacer",
        ]);
        // The both-controls row is where a stale second-slot spacer would
        // show first: with the option off it has exactly its group control.
        expect(await expandSlotsOf(page, "Slot Charlie Release")).toEqual([
            "Expand group",
        ]);
        await captureVisualRegion(
            page.getByTestId("search-results-table"),
            "F-SEARCH-GROUP-SELECTION",
            "duplicate-controls-off-desktop",
        );

        // Option on: the second slot appears, and it is always the right-hand
        // one -- the duplicate-only row spends a spacer on the group slot
        // rather than sliding its control under the group control above it.
        await toggleDisplayOption(page, "Show duplicate expand controls");
        expect(await expandSlotsOf(page, "Slot Alpha Release")).toEqual([
            "Expand group",
            "spacer",
        ]);
        expect(await expandSlotsOf(page, "Slot Bravo Release")).toEqual([
            "spacer",
            "Expand duplicates",
        ]);
        expect(await expandSlotsOf(page, "Slot Charlie Release")).toEqual([
            "Expand group",
            "Expand duplicates",
        ]);
        // The same slot occupies the same x on every row, which is the
        // property the spacers exist for (FM-150).
        const [alphaSlotX, bravoSlotX, charlieSlotX] = await Promise.all([
            expandSlotOffsets(page, "Slot Alpha Release"),
            expandSlotOffsets(page, "Slot Bravo Release"),
            expandSlotOffsets(page, "Slot Charlie Release"),
        ]);
        expect(bravoSlotX).toEqual(alphaSlotX);
        expect(charlieSlotX).toEqual(alphaSlotX);
        await captureVisualRegion(
            page.getByTestId("search-results-table"),
            "F-SEARCH-GROUP-SELECTION",
            "duplicate-controls-on-desktop",
        );

        // The duplicate control works, and switching the option back off
        // collapses the group it expanded rather than stranding it open with
        // no control to close it again.
        await page
            .getByRole("button", {name: "Expand duplicates"})
            .first()
            .click();
        await expect(page.getByTestId("search-result-row")).toHaveCount(4);
        await toggleDisplayOption(page, "Show duplicate expand controls");
        await expect(page.getByTestId("search-result-row")).toHaveCount(3);
        await expect(
            page.getByRole("button", {name: /(Expand|Collapse) duplicates/}),
        ).toHaveCount(0);

        // The popover entry itself: this exact label, unchecked by default,
        // between "Highlight recent" and the refine-surface entry.
        await openDisplayOptions(page);
        expect(
            await page
                .getByTestId("display-options")
                .getByRole("checkbox")
                .evaluateAll((entries) =>
                    entries.map(
                        (entry) =>
                            entry.getAttribute("aria-label") ??
                            entry.closest("label")?.textContent ??
                            "",
                    ),
                ),
        ).toEqual([
            "Group TV episodes",
            "Group same titles",
            "Group torrent and Usenet results",
            "Expand groups by default",
            "Compact rows",
            "Highlight recent",
            "Show duplicate expand controls",
            "Show covers",
            "Hide downloaded results (0)",
            "Mark groups with downloaded results",
            "Show languages",
            "Show button to download results as ZIP",
            "Show indexer summary",
            "Category",
            "Details",
            "Show refine sidebar",
        ]);
        await expect(
            page.getByRole("checkbox", {
                name: "Show duplicate expand controls",
                exact: true,
            }),
        ).not.toBeChecked();
        await captureVisualRegion(
            displayOptionsPaper(page),
            "F-SEARCH-GROUP-SELECTION",
            "duplicate-controls-menu-desktop",
        );
        await closeDisplayOptions(page);

        await prepareVisualEvidence(page, "mobile", async () => {
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await page.getByTestId("search-query").fill("duplicate slots");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });
        await openDisplayOptions(page);
        await expect(
            page.getByRole("checkbox", {
                name: "Show duplicate expand controls",
                exact: true,
            }),
        ).toBeVisible();
        await captureVisualRegion(
            displayOptionsPaper(page),
            "F-SEARCH-GROUP-SELECTION",
            "duplicate-controls-menu-mobile",
        );
        await closeDisplayOptions(page);

        await page.unrouteAll({behavior: "ignoreErrors"});
    });

    // FM-177/FM-179: the optional cover. The mockserver answers a `movies`
    // query with a `coverurl` on every item (`MockNewznab.java:348-357`), and
    // the baseline leaves `main.proxyImages` off, so what reaches the row is
    // the indexer's own absolute URL and the *browser* fetches it -- which is
    // what makes `page.route` able to stand in for that host at all. With
    // `proxyImages` on the server would fetch it instead and this route would
    // never fire, and neither the held-response nor the aborted-response case
    // below would be reachable from the browser at all.
    test("should render optional covers only when the display option is on, as a fixed-height tile that neither reflows nor breaks", async ({
        hydra,
        page,
    }) => {
        const config = await hydra.getConfig();
        const main = config.main as Record<string, unknown>;
        const searching = config.searching as Record<string, unknown>;
        expect(main.proxyImages).toBe(false);
        const coverSize = searching.coverSize as number;
        expect(coverSize).toBeGreaterThan(0);

        const coverFixture = coverFixturePath();
        // FM-179: every cover response is *held* until this resolves, so the
        // rows can be measured in their `loading` state and again once the
        // images have really decoded. That comparison is the whole claim the
        // tile makes -- a reserved footprint -- and it cannot be made against
        // a response that has already arrived.
        let releaseCovers = (): void => {};
        const coversReleased = new Promise<void>((resolve) => {
            releaseCovers = resolve;
        });
        await page.route("**artworks.thetvdb.com/**", async (route) => {
            await coversReleased;
            await route.fulfill({path: coverFixture, contentType: "image/png"});
        });
        // Registered second, so it wins: Playwright matches routes in reverse
        // registration order, and this one URL must fail rather than wait.
        await page.route("**/broken-cover.jpg", (route) => route.abort());
        // Half of the real response's covers are dropped on the way in, so the
        // rendering shows both cases at once: a row that has a cover and a row
        // that does not. One surviving cover is repointed at a URL that will
        // never answer, which is the third case. Everything else about these
        // results is what the backend actually sent.
        // Which titles keep a cover is recorded from the response itself, so
        // the tile assertion below is by title, not by display order or by
        // how many rows the virtualizer happens to have mounted.
        const titlesWithCover: string[] = [];
        await page.route("**/internalapi/search", async (route) => {
            const response = await route.fetch();
            const body = (await response.json()) as {
                searchResults: Array<{cover: string | null; title: string}>;
            };
            body.searchResults.forEach((result, index) => {
                if (index % 2 === 1) {
                    result.cover = null;
                } else if (index === 2) {
                    result.cover =
                        "https://artworks.thetvdb.com/banners/broken-cover.jpg";
                }
                if (result.cover) titlesWithCover.push(result.title);
            });
            await route.fulfill({response, json: body});
        });

        await prepareVisualEvidence(page, "desktop", async () => {
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await page.getByTestId("search-query").fill("movies");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });

        const rows = page.getByTestId("search-result-row");
        const tiles = page.getByTestId("search-result-cover-tile");
        const covers = page.getByTestId("search-result-cover");
        await expect(rows.first()).toBeVisible();

        // Off by default: no tile, no image anywhere, and no width reserved.
        await expect(tiles).toHaveCount(0);
        await expect(covers).toHaveCount(0);
        const withoutCovers = await rowHeights(page);
        await captureResultsViewport(page, "covers-off-desktop");

        await toggleDisplayOption(page, "Show covers");
        // Exactly the results that carry a cover render a tile, checked row
        // by row against the titles the response kept a cover on.
        expect(titlesWithCover.length).toBeGreaterThan(0);
        const mountedRows = await rows.count();
        for (let index = 0; index < mountedRows; index++) {
            const row = rows.nth(index);
            const title = await row.getAttribute("data-result-title");
            await expect(
                row.getByTestId("search-result-cover-tile"),
            ).toHaveCount(
                title !== null && titlesWithCover.includes(title) ? 1 : 0,
            );
        }
        const firstTile = tiles.first();
        const firstCover = covers.first();
        await expect(firstCover).toHaveAttribute(
            "src",
            "https://artworks.thetvdb.com/banners/v4/movie/358180/posters/698143e3d4a3f.jpg",
        );
        await expect(firstCover).toHaveAttribute("alt", "");
        await expect(firstCover).toHaveAttribute("loading", "lazy");

        // FM-179, the reflow claim, measured rather than asserted: the cover
        // responses are still held, so these are the heights of rows whose
        // images do not exist yet.
        await expect(firstTile).toHaveAttribute("data-cover-state", "loading");
        const heldHeights = await rowHeights(page);
        const heldTileBox = await firstTile.boundingBox();
        expect(heldTileBox).not.toBeNull();
        expect(Math.round(heldTileBox!.height)).toBe(56);

        releaseCovers();
        await expect(firstTile).toHaveAttribute("data-cover-state", "loaded");
        // The image really decoded -- a broken image would report
        // `naturalWidth: 0` -- and it is rendered inside the tile, never wider
        // than the configured full-size width (ADR-0054).
        const rendered = await firstCover.evaluate((image) => ({
            width: Math.round(image.getBoundingClientRect().width),
            height: Math.round(image.getBoundingClientRect().height),
            naturalWidth: (image as HTMLImageElement).naturalWidth,
            complete: (image as HTMLImageElement).complete,
        }));
        expect(rendered.complete).toBe(true);
        expect(rendered.naturalWidth).toBeGreaterThan(0);
        expect(rendered.width).toBeLessThanOrEqual(coverSize);
        expect(rendered.height).toBe(54);
        // Every mounted row is exactly as tall as it was before its cover
        // arrived: the footprint was reserved, so nothing reflowed under the
        // user.
        expect(await rowHeights(page)).toEqual(heldHeights);
        const loadedTileBox = await firstTile.boundingBox();
        expect(loadedTileBox).not.toBeNull();
        expect(Math.round(loadedTileBox!.height)).toBe(56);

        // The row still grows to the tile: a row with a cover is taller than
        // the same row without one, and taller than its coverless neighbour.
        expect(heldHeights[0]).toBeGreaterThan(withoutCovers[0]);
        expect(heldHeights[0]).toBeGreaterThan(heldHeights[1]);
        expect(withoutCovers[1]).toBe(heldHeights[1]);
        // FM-179: and only covered rows change their alignment.
        await expect(rows.first()).toHaveAttribute("data-has-cover", "");
        await expect(rows.nth(1)).not.toHaveAttribute("data-has-cover", "");
        await captureResultsViewport(page, "covers-on-desktop");

        // A cover that cannot be fetched leaves the tile in place, empty and
        // inert: no image element, so no broken-image glyph, and no trigger.
        const failedTile = page.locator(
            '[data-testid="search-result-cover-tile"][data-cover-state="failed"]',
        );
        await expect(failedTile).toHaveCount(1);
        await expect(failedTile.locator("img")).toHaveCount(0);
        await expect(failedTile).toHaveAttribute("aria-hidden", "true");
        expect(await failedTile.evaluate((tile) => tile.tagName)).toBe("DIV");
        const failedBox = await failedTile.boundingBox();
        expect(failedBox).not.toBeNull();
        expect(Math.round(failedBox!.height)).toBe(56);
        expect(Math.round(failedBox!.width)).toBe(38);
        await captureVisualRegion(
            failedTile.locator("xpath=ancestor::tr[1]"),
            "F-SEARCH-RESULTS",
            "covers-broken-desktop",
        );

        // Hovering a tile opens the full-size preview, at the configured
        // width, and moving off it closes it again.
        const popover = page.getByTestId("search-result-cover-popover");
        await firstTile.hover();
        await expect(popover).toBeVisible();
        const preview = popover.locator("img");
        await expect(preview).toHaveAttribute(
            "src",
            "https://artworks.thetvdb.com/banners/v4/movie/358180/posters/698143e3d4a3f.jpg",
        );
        const previewBox = await preview.boundingBox();
        expect(previewBox).not.toBeNull();
        expect(Math.round(previewBox!.width)).toBe(coverSize);
        await page.screenshot({
            path: visualEvidencePath(
                "F-SEARCH-RESULTS",
                "covers-popover-desktop",
            ),
        });
        await page.mouse.move(0, 0);
        await expect(popover).toBeHidden();

        // FM-196: and a click enlarges. The preview is a glance beside the
        // row; this is the cover itself, centred over a backdrop, which is
        // what legacy's `$uibModal` showed.
        const lightbox = page.getByTestId("search-result-cover-lightbox");
        const lightboxImage = page.getByTestId(
            "search-result-cover-lightbox-image",
        );
        await firstTile.click();
        await expect(lightbox).toBeVisible();
        await expect(lightbox).toHaveAttribute("role", "dialog");
        await expect(lightbox).toHaveAttribute("aria-modal", "true");
        await expect(lightbox).toHaveAttribute(
            "aria-label",
            `Cover for ${await rows.first().getAttribute("data-result-title")}`,
        );
        // One surface at a time: the click that opened the dialog took the
        // preview with it, hover or no hover.
        await expect(popover).toBeHidden();
        // The centring is MUI's own flex container, so it is measured here
        // rather than asserted against a component test's zero layout.
        const enlarged = await lightboxImage.evaluate((image) => {
            const box = image.getBoundingClientRect();
            return {
                centreX: box.x + box.width / 2,
                centreY: box.y + box.height / 2,
                height: box.height,
                naturalWidth: (image as HTMLImageElement).naturalWidth,
                viewportHeight: window.innerHeight,
                viewportWidth: window.innerWidth,
                width: box.width,
            };
        });
        expect(
            Math.abs(enlarged.centreX - enlarged.viewportWidth / 2),
        ).toBeLessThanOrEqual(1);
        expect(
            Math.abs(enlarged.centreY - enlarged.viewportHeight / 2),
        ).toBeLessThanOrEqual(1);
        expect(enlarged.width).toBeLessThanOrEqual(
            enlarged.viewportWidth * 0.9,
        );
        expect(enlarged.height).toBeLessThanOrEqual(
            enlarged.viewportHeight * 0.9,
        );
        // Its own natural size, neither upscaled nor capped at
        // `searching.coverSize` -- the checked-in fixture is 160px wide and
        // the configured cover size is smaller, so a thumbnail's cap would
        // show here as a narrower image.
        expect(enlarged.naturalWidth).toBeGreaterThan(coverSize);
        expect(Math.round(enlarged.width)).toBe(enlarged.naturalWidth);
        await page.screenshot({
            path: visualEvidencePath(
                "F-SEARCH-RESULTS",
                "covers-lightbox-desktop",
            ),
        });

        // A click on the image closes it -- legacy's `ng-click="$close()"` --
        // and focus returns to the trigger, where the hover preview is
        // waiting again.
        await lightboxImage.click();
        await expect(lightbox).toBeHidden();
        await expect(firstTile).toBeFocused();
        await expect(popover).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(popover).toBeHidden();

        // The keyboard path: tabbing to the tile opens the preview, Escape
        // closes it, and focus never leaves the trigger.
        await rows.first().getByRole("checkbox").focus();
        for (let attempt = 0; attempt < 10; attempt += 1) {
            await page.keyboard.press("Tab");
            if (
                await firstTile.evaluate(
                    (tile) => tile === document.activeElement,
                )
            ) {
                break;
            }
        }
        await expect(firstTile).toBeFocused();
        await expect(popover).toBeVisible();
        await expect(firstTile).toHaveAttribute("aria-expanded", "true");
        await page.keyboard.press("Escape");
        await expect(popover).toBeHidden();
        await expect(firstTile).toBeFocused();
        await expect(firstTile).toHaveAttribute("aria-expanded", "false");

        // The popover entry itself: this exact label, directly after the
        // duplicate-controls entry.
        await openDisplayOptions(page);
        expect(
            await page
                .getByTestId("display-options")
                .getByRole("checkbox")
                .evaluateAll((entries) =>
                    entries.map(
                        (entry) =>
                            entry.getAttribute("aria-label") ??
                            entry.closest("label")?.textContent ??
                            "",
                    ),
                ),
        ).toEqual([
            "Group TV episodes",
            "Group same titles",
            "Group torrent and Usenet results",
            "Expand groups by default",
            "Compact rows",
            "Highlight recent",
            "Show duplicate expand controls",
            "Show covers",
            "Hide downloaded results (0)",
            "Mark groups with downloaded results",
            "Show languages",
            "Show button to download results as ZIP",
            "Show indexer summary",
            "Category",
            "Details",
            "Show refine sidebar",
        ]);
        await captureVisualRegion(
            displayOptionsPaper(page),
            "F-SEARCH-RESULTS",
            "covers-menu-desktop",
        );
        await closeDisplayOptions(page);

        // Switching it back off removes every tile again.
        await toggleDisplayOption(page, "Show covers");
        await expect(tiles).toHaveCount(0);
        await toggleDisplayOption(page, "Show covers");
        await expect(tiles.first()).toBeVisible();

        await clearUserPreferences(page);
        await prepareVisualEvidence(page, "mobile", async () => {
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await page.getByTestId("search-query").fill("movies");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        });
        // The stored preferences were cleared above, so this load starts from
        // the default -- off -- and the option is switched on the way a user
        // would.
        await expect(tiles).toHaveCount(0);
        await toggleDisplayOption(page, "Show covers");
        await expect(tiles.first()).toBeVisible();
        await captureResultsViewport(page, "covers-on-mobile");

        // FM-196: the same enlarge on a phone, where the backdrop covers the
        // whole results table and the image still fits inside 90vw/90vh.
        await tiles.first().click();
        await expect(lightbox).toBeVisible();
        const enlargedMobile = await lightboxImage.evaluate((image) => {
            const box = image.getBoundingClientRect();
            return {
                centreX: box.x + box.width / 2,
                centreY: box.y + box.height / 2,
                height: box.height,
                viewportHeight: window.innerHeight,
                viewportWidth: window.innerWidth,
                width: box.width,
            };
        });
        expect(
            Math.abs(enlargedMobile.centreX - enlargedMobile.viewportWidth / 2),
        ).toBeLessThanOrEqual(1);
        expect(
            Math.abs(
                enlargedMobile.centreY - enlargedMobile.viewportHeight / 2,
            ),
        ).toBeLessThanOrEqual(1);
        expect(enlargedMobile.width).toBeLessThanOrEqual(
            enlargedMobile.viewportWidth * 0.9,
        );
        expect(enlargedMobile.height).toBeLessThanOrEqual(
            enlargedMobile.viewportHeight * 0.9,
        );
        await page.screenshot({
            path: visualEvidencePath(
                "F-SEARCH-RESULTS",
                "covers-lightbox-mobile",
            ),
        });
        await page.keyboard.press("Escape");
        await expect(lightbox).toBeHidden();

        await page.unrouteAll({behavior: "ignoreErrors"});
    });

    // FM-179/FM-196: the tap path, in a context that really has touch. A tap
    // is not a click by another name -- Chromium emits `pointerenter:touch ->
    // pointerleave:touch -> mouseenter -> focus -> click`, so the browser has
    // focused the trigger (and the hover preview has opened) before the click
    // arrives. FM-196 made that click open the lightbox instead of toggling
    // the preview, so what this now proves is that one tap leaves exactly the
    // enlarged cover on screen and no preview behind it; a synthetic
    // pointer-enter plus a click, the sequence the component test replays,
    // never reproduces the real ordering. `hasTouch` is a context option, so
    // this runs in its own context rather than as another leg of the covers
    // test above.
    test("should enlarge the cover on the first tap in a touch context", async ({
        browser,
        hydra,
    }) => {
        const config = await hydra.getConfig();
        expect((config.main as Record<string, unknown>).proxyImages).toBe(
            false,
        );
        const context = await browser.newContext({
            baseURL: testEnvironment.playwrightBaseUrl,
            hasTouch: true,
            viewport: visualViewports.desktop,
        });
        try {
            await context.addInitScript(() => window.localStorage.clear());
            const page = await context.newPage();
            const coverFixture = coverFixturePath();
            await page.route("**artworks.thetvdb.com/**", (route) =>
                route.fulfill({path: coverFixture, contentType: "image/png"}),
            );
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await page.getByTestId("search-query").fill("movies");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
            await toggleDisplayOption(page, "Show covers");

            const tile = page.getByTestId("search-result-cover-tile").first();
            const popover = page.getByTestId("search-result-cover-popover");
            const lightbox = page.getByTestId("search-result-cover-lightbox");
            const lightboxImage = page.getByTestId(
                "search-result-cover-lightbox-image",
            );
            await expect(tile).toBeVisible();
            await expect(tile).toHaveAttribute("aria-expanded", "false");

            // The first tap enlarges -- legacy's tap-to-enlarge -- and the
            // preview the focus in the middle of that gesture opened is gone
            // again, so a phone shows one surface, not two.
            await tile.tap();
            await expect(lightbox).toBeVisible();
            await expect(lightboxImage).toBeVisible();
            await expect(popover).toBeHidden();
            await expect(tile).toHaveAttribute("aria-expanded", "false");

            // And the next tap closes it, wherever it lands: on the image
            // here, as legacy's `<img ng-click="$close()">` did.
            await lightboxImage.tap();
            await expect(lightbox).toBeHidden();
        } finally {
            await context.close();
        }
    });

    // FM-199: legacy's "Indexer statuses" accordion, restored as the
    // per-indexer summary above the toolbar. The response is synthetic so
    // that it can carry a failed and a not-picked indexer beside two
    // successful ones, which the mock indexers do not produce on demand.
    test("should summarise each indexer above the results, collapsed by default and persisted, with a toolbar hint while hidden", async ({
        page,
    }) => {
        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "summary-one",
                            title: "Indexer Summary Example One",
                            indexer: "Alpha",
                            category: "Movies",
                            size: 4 * 1024 * 1024,
                            epoch: now - 86_400,
                            age: "1 day",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "summary-two",
                            title: "Indexer Summary Example Two",
                            indexer: "Bravo",
                            category: "Movies",
                            size: 6 * 1024 * 1024,
                            epoch: now - 2 * 86_400,
                            age: "2 days",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Alpha",
                            wasSuccessful: true,
                            didSearch: true,
                            responseTime: 850,
                            numberOfFoundResults: 1,
                            numberOfAvailableResults: 240,
                            totalResultsKnown: true,
                            hasMoreResults: false,
                        },
                        {
                            indexerName: "Bravo",
                            wasSuccessful: true,
                            didSearch: true,
                            responseTime: 2_400,
                            numberOfFoundResults: 1,
                            numberOfAvailableResults: 100,
                            totalResultsKnown: false,
                            hasMoreResults: false,
                        },
                        {
                            indexerName: "Charlie",
                            wasSuccessful: false,
                            didSearch: true,
                            errorMessage:
                                "Connection timed out after 10 seconds",
                            responseTime: 0,
                        },
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {
                        Delta: "Not enabled for this category",
                    },
                    numberOfAvailableResults: 2,
                    numberOfRejectedResults: 0,
                    numberOfProcessedResults: 2,
                    numberOfAcceptedResults: 2,
                    offset: 0,
                    limit: 100,
                },
            }),
        );
        const search = async () => {
            await page.getByTestId("search-query").fill("indexer summary");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(
                page.getByTestId("search-results-table"),
            ).toBeVisible();
        };
        const summary = page.getByTestId("indexer-summary");
        const toggle = page.getByTestId("indexer-summary-toggle");
        const details = page.getByTestId("indexer-summary-details");
        const hint = page.getByTestId("results-indexer-failures");

        await search();

        // Collapsed by default, above the toolbar, on one line.
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(details).toHaveCount(0);
        await expect(toggle).toContainText(
            "Indexers · 3 searched · 1 failed · 1 not searched · slowest Bravo (2.40 s)",
        );
        const [summaryBox, toolbarBox] = await Promise.all([
            summary.boundingBox(),
            page.getByTestId("results-toolbar").boundingBox(),
        ]);
        expect(summaryBox).not.toBeNull();
        expect(toolbarBox).not.toBeNull();
        if (!summaryBox || !toolbarBox) {
            throw new Error("Summary and toolbar require geometry");
        }
        expect(summaryBox.y + summaryBox.height).toBeLessThanOrEqual(
            toolbarBox.y,
        );
        await expect(hint).toHaveCount(0);

        // Expanded: failed first, the successful ones by name, then the
        // indexer that was not picked.
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await expect(details.getByTestId(/^indexer-summary-row-/)).toHaveCount(
            4,
        );
        const order = await details
            .getByTestId(/^indexer-summary-row-/)
            .evaluateAll((rows) =>
                rows.map((row) => row.getAttribute("data-testid")),
            );
        expect(order).toEqual([
            "indexer-summary-row-Charlie",
            "indexer-summary-row-Alpha",
            "indexer-summary-row-Bravo",
            "indexer-summary-row-Delta",
        ]);
        await expect(
            page.getByTestId("indexer-summary-row-Bravo"),
        ).toContainText("1 of >100");
        await expect(
            page.getByTestId("indexer-summary-row-Charlie"),
        ).toContainText("Connection timed out after 10 seconds");
        await expect(
            page.getByTestId("indexer-summary-row-Delta"),
        ).toContainText("Not searched: Not enabled for this category");
        // The test instance runs without authentication, so the failed and
        // the not-picked indexer link to the indexer statuses page.
        await expect(
            page
                .getByTestId("indexer-summary-row-Charlie")
                .getByRole("link", {name: "Charlie"}),
        ).toHaveAttribute("href", /\/stats\/indexers$/);

        // The expanded state survives a reload.
        await expectStoredUserPreferences(page, "searchResults", {
            indexerSummaryOpen: true,
        });
        await page.reload();
        await search();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await expect(details).toBeVisible();

        // Hidden through Display, a failed indexer is named in the toolbar
        // instead, and activating that brings the summary back expanded.
        await toggleDisplayOption(page, "Show indexer summary");
        await expect(summary).toHaveCount(0);
        await expect(hint).toHaveText("1 indexer failed");
        await expectStoredUserPreferences(page, "searchResults", {
            showIndexerSummary: false,
        });
        await page.reload();
        await search();
        await expect(summary).toHaveCount(0);
        expect(await displayOptionChecked(page, "Show indexer summary")).toBe(
            false,
        );
        await hint.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await expect(details).toBeVisible();
        await expect(hint).toHaveCount(0);
        expect(await displayOptionChecked(page, "Show indexer summary")).toBe(
            true,
        );
    });

    test("should provide deterministic indexer-summary visual evidence across desktop and mobile", async ({
        page,
    }) => {
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        {
                            searchResultId: "summary-visual",
                            title: "Indexer Summary Visual Evidence",
                            indexer: "NZBgeek",
                            category: "Movies",
                            size: 4 * 1024 * 1024,
                            epoch: Math.floor(Date.now() / 1_000) - 86_400,
                            age: "1 day",
                            downloadType: "NZB",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "NZBgeek",
                            wasSuccessful: true,
                            didSearch: true,
                            responseTime: 1_180,
                            numberOfFoundResults: 100,
                            numberOfAvailableResults: 2_345,
                            totalResultsKnown: true,
                        },
                        {
                            indexerName: "DrunkenSlug",
                            wasSuccessful: true,
                            didSearch: true,
                            responseTime: 3_450,
                            numberOfFoundResults: 100,
                            numberOfAvailableResults: 100,
                            totalResultsKnown: false,
                        },
                        {
                            indexerName: "NZBPlanet",
                            wasSuccessful: false,
                            didSearch: true,
                            errorMessage:
                                "Indexer returned error code 429: Request limit reached",
                            responseTime: 0,
                        },
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {
                        "Tabula Rasa": "Hit limit reached",
                    },
                    numberOfAvailableResults: 1,
                    numberOfRejectedResults: 0,
                    numberOfProcessedResults: 1,
                    numberOfAcceptedResults: 1,
                    offset: 0,
                    limit: 100,
                },
            }),
        );

        for (const viewport of ["desktop", "mobile"] as const) {
            await prepareVisualEvidence(page, viewport, async () => {
                await page.goto("/");
                await page
                    .getByTestId("search-query")
                    .fill("indexer summary visual evidence");
                await page.getByTestId("search-submit").click();
                await expect(
                    page.getByTestId("search-status-modal"),
                ).toBeHidden();
                await expect(
                    page.getByTestId("search-results-table"),
                ).toBeVisible();
            });
            const summary = page.getByTestId("indexer-summary");
            const toggle = page.getByTestId("indexer-summary-toggle");

            // Collapsed: one line, no sideways scroll.
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await expectVisualGeometry(page, {
                region: `indexer-summary-collapsed-${viewport}`,
                locator: summary,
            });
            const lineMetrics = await toggle
                .locator(".MuiTypography-root")
                .evaluate((element) => ({
                    height: element.getBoundingClientRect().height,
                    lineHeight: parseFloat(
                        getComputedStyle(element).lineHeight,
                    ),
                }));
            expect(lineMetrics.height).toBeLessThanOrEqual(
                lineMetrics.lineHeight + 1,
            );
            // ...and the whole line fits: nothing is cut off by the
            // ellipsis that only guards against very long indexer names.
            expect(
                await toggle
                    .locator(".MuiTypography-root")
                    .evaluate(
                        (element) => element.scrollWidth <= element.clientWidth,
                    ),
            ).toBe(true);
            await page.screenshot({
                path: visualEvidencePath(
                    "F-SEARCH-RESULTS",
                    `indexer-summary-collapsed-${viewport}`,
                ),
            });

            await toggle.click();
            await expect(
                page.getByTestId("indexer-summary-details"),
            ).toBeVisible();
            await expectVisualGeometry(page, {
                region: `indexer-summary-expanded-${viewport}`,
                locator: summary,
            });
            await page.screenshot({
                path: visualEvidencePath(
                    "F-SEARCH-RESULTS",
                    `indexer-summary-expanded-${viewport}`,
                ),
                fullPage: true,
            });

            await toggleDisplayOption(page, "Show indexer summary");
            await expect(summary).toHaveCount(0);
            await expect(
                page.getByTestId("results-indexer-failures"),
            ).toBeVisible();
            await expectVisualGeometry(page, {
                region: `indexer-summary-hidden-toolbar-${viewport}`,
                locator: page.getByTestId("results-toolbar"),
            });
            await page.screenshot({
                path: visualEvidencePath(
                    "F-SEARCH-RESULTS",
                    `indexer-summary-hidden-${viewport}`,
                ),
            });
        }
    });

    // FM-200 (owner request, 2026-09-27): the Display popover's "Columns"
    // subsection hides the Category and Details columns at every width -- no
    // header, no track, no card line, no sort entry, no refine section --
    // with Title taking the freed width, no sideways scroll, and the choice
    // surviving a reload.
    test("should hide the Category and Details columns from the Display popover at both evidence viewports, persisted across a reload", async ({
        page,
    }) => {
        const now = Math.floor(Date.now() / 1_000);
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: [
                        [
                            "movie",
                            "Column Toggle Example Movie",
                            "Movies",
                            12,
                            1,
                        ],
                        ["tv", "Column Toggle Example Show", "TV", 3, 2],
                        ["audio", "Column Toggle Example Album", "Audio", 0, 3],
                    ].map(([id, title, category, grabs, days]) => ({
                        searchResultId: `columns-${id}`,
                        title,
                        indexer: "Alpha",
                        category,
                        grabs,
                        size: 700 * 1024 * 1024,
                        epoch: now - Number(days) * 86_400,
                        age: `${days}d`,
                        downloadType: "NZB",
                    })),
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Alpha",
                            wasSuccessful: true,
                            didSearch: true,
                            responseTime: 400,
                            numberOfFoundResults: 3,
                            numberOfAvailableResults: 3,
                            totalResultsKnown: true,
                            hasMoreResults: false,
                        },
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: 3,
                    numberOfRejectedResults: 0,
                    numberOfProcessedResults: 3,
                    numberOfAcceptedResults: 3,
                    offset: 0,
                    limit: 100,
                },
            }),
        );
        const table = page.getByTestId("search-results-table");
        const search = async () => {
            await page.getByTestId("search-query").fill("column toggle");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            await expect(table).toBeVisible();
        };
        const headerWidths = () =>
            table
                .locator("thead th")
                .evaluateAll((cells) =>
                    Object.fromEntries(
                        cells.map((cell) => [
                            cell.getAttribute("data-label") ?? "",
                            Math.round(cell.getBoundingClientRect().width),
                        ]),
                    ),
                );
        const noHorizontalScroll = () =>
            page.evaluate(
                () =>
                    document.documentElement.scrollWidth <=
                    document.documentElement.clientWidth,
            );

        for (const viewport of ["desktop", "mobile"] as const) {
            await prepareVisualEvidence(page, viewport, async () => {
                // The previous viewport's columns stay hidden in the stored
                // preferences; every viewport starts from the defaults.
                await clearUserPreferences(page);
                await page.goto("/");
                await search();
            });
            const mobile = viewport === "mobile";
            const before = mobile ? {} : await headerWidths();
            await expect(
                table.locator('td[data-label="Category"]'),
            ).toHaveCount(3);
            await expect(table.locator('td[data-label="Details"]')).toHaveCount(
                3,
            );
            // The same results with every column shown, for comparing the
            // tracks against `columns-hidden-*` below.
            await page.screenshot({
                path: visualEvidencePath(
                    "F-SEARCH-RESULTS",
                    `columns-default-${viewport}`,
                ),
            });

            // The subsection: headed "Columns", after the other entries and
            // before "Show refine sidebar", both shown by default.
            await openDisplayOptions(page);
            const popover = page.getByTestId("display-options");
            await expect(
                popover.getByText("Columns", {exact: true}),
            ).toBeVisible();
            const labels = await popover
                .getByRole("checkbox")
                .evaluateAll((entries) =>
                    entries.map(
                        (entry) => entry.closest("label")?.textContent ?? "",
                    ),
                );
            expect(labels.slice(-3)).toEqual([
                "Category",
                "Details",
                "Show refine sidebar",
            ]);
            await captureVisualRegion(
                displayOptionsPaper(page),
                "F-SEARCH-RESULTS",
                `columns-menu-${viewport}`,
            );
            await page
                .getByRole("checkbox", {name: "Category", exact: true})
                .click();
            await page
                .getByRole("checkbox", {name: "Details", exact: true})
                .click();
            await closeDisplayOptions(page);

            // Gone at this width: cells (the stacked card's lines on a
            // phone), headers and tracks.
            for (const label of ["Category", "Details"]) {
                await expect(
                    table.locator(`td[data-label="${label}"]`),
                ).toHaveCount(0);
                await expect(
                    table.locator(`th[data-label="${label}"]`),
                ).toHaveCount(0);
            }
            await expect(
                table.locator('col[data-column="category"]'),
            ).toHaveCount(0);
            await expect(table.locator('col[data-column="grabs"]')).toHaveCount(
                0,
            );
            await expect(table.locator("colgroup > col")).toHaveCount(6);
            expect(await noHorizontalScroll()).toBe(true);

            if (mobile) {
                // The phone sort menu offers only the visible columns.
                await page.getByTestId("results-sort-toggle").click();
                await expect(
                    page
                        .getByTestId("results-sort-menu")
                        .getByRole("menuitemradio"),
                ).toHaveText([
                    "Title",
                    "Indexer",
                    "Size",
                    "Age",
                    "Ascending",
                    "Descending",
                ]);
                await page.keyboard.press("Escape");
                await expect(page.getByTestId("results-sort-menu")).toHaveCount(
                    0,
                );
                // The drawer carries neither hidden column's section.
                await page.getByTestId("refine-sidebar-toggle").click();
                const drawer = page.getByTestId("refine-sidebar");
                await expect(
                    drawer.getByTestId("refine-indexer-toggle"),
                ).toBeVisible();
                await expect(
                    drawer.getByTestId("refine-category-toggle"),
                ).toHaveCount(0);
                await expect(
                    drawer.getByTestId("number-filter-min-refine-grabs"),
                ).toHaveCount(0);
                await page.getByTestId("refine-sidebar-close").click();
                await expect(
                    page.getByTestId("refine-sidebar-drawer"),
                ).toBeHidden();
            } else {
                // Every remaining column keeps its own width; Title takes the
                // 98px + 90px the two hidden tracks held.
                const after = await headerWidths();
                for (const label of [
                    "Select",
                    "Indexer",
                    "Size",
                    "Age",
                    "Actions",
                ]) {
                    expect(after[label], label).toBe(before[label]);
                }
                expect(after.Title - before.Title).toBeGreaterThanOrEqual(
                    before.Category + before.Details - 1,
                );
                expect(after.Title - before.Title).toBeLessThanOrEqual(
                    before.Category + before.Details + 1,
                );
                const sidebar = page.getByTestId("refine-sidebar");
                await expect(
                    sidebar.getByTestId("refine-indexer-toggle"),
                ).toBeVisible();
                await expect(
                    sidebar.getByTestId("refine-category-toggle"),
                ).toHaveCount(0);
                await expect(
                    sidebar.getByTestId("number-filter-min-refine-grabs"),
                ).toHaveCount(0);
            }
            await expectVisualGeometry(page, {
                region: `columns-hidden-${viewport}`,
                locator: table,
            });
            await page.screenshot({
                path: visualEvidencePath(
                    "F-SEARCH-RESULTS",
                    `columns-hidden-${viewport}`,
                ),
            });

            // Persisted.
            await expectStoredUserPreferences(page, "searchResults", {
                showCategoryColumn: false,
                showDetailsColumn: false,
            });
            await page.reload();
            await search();
            await expect(
                table.locator('td[data-label="Category"]'),
            ).toHaveCount(0);
            await expect(table.locator('td[data-label="Details"]')).toHaveCount(
                0,
            );
            await expect(table.locator("colgroup > col")).toHaveCount(6);
            expect(await noHorizontalScroll()).toBe(true);
            expect(await displayOptionChecked(page, "Category")).toBe(false);
            expect(await displayOptionChecked(page, "Details")).toBe(false);
        }
    });

    // FM-201 (owner request, 2026-09-27): with the movie quality indicator on
    // and rated results loaded, the badge moves into its own column left of
    // Title -- sortable, unrated results last in both directions -- and the
    // refine surface gains a "Quality rating" range between the Quality
    // quick filters and "Title contains".
    test("should show the movie quality rating as a sortable, filterable column at both evidence viewports", async ({
        hydra,
        page,
    }) => {
        const config = await hydra.getConfig();
        const searching = config.searching as Record<string, unknown>;
        const indicatorBefore = searching.showMovieQualityIndicator;
        searching.showMovieQualityIndicator = true;
        await hydra.saveConfig(config);
        const now = Math.floor(Date.now() / 1_000);
        const fixture: [string, number | undefined][] = [
            ["mid", 5],
            ["unrated-a", undefined],
            ["top", 10],
            ["low", 2],
            ["unrated-b", undefined],
        ];
        await page.route("**/internalapi/search", (route) =>
            route.fulfill({
                json: {
                    searchResults: fixture.map(([id, rating], index) => ({
                        searchResultId: `quality-${id}`,
                        title: `Quality.Column.Example.${id}.2024.1080p.WEB-DL.x264`,
                        indexer: "Alpha",
                        category: "Movies",
                        grabs: 3,
                        size: 700 * 1024 * 1024,
                        epoch: now - (index + 1) * 86_400,
                        age: `${index + 1}d`,
                        downloadType: "NZB",
                        ...(rating === undefined
                            ? {}
                            : {
                                  qualityRating: rating,
                                  qualityWarnings: ["[QUALITY] 1080p WEB-DL"],
                              }),
                    })),
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Alpha",
                            wasSuccessful: true,
                            didSearch: true,
                            responseTime: 400,
                            numberOfFoundResults: fixture.length,
                            numberOfAvailableResults: fixture.length,
                            totalResultsKnown: true,
                            hasMoreResults: false,
                        },
                    ],
                    indexerLimitWarnings: [],
                    rejectedReasonsMap: {},
                    notPickedIndexersWithReason: {},
                    numberOfAvailableResults: fixture.length,
                    numberOfRejectedResults: 0,
                    numberOfProcessedResults: fixture.length,
                    numberOfAcceptedResults: fixture.length,
                    offset: 0,
                    limit: 100,
                },
            }),
        );
        const table = page.getByTestId("search-results-table");
        const rowIds = () =>
            table
                .getByTestId("search-result-row")
                .evaluateAll((rows) =>
                    rows.map((row) =>
                        (row.getAttribute("data-result-id") ?? "").replace(
                            "quality-",
                            "",
                        ),
                    ),
                );
        const noHorizontalScroll = () =>
            page.evaluate(
                () =>
                    document.documentElement.scrollWidth <=
                    document.documentElement.clientWidth,
            );

        try {
            for (const viewport of ["desktop", "mobile"] as const) {
                const mobile = viewport === "mobile";
                await prepareVisualEvidence(page, viewport, async () => {
                    await clearUserPreferences(page);
                    await page.goto("/");
                    await page
                        .getByTestId("search-query")
                        .fill("quality column");
                    await page.getByTestId("search-submit").click();
                    await expect(
                        page.getByTestId("search-status-modal"),
                    ).toBeHidden();
                    await expect(table).toBeVisible();
                });

                // The column: first after the checkbox, one badge per rated
                // result in its own cell, none left in a Title cell.
                await expect(table.locator("colgroup > col")).toHaveCount(9);
                expect(
                    await table
                        .locator("colgroup > col")
                        .evaluateAll((cols) =>
                            cols
                                .slice(0, 3)
                                .map((col) => col.getAttribute("data-column")),
                        ),
                ).toEqual(["select", "quality", "title"]);
                const badges = table.getByTestId("search-result-quality-badge");
                await expect(badges).toHaveText(["5", "10", "2"]);
                await expect(
                    table.locator(
                        'td[data-label="Quality"] [data-testid="search-result-quality-badge"]',
                    ),
                ).toHaveCount(3);
                await expect(
                    table.locator(
                        '[data-testid="search-result-title"] [data-testid="search-result-quality-badge"]',
                    ),
                ).toHaveCount(0);
                await expect(
                    table.locator('td[data-label="Quality"]'),
                ).toHaveCount(5);
                expect(await noHorizontalScroll()).toBe(true);
                await page.screenshot({
                    path: visualEvidencePath(
                        "F-SEARCH-RESULTS",
                        `quality-column-${viewport}`,
                    ),
                });

                if (mobile) {
                    // The stacked card labels the line "Quality".
                    const firstCell = table
                        .locator('td[data-label="Quality"]')
                        .first();
                    expect(
                        await firstCell.evaluate(
                            (cell) =>
                                getComputedStyle(cell, "::before").content,
                        ),
                    ).toBe('"Quality"');
                    await expect(
                        firstCell.getByTestId("search-result-quality-badge"),
                    ).toBeVisible();

                    // The phone sort menu offers the column first.
                    await page.getByTestId("results-sort-toggle").click();
                    const menu = page.getByTestId("results-sort-menu");
                    await expect(
                        menu.getByRole("menuitemradio").first(),
                    ).toHaveText("Quality rating");
                    await captureVisualRegion(
                        menu,
                        "F-SEARCH-SORT-FILTER",
                        "quality-sort-menu-mobile",
                    );
                    await page
                        .getByTestId("results-sort-column-quality")
                        .click();
                    await expect(menu).toHaveCount(0);
                } else {
                    // The header: an icon in the sort button, named and
                    // tooltipped "Quality rating".
                    const header = page.getByTestId("sort-quality");
                    await expect(header).toHaveAccessibleName("Quality rating");
                    // An icon, not text (MUI names the glyph's test id only
                    // in development builds).
                    await expect(header.locator("svg")).toBeVisible();
                    await expect(header).toHaveText("");
                    await header.hover();
                    await expect(page.getByRole("tooltip")).toHaveText(
                        "Quality rating",
                    );
                    await page.screenshot({
                        path: visualEvidencePath(
                            "F-SEARCH-RESULTS",
                            "quality-header-tooltip-desktop",
                        ),
                    });
                    await page.mouse.move(0, 0);
                    await expect(page.getByRole("tooltip")).toHaveCount(0);
                    await header.click();
                }

                // Best first, unrated last; then ascending, unrated still
                // last.
                await expect
                    .poll(rowIds)
                    .toEqual(["top", "mid", "low", "unrated-a", "unrated-b"]);
                if (mobile) {
                    await page.getByTestId("results-sort-toggle").click();
                    await page
                        .getByTestId("results-sort-direction-asc")
                        .click();
                } else {
                    await expect(
                        page.getByTestId("sort-quality"),
                    ).toHaveAttribute("data-sort-direction", "desc");
                    await expect(
                        page.getByTestId("sort-quality"),
                    ).toHaveAccessibleName("Quality rating (descending)");
                    // FM-201's track: the header with its sort glyph, and the
                    // widest badge ("10"), each with the cell's own paddings,
                    // fit the track the column was given.
                    const fit = await table.evaluate((element) => {
                        const header = element.querySelector<HTMLElement>(
                            'th[data-label="Quality rating"]',
                        )!;
                        const button = header.querySelector<HTMLElement>(
                            '[data-testid="sort-quality"]',
                        )!;
                        const padding = (cell: HTMLElement) => {
                            const style = getComputedStyle(cell);
                            return (
                                parseFloat(style.paddingLeft) +
                                parseFloat(style.paddingRight)
                            );
                        };
                        // The icon and the sort glyph; MUI's ripple layer is
                        // an absolutely positioned child as wide as the
                        // button and takes no room of its own.
                        const content = [...button.children].filter(
                            (child) =>
                                !child.classList.contains(
                                    "MuiTouchRipple-root",
                                ),
                        );
                        const buttonContent = content.reduce(
                            (sum, child) =>
                                sum + child.getBoundingClientRect().width,
                            0,
                        );
                        const buttonStyle = getComputedStyle(button);
                        const badges = [
                            ...element.querySelectorAll<HTMLElement>(
                                '[data-testid="search-result-quality-badge"]',
                            ),
                        ];
                        const widest = badges.reduce((best, badge) =>
                            badge.getBoundingClientRect().width >
                            best.getBoundingClientRect().width
                                ? badge
                                : best,
                        );
                        const glyph = button.querySelector<HTMLElement>(
                            'span[aria-hidden="true"]',
                        )!;
                        return {
                            track: header.getBoundingClientRect().width,
                            headerNeed:
                                buttonContent +
                                parseFloat(getComputedStyle(glyph).marginLeft) +
                                parseFloat(buttonStyle.paddingLeft) +
                                parseFloat(buttonStyle.paddingRight) +
                                padding(header),
                            badgeNeed:
                                widest.getBoundingClientRect().width +
                                padding(widest.closest("td")!),
                            widestBadge: widest.textContent,
                            headerFits:
                                header.scrollWidth <= header.clientWidth,
                        };
                    });
                    test.info().annotations.push({
                        type: "FM-201 quality track",
                        description: JSON.stringify(fit),
                    });
                    expect(fit.widestBadge).toBe("10");
                    expect(fit.headerFits).toBe(true);
                    expect(fit.headerNeed).toBeLessThanOrEqual(fit.track);
                    expect(fit.badgeNeed).toBeLessThanOrEqual(fit.track);
                    // Title pays for the column; recorded rather than held
                    // to FM-175's 340px floor, which the default column set
                    // keeps (see the FM-175 density test).
                    const density = await rowDensityGeometry(page);
                    test.info().annotations.push({
                        type: "FM-201 title content width",
                        description: String(density.titleContentWidth),
                    });
                    await page.getByTestId("sort-quality").click();
                    await expect(
                        page.getByTestId("sort-quality"),
                    ).toHaveAttribute("data-sort-direction", "asc");
                }
                await expect
                    .poll(rowIds)
                    .toEqual(["low", "mid", "top", "unrated-a", "unrated-b"]);

                // The refine section, after the Quality quick filters and
                // before "Title contains", docked and in the drawer alike.
                if (mobile) {
                    await page.getByTestId("refine-sidebar-toggle").click();
                } else {
                    await openRefineSidebar(page);
                }
                const sidebar = page.getByTestId("refine-sidebar");
                const minimum = sidebar.getByTestId(
                    "number-filter-min-refine-quality-rating",
                );
                await expect(minimum).toBeVisible();
                const top = async (
                    locator: import("@playwright/test").Locator,
                ) => (await locator.boundingBox())!.y;
                const quickFiltersTop = await top(
                    sidebar.getByTestId("refine-quality-filters"),
                );
                const rangeTop = await top(minimum);
                const titleTop = await top(
                    sidebar.getByTestId("refine-filter-title"),
                );
                expect(quickFiltersTop).toBeLessThan(rangeTop);
                expect(rangeTop).toBeLessThan(titleTop);
                await minimum.fill("5");
                await expect.poll(rowIds).toEqual(["mid", "top"]);
                await captureVisualRegion(
                    sidebar
                        .getByTestId("filter-toggle-refine-quality-rating")
                        .locator("xpath=.."),
                    "F-SEARCH-SORT-FILTER",
                    `quality-rating-refine-${viewport}`,
                );
                if (mobile) {
                    await page.getByTestId("refine-sidebar-close").click();
                    await expect(
                        page.getByTestId("refine-sidebar-drawer"),
                    ).toBeHidden();
                    // The toolbar badge counts the range as one filter.
                    await expect(
                        page.getByTestId("refine-sidebar-toggle").locator(".."),
                    ).toContainText("1");
                    await page.getByTestId("refine-sidebar-toggle").click();
                }
                await sidebar
                    .getByTestId("number-filter-clear-refine-quality-rating")
                    .click();
                await expect.poll(rowIds).toHaveLength(5);
                if (mobile) {
                    await page.getByTestId("refine-sidebar-close").click();
                }
                expect(await noHorizontalScroll()).toBe(true);
            }
        } finally {
            const restore = await hydra.getConfig();
            (
                restore.searching as Record<string, unknown>
            ).showMovieQualityIndicator = indicatorBefore;
            await hydra.saveConfig(restore);
        }
    });

    // FM paging: `main.resultsPageSize` (`MainConfig.java`, `SafeConfig.java`)
    // slices the title groups the results table renders into pages of that
    // size (`SearchResults.tsx`'s `pageOfGroups`). Off by default
    // (`baseConfig.yml`'s `resultsPageSize: null`), so `applyBaseline`'s
    // narrow `main` overlay never touches it and it has to be restored here,
    // not assumed to reset itself between tests the way the fields
    // `applyBaseline` does own already do.
    //
    // The five deterministic `uitest` titles (`environment.ts`) at a page
    // size of 2 give three pages -- [1,2], [3,4], [5] -- enough to exercise
    // first/middle/last without inventing a fixture of its own.
    test.describe("Results paging", () => {
        test.beforeEach(async ({hydra}) => {
            const config = await hydra.getConfig();
            (config.main as Record<string, unknown>).resultsPageSize = 2;
            await hydra.saveConfig(config);
        });

        test.afterEach(async ({hydra}) => {
            const config = await hydra.getConfig();
            (config.main as Record<string, unknown>).resultsPageSize = null;
            await hydra.saveConfig(config);
        });

        test("should page deterministic results with matching top and bottom pagers, keep the row count within the page size, scroll back under the sticky toolbar on a page change, and reset to page 1 on sort", async ({
            page,
        }) => {
            // Short enough that the five-result, two-per-page fixture still
            // overflows the viewport, so the scroll-back assertion below
            // proves something instead of starting and staying at
            // `scrollY === 0`.
            await page.setViewportSize({width: 1440, height: 600});
            // The `beforeEach` above sets `resultsPageSize` through the raw
            // config API, which the running page's live safe-config query
            // (ADR-0017) never sees -- only an app-driven save invalidates
            // it. A fresh navigation re-seeds it from the bootstrap the
            // server now embeds with the new value.
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await searchForResult(
                page,
                testEnvironment.uiTestQuery,
                testEnvironment.uiTestResultTitles[0],
            );

            const table = page.getByTestId("search-results-table");
            const topPager = page.getByTestId("results-pager-top");
            const bottomPager = page.getByTestId("results-pager-bottom");

            await expect(table.getByTestId("search-result-row")).toHaveCount(2);
            await expectVisibleResultTitles(
                page,
                testEnvironment.uiTestResultTitles.slice(0, 2),
            );
            await expect(topPager).toBeVisible();
            await expect(bottomPager).toBeVisible();
            await expect(
                topPager.getByRole("button", {name: "Page 1"}),
            ).toHaveAttribute("aria-current", "page");
            await expect(
                bottomPager.getByRole("button", {name: "Page 1"}),
            ).toHaveAttribute("aria-current", "page");

            // Scroll well past the sticky toolbar before navigating from the
            // bottom pager, so the page-change handler has somewhere to
            // scroll back from.
            await page.evaluate(() =>
                window.scrollTo(0, document.documentElement.scrollHeight),
            );
            const scrolledAwayY = await page.evaluate(() => window.scrollY);
            expect(scrolledAwayY).toBeGreaterThan(0);

            await bottomPager
                .getByRole("button", {name: "Go to page 2"})
                .click();
            await expectVisibleResultTitles(
                page,
                testEnvironment.uiTestResultTitles.slice(2, 4),
            );
            await expect(
                bottomPager.getByRole("button", {name: "Page 2"}),
            ).toHaveAttribute("aria-current", "page");
            await expect(
                topPager.getByRole("button", {name: "Page 2"}),
            ).toHaveAttribute("aria-current", "page");

            // The page change scrolls the table's top back into view under
            // the sticky toolbar rather than leaving the reader down at the
            // bottom pager.
            await expect
                .poll(() => page.evaluate(() => window.scrollY))
                .toBeLessThan(scrolledAwayY);
            const toolbarBottom = await page
                .getByTestId("results-toolbar")
                .evaluate((element) => element.getBoundingClientRect().bottom);
            const tableTop = await table.evaluate(
                (element) => element.getBoundingClientRect().top,
            );
            expect(tableTop).toBeGreaterThanOrEqual(toolbarBottom - 1);
            expect(tableTop).toBeLessThan(600);

            // The top pager's own "Next page" advances the same state.
            await topPager.getByRole("button", {name: "Next page"}).click();
            await expectVisibleResultTitles(
                page,
                testEnvironment.uiTestResultTitles.slice(4),
            );
            await expect(
                topPager.getByRole("button", {name: "Page 3"}),
            ).toHaveAttribute("aria-current", "page");

            // Sorting invalidates the current page's contents, so it resets
            // to page 1 (`SearchResults.tsx`'s `pageResetKey`).
            await page.getByTestId("sort-title").click();
            await expect(
                topPager.getByRole("button", {name: "Page 1"}),
            ).toHaveAttribute("aria-current", "page");
            await expect(table.getByTestId("search-result-row")).toHaveCount(2);
        });

        test("should hide the top pager and fit the bottom pager without horizontal scroll at a 390px viewport", async ({
            page,
        }) => {
            await page.setViewportSize({width: 390, height: 844});
            // See the note in the previous test: the live safe-config query
            // only refetches after an app-driven save, so this navigates
            // again to pick up the `beforeEach`'s raw-API change.
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await searchForResult(
                page,
                testEnvironment.uiTestQuery,
                testEnvironment.uiTestResultTitles[0],
            );

            // FM-181: below 768px the compact top pager never mounts at all
            // (`SearchResults.tsx`'s `!refineSurfaceCompact` guard); paging
            // lives only in the bottom strip there.
            await expect(page.getByTestId("results-pager-top")).toHaveCount(0);
            const bottomPager = page.getByTestId("results-pager-bottom");
            await expect(bottomPager).toBeVisible();

            expect(
                await page.evaluate(
                    () =>
                        document.scrollingElement !== null &&
                        document.scrollingElement.scrollWidth <=
                            document.scrollingElement.clientWidth,
                ),
            ).toBe(true);
        });

        // #1110: with a realistic page size the page change left the reader
        // at the bottom. The scroll itself happened, but the virtualizer
        // measured the new page's rows before it saw the scroll event, took
        // every row for one above its stale, deep offset and "compensated"
        // the scroll back down. The five-title fixture above is too short to
        // show it, so this routes 200 distinct titles at 50 per page.
        test("should keep the table top in view after a page change from the bottom of a long page", async ({
            hydra,
            page,
        }) => {
            const config = await hydra.getConfig();
            (config.main as Record<string, unknown>).resultsPageSize = 50;
            await hydra.saveConfig(config);
            const now = Math.floor(Date.now() / 1_000);
            const titles = Array.from(
                {length: 200},
                (_, index) =>
                    `Long Page Result ${String(index + 1).padStart(3, "0")}`,
            );
            await page.route("**/internalapi/search", (route) =>
                route.fulfill({
                    json: {
                        searchResults: titles.map((title, index) => ({
                            age: `${index} days`,
                            category: "Movies",
                            downloadType: "NZB",
                            epoch: now - index * 86_400,
                            indexer: "Alpha",
                            searchResultId: `long-page-${index}`,
                            size: (index + 1) * 1024 * 1024,
                            title,
                        })),
                        indexerLimitWarnings: [],
                        indexerSearchMetaDatas: [
                            {indexerName: "Alpha", wasSuccessful: true},
                        ],
                        notPickedIndexersWithReason: {},
                        numberOfAvailableResults: 200,
                        numberOfRejectedResults: 0,
                        rejectedReasonsMap: {},
                    },
                }),
            );
            await page.setViewportSize({width: 1440, height: 800});
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await page.getByTestId("search-query").fill("long page");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            const table = page.getByTestId("search-results-table");
            await expect(table).toBeVisible();
            const bottomPager = page.getByTestId("results-pager-bottom");

            await page.evaluate(() =>
                window.scrollTo(0, document.documentElement.scrollHeight),
            );
            // Page 1's last row is only mounted once the virtualizer has
            // processed the scroll -- the state the reader is in, and the one
            // that holds the deep offset the defect jumped back to.
            await expect(
                table.locator(
                    `[data-testid="search-result-row"][data-result-title="${titles[49]}"]`,
                ),
            ).toBeInViewport();
            // A reader pauses before paging; the virtualizer only treats the
            // scroll as finished after its 150ms `isScrollingResetDelay`, and
            // the defect needs that settled state. Clicking while it still
            // counted as scrolling hid the defect.
            await page.waitForTimeout(300);
            const scrolledAwayY = await page.evaluate(() => window.scrollY);

            await bottomPager
                .getByRole("button", {name: "Go to page 2"})
                .click();
            await expect(
                bottomPager.getByRole("button", {name: "Page 2"}),
            ).toHaveAttribute("aria-current", "page");

            // The first row of page 2 sits right under the sticky chrome and
            // stays there once the new rows have been measured.
            const firstRow = table.locator(
                `[data-testid="search-result-row"][data-result-title="${titles[50]}"]`,
            );
            await expect(firstRow).toBeInViewport();
            await page.waitForTimeout(500);
            await expect(firstRow).toBeInViewport();
            await expect(firstRow).toBeInViewport();
            expect(await page.evaluate(() => window.scrollY)).toBeLessThan(
                scrolledAwayY / 2,
            );

            // #1110's second half: a far page is one pick away. Four pages
            // fit the wide run without an ellipsis, so this needs more.
            await expect(page.getByTestId("results-page-select")).toHaveCount(
                0,
            );
        });

        test("should jump to a far page through the page select", async ({
            hydra,
            page,
        }) => {
            const config = await hydra.getConfig();
            (config.main as Record<string, unknown>).resultsPageSize = 10;
            await hydra.saveConfig(config);
            const titles = Array.from(
                {length: 200},
                (_, index) =>
                    `Jump Page Result ${String(index + 1).padStart(3, "0")}`,
            );
            await page.route("**/internalapi/search", (route) =>
                route.fulfill({
                    json: {
                        searchResults: titles.map((title, index) => ({
                            age: `${index} days`,
                            category: "Movies",
                            downloadType: "NZB",
                            epoch: 1_700_000_000 - index * 86_400,
                            indexer: "Alpha",
                            searchResultId: `jump-page-${index}`,
                            size: (index + 1) * 1024 * 1024,
                            title,
                        })),
                        indexerLimitWarnings: [],
                        indexerSearchMetaDatas: [
                            {indexerName: "Alpha", wasSuccessful: true},
                        ],
                        notPickedIndexersWithReason: {},
                        numberOfAvailableResults: 200,
                        numberOfRejectedResults: 0,
                        rejectedReasonsMap: {},
                    },
                }),
            );
            await page.setViewportSize({width: 1440, height: 800});
            await page.goto("/");
            await dismissWelcomeDialog(page);
            await page.getByTestId("search-query").fill("jump page");
            await page.getByTestId("search-submit").click();
            await expect(page.getByTestId("search-status-modal")).toBeHidden();
            const bottomPager = page.getByTestId("results-pager-bottom");

            // The wide run: two boundary pages, two siblings each side.
            await expect(
                bottomPager.getByRole("button", {
                    name: "Go to page 2",
                    exact: true,
                }),
            ).toBeVisible();
            await expect(
                bottomPager.getByRole("button", {
                    name: "Go to page 19",
                    exact: true,
                }),
            ).toBeVisible();

            await page.getByRole("combobox", {name: "Jump to page"}).click();
            await page.getByRole("option", {name: "14", exact: true}).click();
            await expect(
                bottomPager.getByRole("button", {name: "Page 14", exact: true}),
            ).toHaveAttribute("aria-current", "page");
            await expect(
                page
                    .getByTestId("search-results-table")
                    .locator(
                        `[data-testid="search-result-row"][data-result-title="${titles[130]}"]`,
                    ),
            ).toBeInViewport();

            // The phone keeps one of each, and the select wraps under the
            // strip rather than widening the page.
            await page.setViewportSize({width: 390, height: 844});
            await expect(page.getByTestId("results-pager-top")).toHaveCount(0);
            await expect(
                bottomPager.getByRole("button", {
                    name: "Go to page 2",
                    exact: true,
                }),
            ).toHaveCount(0);
            await expect(
                page.getByRole("combobox", {name: "Jump to page"}),
            ).toBeVisible();
            expect(
                await page.evaluate(
                    () =>
                        document.scrollingElement !== null &&
                        document.scrollingElement.scrollWidth <=
                            document.scrollingElement.clientWidth,
                ),
            ).toBe(true);
        });
    });
});

// FM-177: the checked-in cover image every routed `artworks.thetvdb.com`
// request is answered with, so the rendering never depends on reaching that
// host. Resolved from the spec's own location rather than the working
// directory, which Playwright would otherwise resolve a relative path against.
function coverFixturePath(): string {
    return path.join(path.dirname(test.info().file), "fixtures", "cover.png");
}

// FM-177: the results table clipped to what is actually on screen. A `movies`
// search returns a hundred rows, so an element screenshot of the whole table
// is a strip tens of thousands of pixels tall that shows nothing a reviewer
// can read; this is the same viewport clip `captureCompactRows` takes, for the
// same reason.
async function captureResultsViewport(
    page: import("@playwright/test").Page,
    region: string,
): Promise<void> {
    const table = page.getByTestId("search-results-table");
    const box = await table.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (!box || !viewport) {
        throw new Error("Table requires deterministic geometry");
    }
    await page.screenshot({
        clip: {
            height: Math.min(box.height, viewport.height - box.y),
            width: Math.min(box.width, viewport.width - box.x),
            x: box.x,
            y: box.y,
        },
        path: visualEvidencePath("F-SEARCH-RESULTS", region),
    });
}

// FM-177: the rendered height of every currently mounted result row.
async function rowHeights(
    page: import("@playwright/test").Page,
): Promise<number[]> {
    return page
        .getByTestId("search-result-row")
        .evaluateAll((rows) =>
            rows.map((row) => Math.round(row.getBoundingClientRect().height)),
        );
}

// FM-176: what occupies one row's expand slots, in render order -- a
// control's accessible name, or "spacer" for the invisible placeholder that
// reserves the same box.
async function expandSlotsOf(
    page: import("@playwright/test").Page,
    title: string,
): Promise<string[]> {
    return resultRow(page, title)
        .first()
        .getByTestId("search-result-title")
        .evaluate((cell) =>
            [...cell.querySelectorAll(".MuiIconButton-root")].map((button) =>
                button.getAttribute("data-testid") ===
                "search-result-expand-spacer"
                    ? "spacer"
                    : (button.getAttribute("aria-label") ?? ""),
            ),
        );
}

// The x of each of one row's expand slots, relative to its own title cell, so
// the numbers are comparable across rows at different nesting levels.
async function expandSlotOffsets(
    page: import("@playwright/test").Page,
    title: string,
): Promise<number[]> {
    return resultRow(page, title)
        .first()
        .getByTestId("search-result-title")
        .evaluate((cell) =>
            [...cell.querySelectorAll(".MuiIconButton-root")].map((button) =>
                Math.round(
                    button.getBoundingClientRect().x -
                        cell.getBoundingClientRect().x,
                ),
            ),
        );
}

async function expectNfoState(
    page: import("@playwright/test").Page,
    title: string,
    expected: {enabled: boolean; tooltip: string},
): Promise<void> {
    const action = resultRow(page, title).getByTestId("result-nfo");
    await expect(action).toBeVisible();
    if (expected.enabled) {
        await expect(action).toBeEnabled();
    } else {
        await expect(action).toBeDisabled();
    }
    // The tooltip text is also the control's accessible name, so it is
    // assertable without hovering.
    await expect(action).toHaveAccessibleName(`${expected.tooltip}: ${title}`);
}

/**
 * One search response carrying the fields the mock indexers never send:
 * a `source` (the Binsearch query's input) plus a full set of Details counts.
 */
async function mockSourcedResult(
    page: import("@playwright/test").Page,
): Promise<void> {
    await page.route("**/internalapi/search", (route) =>
        route.fulfill({
            json: {
                searchResults: [
                    {
                        searchResultId: "sourced",
                        title: "Sourced Result",
                        indexer: "One",
                        category: "TV",
                        downloadType: "NZB",
                        source: "alt.binaries.test",
                        grabs: 12000,
                        seeders: 4,
                        peers: 9,
                        hasNfo: "MAYBE",
                    },
                ],
                indexerSearchMetaDatas: [
                    {indexerName: "One", wasSuccessful: true},
                ],
                indexerLimitWarnings: [],
                rejectedReasonsMap: {},
                notPickedIndexersWithReason: {},
                numberOfAvailableResults: 1,
                numberOfRejectedResults: 0,
            },
        }),
    );
}

/**
 * Serves the React shell with `maySeeDetailsDl` flipped to false. The flag is
 * server-rendered into the shell (`templates/react.html`), and this shared
 * instance runs without authentication, so the server itself always reports
 * true; rewriting the served document is the one way to exercise the
 * restricted session without reconfiguring authentication for every other
 * spec that shares the instance.
 */
async function withRestrictedDetailsBootstrap(
    page: import("@playwright/test").Page,
): Promise<{applied: () => boolean; servedBootstrap: () => string}> {
    let applied = false;
    let servedBootstrap = "(the shell was never requested)";
    await page.route(
        (url) => url.pathname === "/",
        async (route) => {
            const response = await route.fetch();
            const body = await response.text();
            servedBootstrap =
                /__NZBHYDRA_BOOTSTRAP__.*/.exec(body)?.[0]?.slice(0, 400) ??
                body.slice(0, 400);
            const restricted = body.replace(
                /"maySeeDetailsDl"\s*:\s*true/,
                '"maySeeDetailsDl":false',
            );
            applied = applied || restricted !== body;
            await route.fulfill({response, body: restricted});
        },
    );
    return {applied: () => applied, servedBootstrap: () => servedBootstrap};
}

// The results table header row's height at 1280x800, measured against the
// clean `89286c376` baseline (FM-044's commit) while FM-034's inline
// per-column-header filter controls were still rendered. FM-045 removes them
// and drops the header cells' 16px vertical padding to the body cells' 6px,
// so the simplified header must measure below this.
const BASELINE_HEADER_ROW_HEIGHT_DESKTOP = 63.25;

async function openRefineSidebar(
    page: import("@playwright/test").Page,
): Promise<void> {
    const toggle = page.getByTestId("refine-sidebar-toggle");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
        await toggle.click();
    }
    await expect(page.getByTestId("refine-filter-title")).toBeVisible();
}

// One Category/Indexer toggle row, addressed by the value it filters on.
function refineOption(
    page: import("@playwright/test").Page,
    testId: string,
    value: string,
): import("@playwright/test").Locator {
    return page.locator(
        `[data-testid="${testId}"][data-filter-value="${value}"]`,
    );
}

// FM-041's display-options popover. `data-testid` queries rather than role
// queries wherever the drawer or the popover is open, because MUI marks the
// rest of the document `aria-hidden` while a modal surface is open.
async function openDisplayOptions(
    page: import("@playwright/test").Page,
): Promise<void> {
    const toggle = page.getByTestId("display-options-toggle");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
        await toggle.click();
    }
    await expect(page.getByTestId("display-options")).toBeVisible();
}

async function closeDisplayOptions(
    page: import("@playwright/test").Page,
): Promise<void> {
    const toggle = page.getByTestId("display-options-toggle");
    if ((await toggle.getAttribute("aria-expanded")) === "true") {
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("display-options")).toHaveCount(0);
    }
}

function displayOptionsPaper(
    page: import("@playwright/test").Page,
): import("@playwright/test").Locator {
    return page
        .getByTestId("display-options")
        .locator('xpath=ancestor::*[contains(@class,"MuiPaper-root")][1]');
}

// The mock's display-options popover surface: `#2a3133` and at least its
// 220px minimum width, fully inside the viewport with no page horizontal
// overflow. FM-054 (ADR-0014): the popover no longer pins the mock's own
// 11px radius literal -- that value moved out of feature code entirely, and
// the popover now renders at the theme's shared raised-`Paper` radius
// (`app/theme.ts`'s `MuiPaper` override, 12px) rather than restating a
// bespoke one; ADR-0014 permits this kind of pixel deviation from the mock
// without justification.
async function expectDisplayMenuSurface(
    page: import("@playwright/test").Page,
): Promise<void> {
    const paper = displayOptionsPaper(page);
    const surface = await paper.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
            backgroundColor: style.backgroundColor,
            borderTopLeftRadius: style.borderTopLeftRadius,
        };
    });
    expect(surface.backgroundColor).toBe("rgb(42, 49, 51)");
    expect(surface.borderTopLeftRadius).toBe("12px");
    const box = await paper.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (!box || !viewport) {
        throw new Error("Display popover requires deterministic geometry");
    }
    expect(box.width).toBeGreaterThanOrEqual(220);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    await expectNoPageOverflow(page);
}

// One display-options entry's checked state, read with the popover reopened for
// the duration of the check and closed again afterwards, so no modal surface is
// left over the results.
async function displayOptionChecked(
    page: import("@playwright/test").Page,
    name: string,
): Promise<boolean> {
    await openDisplayOptions(page);
    const checked = await page
        .getByRole("checkbox", {name, exact: true})
        .isChecked();
    await closeDisplayOptions(page);
    return checked;
}

async function toggleDisplayOption(
    page: import("@playwright/test").Page,
    name: string,
): Promise<void> {
    await openDisplayOptions(page);
    await page.getByRole("checkbox", {name, exact: true}).click();
    await closeDisplayOptions(page);
}

// The "Show refine sidebar" entry closes the popover itself, so this one does
// not close it afterwards.
async function toggleRefineSurfaceFromMenu(
    page: import("@playwright/test").Page,
): Promise<void> {
    await openDisplayOptions(page);
    await page
        .getByRole("checkbox", {name: "Show refine sidebar", exact: true})
        .click();
    await expect(page.getByTestId("display-options")).toHaveCount(0);
}

// The compact-row density capture. Deliberately a viewport-clipped page
// screenshot rather than an element screenshot: at 1280x800 the results table's
// own minimum width (1320px plus the sidebar delta) exceeds the viewport, and it
// scrolls inside its own `overflowX: auto` wrapper, so `locator.screenshot()`
// yields an image whose right-hand columns are blank -- the same clipping defect
// FM-045's mobile-drawer capture is recorded as carrying. Clipping to the
// intersection of the table's box and the viewport captures exactly what the
// user actually sees at this viewport.
async function captureCompactRows(
    page: import("@playwright/test").Page,
): Promise<void> {
    const table = page.getByTestId("search-results-table");
    // With four rows the table's lower edge otherwise sits below the fold, so
    // the vertical clip would cut it as well.
    await table.scrollIntoViewIfNeeded();
    const box = await table.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (!box || !viewport) {
        throw new Error("Table requires deterministic geometry");
    }
    await page.screenshot({
        clip: {
            height: Math.min(box.height, viewport.height - box.y),
            width: Math.min(box.width, viewport.width - box.x),
            x: box.x,
            y: box.y,
        },
        path: visualEvidencePath("F-SEARCH-RESULTS", "compact-rows-desktop"),
    });
}

async function refineSurfaceMetrics(
    page: import("@playwright/test").Page,
): Promise<{gap: number; sidebarWidth: number; tableWidth: number}> {
    const [sidebarBox, tableBox] = await Promise.all([
        page.getByTestId("refine-sidebar").boundingBox(),
        page.getByTestId("search-results-table").boundingBox(),
    ]);
    expect(sidebarBox).not.toBeNull();
    expect(tableBox).not.toBeNull();
    if (!sidebarBox || !tableBox) {
        throw new Error("Sidebar and table require deterministic geometry");
    }
    return {
        gap: tableBox.x - (sidebarBox.x + sidebarBox.width),
        sidebarWidth: sidebarBox.width,
        tableWidth: tableBox.width,
    };
}

async function bodyCellPaddingY(
    page: import("@playwright/test").Page,
): Promise<{paddingBottom: string; paddingTop: string}> {
    return await page
        .getByTestId("search-result-row")
        .first()
        .getByTestId("search-result-title")
        .evaluate((element) => {
            const style = getComputedStyle(element);
            return {
                paddingBottom: style.paddingBottom,
                paddingTop: style.paddingTop,
            };
        });
}

async function tableHeight(
    page: import("@playwright/test").Page,
): Promise<number> {
    return await page
        .getByTestId("search-results-table")
        .evaluate((element) => element.getBoundingClientRect().height);
}

/**
 * FM-175's rendered row density, read off the first result row and the header
 * row it has to align with.
 *
 * `checkboxOffset` and `titleStartOffset` are distances, not positions: the
 * row checkbox's box against the header checkbox's, and the title cell's
 * first child (an expand control, its hidden spacer, or the title text)
 * against the left edge of the "TITLE" label's own text. Both round to whole
 * pixels because sub-pixel drift on either side is not what this pins.
 */
async function rowDensityGeometry(
    page: import("@playwright/test").Page,
): Promise<{
    actionIconBox: number;
    actionIconGlyph: number;
    checkboxOffset: number;
    titleContentWidth: number;
    titleStartOffset: number;
}> {
    return await page
        .getByTestId("search-results-table")
        .evaluate((table: HTMLElement) => {
            const need = <T>(value: T | null, what: string): T => {
                if (value === null) {
                    throw new Error(`${what} is required for this measurement`);
                }
                return value;
            };
            const headerRow = need(
                table.querySelector("thead tr"),
                "the header row",
            );
            const headerCheckbox = need(
                headerRow.querySelector(".MuiCheckbox-root"),
                "the header checkbox",
            );
            const titleHeaderButton = need(
                headerRow.querySelector<HTMLElement>(
                    '[data-testid="sort-title"]',
                ),
                "the Title sort button",
            );
            const row = need(
                table.querySelector('[data-testid="search-result-row"]'),
                "a result row",
            );
            const rowCheckbox = need(
                row.querySelector('td[data-label="Select"] .MuiCheckbox-root'),
                "the row checkbox",
            );
            const titleCell = need(
                row.querySelector<HTMLElement>(
                    '[data-testid="search-result-title"]',
                ),
                "the title cell",
            );
            const titleFirstChild = need(
                need(
                    titleCell.querySelector(".MuiStack-root"),
                    "the title cell's stack",
                ).firstElementChild,
                "the title cell's first child",
            );
            const actionIcon = need(
                row.querySelector(
                    'td[data-label="Actions"] .MuiIconButton-root',
                ),
                "an action icon button",
            );
            const glyphWidth = (button: Element): number =>
                Math.round(
                    need(
                        button.querySelector("svg"),
                        "an icon glyph",
                    ).getBoundingClientRect().width,
                );
            const titleStyle = getComputedStyle(titleCell);
            return {
                actionIconBox: Math.round(
                    actionIcon.getBoundingClientRect().width,
                ),
                actionIconGlyph: glyphWidth(actionIcon),
                checkboxOffset: Math.round(
                    rowCheckbox.getBoundingClientRect().x -
                        headerCheckbox.getBoundingClientRect().x,
                ),
                titleContentWidth: Math.round(
                    titleCell.getBoundingClientRect().width -
                        parseFloat(titleStyle.paddingLeft) -
                        parseFloat(titleStyle.paddingRight),
                ),
                titleStartOffset: Math.round(
                    titleFirstChild.getBoundingClientRect().x -
                        (titleHeaderButton.getBoundingClientRect().x +
                            parseFloat(
                                getComputedStyle(titleHeaderButton).paddingLeft,
                            )),
                ),
            };
        });
}

async function expectNoTitleCellOverflow(
    page: import("@playwright/test").Page,
): Promise<void> {
    const titles = page.getByTestId("search-result-title");
    const count = await titles.count();
    expect(count).toBeGreaterThan(0);
    for (let index = 0; index < count; index++) {
        expect(
            await titles
                .nth(index)
                .evaluate(
                    (element) => element.scrollWidth <= element.clientWidth + 1,
                ),
        ).toBe(true);
    }
}

function resultRow(
    page: import("@playwright/test").Page,
    title: string,
): import("@playwright/test").Locator {
    return page.locator(
        `[data-testid="search-result-row"][data-result-title="${title}"]`,
    );
}

// The recency flag's two independent properties, plus the flagged row's own
// overflow state.
async function recencyTreatment(
    row: import("@playwright/test").Locator,
): Promise<{ageColor: string; noRowOverflow: boolean; stripe: string}> {
    return await row.evaluate((element) => {
        const ageCell = element.querySelector('td[data-label="Age"]');
        const firstCell = element.querySelector('td[data-label="Select"]');
        if (!ageCell || !firstCell) {
            throw new Error("Result row requires an age cell and a first cell");
        }
        return {
            ageColor: getComputedStyle(ageCell).color,
            noRowOverflow: element.scrollWidth <= element.clientWidth + 1,
            stripe: getComputedStyle(firstCell).boxShadow,
        };
    });
}

async function expectNoPageOverflow(
    page: import("@playwright/test").Page,
): Promise<void> {
    expect(
        await page
            .locator("html")
            .evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBe(true);
}

// FM-042: every `search-result-row`'s viewport-relative top/bottom edge in
// one batched `evaluate` (cheaper and simpler than a `boundingBox()` round
// trip per row for a 24-row fixture), used to check that no row renders
// above the sticky header's bottom edge and that several rows have scrolled
// out from under the sticky regions while others remain visible beneath
// them.
async function visibleRowRects(
    page: import("@playwright/test").Page,
): Promise<Array<{bottom: number; top: number}>> {
    return await page.evaluate(() =>
        Array.from(
            document.querySelectorAll('[data-testid="search-result-row"]'),
        ).map((row) => {
            const rect = row.getBoundingClientRect();
            return {bottom: rect.bottom, top: rect.top};
        }),
    );
}

// FM-042: a menu/popover opened while the page is scrolled renders fully
// within the viewport, above the sticky toolbar/header regions. Rather than
// asserting a z-index literal, the caller separately proves the stacking
// order by driving a real Playwright click through to a menu item -- an
// actionability check that fails if a higher-stacked sticky region actually
// covers the target.
async function expectMenuFullyInViewport(
    page: import("@playwright/test").Page,
    locator: import("@playwright/test").Locator,
): Promise<void> {
    const box = await locator.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (!box || !viewport) {
        throw new Error("Menu requires deterministic geometry");
    }
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
}

// FM-042 (ADR-0011): the re-proportioned `<colgroup>`'s own verification --
// every labelled header cell (the six sortable headers, measured on both the
// `<th>` and its sort `<button>`, plus the plain `Actions` header cell,
// where `target` is the cell itself since it has no separate inner
// shrink-to-content element) fits its full label with `scrollWidth <=
// clientWidth`, and its rendered text equals the expected full label (never
// silently truncated to something shorter). The unlabelled checkbox header
// is exempt, matching this task's Acceptance.
const HEADER_FIT_LABELS: Array<{
    column: string;
    label: string;
}> = [
    {column: "title", label: "Title"},
    {column: "indexer", label: "Indexer"},
    {column: "category", label: "Category"},
    {column: "size", label: "Size"},
    {column: "grabs", label: "Details"},
    {column: "epoch", label: "Age"},
];

async function measureHeaderFit(
    page: import("@playwright/test").Page,
): Promise<{
    cells: Array<{
        label: string;
        expectedLabel: string;
        text: string | null;
        cellScrollWidth: number;
        cellClientWidth: number;
        targetScrollWidth: number;
        targetClientWidth: number;
    }>;
    tableScrollWidth: number;
    tableClientWidth: number;
}> {
    return await page.evaluate((columns) => {
        const table = document.querySelector(
            '[data-testid="search-results-table"]',
        );
        if (!table) {
            throw new Error("search-results-table not found");
        }
        const cells = columns.map(({column, label}) => {
            const button = document.querySelector(
                `[data-testid="sort-${column}"]`,
            );
            const cell = button?.closest("th");
            if (!button || !cell) {
                throw new Error(`Header cell not found for column ${column}`);
            }
            return {
                label,
                // The default sort column (`epoch`/Age) renders its sort
                // arrow suffix (" ▲"/" ▼") even before any click, so the
                // full-label check below is "starts with the label", not
                // exact equality -- the arrow is additive, not a
                // replacement, and is covered by this component's existing
                // sort-indicator tests elsewhere.
                expectedLabel: label,
                text: button.textContent,
                cellScrollWidth: cell.scrollWidth,
                cellClientWidth: cell.clientWidth,
                targetScrollWidth: button.scrollWidth,
                targetClientWidth: button.clientWidth,
            };
        });
        const actionsCell = document.querySelector(
            'thead th[data-label="Actions"]',
        );
        if (!actionsCell) {
            throw new Error("Actions header cell not found");
        }
        cells.push({
            label: "Actions",
            expectedLabel: "Actions",
            text: actionsCell.textContent,
            cellScrollWidth: actionsCell.scrollWidth,
            cellClientWidth: actionsCell.clientWidth,
            targetScrollWidth: actionsCell.scrollWidth,
            targetClientWidth: actionsCell.clientWidth,
        });
        return {
            cells,
            tableScrollWidth: table.scrollWidth,
            tableClientWidth: table.clientWidth,
        };
    }, HEADER_FIT_LABELS);
}

async function expectSameClosedTableBox(
    page: import("@playwright/test").Page,
    expected: {width: number; x: number},
): Promise<void> {
    const box = await page.getByTestId("search-results-table").boundingBox();
    expect(box).not.toBeNull();
    if (!box) {
        throw new Error("Table requires deterministic geometry");
    }
    expect(box.width).toBe(expected.width);
    expect(box.x).toBe(expected.x);
    await expectNoPageOverflow(page);
}

async function headerRowHeight(
    page: import("@playwright/test").Page,
): Promise<number> {
    return await page
        .getByTestId("search-results-table")
        .locator("thead tr")
        .first()
        .evaluate((element) => element.getBoundingClientRect().height);
}

// FM-034's inline per-column-header filter popovers and the mobile-only
// toolbar filter rows they shared controls with are removed outright.
async function expectNoInlineFilterControls(
    page: import("@playwright/test").Page,
): Promise<void> {
    for (const selector of [
        '[data-testid^="header-filter-"]',
        '[data-testid*="-header-"]',
        '[data-testid="freetext-filter-title"]',
        '[data-testid="filter-toggle-indexer"]',
        '[data-testid="filter-toggle-category"]',
    ]) {
        await expect(page.locator(selector)).toHaveCount(0);
    }
}

async function searchForUiTestResults(
    page: import("@playwright/test").Page,
): Promise<void> {
    await searchForResult(
        page,
        testEnvironment.uiTestQuery,
        testEnvironment.uiTestResultTitles[0],
    );
    await expectVisibleResultTitles(page, testEnvironment.uiTestResultTitles);
}

async function expectVisibleResultTitles(
    page: import("@playwright/test").Page,
    expectedTitles: string[],
): Promise<void> {
    const rows = page
        .getByTestId("search-results-table")
        .getByTestId("search-result-row");
    await expect(rows).toHaveCount(expectedTitles.length);
    await expect
        .poll(() =>
            rows.evaluateAll((elements) =>
                elements.map((element) =>
                    element.getAttribute("data-result-title")!,
                ),
            ),
        )
        .toEqual(expectedTitles);
}

// FM-094: `waitForSortingOrFiltering` is gone with its two callers. It waited
// out legacy's `blockUI` overlay, which the React shell does not render at all.

async function mockGroupedResults(
    page: import("@playwright/test").Page,
): Promise<void> {
    await page.route("**/internalapi/search", (route) =>
        route.fulfill({
            json: {
                searchResults: [
                    {
                        searchResultId: "one",
                        title: "Example Show",
                        indexer: "One",
                        category: "TV",
                        hash: 1,
                        downloadType: "NZB",
                        downloadedAt: null,
                    },
                    {
                        searchResultId: "two",
                        title: "Example Show",
                        indexer: "Two",
                        category: "TV",
                        hash: 1,
                        downloadType: "NZB",
                        downloadedAt: null,
                    },
                    {
                        searchResultId: "three",
                        title: "Another Show",
                        indexer: "Three",
                        category: "TV",
                        hash: 2,
                        downloadType: "NZB",
                        downloadedAt: null,
                    },
                ],
                indexerSearchMetaDatas: [
                    {indexerName: "One", wasSuccessful: true},
                ],
                indexerLimitWarnings: [],
                rejectedReasonsMap: {},
                notPickedIndexersWithReason: {},
                numberOfAvailableResults: 3,
                numberOfRejectedResults: 0,
            },
        }),
    );
}

// FM-198: `mockGroupedResults`'s own shape, with two ungrouped results
// (distinct `hash`es, so each renders its own row) and one carrying a
// `downloadedAt`.
async function mockResultsWithDownloadedAt(
    page: import("@playwright/test").Page,
): Promise<void> {
    await page.route("**/internalapi/search", (route) =>
        route.fulfill({
            json: {
                searchResults: [
                    {
                        searchResultId: "one",
                        title: "Downloaded Release",
                        indexer: "One",
                        category: "TV",
                        hash: 1,
                        downloadType: "NZB",
                        downloadedAt: "2026-09-18T00:00:00Z",
                    },
                    {
                        searchResultId: "two",
                        title: "Fresh Release",
                        indexer: "Two",
                        category: "TV",
                        hash: 2,
                        downloadType: "NZB",
                        downloadedAt: null,
                    },
                ],
                indexerSearchMetaDatas: [
                    {indexerName: "One", wasSuccessful: true},
                ],
                indexerLimitWarnings: [],
                rejectedReasonsMap: {},
                notPickedIndexersWithReason: {},
                numberOfAvailableResults: 2,
                numberOfRejectedResults: 0,
            },
        }),
    );
}

// #1128: two title groups of two -- one whose head was downloaded, one where
// only the non-head member was -- and a single result.
async function mockResultsWithDownloadedGroupMembers(
    page: import("@playwright/test").Page,
): Promise<void> {
    const result = (
        searchResultId: string,
        title: string,
        epoch: number,
        downloadedAt: string | null,
    ) => ({
        searchResultId,
        title,
        indexer: searchResultId,
        category: "TV",
        epoch,
        age: "1d",
        downloadType: "NZB",
        downloadedAt,
    });
    await page.route("**/internalapi/search", (route) =>
        route.fulfill({
            json: {
                searchResults: [
                    result("a1", "Member Downloaded", 1_700_000_300, null),
                    result(
                        "a2",
                        "Member Downloaded",
                        1_700_000_000,
                        "2026-09-18T00:00:00Z",
                    ),
                    result(
                        "b1",
                        "Head Downloaded",
                        1_700_000_200,
                        "2026-09-18T00:00:00Z",
                    ),
                    result("b2", "Head Downloaded", 1_700_000_000, null),
                    result("c1", "Single Release", 1_700_000_100, null),
                ],
                indexerSearchMetaDatas: [
                    {indexerName: "a1", wasSuccessful: true},
                ],
                indexerLimitWarnings: [],
                rejectedReasonsMap: {},
                notPickedIndexersWithReason: {},
                numberOfAvailableResults: 5,
                numberOfRejectedResults: 0,
            },
        }),
    );
}

async function searchForGroupedResults(
    page: import("@playwright/test").Page,
): Promise<void> {
    await page.getByTestId("search-query").fill("grouped results");
    await page.getByTestId("search-submit").click();
    await expect(page.getByTestId("search-status-modal")).toBeHidden();
}

async function assertGroupExpansionAndBulkSelection(
    page: import("@playwright/test").Page,
): Promise<void> {
    const rows = page.getByTestId("search-result-row");
    await expect(rows).toHaveCount(2);
    // FM-176: "Show duplicate expand controls" gates the duplicate control
    // and defaults off, so this capability is reached through the display
    // option a user would flip first.
    await toggleDisplayOption(page, "Show duplicate expand controls");
    await page.getByRole("button", {name: "Expand duplicates"}).click();
    await expect(rows).toHaveCount(3);
    // FM-040 replaced the flat "Select all"/"Deselect all"/"Invert
    // selection" toolbar buttons this helper used to click directly with a
    // tri-state header checkbox plus an adjacent caret opening a
    // role="menu" carrying the same three actions (F-SEARCH-GROUP-
    // SELECTION); this helper is updated in step to keep exercising the
    // same real capability through its new entry point. Playwright's
    // default (desktop-sized) viewport keeps the header's copy
    // (header-selection-menu) visible; the toolbar's mobile-reachable copy
    // is exercised separately by this task's own dedicated visual-evidence
    // test at a mobile viewport.
    const selectionMenu = page.getByTestId("header-selection-menu");
    await selectionMenu
        .getByRole("button", {name: "Selection options"})
        .click();
    await page.getByRole("menuitem", {name: "Select all", exact: true}).click();
    await expect(rows.locator("input[type=checkbox]")).toHaveCount(3);
    await expect
        .poll(() =>
            rows
                .locator("input[type=checkbox]")
                .evaluateAll((inputs) =>
                    inputs.every(
                        (input) => (input as HTMLInputElement).checked,
                    ),
                ),
        )
        .toBe(true);
    await selectionMenu
        .getByRole("button", {name: "Selection options"})
        .click();
    await page.getByRole("menuitem", {name: "Invert selection"}).click();
    await expect
        .poll(() =>
            rows
                .locator("input[type=checkbox]")
                .evaluateAll((inputs) =>
                    inputs.every(
                        (input) => !(input as HTMLInputElement).checked,
                    ),
                ),
        )
        .toBe(true);
}
