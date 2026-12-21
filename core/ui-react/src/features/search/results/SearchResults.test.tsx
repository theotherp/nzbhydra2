import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import {createElement} from "react";
import type {MockedFunction} from "vitest";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import type {SafeConfig} from "../../../bootstrap";
import {SafeConfigContext} from "../../../bootstrap";
import {DialogProvider} from "../../../components/dialogs/DialogProvider";
import {ToastProvider} from "../../../components/toasts/ToastProvider";
import {userPreferences} from "../../../services/preferences/userPreferences";
import {
    stubMissingLocalStorage,
    stubNarrowViewport,
} from "../../../test/browserStubs";
import {SearchResults} from "./SearchResults";
import {FILTER_COMMIT_DELAY_MS} from "./useDebouncedFilterValue";

const {downloadActionsResults} = vi.hoisted(() => ({
    downloadActionsResults: [] as unknown[],
}));

// Records the `results` array `DownloadActions` is handed on each render, so a
// test can assert that a re-render which prunes nothing from the selection
// hands it the *same* array rather than a freshly filtered one. Deliberately
// transparent: the real component is rendered with the real props, so every
// other test in this file behaves exactly as it did without the wrapper.
vi.mock("./DownloadActions", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./DownloadActions")>();
    return {
        ...actual,
        DownloadActions: (
            props: Parameters<typeof actual.DownloadActions>[0],
        ) => {
            downloadActionsResults.push(props.results);
            return createElement(actual.DownloadActions, props);
        },
    };
});

const response = {
    searchResults: [],
    malformedResultCount: 0,
    indexerSearchMetaDatas: [],
    indexerLimitWarnings: [],
    rejectedReasonsMap: {},
    notPickedIndexersWithReason: {},
    numberOfAvailableResults: 0,
    numberOfRejectedResults: 0,
    pagingState: "partial" as const,
};

function renderResults(ui: React.ReactNode) {
    return render(
        <DialogProvider>
            <ToastProvider>{ui}</ToastProvider>
        </DialogProvider>,
    );
}

// The refine sidebar's free-text and numeric filter fields keep the typed
// value local and commit it into the shared `ResultFilters` state on a
// debounce, so the whole filter / sort / group / persist pipeline runs once
// per burst of typing instead of once per keystroke. A test that types into
// one and then asserts on the table has to let that pending commit land.
async function settleFilterCommits(): Promise<void> {
    await act(async () => {
        await new Promise((resolve) =>
            setTimeout(resolve, FILTER_COMMIT_DELAY_MS + 5),
        );
    });
}

describe("SearchResults", () => {
    afterEach(() => {
        delete window.__NZBHYDRA_BOOTSTRAP__;
    });

    it("should expose a disabled save action only for an executed search", async () => {
        const onSaveSearch = vi.fn().mockResolvedValue(undefined);
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    searchResults: [
                        {
                            searchResultId: "saved",
                            title: "Saved result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
                onSaveSearch={onSaveSearch}
            />,
        );
        const save = screen.getByRole("button", {name: "Save search"});
        fireEvent.click(save);
        expect(save).toBeEnabled();
        expect(onSaveSearch).toHaveBeenCalledTimes(1);
    });

    it("should render no-picked, all-failed, empty, warning, and rejected states", () => {
        const {rerender} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    notPickedIndexersWithReason: {Mock: "disabled"},
                }}
            />,
        );
        expect(
            screen.getByText("No indexers were picked for this search"),
        ).toBeVisible();
        rerender(
            <SearchResults
                data={{
                    ...response,
                    indexerSearchMetaDatas: [
                        {indexerName: "Mock", wasSuccessful: false},
                    ],
                }}
            />,
        );
        expect(screen.getByText(/Unable to search any indexer/)).toBeVisible();
        rerender(
            <SearchResults
                data={{
                    ...response,
                    indexerSearchMetaDatas: [
                        {indexerName: "Mock", wasSuccessful: true},
                    ],
                    indexerLimitWarnings: ["Near limit"],
                    numberOfRejectedResults: 2,
                }}
            />,
        );
        expect(
            screen.getByText("No results were found for this search"),
        ).toBeVisible();
        expect(screen.getByTestId("indexer-limit-warnings")).toBeVisible();
        // FM-055: the standalone `Rejected N results.` Alert is replaced by
        // the `results-rejected-trigger` inside `search-results-summary` (see
        // the dedicated test below), so no such Alert renders any more.
        expect(screen.queryByText(/^Rejected \d+ results\.$/)).toBeNull();

        // FM-055 review fix: the backend includes rejected items in
        // `numberOfAvailableResults`, so an all-rejected response reports it
        // as `> 0` -- the same value as `numberOfRejectedResults` here --
        // which means the "No results were found" Alert above does *not*
        // fire in this state either (it only fires at exactly 0). With no
        // loaded results and no such Alert, the rejection breakdown is the
        // only information on the page about what happened, so it must stay
        // reachable even though `hasResults` is false.
        rerender(
            <SearchResults
                data={{
                    ...response,
                    indexerSearchMetaDatas: [
                        {indexerName: "Mock", wasSuccessful: true},
                    ],
                    numberOfAvailableResults: 2,
                    numberOfRejectedResults: 2,
                    rejectedReasonsMap: {"Duplicate of another result": 2},
                }}
            />,
        );
        expect(
            screen.queryByText("No results were found for this search"),
        ).toBeNull();
        const allRejectedSummary = screen.getByTestId("search-results-summary");
        const allRejectedTrigger = within(allRejectedSummary).getByTestId(
            "results-rejected-trigger",
        );
        expect(allRejectedTrigger).toHaveTextContent("2 rejected");
        fireEvent.click(allRejectedTrigger);
        expect(
            within(screen.getByTestId("results-rejected-popover")).getByText(
                "Duplicate of another result",
            ),
        ).toBeVisible();
    });

    // FM-055: restores the rejection-reason parity legacy had on the same
    // summary badge (a click-triggered tooltip, `search-results.html:170-190`)
    // and React never rendered.
    it("should open the rejected-reason breakdown from the summary, sorted by count descending", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    numberOfRejectedResults: 98,
                    rejectedReasonsMap: {
                        "Forbidden word: x264": 13,
                        "Duplicate of another result": 61,
                        "Too small: 12 MB < 50 MB": 24,
                    },
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const summary = screen.getByTestId("search-results-summary");
        const trigger = within(summary).getByTestId("results-rejected-trigger");
        expect(trigger).toHaveTextContent("98 rejected");
        expect(trigger).toHaveAttribute("aria-expanded", "false");
        expect(
            screen.queryByTestId("results-rejected-popover"),
        ).not.toBeInTheDocument();

        fireEvent.click(trigger);
        expect(trigger).toHaveAttribute("aria-expanded", "true");
        const popover = screen.getByTestId("results-rejected-popover");
        expect(
            [...popover.querySelectorAll("li")].map((item) => item.textContent),
        ).toEqual([
            "61Duplicate of another result",
            "24Too small: 12 MB < 50 MB",
            "13Forbidden word: x264",
        ]);
    });

    it("should report an empty rejected-reason map without hiding the count", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    numberOfRejectedResults: 3,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(screen.getByTestId("results-rejected-trigger"));
        expect(
            within(screen.getByTestId("results-rejected-popover")).getByText(
                "No rejection reasons were reported.",
            ),
        ).toBeVisible();
    });

    it("should disable incomplete paging and report continuation failures without concurrent requests", async () => {
        const loadMore = vi.fn().mockRejectedValue(new Error("request failed"));
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    pagingState: "ready",
                    offset: 0,
                    limit: 1,
                    numberOfProcessedResults: 1,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "First result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: true,
                        },
                    ],
                }}
                onLoadMore={loadMore}
            />,
        );

        fireEvent.click(screen.getByRole("button", {name: "Load 1000 more"}));
        fireEvent.click(screen.getByRole("button", {name: /Loading more/}));
        await screen.findByRole("alert");
        expect(loadMore).toHaveBeenCalledOnce();
        expect(screen.getByText("request failed")).toBeVisible();
    });

    it("should render paging feedback and safe controls without valid result rows", async () => {
        const loadMore = vi.fn().mockRejectedValue(new Error("request failed"));
        const {rerender} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    pagingState: "partial",
                    malformedResultCount: 1,
                }}
                onLoadMore={loadMore}
            />,
        );

        expect(
            screen.getByText("1 malformed result entries were not displayed."),
        ).toBeVisible();
        expect(screen.getByText(/incomplete paging information/)).toBeVisible();
        expect(
            screen.getByRole("button", {name: "Load 1000 more"}),
        ).toBeDisabled();

        rerender(
            <SearchResults
                data={{
                    ...response,
                    pagingState: "ready",
                    offset: 0,
                    limit: 1,
                    numberOfProcessedResults: 1,
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Unknown total",
                            wasSuccessful: true,
                            hasMoreResults: true,
                            totalResultsKnown: false,
                        },
                    ],
                }}
                onLoadMore={loadMore}
            />,
        );
        fireEvent.click(screen.getByRole("button", {name: "Load 1000 more"}));
        expect(await screen.findByText("request failed")).toBeVisible();
        expect(loadMore).toHaveBeenCalledOnce();
    });

    it("should disable an initial zero paging cursor that claims more results", () => {
        const loadMore = vi.fn();
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    pagingState: "ready",
                    offset: 0,
                    limit: 0,
                    numberOfProcessedResults: 0,
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: true,
                        },
                    ],
                }}
                onLoadMore={loadMore}
            />,
        );

        expect(screen.getByRole("status")).toHaveTextContent(
            "returned none that could be shown",
        );
        const loadMoreButton = screen.getByRole("button", {
            name: "Load 1000 more",
        });
        expect(loadMoreButton).toBeDisabled();
        fireEvent.click(loadMoreButton);
        expect(loadMore).not.toHaveBeenCalled();
    });

    it("should explain rejected counts and reasons for an initial zero paging cursor", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    pagingState: "ready",
                    offset: 0,
                    limit: 0,
                    numberOfProcessedResults: 0,
                    numberOfRejectedResults: 7500,
                    rejectedReasonsMap: {"Wrong age": 7500},
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: true,
                        },
                    ],
                }}
                onLoadMore={vi.fn()}
            />,
        );

        expect(screen.getByRole("status")).toHaveTextContent(
            "None of the 7,500 results loaded from the indexers passed your filters, so the search stopped. Rejected: Wrong age (7,500). Try a more specific query",
        );
    });

    it("should preserve result selectors for valid entries", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        expect(screen.getByTestId("search-results-table")).toBeVisible();
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Result",
        );
    });

    it("should alert when malformed rows were skipped", () => {
        renderResults(
            <SearchResults data={{...response, malformedResultCount: 1}} />,
        );
        expect(
            screen.getByText("1 malformed result entries were not displayed."),
        ).toBeVisible();
    });

    it("should sort and filter rows with accessible controls", async () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Zulu WEB",
                            indexer: "One",
                            category: "Movies",
                            size: 5 * 1024 * 1024,
                            grabs: 3,
                            epoch: 1_700_000_000,
                            age: "2 days",
                        },
                        {
                            searchResultId: "2",
                            title: "Alpha BluRay",
                            indexer: "Two",
                            category: "TV",
                            size: 2 * 1024 * 1024,
                            seeders: 8,
                            epoch: 1_600_000_000,
                            age: "3 years",
                        },
                    ],
                }}
            />,
        );
        const titleSort = screen.getByTestId("sort-title");
        expect(titleSort).toHaveAttribute("data-sort-direction", "none");
        fireEvent.click(titleSort);
        expect(titleSort).toHaveAttribute("data-sort-direction", "asc");
        expect(titleSort).toHaveAttribute("aria-label", "Title (ascending)");
        expect(
            screen.getAllByTestId("search-result-title")[0],
        ).toHaveTextContent("Alpha BluRay");
        fireEvent.click(titleSort);
        expect(titleSort).toHaveAttribute("aria-label", "Title (descending)");
        fireEvent.click(titleSort);

        expandRefineSidebar();
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "!web"},
        });
        await settleFilterCommits();
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Alpha BluRay",
        );
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "/[/"},
        });
        await settleFilterCommits();
        expect(
            screen.queryByTestId("search-result-row"),
        ).not.toBeInTheDocument();

        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: ""},
        });
        await settleFilterCommits();
        expect(
            screen.getByTestId("number-filter-clear-refine-size"),
        ).toBeDisabled();
        fireEvent.change(screen.getByTestId("number-filter-min-refine-size"), {
            target: {value: "4"},
        });
        await settleFilterCommits();
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Zulu WEB",
        );
        expect(
            screen.getByTestId("number-filter-clear-refine-size"),
        ).toBeEnabled();
        fireEvent.click(screen.getByTestId("number-filter-clear-refine-size"));
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
        expect(
            screen.getByTestId("number-filter-clear-refine-size"),
        ).toBeDisabled();

        fireEvent.click(refineOption("refine-indexer-option", "One"));
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Alpha BluRay",
        );
    });

    // Maintenance (performance): the selected results are derived once and
    // reused, not filtered out of `data.searchResults` inline in the JSX --
    // the window virtualizer re-renders this component on every scroll offset
    // change, so an inline filter rescanned every loaded result and handed
    // `DownloadActions` (which filters it again) a new array per scroll frame.
    // The selection-pruning effect cooperates by returning the *same* `Set`
    // when a filter change prunes nothing, so the derivation is not
    // invalidated -- and neither is any other `selected`-keyed memo -- by an
    // update that changed no selection.
    it("should hand DownloadActions the same selected-results array across a filter change that prunes nothing", async () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha Movie WEB",
                            indexer: "One",
                            category: "Movies",
                            size: 5 * 1024 * 1024,
                            grabs: 3,
                            epoch: 1_700_000_000,
                            age: "2 days",
                        },
                        {
                            searchResultId: "2",
                            title: "Beta Movie BluRay",
                            indexer: "Two",
                            category: "TV",
                            size: 2 * 1024 * 1024,
                            seeders: 8,
                            epoch: 1_600_000_000,
                            age: "3 years",
                        },
                    ],
                }}
            />,
        );
        downloadActionsResults.length = 0;
        const rows = screen.getAllByTestId("search-result-row");
        fireEvent.click(within(rows[0]).getByRole("checkbox"));
        const selectedResults = downloadActionsResults.at(-1);
        expect(selectedResults).toHaveLength(1);

        expandRefineSidebar();
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "movie"},
        });
        await settleFilterCommits();

        // The filter kept both rows, so it pruned nothing from the selection.
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
        expect(within(rows[0]).getByRole("checkbox")).toBeChecked();
        expect(downloadActionsResults.at(-1)).toBe(selectedResults);
    });

    // #1124: the load order is the backend's order per "Load more" batch, so
    // an unsorted list restarts at every batch. Clicking a header must only
    // ever flip the direction, never remove the sort.
    it("should keep merged batches sorted however often the age header is clicked", () => {
        const now = Math.floor(Date.now() / 1000);
        const result = (id: string, hoursOld: number) => ({
            searchResultId: id,
            title: `Result ${id}`,
            indexer: "One",
            category: "Books",
            epoch: now - hoursOld * 3600,
            age: `${hoursOld}h`,
        });
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 4,
                    searchResults: [
                        // First batch, newest first.
                        result("a", 4),
                        result("b", 1800),
                        // Second batch, newest first again.
                        result("c", 5),
                        result("d", 900),
                    ],
                }}
            />,
        );
        const titles = () =>
            screen
                .getAllByTestId("search-result-title")
                .map((cell) => cell.textContent?.match(/Result (\w)/)?.[1]);
        const ageSort = screen.getByTestId("sort-epoch");
        expect(ageSort).toHaveAttribute("data-sort-direction", "desc");
        expect(titles()).toEqual(["a", "c", "d", "b"]);

        fireEvent.click(ageSort);
        expect(ageSort).toHaveAttribute("data-sort-direction", "asc");
        expect(titles()).toEqual(["b", "d", "c", "a"]);

        fireEvent.click(ageSort);
        expect(ageSort).toHaveAttribute("data-sort-direction", "desc");
        expect(titles()).toEqual(["a", "c", "d", "b"]);
    });

    it("should render no inline column-header filter control beside a sortable header", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Zulu WEB",
                            indexer: "One",
                            category: "Movies",
                            size: 5 * 1024 * 1024,
                            grabs: 3,
                            epoch: 1_700_000_000,
                            age: "2 days",
                        },
                        {
                            searchResultId: "2",
                            title: "Alpha BluRay",
                            indexer: "Two",
                            category: "TV",
                            size: 2 * 1024 * 1024,
                            seeders: 8,
                            epoch: 1_600_000_000,
                            age: "3 years",
                        },
                    ],
                }}
            />,
        );

        // FM-034's inline per-column-header filter popovers are removed
        // (ADR-0009: the refine-sidebar is the sole filter surface). No
        // `header-filter-*` or header-scoped `number-filter-*` control
        // survives anywhere in the tree.
        expect(
            document.querySelectorAll(
                '[data-testid^="header-filter-"], [data-testid*="-header-"]',
            ),
        ).toHaveLength(0);
        // Nor do the mobile-only toolbar filter rows the sidebar replaces.
        for (const testId of [
            "results-filters",
            "results-quick-filters",
            "freetext-filter-title",
            "filter-toggle-indexer",
            "filter-toggle-category",
            "number-filter-min-size",
            "number-filter-min-grabs",
            "number-filter-min-age",
        ]) {
            expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
        }

        // Each sortable header cell keeps exactly its sort button, its
        // aria-sort state, and its accessible name.
        for (const column of [
            "title",
            "indexer",
            "category",
            "size",
            "grabs",
            "epoch",
        ]) {
            const sort = screen.getByTestId(`sort-${column}`);
            const headerCell = sort.closest("th");
            expect(headerCell).not.toBeNull();
            // The default sort is epoch-descending, so only the accessible
            // sort state's presence is asserted here, not one fixed value.
            expect(headerCell).toHaveAttribute("aria-sort");
            expect(sort).toHaveAttribute("aria-label");
            expect(
                within(headerCell as HTMLElement).getAllByRole("button"),
            ).toHaveLength(1);
        }
    });

    it("should visibly sort every sortable column", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha",
                            indexer: "Beta",
                            category: "TV",
                            size: 5 * 1024 * 1024,
                            seeders: 10,
                            epoch: 3,
                        },
                        {
                            searchResultId: "2",
                            title: "Bravo",
                            indexer: "Alpha",
                            category: "Movies",
                            size: 2 * 1024 * 1024,
                            grabs: 3,
                            epoch: 1,
                        },
                        {
                            searchResultId: "3",
                            title: "Charlie",
                            indexer: "Gamma",
                            category: "Movies",
                            size: 7 * 1024 * 1024,
                            seeders: 7,
                            epoch: 2,
                        },
                    ],
                }}
            />,
        );

        for (const [column, direction, firstTitle] of [
            ["title", "asc", "Alpha"],
            ["indexer", "asc", "Bravo"],
            ["category", "asc", "Bravo"],
            ["size", "desc", "Charlie"],
            ["grabs", "desc", "Alpha"],
            ["epoch", "desc", "Alpha"],
        ]) {
            const sort = screen.getByTestId(`sort-${column}`);
            fireEvent.click(sort);
            expect(sort).toHaveAttribute("data-sort-direction", direction);
            expect(sort.getAttribute("aria-label")).toContain(
                `(${direction === "asc" ? "ascending" : "descending"})`,
            );
            expect(
                screen.getAllByTestId("search-result-title")[0],
            ).toHaveTextContent(firstTitle);
        }
    });

    it("should render configured preselected quick filters", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            safeConfig: {
                searching: {
                    showQuickFilterButtons: true,
                    customQuickFilterButtons: [
                        "Source:WEB=/webrip|web-dl|webdl/",
                        "Source:Blu-Ray=/bluray|blu-ray/",
                    ],
                    preselectQuickFilterButtons: ["custom|Source:WEB"],
                },
            },
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "WEB-DL release",
                            indexer: "One",
                            category: "Movies",
                        },
                        {
                            searchResultId: "2",
                            title: "BluRay release",
                            indexer: "Two",
                            category: "Movies",
                        },
                    ],
                }}
            />,
        );

        // The preselection already narrows the rows before any surface is
        // opened; the quick-filter controls themselves now live only in the
        // sidebar's Quality section (the mobile-only `results-quick-filters`
        // row is gone).
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "WEB-DL release",
        );
        expandRefineSidebar();
        expect(
            within(screen.getByTestId("refine-quality-filters")).getByRole(
                "button",
                {name: "WEB"},
            ),
        ).toHaveAttribute("aria-pressed", "true");
    });

    // A custom quick filter saved in Config -> Searching used to only reach
    // the sidebar after a full page reload: the available-buttons list read
    // the mount-time bootstrap snapshot instead of the live safe config
    // (`SafeConfigContext`) every other config-derived value here already
    // uses (ADR-0017).
    it("should offer a custom quick filter added to the live safe config after mount", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {baseUrl: "/"};
        const withResults = {
            ...response,
            numberOfAvailableResults: 1,
            searchResults: [
                {
                    searchResultId: "1",
                    title: "Release",
                    indexer: "One",
                    category: "Movies",
                },
            ],
        };
        const rendered = renderResults(
            <SafeConfigContext.Provider
                value={{searching: {showQuickFilterButtons: true}}}
            >
                <SearchResults data={withResults} />
            </SafeConfigContext.Provider>,
        );
        expandRefineSidebar();
        // No quick filter is configured yet, so the section is not there.
        expect(screen.queryByTestId("refine-quality-filters")).toBeNull();

        rendered.rerender(
            <DialogProvider>
                <ToastProvider>
                    <SafeConfigContext.Provider
                        value={{
                            searching: {
                                showQuickFilterButtons: true,
                                customQuickFilterButtons: ["test=test"],
                            },
                        }}
                    >
                        <SearchResults data={withResults} />
                    </SafeConfigContext.Provider>
                </ToastProvider>
            </DialogProvider>,
        );

        expect(
            within(screen.getByTestId("refine-quality-filters")).getByRole(
                "button",
                {name: "test"},
            ),
        ).toBeVisible();
    });

    it("should expand groups and support keyboard bulk and shift selection", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "Example release",
                            indexer: "One",
                            category: "TV",
                            hash: 1,
                        },
                        {
                            searchResultId: "two",
                            title: "Example release",
                            indexer: "Two",
                            category: "TV",
                            hash: 1,
                        },
                        {
                            searchResultId: "three",
                            title: "Other release",
                            indexer: "Three",
                            category: "TV",
                            hash: 2,
                        },
                    ],
                }}
            />,
        );
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
        toggleDuplicateControls();
        const expandDuplicates = screen.getByRole("button", {
            name: "Expand duplicates",
        });
        expandDuplicates.focus();
        fireEvent.keyDown(expandDuplicates, {key: "Enter"});
        const rows = screen.getAllByTestId("search-result-row");
        expect(rows).toHaveLength(3);
        // Scoped to each row's own checkbox: `getAllByRole("checkbox", {name:
        // /Select/})` would also match the header/toolbar tri-state
        // select-all checkboxes ("Select all visible results...").
        const checkboxes = rows.map((row) => within(row).getByRole("checkbox"));
        checkboxes[0].focus();
        fireEvent.keyDown(checkboxes[0], {code: "Space", key: " "});
        checkboxes[2].focus();
        fireEvent.keyDown(checkboxes[2], {
            code: "Space",
            key: " ",
            shiftKey: true,
        });
        expect(checkboxes).toHaveLength(3);
        checkboxes.forEach((checkbox) => expect(checkbox).toBeChecked());
        // Deselect via the header's tri-state checkbox/caret menu (FM-040),
        // which replaced the old flat "Deselect all" toolbar button.
        const headerMenu = screen.getByTestId("header-selection-menu");
        expect(
            within(headerMenu).getByRole("checkbox", {
                name: "Select all visible results",
            }),
        ).toBeChecked();
        fireEvent.click(
            within(headerMenu).getByRole("button", {
                name: "Selection options",
            }),
        );
        fireEvent.click(screen.getByRole("menuitem", {name: "Deselect all"}));
        checkboxes.forEach((checkbox) => expect(checkbox).not.toBeChecked());
        expect(
            within(headerMenu).getByRole("checkbox", {
                name: "Select all visible results",
            }),
        ).not.toBeChecked();
    });

    it("should render an indeterminate tri-state header checkbox on partial selection and a fully accessible caret menu", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "First",
                            indexer: "One",
                            category: "All",
                        },
                        {
                            searchResultId: "two",
                            title: "Second",
                            indexer: "Two",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const headerMenu = screen.getByTestId("header-selection-menu");
        const headerCheckbox = within(headerMenu).getByRole("checkbox", {
            name: "Select all visible results",
        });
        expect(headerCheckbox).not.toBeChecked();
        expect(headerCheckbox).toHaveAttribute("data-indeterminate", "false");

        const rows = screen.getAllByTestId("search-result-row");
        fireEvent.click(within(rows[0]).getByRole("checkbox"));
        // Partial selection: indeterminate, not checked. (MUI's Checkbox
        // deliberately does not set the native DOM `.indeterminate`
        // property -- it renders `data-indeterminate` on the input instead;
        // see @mui/material/Checkbox's own doc comment.)
        expect(headerCheckbox).toHaveAttribute("data-indeterminate", "true");
        expect(headerCheckbox).not.toBeChecked();

        fireEvent.click(within(rows[1]).getByRole("checkbox"));
        // Full selection: checked, not indeterminate.
        expect(headerCheckbox).toHaveAttribute("data-indeterminate", "false");
        expect(headerCheckbox).toBeChecked();

        const caret = within(headerMenu).getByRole("button", {
            name: "Selection options",
        });
        expect(caret).toHaveAttribute("aria-haspopup", "menu");
        expect(caret).not.toHaveAttribute("aria-expanded");
        fireEvent.click(caret);
        expect(caret).toHaveAttribute("aria-expanded", "true");
        const menu = screen.getByRole("menu");
        const items = within(menu).getAllByRole("menuitem");
        expect(items.map((item) => item.textContent)).toEqual([
            "Select all",
            "Deselect all",
            "Invert selection",
        ]);
        // Each item has a distinct accessible name.
        expect(new Set(items.map((item) => item.textContent)).size).toBe(3);

        // "Invert selection" produces exactly selectVisibleResults's
        // "invert" outcome, asserted by the resulting selection state, not
        // by the entry merely existing.
        fireEvent.click(
            within(menu).getByRole("menuitem", {name: "Invert selection"}),
        );
        expect(within(rows[0]).getByRole("checkbox")).not.toBeChecked();
        expect(within(rows[1]).getByRole("checkbox")).not.toBeChecked();
    });

    it("should also select visible rows from the toolbar's mobile-reachable selection menu", () => {
        stubNarrowViewport();
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "First",
                            indexer: "One",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        // Below 768px the responsive card layout hides `thead` entirely (see
        // the table's `sx` in SearchResults.tsx), so the header's selection
        // menu is unreachable there; the toolbar carries a second,
        // functionally-identical copy so bulk selection stays reachable at
        // that viewport. FM-181 moved it from row 2 (which now exists only
        // while something is selected -- it could not have been the way to
        // make the first selection) into row 1, and put it on the same
        // JavaScript branch as the card layout instead of a CSS switch.
        const toolbarMenu = within(
            screen.getByTestId("results-toolbar"),
        ).getByTestId("toolbar-selection-menu");
        fireEvent.click(
            within(toolbarMenu).getByRole("button", {
                name: "Selection options (mobile)",
            }),
        );
        fireEvent.click(screen.getByRole("menuitem", {name: "Select all"}));
        const row = screen.getByTestId("search-result-row");
        expect(within(row).getByRole("checkbox")).toBeChecked();
        expect(
            within(toolbarMenu).getByRole("checkbox", {
                name: "Select all visible results (mobile)",
            }),
        ).toBeChecked();
    });

    it("should gate the bulk-actions bar's primary actions on selection and report loaded/filtered/selected counts", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [{name: "SAB", enabled: true}],
                    fileDownloadAccessType: "PROXY",
                    saveNzbsTo: "/blackhole",
                },
            },
        };
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const bar = screen.getByTestId("results-bulk-actions");
        // FM-055: the counts this row used to restate
        // (`results-bulk-actions-summary`, `results-selected-count`) are gone;
        // `search-results-summary` is now the single place they render.
        expect(
            within(bar).queryByTestId("results-bulk-actions-summary"),
        ).not.toBeInTheDocument();
        expect(
            within(bar).queryByTestId("results-selected-count"),
        ).not.toBeInTheDocument();
        const send = within(bar).getByTestId("send-to-downloader");
        const zip = within(bar).getByRole("button", {
            name: "Download selected NZBs as ZIP",
        });
        const blackHole = within(bar).getByRole("button", {
            name: "Send selected to black hole",
        });
        const copy = within(bar).getByRole("button", {
            name: "Copy selected links",
        });
        // Disabled (not toast-blocked) with no selection -- black hole and
        // copy used to stay clickable here and only refuse via a toast at
        // click time, unlike ZIP and send-to-downloader.
        expect(send).toBeDisabled();
        expect(zip).toBeDisabled();
        expect(blackHole).toBeDisabled();
        expect(copy).toBeDisabled();
        const summary = screen.getByTestId("search-results-summary");
        // The one count phrase: no filtered, rejected, or selected clause is
        // present while each of those counts is zero.
        expect(summary).toHaveTextContent("1 of 1 loaded");
        expect(summary).not.toHaveTextContent("filtered");
        expect(summary).not.toHaveTextContent("rejected");
        expect(summary).not.toHaveTextContent("selected");

        fireEvent.click(
            within(screen.getByTestId("search-result-row")).getByRole(
                "checkbox",
            ),
        );
        expect(send).toBeEnabled();
        expect(zip).toBeEnabled();
        expect(blackHole).toBeEnabled();
        expect(copy).toBeEnabled();
        expect(summary).toHaveTextContent("· 1 selected");
    });

    // FM-197: legacy's two-part gate restored -- a capability
    // (`downloading.fileDownloadAccessType === "PROXY"`) and a browser-local
    // preference (`showZipButton`, on by default). `REDIRECT` (the backend
    // default) hides both renderings regardless of the preference; `PROXY`
    // with nothing stored shows both; switching the preference off clears
    // both and persists the choice; and a stored `false` keeps the button
    // hidden on the next mount even though the capability holds.
    it("should gate the ZIP button and its display-options entry on both the proxied-download capability and the browser-local preference", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {downloading: {fileDownloadAccessType: "REDIRECT"}},
        };
        const {unmount} = renderResults(
            <SearchResults data={downloadActionResponse("NZB")} />,
        );
        expect(
            screen.queryByRole("button", {
                name: "Download selected NZBs as ZIP",
            }),
        ).not.toBeInTheDocument();
        expect(
            within(openDisplayOptions()).queryByRole("checkbox", {
                name: "Show button to download results as ZIP",
            }),
        ).toBeNull();
        closeDisplayOptions();
        unmount();

        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {downloading: {fileDownloadAccessType: "PROXY"}},
        };
        const second = renderResults(
            <SearchResults data={downloadActionResponse("NZB")} />,
        );
        expect(
            screen.getByRole("button", {name: "Download selected NZBs as ZIP"}),
        ).toBeInTheDocument();
        const entry = displayOption("Show button to download results as ZIP");
        expect(entry).toBeChecked();
        fireEvent.click(entry);
        closeDisplayOptions();
        expect(
            screen.queryByRole("button", {
                name: "Download selected NZBs as ZIP",
            }),
        ).not.toBeInTheDocument();
        expect(storedChoices()).toMatchObject({showZipButton: false});
        second.unmount();

        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        expect(
            screen.queryByRole("button", {
                name: "Download selected NZBs as ZIP",
            }),
        ).not.toBeInTheDocument();
        expect(
            within(openDisplayOptions()).getByRole("checkbox", {
                name: "Show button to download results as ZIP",
            }),
        ).not.toBeChecked();
    });

    it("should hide the downloader select when only one downloader is configured, and order the downloader/category selects before the send button", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {downloaders: [{name: "SAB", enabled: true}]},
            },
        };
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const bar = screen.getByTestId("results-bulk-actions");
        expect(bar.querySelector('[aria-label="Downloader"]')).toBeNull();
        const category = bar.querySelector(
            '[aria-label="Downloader category"]',
        );
        expect(category).not.toBeNull();
        // Empty selection ("use downloader default") still shows its label
        // rather than a blank box (MUI's `Select` needs `displayEmpty` for
        // that when the selected value is "").
        expect(category).toHaveTextContent("Use downloader default");
        const send = within(bar).getByTestId("send-to-downloader");
        expect(
            category!.compareDocumentPosition(send) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });

    it("should show the downloader select, ordered before the category select and the send button, when multiple downloaders are configured", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [
                        {name: "SAB", enabled: true},
                        {name: "NZBGet", enabled: true},
                    ],
                },
            },
        };
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const bar = screen.getByTestId("results-bulk-actions");
        const downloaderSelect = bar.querySelector('[aria-label="Downloader"]');
        const categorySelect = bar.querySelector(
            '[aria-label="Downloader category"]',
        );
        const send = within(bar).getByTestId("send-to-downloader");
        expect(downloaderSelect).not.toBeNull();
        expect(categorySelect).not.toBeNull();
        expect(
            downloaderSelect!.compareDocumentPosition(categorySelect!) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
            categorySelect!.compareDocumentPosition(send) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });

    // FM-159 (ADR-0017): a downloader added, removed, or edited in
    // Config -> Downloading reaches already-rendered results through the live
    // safe config, without a remount. Each case rerenders the same tree with a
    // new `SafeConfigContext` value, which is exactly what a post-save query
    // invalidation does.
    it("should offer a downloader added to the live safe config after mount", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {downloading: {downloaders: []}},
        };
        const fetchImplementation = vi.fn(liveDownloaderFetch());
        vi.stubGlobal("fetch", fetchImplementation);
        const rendered = render(liveDownloaderTree({downloaders: []}));
        expect(
            screen.getByText(
                "No downloader is configured for selected-result sends.",
            ),
        ).toBeVisible();
        expect(screen.queryByTestId("send-to-downloader")).toBeNull();

        rendered.rerender(
            liveDownloaderTree({
                downloaders: [{name: "SAB", enabled: true}],
            }),
        );

        expect(screen.getByTestId("send-to-downloader")).toBeVisible();
        expect(
            screen.queryByText(
                "No downloader is configured for selected-result sends.",
            ),
        ).toBeNull();
        expect(await sendToFirstDownloader(fetchImplementation)).toBe("SAB");
    });

    it("should fall back to the first downloader when the selected one is removed from the live safe config", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {downloading: {downloaders: []}},
        };
        const fetchImplementation = vi.fn(liveDownloaderFetch());
        vi.stubGlobal("fetch", fetchImplementation);
        const rendered = render(
            liveDownloaderTree({
                downloaders: [
                    {name: "SAB", enabled: true},
                    {name: "NZBGet", enabled: true},
                ],
            }),
        );
        chooseDownloader("NZBGet");

        rendered.rerender(
            liveDownloaderTree({
                downloaders: [{name: "SAB", enabled: true}],
            }),
        );

        // The single-downloader layout: no downloader select at all.
        expect(
            screen
                .getByTestId("results-bulk-actions")
                .querySelector('[aria-label="Downloader"]'),
        ).toBeNull();
        expect(await sendToFirstDownloader(fetchImplementation)).toBe("SAB");
    });

    it("should keep an explicitly selected downloader across an unrelated live-config change", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {downloading: {downloaders: []}},
        };
        const fetchImplementation = vi.fn(liveDownloaderFetch());
        vi.stubGlobal("fetch", fetchImplementation);
        const downloaders = [
            {name: "SAB", enabled: true},
            {name: "NZBGet", enabled: true},
        ];
        const rendered = render(liveDownloaderTree({downloaders}));
        chooseDownloader("NZBGet");

        // A save that touches something else entirely still hands down a
        // freshly built config object, so the downloader list is referentially
        // new while naming the same two downloaders.
        rendered.rerender(
            liveDownloaderTree(
                {downloaders: downloaders.map((value) => ({...value}))},
                {dereferer: "https://dereferer.test/?$s"},
            ),
        );

        expect(screen.getByTestId("results-bulk-actions")).toHaveTextContent(
            "NZBGet",
        );
        expect(await sendToFirstDownloader(fetchImplementation)).toBe("NZBGet");
    });

    // FM-055: the packet's exact phrase, including the `>` prefix the
    // available-count clause inherits from the pre-existing rule and the
    // `" · "` separator between clauses.
    it("should render one summary phrase with every non-zero clause", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 500,
                    numberOfProcessedResults: 2,
                    numberOfRejectedResults: 98,
                    rejectedReasonsMap: {"Duplicate of another result": 98},
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: true,
                            totalResultsKnown: false,
                        },
                    ],
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Kept result",
                            indexer: "Mock",
                            category: "All",
                        },
                        {
                            searchResultId: "2",
                            title: "Filtered result",
                            indexer: "Other",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        expandRefineSidebar();
        fireEvent.click(refineOption("refine-indexer-option", "Other"));
        expect(screen.getByTestId("search-results-summary")).toHaveTextContent(
            "1 of 2 loaded (>500 available) · 1 filtered · 98 rejected",
        );
    });

    // The available-count clause disappears once nothing more can be loaded,
    // matching legacy's own "Loaded all N results" branch.
    it("should omit the available clause when no more results can be loaded", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    numberOfProcessedResults: 1,
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: false,
                        },
                    ],
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Only result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const summary = screen.getByTestId("search-results-summary");
        expect(summary).toHaveTextContent("1 of 1 loaded");
        expect(summary).not.toHaveTextContent("available");
    });

    it("should reconcile merged rows without losing active sort, filter, grouping, or valid selection", async () => {
        const initial = {
            ...response,
            numberOfAvailableResults: 3,
            searchResults: [
                {
                    searchResultId: "alpha-one",
                    title: "Alpha release",
                    indexer: "One",
                    category: "TV",
                    hash: 1,
                },
                {
                    searchResultId: "alpha-two",
                    title: "Alpha release",
                    indexer: "Two",
                    category: "TV",
                    hash: 1,
                },
                {
                    searchResultId: "zulu",
                    title: "Zulu release",
                    indexer: "Three",
                    category: "TV",
                    hash: 2,
                },
            ],
        };
        const {rerender} = renderResults(<SearchResults data={initial} />);

        fireEvent.click(screen.getByTestId("sort-title"));
        expandRefineSidebar();
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "Alpha"},
        });
        await settleFilterCommits();
        toggleDuplicateControls();
        fireEvent.click(
            screen.getByRole("button", {name: "Expand duplicates"}),
        );
        fireEvent.click(
            screen.getAllByRole("checkbox", {name: "Select Alpha release"})[0],
        );

        rerender(
            <DialogProvider>
                <ToastProvider>
                    <SearchResults
                        data={{
                            ...initial,
                            numberOfAvailableResults: 4,
                            searchResults: [
                                ...initial.searchResults,
                                {
                                    searchResultId: "alpha-three",
                                    title: "Alpha release",
                                    indexer: "One",
                                    category: "TV",
                                    hash: 1,
                                },
                            ],
                        }}
                    />
                </ToastProvider>
            </DialogProvider>,
        );

        expect(screen.getByTestId("sort-title")).toHaveAttribute(
            "data-sort-direction",
            "asc",
        );
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("Alpha");
        expect(
            screen.getByRole("button", {name: "Collapse duplicates"}),
        ).toBeVisible();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(3);
        expect(
            screen.getAllByRole("checkbox", {name: "Select Alpha release"})[0],
        ).toBeChecked();
    });

    // FM-128: the bulk send's row feedback, pinned at the id forms the real
    // backend actually uses. `searchResultId` is a 64-bit hash
    // (`InternalSearchResultProcessor`), the request carries `downloadId`'s
    // `guid.searchId` form, and the response's `addedIds` are bare guids --
    // so both the `.split(".")[0]` bridge in `SearchResults.tsx` and the
    // response schema's tolerance of ids outside JavaScript's safe-integer
    // range are load-bearing. Two of three selected rows are added; exactly
    // those two must raise the chip and lose their selection.
    it("should mark exactly the added rows as downloaded after a bulk send", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [{name: "SAB", enabled: true}],
                },
            },
        };
        const fetchImplementation = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(JSON.stringify(["movies"]), {
                    headers: {"Content-Type": "application/json"},
                }),
            )
            .mockResolvedValueOnce(
                new Response(JSON.stringify({checkId: null, findings: []}), {
                    headers: {"Content-Type": "application/json"},
                }),
            )
            .mockResolvedValueOnce(
                // Wire text rather than numeric literals: these ids exceed
                // `Number.MAX_SAFE_INTEGER`, so a literal would be rounded by
                // the source itself and hide the `JSON.parse` step whose
                // rounding `SearchResults.tsx:942` has to match.
                new Response(
                    '{"successful":true,"addedIds":[-4934754469460477069,8654321098765432101],"missedIds":[],"invalidIds":[]}',
                    {headers: {"Content-Type": "application/json"}},
                ),
            );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "-4934754469460477069",
                            downloadId: "-4934754469460477069.-64770922",
                            title: "Added first",
                            indexer: "Mock",
                            category: "Movies HD",
                        },
                        {
                            searchResultId: "8654321098765432101",
                            downloadId: "8654321098765432101.12345678",
                            title: "Added second",
                            indexer: "Mock",
                            category: "Movies HD",
                        },
                        {
                            searchResultId: "-1122334455667788990",
                            downloadId: "-1122334455667788990.-98765432",
                            title: "Not added",
                            indexer: "Mock",
                            category: "Movies HD",
                        },
                    ],
                }}
            />,
        );
        for (const title of ["Added first", "Added second", "Not added"]) {
            fireEvent.click(
                screen.getByRole("checkbox", {name: `Select ${title}`}),
            );
        }
        fireEvent.click(
            screen.getByRole("button", {name: "Send selected to downloader"}),
        );
        await vi.waitFor(() =>
            expect(fetchImplementation).toHaveBeenCalledTimes(3),
        );
        const rowFor = (title: string) =>
            screen.getByText(title).closest("tr") as HTMLElement;
        await vi.waitFor(() => {
            expect(
                within(rowFor("Added first")).getByRole("img", {
                    name: "Downloaded",
                }),
            ).toBeVisible();
        });
        expect(
            within(rowFor("Added second")).getByRole("img", {
                name: "Downloaded",
            }),
        ).toBeVisible();
        expect(
            within(rowFor("Not added")).queryByRole("img", {
                name: "Downloaded",
            }),
        ).not.toBeInTheDocument();
        expect(
            screen.getByRole("checkbox", {name: "Select Added first"}),
        ).not.toBeChecked();
        expect(
            screen.getByRole("checkbox", {name: "Select Added second"}),
        ).not.toBeChecked();
        expect(
            screen.getByRole("checkbox", {name: "Select Not added"}),
        ).toBeChecked();
    });

    it("should ask for a reason before sending results the download check found", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [
                        {name: "SAB", enabled: true, defaultCategory: "movies"},
                    ],
                },
            },
        };
        const fetchImplementation = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(JSON.stringify(["movies"]), {
                    headers: {"Content-Type": "application/json"},
                }),
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        checkId: "check-1",
                        findings: [{message: "The Matrix (1999) is on disk"}],
                    }),
                    {
                        headers: {"Content-Type": "application/json"},
                    },
                ),
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({successful: true, addedIds: [1]}),
                    {headers: {"Content-Type": "application/json"}},
                ),
            );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Movie",
                            indexer: "Mock",
                            category: "Movies",
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(screen.getByRole("checkbox", {name: "Select Movie"}));
        fireEvent.click(
            screen.getByRole("button", {name: "Send selected to downloader"}),
        );
        expect(
            await screen.findByRole("dialog", {
                name: "Already downloaded",
            }),
        ).toBeVisible();
        expect(screen.getByText("The Matrix (1999) is on disk")).toBeVisible();
        expect(fetchImplementation).toHaveBeenCalledTimes(2);
        const sendAnyway = screen.getByRole("button", {name: "Send anyway"});
        expect(sendAnyway).toBeDisabled();
        fireEvent.change(screen.getByRole("textbox", {name: "Reason"}), {
            target: {value: "better quality"},
        });
        fireEvent.click(sendAnyway);
        await vi.waitFor(() =>
            expect(fetchImplementation).toHaveBeenCalledTimes(3),
        );
        expect(fetchImplementation.mock.calls[2][0]).toMatch(/addNzbs$/);
        expect(
            JSON.parse(String(fetchImplementation.mock.calls[2][1].body)),
        ).toMatchObject({reason: "better quality", checkId: "check-1"});
    });

    // FM-114: the bulk send resolves an unset category choice to the
    // downloader's configured `defaultCategory`, exactly as legacy's
    // `NzbDownloadService.download` did (`var category =
    // downloader.defaultCategory;`, consulting no fetched list). The fetched
    // list is a convenience for picking, never the authority for what is sent.
    it("should send the configured default category when it is in the fetched list", async () => {
        const request = await bulkSendCategoryRequest({
            defaultCategory: "movies",
            fetchedCategories: ["*", "movies", "series"],
        });
        expect(request.category).toBe("movies");
    });

    // The regression this case exists for: the mock downloader's `get_cats`
    // deliberately does not contain the configured default, so a default that
    // *is* in the list passes against the defect. Only this shape is red
    // before the fix.
    it("should send the configured default category when it is absent from the fetched list", async () => {
        const request = await bulkSendCategoryRequest({
            defaultCategory: "Deterministic Category",
            fetchedCategories: ["*", "movies", "series", "tv"],
        });
        expect(request.category).toBe("Deterministic Category");
    });

    it("should send no category when the downloader has no configured default", async () => {
        const request = await bulkSendCategoryRequest({
            fetchedCategories: ["*", "movies"],
        });
        expect(request.category).toBeNull();
    });

    // The three sentinels are interpreted by the server
    // (`Downloader.addBySearchResultIds`), so the client must forward them
    // verbatim rather than translating or dropping them; none of them appears
    // in a downloader's own category list.
    it("should send a sentinel default category verbatim", async () => {
        const request = await bulkSendCategoryRequest({
            defaultCategory: "Use no category",
            fetchedCategories: ["*", "movies"],
        });
        expect(request.category).toBe("Use no category");
    });

    it("should send an explicitly chosen category instead of the configured default", async () => {
        const request = await bulkSendCategoryRequest({
            defaultCategory: "movies",
            fetchedCategories: ["*", "movies", "series"],
            chooseCategory: "series",
        });
        expect(request.category).toBe("series");
    });

    // Choosing "Use downloader default" explicitly and never touching the
    // select must send the same value -- the empty option means the
    // downloader's configured default, not "no category".
    it("should send the configured default when 'Use downloader default' is chosen explicitly", async () => {
        const request = await bulkSendCategoryRequest({
            defaultCategory: "Deterministic Category",
            fetchedCategories: ["*", "movies"],
            chooseCategory: "Use downloader default",
        });
        expect(request.category).toBe("Deterministic Category");
    });

    // The duplicate probe deliberately carries `null` (legacy built its own
    // request with an explicit null category, and the server's
    // `internalapi/downloadcheck` expects that); only the add request
    // carries the resolved category.
    it("should keep the duplicate-download probe free of the resolved category", async () => {
        const request = await bulkSendCategoryRequest({
            defaultCategory: "Deterministic Category",
            fetchedCategories: ["*", "movies"],
        });
        expect(request.duplicateCheckCategory).toBeNull();
        expect(request.category).toBe("Deterministic Category");
    });

    // #1121: SABnzbd's add-only NZB key rejects `get_cats` but accepts the
    // add. With a configured default the bulk send needs no list, so it stays
    // available and transmits that default, as the per-row buttons already do.
    it("should send selected results with the configured default when the category list fails to load", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [
                        {
                            name: "SAB",
                            enabled: true,
                            defaultCategory: "Use no category",
                        },
                    ],
                },
            },
        };
        const fetchImplementation = vi.fn(
            // `init` is read back below to check the add request's category.
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            (url: RequestInfo | URL, _init?: RequestInit) => {
                const target = String(url);
                if (target.includes("/categories")) {
                    return Promise.resolve(
                        new Response("API Key Incorrect", {status: 403}),
                    );
                }
                if (target.includes("internalapi/downloadcheck")) {
                    return Promise.resolve(
                        jsonResponse({checkId: null, findings: []}),
                    );
                }
                return Promise.resolve(
                    jsonResponse({successful: true, addedIds: [1]}),
                );
            },
        );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        expect(
            await screen.findByText(
                "Unable to load downloader categories. Selected results are sent with the configured default category.",
            ),
        ).toBeVisible();
        fireEvent.click(
            screen.getByRole("checkbox", {name: "Select NZB result"}),
        );
        const sendButton = screen.getByRole("button", {
            name: "Send selected to downloader",
        });
        expect(sendButton).toBeEnabled();
        fireEvent.click(sendButton);
        await vi.waitFor(() =>
            expect(
                fetchImplementation.mock.calls.some(([url]) =>
                    String(url).endsWith("addNzbs"),
                ),
            ).toBe(true),
        );
        const addCall = fetchImplementation.mock.calls.find(([url]) =>
            String(url).endsWith("addNzbs"),
        );
        expect(requestCategory(addCall?.[1] ?? {})).toBe("Use no category");
    });

    // A category-load failure must not lose the configured default: the list
    // was never the authority, so the select keeps showing what a send would
    // transmit rather than reading as "Use downloader default".
    it("should keep showing the configured default when the category list fails to load", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [
                        {
                            name: "SAB",
                            enabled: true,
                            defaultCategory: "Deterministic Category",
                        },
                    ],
                },
            },
        };
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("nope")));
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        expect(
            await screen.findByText(
                "Unable to load downloader categories. Selected results are sent with the configured default category.",
            ),
        ).toBeVisible();
        expect(categorySelect()).toHaveTextContent("Deterministic Category");
    });

    it("should show a configured default that the fetched list does not contain", async () => {
        const select = await renderCategorySelect({
            defaultCategory: "Deterministic Category",
            fetchedCategories: ["*", "movies", "series", "tv"],
        });
        expect(select).toHaveTextContent("Deterministic Category");
        expect(select).not.toHaveTextContent("Use downloader default");
    });

    it("should render one base-aware direct torrent action using the preferred download ID and fallback", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {baseUrl: "/hydra/"};
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "NZB",
                            indexer: "Mock",
                            category: "Movies",
                        },
                        {
                            searchResultId: "2",
                            title: "Torrent",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "TORRENT",
                            downloadId: "torrent-download-id",
                        },
                        {
                            searchResultId: "torrent-result-id",
                            title: "Torrent fallback",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "TORRENT",
                        },
                    ],
                }}
            />,
        );
        const rows = screen.getAllByTestId("search-result-row");
        expect(within(rows[0]).getAllByTestId("download-nzb")).toHaveLength(1);
        const preferredTorrentActions = within(rows[1]).getAllByTestId(
            "download-torrent",
        );
        expect(preferredTorrentActions).toHaveLength(1);
        expect(preferredTorrentActions[0]).toHaveAttribute(
            "href",
            "http://localhost:3000/hydra/gettorrent/user/torrent-download-id",
        );
        const fallbackTorrentActions = within(rows[2]).getAllByTestId(
            "download-torrent",
        );
        expect(fallbackTorrentActions).toHaveLength(1);
        expect(fallbackTorrentActions[0]).toHaveAttribute(
            "href",
            "http://localhost:3000/hydra/gettorrent/user/torrent-result-id",
        );
    });

    it("should present a compact toolbar region before the results table with a dedicated actions column", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const toolbar = screen.getByTestId("results-toolbar");
        const table = screen.getByTestId("search-results-table");
        expect(toolbar).toBeVisible();
        expect(
            toolbar.compareDocumentPosition(table) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
            within(toolbar).getByTestId("results-bulk-actions"),
        ).toBeVisible();
        expect(
            within(table).getByText("Actions", {selector: "th"}),
        ).toBeVisible();
        // FM-055: the toolbar is exactly two rows -- the summary/paging/
        // display row and the single merged action row. The regions the
        // former three-row layout carried are gone, their contents folded
        // into these two.
        for (const removed of [
            "results-bulk-actions-summary",
            "results-selected-count",
            "results-selection-actions",
            "results-download-actions",
        ]) {
            expect(screen.queryByTestId(removed)).not.toBeInTheDocument();
        }
        const rows = [...(toolbar.firstElementChild?.children ?? [])];
        expect(rows).toHaveLength(2);
        expect(
            within(rows[0] as HTMLElement).getByTestId(
                "search-results-summary",
            ),
        ).toBeVisible();
        expect(
            within(rows[0] as HTMLElement).getByTestId(
                "display-options-toggle",
            ),
        ).toBeVisible();
        expect(rows[1]).toHaveAttribute("data-testid", "results-bulk-actions");
    });

    // FM-055: the paging controls moved from their own non-sticky row above
    // the toolbar into the toolbar's first row, keeping their accessible
    // names and `requestContinuation` semantics, and gaining stable ids.
    it("should render the paging controls inside the toolbar's first row", () => {
        const loadMore = vi.fn().mockResolvedValue(undefined);
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    pagingState: "ready",
                    offset: 0,
                    limit: 1,
                    numberOfProcessedResults: 1,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: true,
                        },
                    ],
                }}
                onLoadMore={loadMore}
            />,
        );
        const toolbar = screen.getByTestId("results-toolbar");
        const more = within(toolbar).getByTestId("results-load-more");
        const all = within(toolbar).getByTestId("results-load-all");
        expect(more).toHaveAccessibleName("Load 1000 more");
        expect(all).toHaveAccessibleName("Load all results");
        expect(more).toBeEnabled();
        expect(all).toBeEnabled();
        fireEvent.click(more);
        expect(loadMore).toHaveBeenCalledWith(false);
    });

    // A response can report more available results while carrying none of its
    // own; the continuation controls must not disappear with the rest of the
    // toolbar in that state.
    it("should keep the paging controls reachable with no loaded results", () => {
        const loadMore = vi.fn().mockResolvedValue(undefined);
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    pagingState: "ready",
                    offset: 0,
                    limit: 1,
                    numberOfProcessedResults: 1,
                    numberOfAvailableResults: 2,
                    indexerSearchMetaDatas: [
                        {
                            indexerName: "Mock",
                            wasSuccessful: true,
                            hasMoreResults: true,
                        },
                    ],
                }}
                onLoadMore={loadMore}
            />,
        );
        const toolbar = screen.getByTestId("results-toolbar");
        expect(within(toolbar).getByTestId("results-load-more")).toBeEnabled();
        expect(within(toolbar).getByTestId("results-load-all")).toBeEnabled();
        expect(
            screen.queryByTestId("search-results-summary"),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByTestId("results-bulk-actions"),
        ).not.toBeInTheDocument();
    });

    // FM-042: `position: sticky` is applied to the whole `results-toolbar`
    // container (matching the mock's own `position:sticky;top:0` toolbar
    // div) and to every table header cell, matching the mock's own
    // `position:sticky;top:51px` header row. It is deliberately *not*
    // applied to the toolbar's individual children (summary,
    // results-bulk-actions): `position: sticky`
    // only remains pinned for as long as the element's own containing block
    // (its nearest block-level DOM ancestor) keeps overlapping the
    // viewport, and `results-toolbar`'s individual children have a much
    // shorter containing block than `results-toolbar` itself (which shares
    // the outer `search-results` Stack with the table below) -- a real
    // browser scroll caught this during development; jsdom cannot lay out
    // the page or resolve scroll-driven geometry (this task's contract is
    // asserted for real in `tests/system/tests/results.spec.ts` instead,
    // per its Verification), but it does apply emotion's injected
    // stylesheet, so the static `position`/`z-index` CSS this task adds is
    // checkable here.
    it("should mark results-toolbar and every header cell as sticky", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const toolbar = screen.getByTestId("results-toolbar");
        expect(getComputedStyle(toolbar).position).toBe("sticky");
        for (const testId of [
            "search-results-summary",
            "results-bulk-actions",
        ]) {
            expect(
                getComputedStyle(screen.getByTestId(testId)).position,
            ).not.toBe("sticky");
        }
        const headerCells = screen
            .getByTestId("search-results-table")
            .querySelectorAll("thead th");
        expect(headerCells.length).toBeGreaterThan(0);
        headerCells.forEach((cell) => {
            expect(getComputedStyle(cell).position).toBe("sticky");
        });
    });

    // FM-042 (ADR-0011): every header cell's sticky bottom edge is drawn as
    // a `box-shadow` on the `<th>` rather than relying on the collapsed
    // table's own border, which does not travel with a sticky cell. The
    // table itself stays `border-collapse: collapse` (switching to
    // `separate` would disturb FM-041's inset recency stripe, which is
    // drawn as it is precisely because `collapse` suppresses a `<tr>`'s own
    // box shadow). jsdom applies emotion's injected stylesheet but performs
    // no layout, so this is the static declaration only -- whether the
    // shadow actually stays visible while pinned under this Chromium
    // build's collapsed-table rendering is verified for real in
    // `tests/system/tests/results.spec.ts`, per this task's Verification.
    it("should draw every header cell's sticky bottom edge as a box-shadow and keep the table border-collapsed", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const table = screen.getByTestId("search-results-table");
        expect(getComputedStyle(table).borderCollapse).toBe("collapse");
        const headerCells = table.querySelectorAll("thead th");
        expect(headerCells.length).toBeGreaterThan(0);
        headerCells.forEach((cell) => {
            expect(getComputedStyle(cell).boxShadow).not.toBe("none");
        });
    });

    // FM-042 (ADR-0011, sub-decision E-title (i)): the title cell wraps a
    // long, unbroken (dot-separated, no spaces) release name via
    // `overflow-wrap: anywhere` -- legacy's `.text-break` -- rather than
    // ellipsizing or clamping it. This is the static CSS declaration jsdom
    // can check; the resulting multi-line rendered geometry (no layout in
    // jsdom) is verified for real in `tests/system/tests/results.spec.ts`.
    it("should apply overflow-wrap:anywhere to the title cell only, with no title= attribute or tooltip", () => {
        const longTitle =
            "Some.Long.Dot.Separated.Release.Name.That.Never.Contains.A.Space.1080p.WEB-DL.x265-GROUP";
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: longTitle,
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const titleCell = screen.getByTestId("search-result-title");
        expect(getComputedStyle(titleCell).overflowWrap).toBe("anywhere");
        expect(titleCell).not.toHaveAttribute("title");
        const nonTitleCells = Array.from(
            screen
                .getByTestId("search-results-table")
                .querySelectorAll("tbody td"),
        ).filter(
            (cell) =>
                cell !== titleCell &&
                cell.getAttribute("data-label") !== "Select",
        );
        expect(nonTitleCells.length).toBeGreaterThan(0);
        nonTitleCells.forEach((cell) => {
            expect(getComputedStyle(cell).overflowWrap).not.toBe("anywhere");
        });
    });

    it("should pair every result cell with a metadata label for responsive presentation", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const row = screen.getByTestId("search-result-row");
        const labels = within(row)
            .getAllByRole("cell")
            .map((cell) => cell.getAttribute("data-label"));
        expect(labels).toEqual([
            "Select",
            "Title",
            "Indexer",
            "Category",
            "Size",
            "Details",
            "Age",
            "Actions",
        ]);
    });

    it("should indent and mark nested duplicate rows distinctly from their parent", () => {
        // FM-176: the one case that pins the persisted option instead of
        // clicking it, which also proves `showDuplicateControls` is restored
        // on mount the way `compactRows` is.
        seedChoices(JSON.stringify({showDuplicateControls: true}));
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "Duplicated release",
                            indexer: "One",
                            category: "TV",
                            hash: 1,
                        },
                        {
                            searchResultId: "two",
                            title: "Duplicated release",
                            indexer: "Two",
                            category: "TV",
                            hash: 1,
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(
            screen.getByRole("button", {name: "Expand duplicates"}),
        );
        const rows = screen.getAllByTestId("search-result-row");
        expect(rows).toHaveLength(2);
        expect(rows[0]).toHaveAttribute("data-nesting-level", "0");
        expect(rows[1]).toHaveAttribute("data-nesting-level", "1");
    });

    it("should render the full Details cell and the row's detail links for a permitted session", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            maySeeDetailsDl: true,
            safeConfig: {dereferer: "https://dereferer.test/?$s"},
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                            grabs: 12_000,
                            seeders: 4,
                            peers: 9,
                            comments: 5,
                            comments_link: "https://indexer.test/d#comments",
                            details_link: "https://indexer.test/d",
                            source: "poster",
                            hasNfo: "YES",
                        },
                    ],
                }}
            />,
        );
        expect(screen.getByTestId("search-result-details")).toHaveTextContent(
            "12k / 4 / 9",
        );
        expect(screen.getByTestId("result-nfo")).toBeEnabled();
        expect(screen.getByTestId("result-binsearch-link")).toHaveAttribute(
            "href",
            `https://dereferer.test/?${encodeURIComponent("http://binsearch.info/?q=poster&max=100&adv_age=3000&server=")}`,
        );
        expect(screen.getByTestId("result-comments-link")).toBeEnabled();
        expect(screen.getByTestId("result-details-link")).toBeEnabled();
    });

    it("should render a swatch only beside an indexer with a valid configured colour", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                indexers: [
                    {name: "Coloured", color: "rgb(200,50,10)"},
                    {name: "Malformed", color: "not-a-colour"},
                ],
            },
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result 1",
                            indexer: "Coloured",
                            category: "All",
                        },
                        {
                            searchResultId: "2",
                            title: "Result 2",
                            indexer: "Uncoloured",
                            category: "All",
                        },
                        {
                            searchResultId: "3",
                            title: "Result 3",
                            indexer: "Malformed",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const rows = screen.getAllByTestId("search-result-row");
        const colouredSwatch = within(rows[0]).getByTestId(
            "search-result-indexer-swatch",
        );
        expect(colouredSwatch).toHaveAttribute("aria-hidden");
        expect(colouredSwatch).toHaveStyle({
            backgroundColor: "rgb(200, 50, 10)",
        });
        expect(
            within(rows[1]).queryByTestId("search-result-indexer-swatch"),
        ).not.toBeInTheDocument();
        expect(
            within(rows[2]).queryByTestId("search-result-indexer-swatch"),
        ).not.toBeInTheDocument();
        // The indexer name text is never dropped -- colour decorates, never
        // replaces, the row's actual carrier of the information.
        ["Coloured", "Uncoloured", "Malformed"].forEach((name, index) => {
            expect(rows[index]).toHaveTextContent(name);
        });
    });

    it("should leave row background, recency stripe, and cell styles unchanged when an indexer colour is configured", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                indexers: [{name: "Coloured", color: "rgb(200,50,10)"}],
            },
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Coloured",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const row = screen.getByTestId("search-result-row");
        // The row itself never carries the indexer colour -- only the
        // bounded swatch inside the Indexer cell does.
        expect(row).not.toHaveStyle({backgroundColor: "rgb(200, 50, 10)"});
        expect(row.style.backgroundColor).toBe("");
    });

    it("should keep the NFO action but drop the external links without the details permission", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            maySeeDetailsDl: false,
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                            details_link: "https://indexer.test/d",
                            source: "poster",
                            hasNfo: "MAYBE",
                        },
                    ],
                }}
            />,
        );
        expect(screen.getByTestId("result-nfo")).toBeEnabled();
        expect(screen.queryByTestId("result-binsearch-link")).toBeNull();
        expect(screen.queryByTestId("result-comments-link")).toBeNull();
        expect(screen.queryByTestId("result-details-link")).toBeNull();
    });

    it("should render a perceivable downloaded indicator distinct from the direct-download control", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {baseUrl: "/"};
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        expect(
            screen.queryByRole("img", {name: "Downloaded"}),
        ).not.toBeInTheDocument();
        fireEvent.click(screen.getByTestId("download-nzb"));
        expect(screen.getByRole("img", {name: "Downloaded"})).toBeVisible();
    });

    it("should preserve state, abort the check and avoid sending when the download check prompt is cancelled", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {downloaders: [{name: "SAB", enabled: true}]},
            },
        };
        const fetchImplementation = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(JSON.stringify([]), {
                    headers: {"Content-Type": "application/json"},
                }),
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        checkId: "check-1",
                        findings: [{message: "The Matrix (1999) is on disk"}],
                    }),
                    {
                        headers: {"Content-Type": "application/json"},
                    },
                ),
            );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Movie",
                            indexer: "Mock",
                            category: "Movies",
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(screen.getByRole("checkbox", {name: "Select Movie"}));
        fireEvent.click(
            screen.getByRole("button", {name: "Send selected to downloader"}),
        );
        fireEvent.click(await screen.findByRole("button", {name: "Cancel"}));
        await vi.waitFor(() =>
            expect(fetchImplementation).toHaveBeenCalledTimes(3),
        );
        expect(fetchImplementation.mock.calls[2][0]).toMatch(
            /internalapi\/downloadcheck\/check-1\/abort$/,
        );
        await vi.waitFor(() =>
            expect(
                screen.getByRole("checkbox", {name: "Select Movie"}),
            ).toBeChecked(),
        );
    });

    it("should provide accessible category-load failure feedback", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {downloaders: [{name: "SAB", enabled: true}]},
            },
        };
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(new Response("broken", {status: 500})),
        );
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Movie",
                            indexer: "Mock",
                            category: "Movies",
                        },
                    ],
                }}
            />,
        );
        expect(
            await screen.findByText(/Unable to load downloader categories/),
        ).toBeVisible();
        expect(
            screen.getByRole("button", {name: "Send selected to downloader"}),
        ).toBeDisabled();
    });

    it("should send TORBOX results only to a TORBOX downloader", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [
                        {
                            name: "Torbox",
                            enabled: true,
                            downloaderType: "TORBOX",
                        },
                    ],
                },
            },
        };
        const fetchImplementation = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(JSON.stringify([]), {
                    headers: {"Content-Type": "application/json"},
                }),
            )
            .mockResolvedValueOnce(
                new Response(JSON.stringify({checkId: null, findings: []}), {
                    headers: {"Content-Type": "application/json"},
                }),
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({successful: true, addedIds: [1]}),
                    {
                        headers: {"Content-Type": "application/json"},
                    },
                ),
            );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(
            <SearchResults data={downloadActionResponse("TORBOX")} />,
        );
        fireEvent.click(
            screen.getByRole("checkbox", {name: "Select TORBOX result"}),
        );
        fireEvent.click(
            screen.getByRole("button", {name: "Send selected to downloader"}),
        );
        await vi.waitFor(() =>
            expect(fetchImplementation).toHaveBeenCalledTimes(3),
        );
        expect(fetchImplementation.mock.calls[2][1].body).toContain(
            '"searchResultId":"1"',
        );
    });

    it("should not send TORBOX results to an incompatible downloader", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [
                        {name: "SAB", enabled: true, downloaderType: "SABNZBD"},
                    ],
                },
            },
        };
        const fetchImplementation = vi
            .fn()
            .mockResolvedValue(new Response(JSON.stringify([])));
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(
            <SearchResults data={downloadActionResponse("TORBOX")} />,
        );
        fireEvent.click(
            screen.getByRole("checkbox", {name: "Select TORBOX result"}),
        );
        fireEvent.click(
            screen.getByRole("button", {name: "Send selected to downloader"}),
        );
        expect(
            await screen.findByText(/None of the selected results can be sent/),
        ).toBeVisible();
        expect(fetchImplementation).toHaveBeenCalledTimes(1);
    });

    it("should exclude an all-TORBOX selection from ZIP and NZB black-hole actions", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    fileDownloadAccessType: "PROXY",
                    saveNzbsTo: "/blackhole",
                },
            },
        };
        const fetchImplementation = vi.fn();
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(
            <SearchResults data={downloadActionResponse("TORBOX")} />,
        );
        const selection = screen.getByRole("checkbox", {
            name: "Select TORBOX result",
        });
        fireEvent.click(selection);

        expect(
            screen.getByRole("button", {name: "Download selected NZBs as ZIP"}),
        ).toBeDisabled();
        fireEvent.click(
            screen.getByRole("button", {name: "Send selected to black hole"}),
        );

        expect(fetchImplementation).not.toHaveBeenCalled();
        expect(selection).toBeChecked();
    });

    it("should save selected NZBs to the black hole", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/hydra/",
            safeConfig: {
                downloading: {
                    saveNzbsTo: "/blackhole",
                },
            },
        };
        const fetchImplementation = vi.fn().mockResolvedValueOnce(
            new Response(JSON.stringify({successful: true, addedIds: [1]}), {
                headers: {"Content-Type": "application/json"},
            }),
        );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(
            screen.getByRole("checkbox", {name: "Select NZB result"}),
        );
        fireEvent.click(
            screen.getByRole("button", {name: "Send selected to black hole"}),
        );
        await vi.waitFor(() =>
            expect(fetchImplementation.mock.calls[0][0]).toMatch(
                /saveNzbsToBlackhole$/,
            ),
        );
    });

    it("should save selected torrents or magnets", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {downloading: {saveTorrentsTo: "/torrents"}},
        };
        const fetchImplementation = vi.fn().mockResolvedValue(
            new Response(JSON.stringify({successful: true, addedIds: [1]}), {
                headers: {"Content-Type": "application/json"},
            }),
        );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(
            <SearchResults data={downloadActionResponse("TORRENT")} />,
        );
        fireEvent.click(
            screen.getByRole("checkbox", {name: "Select TORRENT result"}),
        );
        fireEvent.click(
            screen.getByRole("button", {name: "Send selected to black hole"}),
        );
        await vi.waitFor(() =>
            expect(fetchImplementation.mock.calls[0][0]).toMatch(
                /saveOrSendTorrents$/,
            ),
        );
    });

    it("should prepare and transfer a ZIP, then copy selected links", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/hydra/",
            safeConfig: {downloading: {fileDownloadAccessType: "PROXY"}},
        };
        const clipboard = {writeText: vi.fn().mockResolvedValue(undefined)};
        vi.stubGlobal("navigator", {clipboard});
        const fetchImplementation = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        successful: true,
                        addedIds: [1],
                        zipFilepath: "zip-1",
                    }),
                    {headers: {"Content-Type": "application/json"}},
                ),
            )
            .mockResolvedValueOnce(new Response("zip contents"));
        vi.stubGlobal("fetch", fetchImplementation);
        vi.stubGlobal(
            "URL",
            Object.assign(URL, {
                createObjectURL: vi.fn().mockReturnValue("blob:zip"),
                revokeObjectURL: vi.fn(),
            }),
        );
        const click = vi
            .spyOn(HTMLAnchorElement.prototype, "click")
            .mockImplementation(() => {});
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(
            screen.getByRole("checkbox", {name: "Select NZB result"}),
        );
        fireEvent.click(
            screen.getByRole("button", {name: "Download selected NZBs as ZIP"}),
        );
        await vi.waitFor(() =>
            expect(fetchImplementation).toHaveBeenCalledTimes(2),
        );
        expect(fetchImplementation.mock.calls[1][0]).toMatch(/nzbzipDownload$/);
        expect(click).toHaveBeenCalled();
        fireEvent.click(
            screen.getByRole("checkbox", {name: "Select NZB result"}),
        );
        fireEvent.click(
            screen.getByRole("button", {name: "Copy selected links"}),
        );
        await vi.waitFor(() =>
            expect(clipboard.writeText).toHaveBeenCalledWith(
                "http://localhost:3000/hydra/getnzb/user/1",
            ),
        );
        click.mockRestore();
    });

    it("should reject a successful ZIP preparation response without a file path", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {downloading: {fileDownloadAccessType: "PROXY"}},
        };
        const fetchImplementation = vi
            .fn()
            .mockResolvedValue(
                new Response(JSON.stringify({successful: true, addedIds: [1]})),
            );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(
            screen.getByRole("checkbox", {name: "Select NZB result"}),
        );
        fireEvent.click(
            screen.getByRole("button", {name: "Download selected NZBs as ZIP"}),
        );
        expect(
            await screen.findByText("Unable to complete the download action."),
        ).toBeVisible();
        expect(fetchImplementation).toHaveBeenCalledTimes(1);
        expect(
            screen.getByRole("checkbox", {name: "Select NZB result"}),
        ).toBeChecked();
        expect(
            screen.queryByText("Prepared NZB ZIP download."),
        ).not.toBeInTheDocument();
    });

    it("should drive every filter dimension from the refine-sidebar as the single filter surface", async () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Zulu WEB",
                            indexer: "One",
                            category: "Movies",
                        },
                        {
                            searchResultId: "2",
                            title: "Alpha BluRay",
                            indexer: "Two",
                            category: "TV",
                            size: 2 * 1024 * 1024,
                            seeders: 8,
                            epoch: Math.floor(Date.now() / 1000) - 86_400,
                            downloadType: "TORRENT",
                        },
                    ],
                }}
            />,
        );
        expandRefineSidebar();

        // Title.
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "alpha"},
        });
        await settleFilterCommits();
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Alpha BluRay",
        );
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: ""},
        });
        await settleFilterCommits();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        // Indexer.
        fireEvent.click(refineOption("refine-indexer-option", "One"));
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Alpha BluRay",
        );
        fireEvent.click(refineOption("refine-indexer-option", "One"));
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        // Category.
        fireEvent.click(refineOption("refine-category-option", "Movies"));
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Alpha BluRay",
        );
        fireEvent.click(refineOption("refine-category-option", "Movies"));
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        // Size, grabs/seeders, and age ranges.
        for (const [fieldTestId, value, clearTestId] of [
            [
                "number-filter-max-refine-size",
                "3",
                "number-filter-clear-refine-size",
            ],
            [
                "number-filter-min-refine-grabs",
                "5",
                "number-filter-clear-refine-grabs",
            ],
            [
                "number-filter-max-refine-age",
                "2",
                "number-filter-clear-refine-age",
            ],
        ]) {
            fireEvent.change(screen.getByTestId(fieldTestId), {
                target: {value},
            });
            await settleFilterCommits();
            expect(screen.getByTestId("search-result-row")).toHaveTextContent(
                "Alpha BluRay",
            );
            fireEvent.click(screen.getByTestId(clearTestId));
            expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
        }

        // Download type.
        fireEvent.click(
            within(screen.getByTestId("refine-type-chips")).getByRole(
                "button",
                {name: "TORRENT"},
            ),
        );
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Zulu WEB",
        );
    });

    it("should reset every result-side filter via refine-clear-all while leaving sorting, grouping, and selection untouched", async () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Zulu WEB",
                            indexer: "One",
                            category: "Movies",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "2",
                            title: "Alpha BluRay",
                            indexer: "Two",
                            category: "TV",
                            downloadType: "TORBOX",
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(screen.getByTestId("refine-sidebar-toggle"));
        expect(screen.getByTestId("refine-clear-all")).toBeDisabled();

        fireEvent.click(screen.getByTestId("sort-title"));
        // "Group TV episodes" defaults checked (no stored choice, so FM-189's
        // `choices.groupEpisodes ?? true`); flip it off
        // so the test can prove clear-all leaves this explicit choice alone.
        // Since FM-041 it lives in the display-options popover, which has to
        // be closed again before the role queries below can see the rest of
        // the document (see `openDisplayOptions`).
        expect(displayOption("Group TV episodes")).toBeChecked();
        fireEvent.click(displayOption("Group TV episodes"));
        expect(displayOption("Group TV episodes")).not.toBeChecked();
        closeDisplayOptions();
        fireEvent.click(
            screen.getByRole("checkbox", {name: "Select Alpha BluRay"}),
        );

        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "alpha"},
        });
        await settleFilterCommits();
        fireEvent.click(refineOption("refine-indexer-option", "One"));
        fireEvent.click(screen.getByRole("button", {name: "NZB"}));
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Alpha BluRay",
        );

        expect(screen.getByTestId("refine-clear-all")).toBeEnabled();
        fireEvent.click(screen.getByTestId("refine-clear-all"));
        expect(screen.getByTestId("refine-clear-all")).toBeDisabled();

        expect(screen.getByTestId("refine-filter-title")).toHaveValue("");
        expect(refineOption("refine-indexer-option", "One")).toHaveAttribute(
            "aria-pressed",
            "true",
        );
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
        // Sorting, grouping, and selection are untouched by clear-all.
        expect(screen.getByTestId("sort-title")).toHaveAttribute(
            "data-sort-direction",
            "asc",
        );
        expect(
            screen.getByRole("checkbox", {name: "Select Alpha BluRay"}),
        ).toBeChecked();
        expect(displayOption("Group TV episodes")).not.toBeChecked();
    });

    it("should reset a typed title filter, a size range, and a toggled quick filter on a new search while keeping them across onLoadMore", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            safeConfig: {
                searching: {
                    showQuickFilterButtons: true,
                    customQuickFilterButtons: [
                        "Source:WEB=/webrip|web-dl|webdl/",
                    ],
                },
            },
        };
        const {rerender: rerenderRoot} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Zulu WEB-DL",
                            indexer: "One",
                            category: "Movies",
                            size: 5 * 1024 * 1024,
                        },
                        {
                            searchResultId: "2",
                            title: "Alpha BluRay",
                            indexer: "Two",
                            category: "TV",
                            size: 2 * 1024 * 1024,
                        },
                    ],
                }}
                searchRequestId={1}
            />,
        );
        // `renderResults`' own `rerender` would replace the provider wrapper
        // and so remount `SearchResults`; a new search instead re-renders the
        // mounted component with new props.
        const rerenderResults = (ui: React.ReactNode) =>
            rerenderRoot(
                <DialogProvider>
                    <ToastProvider>{ui}</ToastProvider>
                </DialogProvider>,
            );
        expandRefineSidebar();
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "zulu"},
        });
        fireEvent.change(screen.getByTestId("number-filter-min-refine-size"), {
            target: {value: "4"},
        });
        fireEvent.click(screen.getByRole("button", {name: "WEB"}));
        await settleFilterCommits();
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("zulu");
        expect(screen.getByTestId("number-filter-min-refine-size")).toHaveValue(
            4,
        );
        expect(screen.getByRole("button", {name: "WEB"})).toHaveAttribute(
            "aria-pressed",
            "true",
        );
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Zulu WEB-DL",
        );

        // `onLoadMore` keeps the same `searchRequestId`: every pinned filter
        // survives it.
        rerenderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Zulu WEB-DL",
                            indexer: "One",
                            category: "Movies",
                            size: 5 * 1024 * 1024,
                        },
                        {
                            searchResultId: "2",
                            title: "Alpha BluRay",
                            indexer: "Two",
                            category: "TV",
                            size: 2 * 1024 * 1024,
                        },
                        {
                            searchResultId: "3",
                            title: "Zulu Extra",
                            indexer: "One",
                            category: "Movies",
                            size: 6 * 1024 * 1024,
                        },
                    ],
                }}
                searchRequestId={1}
            />,
        );
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("zulu");
        expect(screen.getByTestId("number-filter-min-refine-size")).toHaveValue(
            4,
        );
        expect(screen.getByRole("button", {name: "WEB"})).toHaveAttribute(
            "aria-pressed",
            "true",
        );
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Zulu WEB-DL",
        );

        // A new search (a new `searchRequestId`) resets every one of them.
        rerenderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "4",
                            title: "Charlie WEB-DL",
                            indexer: "One",
                            category: "Movies",
                            size: 3 * 1024 * 1024,
                        },
                        {
                            searchResultId: "5",
                            title: "Delta BluRay",
                            indexer: "Two",
                            category: "TV",
                            size: 1 * 1024 * 1024,
                        },
                    ],
                }}
                searchRequestId={2}
            />,
        );
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("");
        expect(
            screen.getByTestId("number-filter-clear-refine-size"),
        ).toBeDisabled();
        expect(screen.getByRole("button", {name: "WEB"})).toHaveAttribute(
            "aria-pressed",
            "false",
        );
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
    });

    it("should persist the refine-sidebar collapsed state in the existing search-results-table localStorage payload alongside sorting, while the title filter does not survive a fresh mount", async () => {
        // `vitest.setup.ts` installs the working `Storage` this
        // unmount/remount persistence round trip needs (jsdom's opaque origin
        // provides none of its own).
        const searchResults = [
            {
                searchResultId: "1",
                title: "Alpha Result",
                indexer: "Mock",
                category: "All",
            },
            {
                searchResultId: "2",
                title: "Bravo Result",
                indexer: "Mock",
                category: "All",
            },
        ];
        const {unmount} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults,
                }}
            />,
        );
        const toggle = screen.getByTestId("refine-sidebar-toggle");
        // Defaults collapsed in this non-browser test environment (matching
        // the below-`sm` default).
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute("aria-expanded", "true");
        fireEvent.click(screen.getByTestId("sort-title"));
        // FM-178: a typed title filter is scoped to this search's results and
        // is never written to the persisted payload.
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "alpha"},
        });
        await settleFilterCommits();
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Alpha Result",
        );
        unmount();

        // A fresh mount reads the same `hydra.search-results.table`
        // localStorage payload the sidebar's collapsed state shares with
        // sorting -- both come back -- but starts with a clean title filter,
        // since `filters` is no longer part of that payload.
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults,
                }}
            />,
        );
        expect(screen.getByTestId("refine-sidebar-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        expect(screen.getByTestId("sort-title")).toHaveAttribute(
            "data-sort-direction",
            "asc",
        );
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("");
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
    });

    it("should persist the refine sidebar's Category/Indexer collapse state in the existing search-results-table payload, independently of each other", () => {
        // `vitest.setup.ts` installs the working `Storage` this
        // unmount/remount persistence round trip needs.
        const searchResults = [
            {
                searchResultId: "1",
                title: "Alpha Result",
                indexer: "Mock",
                category: "All",
            },
        ];
        const {unmount} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults,
                }}
            />,
        );
        // The sidebar itself defaults collapsed in this non-browser test
        // environment (matching the below-`sm` default); expand it first so
        // its sections render at all.
        fireEvent.click(screen.getByTestId("refine-sidebar-toggle"));
        // Both sections default to expanded (today's behavior) with no
        // stored preference yet.
        expect(screen.getByTestId("refine-category-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        expect(screen.getByTestId("refine-indexer-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        fireEvent.click(screen.getByTestId("refine-category-toggle"));
        expect(screen.getByTestId("refine-category-toggle")).toHaveAttribute(
            "aria-expanded",
            "false",
        );
        expect(screen.getByTestId("refine-indexer-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        expect(storedChoices()).toMatchObject({
            refineCategoryOpen: false,
            refineIndexerOpen: true,
        });
        // Collapse the docked sidebar itself back to its own default before
        // unmounting, so only `categoryOpen`/`indexerOpen` -- not
        // `sidebarCollapsed`, out of this assertion's scope -- differ from
        // the fresh mount below.
        fireEvent.click(screen.getByTestId("refine-sidebar-toggle"));
        unmount();

        // A fresh mount over the same storage: Category stays collapsed while
        // Indexer stays expanded.
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults,
                }}
            />,
        );
        fireEvent.click(screen.getByTestId("refine-sidebar-toggle"));
        expect(screen.getByTestId("refine-category-toggle")).toHaveAttribute(
            "aria-expanded",
            "false",
        );
        expect(screen.getByTestId("refine-indexer-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
    });

    it("should load an old-shape stored payload lacking the refine collapse keys with both sections defaulting to expanded", () => {
        // A payload written before this task's two keys existed (or a
        // hand-edited one) still loads cleanly through `loadChoices`.
        seedChoices(JSON.stringify({sidebarCollapsed: false}));
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        expect(screen.getByTestId("refine-category-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        expect(screen.getByTestId("refine-indexer-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
    });

    it("should render both refine sections expanded without throwing when storage is unavailable", () => {
        // No storage at all -- this file's jsdom environment leaves
        // `window.localStorage` unavailable by default, which stands in for a
        // genuinely blocked `Storage`. Stated explicitly because
        // `vitest.setup.ts` installs a working store before every test.
        stubMissingLocalStorage();
        expect(() =>
            renderResults(
                <SearchResults
                    data={{
                        ...response,
                        numberOfAvailableResults: 1,
                        searchResults: [
                            {
                                searchResultId: "1",
                                title: "Alpha Result",
                                indexer: "Mock",
                                category: "All",
                            },
                        ],
                    }}
                />,
            ),
        ).not.toThrow();
        fireEvent.click(screen.getByTestId("refine-sidebar-toggle"));
        expect(screen.getByTestId("refine-category-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        expect(screen.getByTestId("refine-indexer-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
    });

    it("should never persist any refine filter, ignoring a stale stored one and resetting everything -- including the title filter -- on a fresh mount", () => {
        // `vitest.setup.ts` installs the working `Storage` this persistence
        // round trip needs.
        // A payload written by an older build (or by a hand-edited
        // localStorage entry) still carries a `filters` key -- including an
        // indexer/category selection and a title, both scoped to the results
        // of the search they were made in -- which must be ignored entirely
        // on mount; only the collapse state below is restored.
        seedChoices(
            JSON.stringify({
                filters: {
                    categories: ["Movies"],
                    indexers: ["Mock"],
                    title: "result",
                },
            }),
        );
        const searchResults = [
            {
                searchResultId: "1",
                title: "Alpha Result",
                indexer: "Mock",
                category: "Movies",
            },
            {
                searchResultId: "2",
                title: "Bravo Result",
                indexer: "Other",
                category: "TV",
            },
        ];
        const {unmount} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults,
                }}
            />,
        );
        fireEvent.click(screen.getByTestId("refine-sidebar-toggle"));
        // The stale stored title and selection are entirely ignored: every
        // filter starts at its own default, not the stored one.
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("");
        expect(selectedFilterValues("refine-indexer-option")).toEqual([
            "Mock",
            "Other",
        ]);
        expect(selectedFilterValues("refine-category-option")).toEqual([
            "Movies",
            "TV",
        ]);
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        // Typing a title and deselecting within this search still filters,
        // but none of it is ever written to the persisted payload.
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "result"},
        });
        fireEvent.click(
            screen
                .getAllByTestId("refine-indexer-option")
                .filter(
                    (option) =>
                        option.getAttribute("data-filter-value") === "Other",
                )[0],
        );
        fireEvent.click(
            screen
                .getAllByTestId("refine-category-option")
                .filter(
                    (option) =>
                        option.getAttribute("data-filter-value") === "TV",
                )[0],
        );
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);
        const stored: Record<string, unknown> = JSON.parse(
            storedChoicesJson() ?? "{}",
        );
        expect(stored).not.toHaveProperty("filters");
        unmount();

        // A fresh mount starts every filter at its default again -- no
        // title, every indexer and category selected -- since `filters` is
        // no longer part of the persisted payload.
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults,
                }}
            />,
        );
        // The sidebar itself comes back expanded from the same payload, so it
        // needs no second click here.
        expect(screen.getByTestId("refine-sidebar-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("");
        expect(selectedFilterValues("refine-indexer-option")).toEqual([
            "Mock",
            "Other",
        ]);
        expect(selectedFilterValues("refine-category-option")).toEqual([
            "Movies",
            "TV",
        ]);
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
    });

    it("should reselect every indexer and category when a new search arrives without discarding the other refine filters", () => {
        // `renderResults`' own `rerender` would replace the provider wrapper
        // too and so remount `SearchResults` from scratch, which is exactly
        // what this test must *not* do: a new search re-renders the mounted
        // component with new `data`/`searchRequestId` props.
        const {rerender: rerenderRoot} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha Result",
                            indexer: "Mock",
                            category: "Movies",
                        },
                        {
                            searchResultId: "2",
                            title: "Bravo Result",
                            indexer: "Other",
                            category: "TV",
                        },
                    ],
                }}
                searchRequestId={1}
            />,
        );
        const rerenderResults = (ui: React.ReactNode) =>
            rerenderRoot(
                <DialogProvider>
                    <ToastProvider>{ui}</ToastProvider>
                </DialogProvider>,
            );
        fireEvent.click(screen.getByTestId("refine-sidebar-toggle"));
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "result"},
        });
        fireEvent.click(
            screen
                .getAllByTestId("refine-indexer-option")
                .filter(
                    (option) =>
                        option.getAttribute("data-filter-value") === "Other",
                )[0],
        );
        fireEvent.click(
            screen
                .getAllByTestId("refine-category-option")
                .filter(
                    (option) =>
                        option.getAttribute("data-filter-value") === "TV",
                )[0],
        );
        expect(selectedFilterValues("refine-indexer-option")).toEqual(["Mock"]);
        expect(selectedFilterValues("refine-category-option")).toEqual([
            "Movies",
        ]);

        // Loading more results into the *same* search must not undo that
        // deselection.
        rerenderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha Result",
                            indexer: "Mock",
                            category: "Movies",
                        },
                        {
                            searchResultId: "2",
                            title: "Bravo Result",
                            indexer: "Other",
                            category: "TV",
                        },
                        {
                            searchResultId: "3",
                            title: "Charlie Result",
                            indexer: "Other",
                            category: "TV",
                        },
                    ],
                }}
                searchRequestId={1}
            />,
        );
        expect(selectedFilterValues("refine-indexer-option")).toEqual(["Mock"]);
        expect(selectedFilterValues("refine-category-option")).toEqual([
            "Movies",
        ]);

        // A new search does: every indexer and category of the new results is
        // selected, including ones the previous search never returned, while
        // the title filter the user typed survives.
        rerenderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "4",
                            title: "Delta Result",
                            indexer: "Mock",
                            category: "Movies",
                        },
                        {
                            searchResultId: "5",
                            title: "Echo Result",
                            indexer: "Third",
                            category: "Audio",
                        },
                    ],
                }}
                searchRequestId={2}
            />,
        );
        expect(selectedFilterValues("refine-indexer-option")).toEqual([
            "Mock",
            "Third",
        ]);
        expect(selectedFilterValues("refine-category-option")).toEqual([
            "Audio",
            "Movies",
        ]);
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("result");
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
    });

    it("should never persist the refine download-type selection or title filter, and reselect every type -- while resetting the title -- on a new search", async () => {
        // `vitest.setup.ts` installs the working `Storage` this persistence
        // round trip needs.
        // The download-type chips are derived from the loaded results exactly
        // like the indexer and category lists, so a stored selection has the
        // same failure mode: a search that returned only NZBs would hide
        // every torrent of the next search. The stored title is likewise
        // ignored: FM-178 scopes every refine filter to one search.
        seedChoices(
            JSON.stringify({
                filters: {downloadTypes: ["NZB"], title: "result"},
            }),
        );
        const {rerender: rerenderRoot} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha Result",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "2",
                            title: "Bravo Result",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "TORRENT",
                        },
                    ],
                }}
                searchRequestId={1}
            />,
        );
        // `renderResults`' own `rerender` would replace the provider wrapper
        // and so remount `SearchResults`; a new search instead re-renders the
        // mounted component with new props.
        const rerenderResults = (ui: React.ReactNode) =>
            rerenderRoot(
                <DialogProvider>
                    <ToastProvider>{ui}</ToastProvider>
                </DialogProvider>,
            );
        fireEvent.click(screen.getByTestId("refine-sidebar-toggle"));
        // The stored title and download-type selection are both ignored.
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("");
        expect(selectedTypeChips()).toEqual(["NZB", "TORRENT"]);
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        // Typing a title and deselecting within this search still filters,
        // but neither is ever written to the persisted payload.
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "alpha"},
        });
        await settleFilterCommits();
        fireEvent.click(typeChip("TORRENT"));
        expect(selectedTypeChips()).toEqual(["NZB"]);
        expect(screen.getByTestId("search-result-row")).toHaveTextContent(
            "Alpha Result",
        );
        const stored: Record<string, unknown> = JSON.parse(
            storedChoicesJson() ?? "{}",
        );
        expect(stored).not.toHaveProperty("filters");

        // Loading more into the *same* search keeps both the typed title and
        // the deselected type.
        rerenderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha Result",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "2",
                            title: "Bravo Result",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "TORRENT",
                        },
                        {
                            searchResultId: "3",
                            title: "Alpha Charlie",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "NZB",
                        },
                    ],
                }}
                searchRequestId={1}
            />,
        );
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("alpha");
        expect(selectedTypeChips()).toEqual(["NZB"]);
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        // A new search selects every download type of the new results,
        // including one the previous search never returned, and clears the
        // typed title.
        rerenderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "4",
                            title: "Charlie Result",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "TORRENT",
                        },
                        {
                            searchResultId: "5",
                            title: "Delta Result",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "TORBOX",
                        },
                    ],
                }}
                searchRequestId={2}
            />,
        );
        expect(screen.getByTestId("refine-filter-title")).toHaveValue("");
        expect(selectedTypeChips()).toEqual(["TORBOX", "TORRENT"]);
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
    });

    it("should gather every display preference into one accessible display-options popover", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {showIndexerSelection: true};
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: duplicateAcrossDownloadTypes,
                }}
            />,
        );
        const toggle = screen.getByTestId("display-options-toggle");
        expect(toggle).toHaveAttribute("aria-haspopup", "true");
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByTestId("display-options")).not.toBeInTheDocument();

        const popover = openDisplayOptions();
        expect(toggle).toHaveAttribute("aria-expanded", "true");
        // Every entry is a real checkbox with an accessible name and a
        // queryable checked state; the two grouping toggles keep the exact
        // labels and defaults they had in the toolbar before this task.
        expect(
            within(popover)
                .getAllByRole("checkbox")
                .map((entry) => [
                    entry.getAttribute("aria-label") ??
                        entry.closest("label")?.textContent,
                    (entry as HTMLInputElement).checked,
                ]),
        ).toEqual([
            ["Group TV episodes", true],
            ["Group same titles", true],
            ["Group torrent and Usenet results", false],
            ["Expand groups by default", false],
            ["Compact rows", false],
            ["Highlight recent", false],
            ["Show duplicate expand controls", false],
            ["Show covers", false],
            ["Hide downloaded results (0)", false],
            ["Mark groups with downloaded results", false],
            ["Show languages", false],
            ["Show indexer summary", true],
            ["Category", true],
            ["Details", true],
            ["Show refine sidebar", false],
        ]);
    });

    // FM-198: legacy's "Hide already downloaded results"
    // (`search-results-controller.js:170,210,311,719` at `3ce28441e^`),
    // restored as a fourth ADR-0054 display option. Off by default (owner,
    // 2026-09-19), and its count is every *loaded* result carrying a
    // `downloadedAt`, independent of the option's own checked state.
    describe("hide downloaded results", () => {
        it("should leave the option off, with its count in the label, and every result visible when nothing is stored", () => {
            renderResults(
                <SearchResults
                    data={{
                        ...response,
                        numberOfAvailableResults: 2,
                        searchResults: [
                            {
                                searchResultId: "1",
                                title: "Downloaded release",
                                indexer: "One",
                                category: "All",
                                downloadedAt: "2026-09-18T00:00:00Z",
                            },
                            {
                                searchResultId: "2",
                                title: "Fresh release",
                                indexer: "Two",
                                category: "All",
                            },
                        ],
                    }}
                />,
            );
            expect(
                displayOption("Hide downloaded results (1)"),
            ).not.toBeChecked();
            closeDisplayOptions();
            expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
        });

        // Owner (2026-09-19): the entry's own tooltip, distinguishing what
        // it reads (a persisted `downloadedAt`, from an earlier session or
        // an earlier search) from the row's unconditional `Downloaded` chip,
        // which also lights up for a send from *this* session.
        it("should carry an accessible tooltip clarifying it reads only a persisted downloadedAt, not this session's own sends", async () => {
            renderResults(
                <SearchResults
                    data={{
                        ...response,
                        numberOfAvailableResults: 1,
                        searchResults: [
                            {
                                searchResultId: "1",
                                title: "One",
                                indexer: "One",
                                category: "All",
                            },
                        ],
                    }}
                />,
            );
            const entry = displayOption("Hide downloaded results (0)");
            fireEvent.mouseOver(entry);
            const tooltip = await screen.findByRole("tooltip");
            expect(tooltip).toHaveTextContent(
                "not one you just downloaded in this search",
            );
            closeDisplayOptions();
        });

        it("should hide exactly the downloadedAt rows, drop them from selection, lower the summary's filtered count, and persist the choice when toggled on", () => {
            renderResults(
                <SearchResults
                    data={{
                        ...response,
                        numberOfAvailableResults: 2,
                        searchResults: [
                            {
                                searchResultId: "1",
                                title: "Downloaded release",
                                indexer: "One",
                                category: "All",
                                downloadedAt: "2026-09-18T00:00:00Z",
                            },
                            {
                                searchResultId: "2",
                                title: "Fresh release",
                                indexer: "Two",
                                category: "All",
                            },
                        ],
                    }}
                />,
            );
            closeDisplayOptions();
            fireEvent.click(
                screen.getByRole("checkbox", {
                    name: "Select Downloaded release",
                }),
            );
            fireEvent.click(displayOption("Hide downloaded results (1)"));
            expect(displayOption("Hide downloaded results (1)")).toBeChecked();
            closeDisplayOptions();
            const rows = screen.getAllByTestId("search-result-row");
            expect(rows).toHaveLength(1);
            expect(rows[0]).toHaveTextContent("Fresh release");
            expect(
                screen.getByTestId("search-results-summary"),
            ).toHaveTextContent("1 of 2 loaded · 1 filtered");
            expect(
                screen.queryByRole("checkbox", {
                    name: "Select Downloaded release",
                }),
            ).not.toBeInTheDocument();
            expect(storedChoices()).toMatchObject({hideDownloaded: true});
        });

        it("should hide the downloadedAt rows on mount when the preference is stored", () => {
            seedChoices(JSON.stringify({hideDownloaded: true}));
            renderResults(
                <SearchResults
                    data={{
                        ...response,
                        numberOfAvailableResults: 2,
                        searchResults: [
                            {
                                searchResultId: "1",
                                title: "Downloaded release",
                                indexer: "One",
                                category: "All",
                                downloadedAt: "2026-09-18T00:00:00Z",
                            },
                            {
                                searchResultId: "2",
                                title: "Fresh release",
                                indexer: "Two",
                                category: "All",
                            },
                        ],
                    }}
                />,
            );
            expect(displayOption("Hide downloaded results (1)")).toBeChecked();
            closeDisplayOptions();
            const rows = screen.getAllByTestId("search-result-row");
            expect(rows).toHaveLength(1);
            expect(rows[0]).toHaveTextContent("Fresh release");
        });

        it("should read the same count in both checked states and grow it as more results load", () => {
            const base = {
                ...response,
                numberOfAvailableResults: 3,
                searchResults: [
                    {
                        searchResultId: "1",
                        title: "One",
                        indexer: "One",
                        category: "All",
                        downloadedAt: "2026-09-18T00:00:00Z",
                    },
                    {
                        searchResultId: "2",
                        title: "Two",
                        indexer: "Two",
                        category: "All",
                        downloadedAt: "2026-09-18T00:00:00Z",
                    },
                    {
                        searchResultId: "3",
                        title: "Three",
                        indexer: "Three",
                        category: "All",
                    },
                ],
            };
            const {rerender} = renderResults(<SearchResults data={base} />);
            expect(
                displayOption("Hide downloaded results (2)"),
            ).not.toBeChecked();
            fireEvent.click(displayOption("Hide downloaded results (2)"));
            expect(displayOption("Hide downloaded results (2)")).toBeChecked();
            closeDisplayOptions();

            rerender(
                <DialogProvider>
                    <ToastProvider>
                        <SearchResults
                            data={{
                                ...base,
                                numberOfAvailableResults: 4,
                                searchResults: [
                                    ...base.searchResults,
                                    {
                                        searchResultId: "4",
                                        title: "Four",
                                        indexer: "Four",
                                        category: "All",
                                        downloadedAt: "2026-09-18T00:00:00Z",
                                    },
                                ],
                            }}
                        />
                    </ToastProvider>
                </DialogProvider>,
            );
            expect(displayOption("Hide downloaded results (3)")).toBeChecked();
        });

        it("should show the chip for a persisted download without a session send, keep the unchanged session-send chip, show exactly one chip when both hold, and none when neither does", () => {
            window.__NZBHYDRA_BOOTSTRAP__ = {baseUrl: "/"};
            renderResults(
                <SearchResults
                    data={{
                        ...response,
                        numberOfAvailableResults: 4,
                        searchResults: [
                            {
                                searchResultId: "1",
                                title: "Persisted only",
                                indexer: "One",
                                category: "All",
                                downloadedAt: "2026-09-18T00:00:00Z",
                            },
                            {
                                searchResultId: "2",
                                title: "Session send only",
                                indexer: "Two",
                                category: "All",
                            },
                            {
                                searchResultId: "3",
                                title: "Both",
                                indexer: "Three",
                                category: "All",
                                downloadedAt: "2026-09-18T00:00:00Z",
                            },
                            {
                                searchResultId: "4",
                                title: "Neither",
                                indexer: "Four",
                                category: "All",
                            },
                        ],
                    }}
                />,
            );
            closeDisplayOptions();
            const rowFor = (title: string) =>
                screen.getByText(title).closest("tr") as HTMLElement;

            // Persisted only: the chip renders on mount, with no send.
            expect(
                within(rowFor("Persisted only")).getByRole("img", {
                    name: "Downloaded",
                }),
            ).toBeVisible();
            // Neither: no chip until something happens.
            expect(
                within(rowFor("Neither")).queryByRole("img", {
                    name: "Downloaded",
                }),
            ).not.toBeInTheDocument();

            // Session send only: unchanged FM-186 behaviour -- the chip
            // appears once this session sends it.
            fireEvent.click(
                within(rowFor("Session send only")).getByTestId("download-nzb"),
            );
            expect(
                within(rowFor("Session send only")).getByRole("img", {
                    name: "Downloaded",
                }),
            ).toBeVisible();

            // Both: a session send on a row that already carries
            // `downloadedAt` still renders exactly one chip.
            fireEvent.click(within(rowFor("Both")).getByTestId("download-nzb"));
            expect(
                within(rowFor("Both")).getAllByRole("img", {
                    name: "Downloaded",
                }),
            ).toHaveLength(1);
        });

        it("should hide the persisted-download row while keeping a row sent this session, its chip, and its visibility, once the option is on", () => {
            window.__NZBHYDRA_BOOTSTRAP__ = {baseUrl: "/"};
            renderResults(
                <SearchResults
                    data={{
                        ...response,
                        numberOfAvailableResults: 2,
                        searchResults: [
                            {
                                searchResultId: "1",
                                title: "Persisted download",
                                indexer: "One",
                                category: "All",
                                downloadedAt: "2026-09-18T00:00:00Z",
                            },
                            {
                                searchResultId: "2",
                                title: "Sent this session",
                                indexer: "Two",
                                category: "All",
                            },
                        ],
                    }}
                />,
            );
            closeDisplayOptions();
            fireEvent.click(
                within(
                    screen
                        .getByText("Sent this session")
                        .closest("tr") as HTMLElement,
                ).getByTestId("download-nzb"),
            );
            fireEvent.click(displayOption("Hide downloaded results (1)"));
            closeDisplayOptions();

            expect(
                screen.queryByText("Persisted download"),
            ).not.toBeInTheDocument();
            const remaining = screen.getByTestId("search-result-row");
            expect(remaining).toHaveTextContent("Sent this session");
            expect(
                within(remaining).getByRole("img", {name: "Downloaded"}),
            ).toBeVisible();
        });
    });

    // #1128: "Mark groups with downloaded results" marks a group's head row:
    // filled when the head itself was downloaded, outlined when another
    // result of its group was.
    describe("mark groups with downloaded results", () => {
        const groupedResults = (headDownloaded: boolean) => ({
            ...response,
            numberOfAvailableResults: 3,
            searchResults: [
                {
                    searchResultId: "1",
                    title: "Same release",
                    indexer: "One",
                    category: "All",
                    epoch: 1_700_000_000,
                    ...(headDownloaded
                        ? {downloadedAt: "2026-09-18T00:00:00Z"}
                        : {}),
                },
                {
                    searchResultId: "2",
                    title: "Same release",
                    indexer: "Two",
                    category: "All",
                    epoch: 1_600_000_000,
                    downloadedAt: "2026-09-18T00:00:00Z",
                },
                {
                    searchResultId: "3",
                    title: "Unrelated release",
                    indexer: "Three",
                    category: "All",
                    epoch: 1_500_000_000,
                },
            ],
        });
        const marks = () =>
            screen
                .queryAllByTestId("search-result-group-download-mark")
                .map((mark) => [
                    mark.closest("tr")?.textContent?.includes("Same release")
                        ? "Same release"
                        : "other",
                    mark.getAttribute("data-mark"),
                    mark.getAttribute("aria-label") ??
                        mark.querySelector("title")?.textContent,
                ]);

        it("should mark nothing while the option is off", () => {
            renderResults(<SearchResults data={groupedResults(false)} />);
            expect(marks()).toEqual([]);
        });

        it("should mark the head with an outlined check when another member was downloaded, and persist the choice", () => {
            renderResults(<SearchResults data={groupedResults(false)} />);
            fireEvent.click(
                displayOption("Mark groups with downloaded results"),
            );
            closeDisplayOptions();
            expect(marks()).toEqual([
                [
                    "Same release",
                    "member",
                    "1 other result in this group downloaded",
                ],
            ]);
            // The unmarked row keeps the slot, so both titles start at one x.
            expect(
                screen.getAllByTestId("search-result-download-mark-spacer"),
            ).toHaveLength(1);
            expect(storedChoices()).toMatchObject({markDownloadedGroups: true});
        });

        it("should mark a downloaded head with a filled check", () => {
            seedChoices(JSON.stringify({markDownloadedGroups: true}));
            renderResults(<SearchResults data={groupedResults(true)} />);
            expect(marks()).toEqual([["Same release", "self", "Downloaded"]]);
        });

        it("should still mark the head when the downloaded member is hidden", () => {
            seedChoices(
                JSON.stringify({
                    hideDownloaded: true,
                    markDownloadedGroups: true,
                }),
            );
            renderResults(<SearchResults data={groupedResults(false)} />);
            expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
            expect(marks()).toEqual([
                [
                    "Same release",
                    "member",
                    "1 other result in this group downloaded",
                ],
            ]);
        });

        it("should not mark a result that heads no group", () => {
            seedChoices(
                JSON.stringify({
                    groupTitles: false,
                    markDownloadedGroups: true,
                }),
            );
            renderResults(<SearchResults data={groupedResults(true)} />);
            expect(marks()).toEqual([]);
            expect(
                screen.queryByTestId("search-result-download-mark-spacer"),
            ).not.toBeInTheDocument();
        });
    });

    it("should keep the relocated grouping toggles driving the same grouping behavior", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: duplicateAcrossDownloadTypes,
                }}
            />,
        );
        // Ungrouped download types keep the same title in two separate title
        // groups, so both rows render on their own.
        closeDisplayOptions();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        fireEvent.click(displayOption("Group torrent and Usenet results"));
        expect(displayOption("Group torrent and Usenet results")).toBeChecked();
        closeDisplayOptions();
        // Grouped, the pair becomes one title group with a collapsed second
        // member reachable through the existing expansion control.
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", {name: "Expand group"}));
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
    });

    // Owner (2026-09-18): legacy's "Expand groups by default"
    // (`search-results-controller.js:199`), never migrated. It seeds the title
    // groups only -- duplicates keep their own control and start collapsed,
    // as they did in legacy (`directives/search-result.js:23`).
    it("should start title groups expanded while expand groups by default is on, and keep per-group overrides until the option itself flips", () => {
        const sameTitle = [
            {
                searchResultId: "1",
                title: "Shared Release",
                indexer: "One",
                category: "Movies",
                downloadType: "NZB",
            },
            {
                searchResultId: "2",
                title: "Shared.Release",
                indexer: "Two",
                category: "Movies",
                downloadType: "NZB",
            },
        ];
        const {rerender} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: sameTitle,
                }}
            />,
        );
        // Off by default, so the group renders collapsed as before.
        expect(displayOption("Expand groups by default")).not.toBeChecked();
        closeDisplayOptions();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);

        fireEvent.click(displayOption("Expand groups by default"));
        closeDisplayOptions();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        // A group the user collapses by hand stays collapsed while the option
        // is on -- the override outranks the default.
        fireEvent.click(screen.getByRole("button", {name: "Collapse group"}));
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);

        // Flipping the option drops that override rather than inverting its
        // meaning, so every group follows the new default.
        fireEvent.click(displayOption("Expand groups by default"));
        closeDisplayOptions();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);
        fireEvent.click(displayOption("Expand groups by default"));
        closeDisplayOptions();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        // A group that arrives later (load-more, a further page) follows the
        // option too: the state holds the exceptions, so nothing has to be
        // re-seeded when the result set grows.
        rerender(
            <DialogProvider>
                <ToastProvider>
                    <SearchResults
                        data={{
                            ...response,
                            numberOfAvailableResults: 4,
                            searchResults: [
                                ...sameTitle,
                                {
                                    searchResultId: "3",
                                    title: "Later Release",
                                    indexer: "One",
                                    category: "Movies",
                                    downloadType: "NZB",
                                },
                                {
                                    searchResultId: "4",
                                    title: "Later.Release",
                                    indexer: "Two",
                                    category: "Movies",
                                    downloadType: "NZB",
                                },
                            ],
                        }}
                    />
                </ToastProvider>
            </DialogProvider>,
        );
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(4);
    });

    // Owner (2026-09-18): clicking a grouping option must leave the pointer on
    // the entry it just clicked. The two conditional entries therefore come
    // after both options that hide them -- a row appearing or disappearing
    // above the pointer slides every later row under it.
    it("should never move a grouping entry by toggling it", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "Movies",
                        },
                    ],
                }}
            />,
        );
        const labels = () =>
            within(openDisplayOptions())
                .getAllByRole("checkbox")
                .map(
                    (entry) =>
                        entry.getAttribute("aria-label") ??
                        entry.closest("label")?.textContent ??
                        "",
                );
        expect(labels().slice(0, 4)).toEqual([
            "Group TV episodes",
            "Group same titles",
            "Group torrent and Usenet results",
            "Expand groups by default",
        ]);

        // Each toggle leaves itself, and everything above it, exactly where it
        // was; only entries below it may come and go.
        for (const [index, label] of [
            [0, "Group TV episodes"],
            [1, "Group same titles"],
        ] as Array<[number, string]>) {
            const before = labels();
            fireEvent.click(displayOption(label));
            const after = labels();
            expect(after[index]).toBe(label);
            expect(after.slice(0, index + 1)).toEqual(
                before.slice(0, index + 1),
            );
            fireEvent.click(displayOption(label));
        }
        closeDisplayOptions();
    });

    it("should hide the expand-by-default entry only while neither grouping kind can form a group", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "Movies",
                        },
                    ],
                }}
            />,
        );
        const entries = () =>
            [
                "Group torrent and Usenet results",
                "Expand groups by default",
            ].map((name) =>
                within(openDisplayOptions()).queryByRole("checkbox", {name}),
            );
        expect(entries().every((entry) => entry !== null)).toBe(true);

        // Episode grouping alone still forms groups, so both entries stay.
        fireEvent.click(displayOption("Group same titles"));
        expect(entries().every((entry) => entry !== null)).toBe(true);

        // With both off the only groups left are the duplicate ones: they
        // have their own control, never start expanded, and never hold a
        // torrent, so neither entry could change anything.
        fireEvent.click(displayOption("Group TV episodes"));
        expect(entries().every((entry) => entry === null)).toBe(true);

        fireEvent.click(displayOption("Group TV episodes"));
        expect(entries().every((entry) => entry !== null)).toBe(true);
    });

    // Owner defect (2026-09-18, user screenshot): a torrent and an NZB shared
    // one group although "Group torrent and Usenet results" was off, because
    // the episode branch -- which a TV search takes by default -- never
    // applied that option. See `resultTable.ts:groupingKey`.
    it("should keep a torrent and a Usenet result in separate episode groups until torrent and Usenet grouping is on", () => {
        const episodePair = [
            {
                searchResultId: "1",
                title: "Show S01E01 WEB",
                indexer: "One",
                category: "TV HD",
                showtitle: "Show",
                season: "1",
                episode: "1",
                downloadType: "NZB",
            },
            {
                searchResultId: "2",
                title: "Show.S01E01.WEB",
                indexer: "Two",
                category: "TV HD",
                showtitle: "Show",
                season: "1",
                episode: "1",
                downloadType: "TORRENT",
            },
        ];
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: episodePair,
                }}
            />,
        );
        expect(displayOption("Group TV episodes")).toBeChecked();
        expect(
            displayOption("Group torrent and Usenet results"),
        ).not.toBeChecked();
        closeDisplayOptions();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);

        fireEvent.click(displayOption("Group torrent and Usenet results"));
        closeDisplayOptions();
        // One episode group now, with the second member behind the existing
        // expansion control.
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", {name: "Expand group"}));
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
    });

    // Owner (2026-09-18): title grouping used to be unconditional, so results
    // that merely shared a title always collapsed into one row. "Group same
    // titles" is that grouping's own switch, defaulting on so nothing changes
    // until it is used.
    it("should stop collapsing same-titled results once group same titles is off", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Shared Release",
                            indexer: "One",
                            category: "Movies",
                            downloadType: "NZB",
                        },
                        {
                            searchResultId: "2",
                            title: "Shared.Release",
                            indexer: "Two",
                            category: "Movies",
                            downloadType: "NZB",
                        },
                    ],
                }}
            />,
        );
        expect(displayOption("Group same titles")).toBeChecked();
        closeDisplayOptions();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);

        fireEvent.click(displayOption("Group same titles"));
        expect(displayOption("Group same titles")).not.toBeChecked();
        closeDisplayOptions();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
    });

    it("should tighten row density only while compact rows is enabled", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const table = screen.getByTestId("search-results-table");
        // Defaults off, so the default row density -- and every accepted
        // default-state geometry baseline measured against it -- is untouched.
        // The rendered padding/height reduction itself is asserted in the
        // browser (`results.spec.ts`), which jsdom cannot measure.
        expect(table).toHaveAttribute("data-compact-rows", "false");

        fireEvent.click(displayOption("Compact rows"));
        expect(displayOption("Compact rows")).toBeChecked();
        closeDisplayOptions();
        expect(table).toHaveAttribute("data-compact-rows", "true");

        fireEvent.click(displayOption("Compact rows"));
        closeDisplayOptions();
        expect(table).toHaveAttribute("data-compact-rows", "false");
    });

    it("should flag recent results with two independent properties only while highlight recent is enabled", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: agedResults(),
                }}
            />,
        );
        const stripe = (title: string) =>
            getComputedStyle(
                resultRow(title).querySelector('td[data-label="Select"]')!,
            ).boxShadow;
        const ageColor = (title: string) =>
            getComputedStyle(
                resultRow(title).querySelector('td[data-label="Age"]')!,
            ).color;

        // Defaults off: nothing is flagged, so the default rendering is
        // unchanged even for a one-day-old result.
        expect(stripe("Recent release")).toBe(stripe("Older release"));
        expect(ageColor("Recent release")).toBe(ageColor("Older release"));

        fireEvent.click(displayOption("Highlight recent"));
        expect(displayOption("Highlight recent")).toBeChecked();
        closeDisplayOptions();

        // The flag combines two properties, so it does not depend on hue
        // alone: a left-edge inset stripe the older row does not draw, and a
        // distinct age-column text color.
        expect(stripe("Recent release")).toContain("inset");
        expect(stripe("Older release")).not.toContain("inset");
        expect(ageColor("Recent release")).not.toBe(ageColor("Older release"));
        // A result with no `epoch` has no computable age and is never flagged.
        expect(stripe("Ageless release")).not.toContain("inset");
        expect(ageColor("Ageless release")).toBe(ageColor("Older release"));
    });

    it("should render a cover tile only while show covers is enabled, framed at the configured maximum width and resolved against the application base", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/hydra/",
            safeConfig: {searching: {coverSize: 140}},
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Absolute cover",
                            indexer: "Mock",
                            category: "Movies",
                            cover: "https://artworks.thetvdb.com/banners/poster.jpg",
                        },
                        {
                            searchResultId: "2",
                            title: "Proxied cover",
                            indexer: "Mock",
                            category: "Movies",
                            cover: "cache/aHR0cHM6Ly9leGFtcGxlLmNvbS9wLmpwZw/q3Pz-_0Xs9c1kXg0Yb6tY2Vn5mJ4oPq1rS8uVwXyZ0A",
                        },
                        {
                            searchResultId: "3",
                            title: "Coverless result",
                            indexer: "Mock",
                            category: "Movies",
                        },
                    ],
                }}
            />,
        );
        // Off by default (the owner's choice; legacy defaulted this on), so
        // neither a tile nor an image renders for the two results that carry
        // a cover.
        closeDisplayOptions();
        expect(
            screen.queryAllByTestId("search-result-cover-tile"),
        ).toHaveLength(0);
        expect(screen.queryAllByTestId("search-result-cover")).toHaveLength(0);

        fireEvent.click(displayOption("Show covers"));
        expect(displayOption("Show covers")).toBeChecked();
        closeDisplayOptions();

        expect(screen.getAllByTestId("search-result-cover-tile")).toHaveLength(
            2,
        );
        const tile = within(resultRow("Absolute cover")).getByTestId(
            "search-result-cover-tile",
        );
        // FM-179: the reserved footprint. Height is fixed and the width has a
        // floor, both stated before the image exists, so nothing about this
        // box depends on the response arriving -- and the ceiling is
        // `searching.coverSize` (ADR-0054), which is also the width the
        // full-size preview renders at.
        const tileStyle = getComputedStyle(tile);
        expect(tileStyle.height).toBe("56px");
        expect(tileStyle.minWidth).toBe("38px");
        expect(tileStyle.maxWidth).toBe("140px");
        expect(tileStyle.boxSizing).toBe("border-box");
        expect(tileStyle.overflow).toBe("hidden");
        expect(tileStyle.borderStyle).toBe("solid");
        expect(tileStyle.borderWidth).toBe("1px");
        // The frame's three visual values are read from the theme, not
        // authored: these are MUI's *default* theme (no `ThemeProvider` in
        // this test), so `shape.borderRadius` is 4 and the two palette roles
        // are the light-mode ones. The application theme's own 8px radius and
        // dark tokens are what the browser gate shows.
        expect(tileStyle.borderRadius).toBe("4px");
        expect(tileStyle.borderColor).toBe("rgba(0, 0, 0, 0.12)");
        expect(tileStyle.backgroundColor).toBe("rgba(0, 0, 0, 0.04)");
        expect(tile).toHaveAttribute("data-cover-state", "loading");

        const absolute = within(tile).getByTestId("search-result-cover");
        // The indexer's own URL is used verbatim; the proxied path is resolved
        // through the transport, so it stays under a non-root application base
        // instead of becoming a root path.
        expect(absolute).toHaveAttribute(
            "src",
            "https://artworks.thetvdb.com/banners/poster.jpg",
        );
        expect(absolute).toHaveAttribute("alt", "");
        expect(absolute).toHaveAttribute("loading", "lazy");
        // Height-driven inside the frame: the tile decides the size, the
        // aspect ratio decides the width.
        expect(getComputedStyle(absolute).height).toBe("100%");
        expect(getComputedStyle(absolute).width).toBe("auto");
        expect(getComputedStyle(absolute).display).toBe("block");

        fireEvent.load(absolute);
        expect(tile).toHaveAttribute("data-cover-state", "loaded");

        expect(
            within(resultRow("Proxied cover")).getByTestId(
                "search-result-cover",
            ),
        ).toHaveAttribute(
            "src",
            "http://localhost:3000/hydra/cache/aHR0cHM6Ly9leGFtcGxlLmNvbS9wLmpwZw/q3Pz-_0Xs9c1kXg0Yb6tY2Vn5mJ4oPq1rS8uVwXyZ0A",
        );
        // A result without a cover renders neither tile nor image and
        // reserves nothing.
        expect(
            within(resultRow("Coverless result")).queryByTestId(
                "search-result-cover-tile",
            ),
        ).not.toBeInTheDocument();
        expect(
            within(resultRow("Coverless result")).queryByTestId(
                "search-result-cover",
            ),
        ).not.toBeInTheDocument();

        // The tile sits between the expand slots and the title text, in the
        // title cell's own row stack, so the title still follows it.
        expect(
            [...tile.parentElement!.children].map(
                (element) =>
                    element.getAttribute("data-testid") ?? element.textContent,
            ),
        ).toEqual(["search-result-cover-tile", "Absolute cover"]);

        fireEvent.click(displayOption("Show covers"));
        closeDisplayOptions();
        expect(
            screen.queryAllByTestId("search-result-cover-tile"),
        ).toHaveLength(0);
        expect(screen.queryAllByTestId("search-result-cover")).toHaveLength(0);
    });

    it("should cap the cover tile at 100px when the configuration carries no usable cover size", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {searching: {coverSize: 0}},
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Absolute cover",
                            indexer: "Mock",
                            category: "Movies",
                            cover: "https://artworks.thetvdb.com/banners/poster.jpg",
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(displayOption("Show covers"));
        closeDisplayOptions();
        expect(
            getComputedStyle(screen.getByTestId("search-result-cover-tile"))
                .maxWidth,
        ).toBe("100px");
    });

    it("should middle-align only the rows that render a cover tile", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {searching: {coverSize: 120}},
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Absolute cover",
                            indexer: "Mock",
                            category: "Movies",
                            cover: "https://artworks.thetvdb.com/banners/poster.jpg",
                        },
                        {
                            searchResultId: "2",
                            title: "Coverless result",
                            indexer: "Mock",
                            category: "Movies",
                        },
                    ],
                }}
            />,
        );
        // Nothing is flagged while the option is off, not even for the result
        // that has a cover: the flag says "this row renders a tile".
        closeDisplayOptions();
        expect(resultRow("Absolute cover")).not.toHaveAttribute(
            "data-has-cover",
        );

        fireEvent.click(displayOption("Show covers"));
        closeDisplayOptions();

        // FM-179: the attribute the table's `verticalAlign: middle` rule is
        // keyed on (the rule itself is a descendant selector in the table's
        // `sx`, which a jsdom cascade cannot resolve -- the browser gate
        // measures the rendered alignment).
        expect(resultRow("Absolute cover")).toHaveAttribute("data-has-cover");
        expect(resultRow("Coverless result")).not.toHaveAttribute(
            "data-has-cover",
        );
        // The title cell's own stack follows the same split: centred on the
        // tile where there is one, FM-175's top alignment where there is not.
        const titleStack = (title: string) =>
            getComputedStyle(
                within(resultRow(title)).getByTestId("search-result-title")
                    .firstElementChild!,
            ).alignItems;
        expect(titleStack("Absolute cover")).toBe("center");
        expect(titleStack("Coverless result")).toBe("flex-start");
    });

    it("should turn a cover that fails to load into a quiet empty tile with no image and no trigger", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {searching: {coverSize: 120}},
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Broken cover",
                            indexer: "Mock",
                            category: "Movies",
                            cover: "https://artworks.thetvdb.com/banners/gone.jpg",
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(displayOption("Show covers"));
        closeDisplayOptions();

        fireEvent.error(screen.getByTestId("search-result-cover"));

        const tile = screen.getByTestId("search-result-cover-tile");
        expect(tile).toHaveAttribute("data-cover-state", "failed");
        // The image is *removed*, not hidden: a hidden element with a failed
        // `src` is what paints a broken-image glyph.
        expect(
            screen.queryByTestId("search-result-cover"),
        ).not.toBeInTheDocument();
        expect(tile.querySelector("img")).toBeNull();
        // The footprint is unchanged, so the row does not move when a cover
        // turns out to be unreachable.
        expect(getComputedStyle(tile).height).toBe("56px");
        expect(getComputedStyle(tile).minWidth).toBe("38px");
        // Nothing to show, so nothing to operate: not a button, not in the
        // accessibility tree, and inert.
        expect(tile.tagName).toBe("DIV");
        expect(tile).toHaveAttribute("aria-hidden");
        expect(tile).not.toHaveAttribute("aria-label");
        fireEvent.pointerEnter(tile);
        fireEvent.click(tile);
        expect(
            screen.queryByTestId("search-result-cover-popover"),
        ).not.toBeInTheDocument();
    });

    it("should preview the full-size cover on hover and on focus, without ever taking focus off the trigger", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {searching: {coverSize: 140}},
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Absolute cover",
                            indexer: "Mock",
                            category: "Movies",
                            cover: "https://artworks.thetvdb.com/banners/poster.jpg",
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(displayOption("Show covers"));
        closeDisplayOptions();

        const tile = screen.getByTestId("search-result-cover-tile");
        // The trigger's own anatomy: a real button whose accessible name is
        // this action, advertising the surface it opens and its state. The
        // thumbnail inside keeps `alt=""`, so the name is the button's only
        // text and the row's title stays the row's accessible content. FM-196
        // moved the click to a second surface and left all of this alone --
        // `aria-expanded` still describes the hover preview.
        expect(tile.tagName).toBe("BUTTON");
        expect(tile).toHaveAttribute("type", "button");
        expect(tile).toHaveAttribute(
            "aria-label",
            "Show cover for Absolute cover",
        );
        expect(tile).toHaveAttribute("aria-haspopup", "dialog");
        expect(tile).toHaveAttribute("aria-expanded", "false");
        expect(
            screen.queryByTestId("search-result-cover-popover"),
        ).not.toBeInTheDocument();

        // Hover.
        fireEvent.pointerEnter(tile, {pointerType: "mouse"});
        const popover = screen.getByTestId("search-result-cover-popover");
        expect(tile).toHaveAttribute("aria-expanded", "true");
        // The same image, at the configured full-size width -- the size the
        // thumbnail is a thumbnail *of*.
        const preview = popover.querySelector("img")!;
        expect(preview).toHaveAttribute(
            "src",
            within(tile).getByTestId("search-result-cover").getAttribute("src"),
        );
        expect(preview).toHaveAttribute("alt", "");
        expect(getComputedStyle(preview).width).toBe("140px");
        expect(getComputedStyle(preview).height).toBe("auto");
        // The preview floats over an untouched page: MUI's `Modal` scroll
        // lock is disabled, so opening it takes away neither the document's
        // scrollbar nor the width that scrollbar occupied.
        expect(document.body.style.overflow).toBe("");
        expect(document.body.style.paddingRight).toBe("");

        fireEvent.pointerLeave(tile);
        // The popover leaves the DOM at the end of MUI's own exit transition,
        // so every close below is awaited rather than asserted synchronously.
        await popoverClosed();

        // FM-196: the four gestures that used to toggle this preview -- a tap,
        // a mouse click after a keyboard focus, Enter and Space -- now open
        // the lightbox instead. Each leg below is the FM-179 leg it replaces,
        // re-based: what it asserts is that the preview is *not* what the
        // click decides. The lightbox's own contract is the case after this
        // one.
        //
        // A touch tap, in the order a browser really emits: the synthesized
        // hover arrives *and leaves* again, and the button takes focus, all
        // before the click. Measured in Chromium touch emulation:
        // `pointerenter:touch -> pointerleave:touch -> mouseenter -> focus ->
        // click`. The synthesized hover must still not open the preview, the
        // focus must, and the trailing click must enlarge.
        fireEvent.pointerEnter(tile, {pointerType: "touch"});
        expect(
            screen.queryByTestId("search-result-cover-popover"),
        ).not.toBeInTheDocument();
        fireEvent.pointerLeave(tile, {pointerType: "touch"});
        fireEvent.pointerDown(tile, {pointerType: "touch"});
        act(() => tile.focus());
        expect(
            screen.getByTestId("search-result-cover-popover"),
        ).toBeInTheDocument();
        // A pointer's click carries its click count; only a keyboard
        // synthesized click reports `detail: 0`.
        fireEvent.click(tile, {detail: 1});
        expect(
            screen.getByTestId("search-result-cover-lightbox"),
        ).toBeInTheDocument();
        await popoverClosed();
        await dismissLightbox(tile);

        // Keyboard focus, then a *mouse* click: the focus opened the preview
        // and the click is a new gesture. Under FM-179 that combination was
        // the one that closed the preview; now it enlarges like every other
        // click.
        act(() => tile.focus());
        expect(
            screen.getByTestId("search-result-cover-popover"),
        ).toBeInTheDocument();
        fireEvent.pointerDown(tile, {pointerType: "mouse"});
        fireEvent.click(tile, {detail: 1});
        expect(
            screen.getByTestId("search-result-cover-lightbox"),
        ).toBeInTheDocument();
        await popoverClosed();
        await dismissLightbox(tile);

        // Keyboard: Enter and Space on the focused trigger both reach it as a
        // click, arriving after the focus that already opened the preview.
        // Both enlarge.
        act(() => tile.focus());
        expect(
            screen.getByTestId("search-result-cover-popover"),
        ).toBeInTheDocument();
        fireEvent.keyDown(tile, {key: "Enter"});
        fireEvent.click(tile);
        expect(
            screen.getByTestId("search-result-cover-lightbox"),
        ).toBeInTheDocument();
        await popoverClosed();
        await dismissLightbox(tile);

        act(() => tile.focus());
        fireEvent.keyDown(tile, {key: " "});
        fireEvent.keyUp(tile, {key: " "});
        fireEvent.click(tile);
        expect(
            screen.getByTestId("search-result-cover-lightbox"),
        ).toBeInTheDocument();
        await popoverClosed();
        await dismissLightbox(tile);
        act(() => tile.blur());
        await popoverClosed();

        // Keyboard: focusing the trigger opens the preview and leaving it
        // closes it again.
        // A real `focus()`, not a synthetic focus event: what this asserts is
        // that the *focused* element is the trigger, before and after Escape.
        act(() => tile.focus());
        expect(document.activeElement).toBe(tile);
        expect(
            screen.getByTestId("search-result-cover-popover"),
        ).toBeInTheDocument();
        act(() => tile.blur());
        await popoverClosed();

        // Escape closes it with the trigger still focused: the popover is
        // `pointerEvents: none` and disables MUI's focus management, so it
        // never became the focused element to escape *from*.
        act(() => tile.focus());
        expect(
            screen.getByTestId("search-result-cover-popover"),
        ).toBeInTheDocument();
        fireEvent.keyDown(tile, {key: "Escape"});
        await popoverClosed();
        expect(document.activeElement).toBe(tile);
        expect(tile).toHaveAttribute("aria-expanded", "false");
    });

    // FM-196: the enlarge legacy had (`search-result.js:275-292`), restored as
    // a feature-owned dialog. The preview above is a glance beside the row;
    // this is the cover itself, centred over a backdrop, and it is what every
    // click now opens.
    it("should enlarge the cover in a lightbox that closes on the image, on the backdrop and on Escape", async () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {searching: {coverSize: 140}},
        };
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Absolute cover",
                            indexer: "Mock",
                            category: "Movies",
                            cover: "https://artworks.thetvdb.com/banners/poster.jpg",
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(displayOption("Show covers"));
        closeDisplayOptions();

        const tile = screen.getByTestId("search-result-cover-tile");
        const thumbnailSrc = within(tile)
            .getByTestId("search-result-cover")
            .getAttribute("src");
        // Nothing is mounted until a click asks for it.
        expect(
            screen.queryByTestId("search-result-cover-lightbox"),
        ).not.toBeInTheDocument();

        // A mouse click on a thumbnail whose preview is already open: the
        // starting state the two surfaces could most easily overlap in.
        fireEvent.pointerEnter(tile, {pointerType: "mouse"});
        act(() => tile.focus());
        expect(
            screen.getByTestId("search-result-cover-popover"),
        ).toBeInTheDocument();
        fireEvent.click(tile, {detail: 1});

        const lightbox = screen.getByTestId("search-result-cover-lightbox");
        expect(lightbox).toHaveAttribute("role", "dialog");
        expect(lightbox).toHaveAttribute("aria-modal", "true");
        expect(lightbox).toHaveAttribute(
            "aria-label",
            "Cover for Absolute cover",
        );
        // One surface at a time, direction one: the dialog took focus, so the
        // trigger blurred and the preview closed itself.
        await popoverClosed();

        const image = screen.getByTestId("search-result-cover-lightbox-image");
        expect(image).toHaveAttribute("src", thumbnailSrc);
        expect(image).toHaveAttribute("alt", "");
        const imageStyle = getComputedStyle(image);
        expect(imageStyle.display).toBe("block");
        // Intrinsic on both axes and bounded by the viewport, which is what
        // keeps it from ever being upscaled past its natural size, and what
        // makes it an *enlarge* rather than a second thumbnail: nothing here
        // is the 140px `searching.coverSize` the preview above is capped at.
        expect(imageStyle.width).toBe("auto");
        expect(imageStyle.height).toBe("auto");
        expect(imageStyle.maxWidth).toBe("90vw");
        expect(imageStyle.maxHeight).toBe("90vh");
        expect(imageStyle.objectFit).toBe("contain");
        // The paper is not a surface: the image is. Centring is MUI's own
        // `.MuiDialog-container` flex centring, measured in the browser by
        // `results.spec.ts` rather than asserted against jsdom's zero layout.
        const paperStyle = getComputedStyle(lightbox);
        // jsdom resolves the `transparent` keyword to its rgba equivalent.
        expect(paperStyle.backgroundColor).toBe("rgba(0, 0, 0, 0)");
        expect(paperStyle.boxShadow).toBe("none");
        expect(paperStyle.borderRadius).toBe("0");
        expect(paperStyle.margin).toBe("0px");
        expect(paperStyle.padding).toBe("0px");
        expect(paperStyle.maxWidth).toBe("none");
        // And unlike the hover preview this one is modal, so MUI's scroll
        // lock is left on: the page behind the backdrop must not scroll away.
        expect(document.body.style.overflow).toBe("hidden");

        // A click on the image closes it -- legacy's `ng-click="$close()"`.
        // Focus returns to the trigger, and one surface at a time, direction
        // two: the preview the trigger's `onFocus` opens is the resting state
        // a keyboard user is handed back.
        fireEvent.click(image);
        await lightboxClosed();
        expect(document.activeElement).toBe(tile);
        expect(document.body.style.overflow).toBe("");
        expect(
            screen.getByTestId("search-result-cover-popover"),
        ).toBeInTheDocument();
        act(() => tile.blur());
        await popoverClosed();

        // A click on the backdrop closes it too: the press and the release
        // both land outside the paper, which is how MUI tells a backdrop
        // click from a click that started on the content.
        act(() => tile.focus());
        fireEvent.click(tile, {detail: 1});
        expect(
            screen.getByTestId("search-result-cover-lightbox"),
        ).toBeInTheDocument();
        await popoverClosed();
        const container = document.querySelector(".MuiDialog-container")!;
        fireEvent.mouseDown(container);
        fireEvent.click(container);
        await lightboxClosed();
        expect(document.activeElement).toBe(tile);
        act(() => tile.blur());
        await popoverClosed();

        // And Escape, which legacy's modal had as `keyboard: true`. Handled
        // by MUI here rather than on the trigger -- the dialog holds focus,
        // so the trigger's own Escape (which closes the preview) never sees
        // this key.
        act(() => tile.focus());
        fireEvent.click(tile, {detail: 1});
        await popoverClosed();
        fireEvent.keyDown(screen.getByTestId("search-result-cover-lightbox"), {
            key: "Escape",
        });
        await lightboxClosed();
        expect(document.activeElement).toBe(tile);
        expect(tile).toHaveAttribute("aria-haspopup", "dialog");

        // A cover that failed to load is not a button, so neither surface has
        // a way in.
        act(() => tile.blur());
        await popoverClosed();
        fireEvent.error(screen.getByTestId("search-result-cover"));
        const failedTile = screen.getByTestId("search-result-cover-tile");
        expect(failedTile.tagName).toBe("DIV");
        fireEvent.click(failedTile);
        expect(
            screen.queryByTestId("search-result-cover-lightbox"),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByTestId("search-result-cover-popover"),
        ).not.toBeInTheDocument();
    });

    it("should persist compact rows, highlight recent, the duplicate-controls option, and both grouping options in the existing search-results-table payload without persisting the mobile drawer", () => {
        const searchResults = [
            {
                searchResultId: "1",
                title: "Alpha Result",
                indexer: "Mock",
                category: "All",
            },
        ];
        const {unmount} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults,
                }}
            />,
        );
        fireEvent.click(displayOption("Compact rows"));
        fireEvent.click(displayOption("Highlight recent"));
        fireEvent.click(displayOption("Show duplicate expand controls"));
        fireEvent.click(displayOption("Show covers"));
        // Both flipped before the two grouping options below, which hide
        // these entries once neither kind of group can form.
        fireEvent.click(displayOption("Expand groups by default"));
        fireEvent.click(displayOption("Group torrent and Usenet results"));
        // FM-189: both grouping options join the same payload, each flipped
        // away from its own default so a stored `false` is exercised too.
        fireEvent.click(displayOption("Group TV episodes"));
        fireEvent.click(displayOption("Group same titles"));
        closeDisplayOptions();
        const stored = storedChoices();
        expect(stored).toMatchObject({
            compactRows: true,
            expandGroupsByDefault: true,
            groupEpisodes: false,
            groupTitles: false,
            groupTorrentAndUsenet: true,
            highlightRecent: true,
            showCovers: true,
            showDuplicateControls: true,
        });
        // The sidebar shortcut adds no key of its own, and the below-`sm`
        // drawer's transient open state is deliberately not persisted.
        expect(Object.keys(stored).sort()).toEqual([
            "compactRows",
            "expandGroupsByDefault",
            "groupEpisodes",
            "groupTitles",
            "groupTorrentAndUsenet",
            "hideDownloaded",
            "highlightRecent",
            "indexerSummaryOpen",
            "markDownloadedGroups",
            "refineCategoryOpen",
            "refineIndexerOpen",
            "showCategoryColumn",
            "showCovers",
            "showDetailsColumn",
            "showDuplicateControls",
            "showIndexerSummary",
            "showLanguages",
            "showZipButton",
            "sidebarCollapsed",
            "sorting",
        ]);
        unmount();

        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults,
                }}
            />,
        );
        expect(displayOption("Compact rows")).toBeChecked();
        expect(displayOption("Highlight recent")).toBeChecked();
        expect(displayOption("Show duplicate expand controls")).toBeChecked();
        expect(displayOption("Show covers")).toBeChecked();
        expect(displayOption("Group TV episodes")).not.toBeChecked();
        expect(displayOption("Group same titles")).not.toBeChecked();
        // Both hidden while stored, because the reload above restored both
        // grouping options as off; switching one back on brings them back
        // carrying their stored values.
        const hidden = (name: string) =>
            within(openDisplayOptions()).queryByRole("checkbox", {name});
        expect(hidden("Expand groups by default")).toBeNull();
        expect(hidden("Group torrent and Usenet results")).toBeNull();
        fireEvent.click(displayOption("Group same titles"));
        expect(displayOption("Expand groups by default")).toBeChecked();
        expect(displayOption("Group torrent and Usenet results")).toBeChecked();
    });

    // FM-189: the owner's defect was that a new search remounts
    // `SearchResults` (SearchPage drops `state.data` on submit) onto the bare
    // `useState` defaults. A stored choice has to drive the *grouping*, not
    // just the checkbox, from the very first render.
    it("should group torrent and Usenet results from the first render when the stored payload says so", () => {
        seedChoices(JSON.stringify({groupTorrentAndUsenet: true}));
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: duplicateAcrossDownloadTypes,
                }}
            />,
        );
        // Ungrouped these are two title groups; the restored option collapses
        // them into one before any interaction with the popover.
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);
        expect(displayOption("Group torrent and Usenet results")).toBeChecked();
        closeDisplayOptions();
        fireEvent.click(screen.getByRole("button", {name: "Expand group"}));
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
    });

    it("should drive the persisted docked-sidebar preference from the display-options shortcut at sm and up", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        // The docked branch is the live one here (jsdom's own `matchMedia`
        // matches nothing, so `down("sm")` is false), and it starts collapsed.
        const sidebarToggle = screen.getByTestId("refine-sidebar-toggle");
        expect(sidebarToggle).toHaveAttribute("aria-expanded", "false");
        expect(displayOption("Show refine sidebar")).not.toBeChecked();

        fireEvent.click(displayOption("Show refine sidebar"));
        expect(sidebarToggle).toHaveAttribute("aria-expanded", "true");
        expect(storedChoices().sidebarCollapsed).toBe(false);
        expect(displayOption("Show refine sidebar")).toBeChecked();
        expect(screen.getByTestId("refine-filter-title")).toBeInTheDocument();

        fireEvent.click(displayOption("Show refine sidebar"));
        expect(screen.getByTestId("refine-sidebar-toggle")).toHaveAttribute(
            "aria-expanded",
            "false",
        );
        expect(storedChoices().sidebarCollapsed).toBe(true);
        expect(displayOption("Show refine sidebar")).not.toBeChecked();
    });

    it("should drive the unpersisted mobile drawer from the same shortcut below sm without reopening it from a stored preference", () => {
        stubNarrowViewport();
        // A stored *expanded* docked preference must not pop the drawer open
        // over the results when the same user opens the page on a phone: the
        // two mechanisms are deliberately separate (see `RefineSidebar.tsx`).
        seedChoices(JSON.stringify({sidebarCollapsed: false}));
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        const drawerTrigger = screen.getByTestId("refine-sidebar-toggle");
        expect(drawerTrigger).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByTestId("refine-sidebar")).not.toBeInTheDocument();
        expect(displayOption("Show refine sidebar")).not.toBeChecked();

        // The shortcut opens the same drawer FM-045's trigger opens, and
        // closes the popover behind it rather than stacking two overlays.
        fireEvent.click(displayOption("Show refine sidebar"));
        expect(screen.getByTestId("display-options-toggle")).toHaveAttribute(
            "aria-expanded",
            "false",
        );
        expect(drawerTrigger).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByTestId("refine-sidebar")).toBeInTheDocument();
        expect(displayOption("Show refine sidebar")).toBeChecked();
        closeDisplayOptions();

        // FM-045's own close control and trigger keep working unchanged. The
        // drawer's own exit transition never completes without timers in
        // jsdom, so the closed state is read from the trigger's own
        // `aria-expanded` rather than from the drawer content's removal, the
        // same way `RefineSidebar.test.tsx` reads it.
        fireEvent.click(screen.getByTestId("refine-sidebar-close"));
        expect(drawerTrigger).toHaveAttribute("aria-expanded", "false");
        fireEvent.click(drawerTrigger);
        expect(drawerTrigger).toHaveAttribute("aria-expanded", "true");
        expect(displayOption("Show refine sidebar")).toBeChecked();
        closeDisplayOptions();
        fireEvent.click(drawerTrigger);
        expect(drawerTrigger).toHaveAttribute("aria-expanded", "false");

        // Still nothing about the drawer in the persisted payload.
        expect(storedChoices()).not.toHaveProperty("drawerOpen");
        expect(storedChoices().sidebarCollapsed).toBe(false);
    });

    describe("group-episodes help dialog (FM-091, FM-162)", () => {
        function tvResultsData() {
            return {
                ...response,
                numberOfAvailableResults: 1,
                searchResults: [
                    {
                        searchResultId: "1",
                        title: "TV Show S01E01",
                        indexer: "Mock",
                        category: "TV SD",
                    },
                ],
            };
        }

        function genericStorageFetch(stored: boolean) {
            const puts: {body: unknown; forUser: string | null}[] = [];
            const fetchImplementation = vi.fn(
                (input: RequestInfo | URL, init?: RequestInit) => {
                    const url = new URL(String(input), "http://localhost");
                    const method = init?.method ?? "GET";
                    if (
                        url.pathname.includes(
                            "internalapi/genericstorage/isGroupEpisodesHelpShown",
                        )
                    ) {
                        if (method === "PUT") {
                            puts.push({
                                body: init?.body
                                    ? JSON.parse(String(init.body))
                                    : undefined,
                                forUser: url.searchParams.get("forUser"),
                            });
                            return Promise.resolve(new Response(null));
                        }
                        return Promise.resolve(
                            new Response(JSON.stringify(stored), {
                                headers: {"Content-Type": "application/json"},
                            }),
                        );
                    }
                    return Promise.resolve(new Response("nope", {status: 500}));
                },
            );
            vi.stubGlobal("fetch", fetchImplementation);
            return {fetchImplementation, puts};
        }

        it("shows the help dialog for an eligible unraised search and writes the flag only after it closes", async () => {
            const {fetchImplementation, puts} = genericStorageFetch(false);
            renderResults(
                <SearchResults
                    data={tvResultsData()}
                    searchedCategory={{name: "TV SD", searchType: "TVSEARCH"}}
                />,
            );

            const dialog = await screen.findByTestId(
                "group-episodes-help-dialog",
            );
            expect(
                within(dialog).getByText("Sorting of TV episodes"),
            ).toBeVisible();
            expect(
                within(dialog).getByText(/automatically grouped by episodes/),
            ).toBeVisible();
            // Not written yet: the dialog is still open.
            expect(puts).toEqual([]);

            fireEvent.click(within(dialog).getByRole("button", {name: "OK"}));

            await vi.waitFor(() => expect(puts).toHaveLength(1));
            expect(puts[0]).toEqual({body: true, forUser: "true"});
            expect(
                screen.queryByTestId("group-episodes-help-dialog"),
            ).not.toBeInTheDocument();
            expect(fetchImplementation).toHaveBeenCalled();
        });

        it("shows nothing and writes nothing when the flag is already raised", async () => {
            const {puts} = genericStorageFetch(true);
            renderResults(
                <SearchResults
                    data={tvResultsData()}
                    searchedCategory={{name: "TV SD", searchType: "TVSEARCH"}}
                />,
            );

            await vi.waitFor(() =>
                expect(
                    screen.queryByTestId("group-episodes-help-dialog"),
                ).not.toBeInTheDocument(),
            );
            expect(puts).toEqual([]);
        });

        it("shows nothing for a non-TV, ineligible search", async () => {
            const {puts} = genericStorageFetch(false);
            renderResults(
                <SearchResults
                    data={{
                        ...response,
                        numberOfAvailableResults: 1,
                        searchResults: [
                            {
                                searchResultId: "1",
                                title: "Movie",
                                indexer: "Mock",
                                category: "Movies",
                            },
                        ],
                    }}
                    searchedCategory={{name: "Movies", searchType: "MOVIE"}}
                />,
            );

            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(
                screen.queryByTestId("group-episodes-help-dialog"),
            ).not.toBeInTheDocument();
            expect(puts).toEqual([]);
        });

        // FM-162: eligibility follows the *searched* category, as legacy's own
        // predicate did, so incidental TV results in a broader search no
        // longer trigger the dialog and a TV category the installation renamed
        // still does.
        it('shows nothing for an "All" search that merely returned TV results', async () => {
            const {puts} = genericStorageFetch(false);
            renderResults(
                <SearchResults
                    data={tvResultsData()}
                    searchedCategory={{name: "All", searchType: "SEARCH"}}
                />,
            );

            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(
                screen.queryByTestId("group-episodes-help-dialog"),
            ).not.toBeInTheDocument();
            expect(puts).toEqual([]);
        });

        // FM-189: legacy fed `$scope.foo.groupEpisodes` into `isGroupEpisodes`,
        // so a user who turned episode grouping off was never told about it.
        // Now that the choice is restored from storage on mount, the restored
        // `false` has to reach the eligibility check on that same first render.
        it("shows nothing for an eligible search when the stored payload turned episode grouping off", async () => {
            seedChoices(JSON.stringify({groupEpisodes: false}));
            const {puts} = genericStorageFetch(false);
            renderResults(
                <SearchResults
                    data={tvResultsData()}
                    searchedCategory={{name: "TV SD", searchType: "TVSEARCH"}}
                />,
            );

            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(
                screen.queryByTestId("group-episodes-help-dialog"),
            ).not.toBeInTheDocument();
            expect(puts).toEqual([]);
            expect(displayOption("Group TV episodes")).not.toBeChecked();
        });

        it('shows the dialog for a renamed TV category whose name contains no "tv"', async () => {
            genericStorageFetch(false);
            renderResults(
                <SearchResults
                    data={{
                        ...response,
                        numberOfAvailableResults: 1,
                        searchResults: [
                            {
                                searchResultId: "1",
                                title: "Anime Show 01",
                                indexer: "Mock",
                                category: "Anime",
                            },
                        ],
                    }}
                    searchedCategory={{name: "Anime", searchType: "TVSEARCH"}}
                />,
            );

            expect(
                await screen.findByTestId("group-episodes-help-dialog"),
            ).toBeVisible();
        });
    });

    // FM-162. The table body is window-virtualized, so the assertions here are
    // about two things at once: that only a bounded window of rows is ever
    // mounted, and that everything which is *not* per-row DOM -- selection,
    // expansion, the counts in the toolbar -- is completely unaffected by a
    // row having been unmounted.
    describe("window virtualization (FM-162)", () => {
        // jsdom lays nothing out (every box measures 0) and has no
        // `ResizeObserver`, so a row's height here is the component's own
        // `ESTIMATED_ROW_HEIGHT` fallback and the viewport is jsdom's fixed
        // 768px-tall window. Both are stable, which is what makes a bounded
        // rendered-row count assertable at all; the real heights are covered
        // in the browser by `tests/system/tests/results.spec.ts`.
        const JSDOM_WINDOW_HEIGHT = 768;

        function manyResults(count: number, sharedTitleForFirstTwo = false) {
            return Array.from({length: count}, (_, index) => ({
                searchResultId: `result-${index}`,
                title:
                    sharedTitleForFirstTwo && index === 1
                        ? "Result 000"
                        : `Result ${String(index).padStart(3, "0")}`,
                indexer: "Mock",
                category: "All",
                hash: index,
            }));
        }

        function manyResultsData(count: number, sharedTitle = false) {
            return {
                ...response,
                numberOfAvailableResults: count,
                searchResults: manyResults(count, sharedTitle),
            };
        }

        function scrollWindowTo(offset: number) {
            Object.defineProperty(window, "scrollY", {
                configurable: true,
                value: offset,
                writable: true,
            });
            Object.defineProperty(window, "pageYOffset", {
                configurable: true,
                value: offset,
                writable: true,
            });
            act(() => {
                fireEvent.scroll(window);
            });
        }

        function renderedTitles(): string[] {
            return screen
                .getAllByTestId("search-result-row")
                .map((row) => row.getAttribute("data-result-title") ?? "");
        }

        function selectedCount(): number {
            const summary = screen.getByTestId(
                "search-results-summary",
            ).textContent;
            return Number(/(\d+) selected/.exec(summary ?? "")?.[1] ?? 0);
        }

        afterEach(() => {
            scrollWindowTo(0);
        });

        it("mounts only a bounded window of rows for a result set of ~2000", () => {
            renderResults(<SearchResults data={manyResultsData(2000)} />);

            const rendered = screen.getAllByTestId("search-result-row");
            expect(rendered.length).toBeGreaterThan(0);
            // The bound is a constant of the viewport and the overscan, not a
            // function of the result count: at most one row per estimated row
            // height across the window, plus overscan on both sides, with room
            // to spare. 2000 rows unvirtualized would be 2000 nodes here.
            expect(rendered.length).toBeLessThanOrEqual(
                JSDOM_WINDOW_HEIGHT / 20,
            );
            // The full row set is still what the table stands for.
            expect(screen.getByTestId("search-results-table")).toHaveAttribute(
                "data-row-count",
                "2000",
            );
            // The unrendered rows below are carried by a spacer row's height,
            // inside `<tbody>` -- no transform, no absolute positioning, so
            // the <768px card layout keeps working (asserted in the browser).
            const spacer = screen.getByTestId("results-virtual-spacer-bottom");
            expect(spacer.tagName).toBe("TR");
            expect(spacer.parentElement?.tagName).toBe("TBODY");
            const spacerHeight = parseFloat(
                (spacer.firstElementChild as HTMLElement).style.height,
            );
            expect(spacerHeight).toBeGreaterThan((2000 - rendered.length) * 20);
            // Nothing has scrolled yet, so there is no space above the window.
            expect(
                screen.queryByTestId("results-virtual-spacer-top"),
            ).not.toBeInTheDocument();
        });

        it("renders the window around the scroll position and keeps the row count bounded", () => {
            renderResults(<SearchResults data={manyResultsData(2000)} />);
            expect(renderedTitles()).toContain("Result 000");

            scrollWindowTo(20000);

            const scrolled = renderedTitles();
            expect(scrolled).not.toContain("Result 000");
            expect(scrolled.length).toBeGreaterThan(0);
            expect(scrolled.length).toBeLessThanOrEqual(
                JSDOM_WINDOW_HEIGHT / 20,
            );
            // Both spacers now carry the space above and below the window.
            expect(
                screen.getByTestId("results-virtual-spacer-top"),
            ).toBeInTheDocument();
            expect(
                screen.getByTestId("results-virtual-spacer-bottom"),
            ).toBeInTheDocument();
        });

        it("declares the sticky results chrome as scroll padding on the document scroller", () => {
            // #1088. `scroll-padding-top` moves the scrollport's "optimal
            // viewing region" below the sticky toolbar and pinned column
            // header, so the browser's own Page Down/Page Up, Space and
            // `scrollIntoView` stop parking rows underneath that chrome.
            //
            // jsdom lays nothing out, so the two measured inputs are driven
            // through a prototype spy installed before the render: the
            // toolbar's height, and the pinned header cells' height. Both
            // have to be in the declaration -- the header sits directly
            // beneath the toolbar and is pinned to its bottom edge.
            const realRect = Element.prototype.getBoundingClientRect;
            vi.spyOn(
                Element.prototype,
                "getBoundingClientRect",
            ).mockImplementation(function (this: Element) {
                const rect = realRect.call(this) as DOMRect;
                if (this.matches('[data-testid="results-toolbar"]')) {
                    return {...rect, height: 64} as DOMRect;
                }
                if (this.matches("thead th")) {
                    return {...rect, height: 40} as DOMRect;
                }
                return rect;
            });

            const view = renderResults(
                <SearchResults data={manyResultsData(2000)} />,
            );
            expect(document.documentElement.style.scrollPaddingTop).toBe(
                "104px",
            );

            // Cleared on unmount, so the declaration never outlives the
            // results page it describes -- every other route scrolls against
            // an unpadded scrollport.
            view.unmount();
            expect(document.documentElement.style.scrollPaddingTop).toBe("");
        });

        it("keeps a shift-range selection anchored on a row that has since been unmounted", () => {
            renderResults(<SearchResults data={manyResultsData(2000)} />);

            const anchorRow = screen
                .getAllByTestId("search-result-row")
                .find(
                    (row) =>
                        row.getAttribute("data-result-title") === "Result 002",
                );
            expect(anchorRow).toBeDefined();
            fireEvent.click(
                within(anchorRow as HTMLElement).getByRole("checkbox"),
            );
            expect(selectedCount()).toBe(1);

            // Scroll the anchor out of the rendered window entirely.
            scrollWindowTo(2000);
            expect(renderedTitles()).not.toContain("Result 002");

            const rows = screen.getAllByTestId("search-result-row");
            const target = rows[rows.length - 1];
            const targetIndex = Number(
                /Result (\d+)/.exec(
                    target.getAttribute("data-result-title") ?? "",
                )?.[1] ?? "0",
            );
            fireEvent.click(within(target).getByRole("checkbox"), {
                shiftKey: true,
            });

            // The whole range from the unmounted anchor to the clicked row is
            // selected, exactly as it would be with every row mounted.
            expect(selectedCount()).toBe(targetIndex - 2 + 1);

            // And the anchor itself comes back still selected.
            scrollWindowTo(0);
            const anchorAgain = screen
                .getAllByTestId("search-result-row")
                .find(
                    (row) =>
                        row.getAttribute("data-result-title") === "Result 002",
                );
            expect(
                within(anchorAgain as HTMLElement).getByRole("checkbox"),
            ).toBeChecked();
        });

        it("applies select-all, deselect-all and invert to every row, mounted or not", () => {
            renderResults(<SearchResults data={manyResultsData(2000)} />);

            scrollWindowTo(20000);
            const headerMenu = screen.getByTestId("header-selection-menu");
            const openSelectionMenu = () => {
                fireEvent.click(
                    within(headerMenu).getByRole("button", {
                        name: "Selection options",
                    }),
                );
            };

            openSelectionMenu();
            fireEvent.click(screen.getByRole("menuitem", {name: "Select all"}));
            expect(selectedCount()).toBe(2000);
            expect(
                within(headerMenu).getByRole("checkbox", {
                    name: "Select all visible results",
                }),
            ).toBeChecked();

            openSelectionMenu();
            fireEvent.click(
                screen.getByRole("menuitem", {name: "Invert selection"}),
            );
            expect(selectedCount()).toBe(0);

            // A single mounted row, then invert again: the 1999 unmounted rows
            // flip too.
            fireEvent.click(
                within(screen.getAllByTestId("search-result-row")[0]).getByRole(
                    "checkbox",
                ),
            );
            expect(selectedCount()).toBe(1);
            openSelectionMenu();
            fireEvent.click(
                screen.getByRole("menuitem", {name: "Invert selection"}),
            );
            expect(selectedCount()).toBe(1999);

            openSelectionMenu();
            fireEvent.click(
                screen.getByRole("menuitem", {name: "Deselect all"}),
            );
            expect(selectedCount()).toBe(0);
        });

        it("keeps a title expansion open while its row is scrolled out of the window", () => {
            renderResults(<SearchResults data={manyResultsData(2000, true)} />);
            const table = screen.getByTestId("search-results-table");
            // Two of the 2000 results share a title, so they collapse into one
            // expandable row.
            expect(table).toHaveAttribute("data-row-count", "1999");

            fireEvent.click(screen.getByRole("button", {name: "Expand group"}));
            expect(table).toHaveAttribute("data-row-count", "2000");

            scrollWindowTo(20000);
            expect(renderedTitles()).not.toContain("Result 000");
            expect(table).toHaveAttribute("data-row-count", "2000");

            scrollWindowTo(0);
            expect(table).toHaveAttribute("data-row-count", "2000");
            expect(
                screen.getByRole("button", {name: "Collapse group"}),
            ).toBeVisible();
        });
    });

    // FM-162: "Load all results" commits to every remaining page in one go,
    // so above a threshold it asks first. "Load more" never does.
    describe("load-all confirmation (FM-162)", () => {
        function pagingData(numberOfAvailableResults: number) {
            return {
                ...response,
                pagingState: "ready" as const,
                offset: 0,
                limit: 1,
                numberOfProcessedResults: 1,
                numberOfAvailableResults,
                searchResults: [
                    {
                        searchResultId: "1",
                        title: "Result",
                        indexer: "Mock",
                        category: "All",
                    },
                ],
                indexerSearchMetaDatas: [
                    {
                        indexerName: "Mock",
                        wasSuccessful: true,
                        hasMoreResults: true,
                    },
                ],
            };
        }

        it("loads without asking below the threshold", async () => {
            const loadMore = vi.fn().mockResolvedValue(undefined);
            renderResults(
                <SearchResults data={pagingData(200)} onLoadMore={loadMore} />,
            );

            fireEvent.click(screen.getByTestId("results-load-all"));

            await vi.waitFor(() => expect(loadMore).toHaveBeenCalledWith(true));
            expect(
                screen.queryByTestId("results-load-all-confirmation"),
            ).not.toBeInTheDocument();
        });

        it("asks before loading everything above the threshold and names the available count", async () => {
            const loadMore = vi.fn().mockResolvedValue(undefined);
            renderResults(
                <SearchResults data={pagingData(4200)} onLoadMore={loadMore} />,
            );

            fireEvent.click(screen.getByTestId("results-load-all"));

            const dialog = await screen.findByTestId(
                "results-load-all-confirmation",
            );
            expect(within(dialog).getByText(/4200 results/)).toBeVisible();
            expect(loadMore).not.toHaveBeenCalled();

            fireEvent.click(
                within(dialog).getByRole("button", {name: "Load all results"}),
            );
            await vi.waitFor(() => expect(loadMore).toHaveBeenCalledWith(true));
        });

        it("leaves the table untouched when the confirmation is dismissed", async () => {
            const loadMore = vi.fn().mockResolvedValue(undefined);
            renderResults(
                <SearchResults data={pagingData(4200)} onLoadMore={loadMore} />,
            );

            fireEvent.click(screen.getByTestId("results-load-all"));
            const dialog = await screen.findByTestId(
                "results-load-all-confirmation",
            );
            fireEvent.click(
                within(dialog).getByRole("button", {name: "Cancel"}),
            );

            await vi.waitFor(() =>
                expect(
                    screen.queryByTestId("results-load-all-confirmation"),
                ).not.toBeInTheDocument(),
            );
            expect(loadMore).not.toHaveBeenCalled();
            expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);
            expect(screen.getByTestId("results-load-all")).toBeEnabled();
        });

        it('prefixes the named count with ">" when the total is a lower bound', async () => {
            const loadMore = vi.fn().mockResolvedValue(undefined);
            renderResults(
                <SearchResults
                    data={{
                        ...pagingData(4200),
                        indexerSearchMetaDatas: [
                            {
                                indexerName: "Mock",
                                wasSuccessful: true,
                                hasMoreResults: true,
                                totalResultsKnown: false,
                            },
                        ],
                    }}
                    onLoadMore={loadMore}
                />,
            );

            fireEvent.click(screen.getByTestId("results-load-all"));

            const dialog = await screen.findByTestId(
                "results-load-all-confirmation",
            );
            expect(within(dialog).getByText(/>4200 results/)).toBeVisible();
        });

        it('never asks for "Load more"', () => {
            const loadMore = vi.fn().mockResolvedValue(undefined);
            renderResults(
                <SearchResults data={pagingData(4200)} onLoadMore={loadMore} />,
            );

            fireEvent.click(screen.getByTestId("results-load-more"));

            expect(loadMore).toHaveBeenCalledWith(false);
            expect(
                screen.queryByTestId("results-load-all-confirmation"),
            ).not.toBeInTheDocument();
        });
    });

    describe("Load more amounts", () => {
        function pagingData(
            numberOfAvailableResults: number,
            totalResultsKnown = true,
        ) {
            return {
                ...response,
                pagingState: "ready" as const,
                offset: 0,
                limit: 100,
                numberOfProcessedResults: 100,
                numberOfAvailableResults,
                searchResults: [
                    {
                        searchResultId: "1",
                        title: "Result",
                        indexer: "Mock",
                        category: "All",
                    },
                ],
                indexerSearchMetaDatas: [
                    {
                        indexerName: "Mock",
                        wasSuccessful: true,
                        hasMoreResults: true,
                        totalResultsKnown,
                    },
                ],
            };
        }

        function openAmounts(): string[] {
            fireEvent.click(screen.getByTestId("results-load-more-options"));
            return screen
                .getAllByRole("menuitem")
                .map((item) => item.textContent ?? "");
        }

        it("should offer no menu when nothing between one page and everything is left", () => {
            renderResults(
                <SearchResults data={pagingData(600)} onLoadMore={vi.fn()} />,
            );
            expect(screen.getByTestId("results-load-more")).toBeEnabled();
            expect(
                screen.queryByTestId("results-load-more-options"),
            ).not.toBeInTheDocument();
        });

        it("should offer round amounts below what remains", () => {
            renderResults(
                <SearchResults
                    data={pagingData(100000)}
                    onLoadMore={vi.fn()}
                />,
            );
            expect(screen.getByTestId("results-load-more")).toHaveTextContent(
                "Load 1000 more",
            );
            expect(openAmounts()).toEqual([
                "Load 5000 more",
                "Load 10000 more",
                "Load 50000 more",
            ]);
        });

        it("should load the chosen amount without asking", async () => {
            const loadMore = vi.fn().mockResolvedValue(5000);
            renderResults(
                <SearchResults
                    data={pagingData(100000)}
                    onLoadMore={loadMore}
                />,
            );
            openAmounts();
            fireEvent.click(screen.getByTestId("results-load-amount-5000"));

            await vi.waitFor(() =>
                expect(loadMore).toHaveBeenCalledWith(false, 5000),
            );
            expect(
                screen.queryByTestId("results-load-amount-confirmation"),
            ).not.toBeInTheDocument();
            expect(screen.queryByText(/requested results/)).toBeNull();
        });

        it("should count what remains from the cache position and the rejected results", () => {
            // 2500 loaded in pages of 100 and 100 rejected: 400 are left, so
            // no amount between one page and "Load all" fits. The server's
            // `numberOfProcessedResults` only counts the latest page, which
            // would claim 2900.
            renderResults(
                <SearchResults
                    data={{
                        ...pagingData(3000),
                        offset: 2400,
                        limit: 100,
                        numberOfProcessedResults: 200,
                        numberOfRejectedResults: 100,
                    }}
                    onLoadMore={vi.fn()}
                />,
            );
            expect(
                screen.queryByTestId("results-load-more-options"),
            ).not.toBeInTheDocument();
        });

        it("should offer the cheap amounts beyond a total that is only a lower bound", () => {
            renderResults(
                <SearchResults
                    data={pagingData(400, false)}
                    onLoadMore={vi.fn()}
                />,
            );
            expect(openAmounts()).toEqual(["Load 5000 more"]);
        });

        it("should stop offering to load more after a continuation brought nothing", async () => {
            const loadMore = vi.fn().mockResolvedValue(0);
            renderResults(
                <SearchResults
                    data={pagingData(10000)}
                    onLoadMore={loadMore}
                />,
            );
            fireEvent.click(screen.getByTestId("results-load-more"));

            await vi.waitFor(() =>
                expect(screen.getByTestId("results-load-more")).toBeDisabled(),
            );
            expect(screen.getByTestId("results-load-all")).toBeDisabled();
        });

        it("should ask before loading an amount above the confirmation threshold", async () => {
            const loadMore = vi.fn().mockResolvedValue(10000);
            renderResults(
                <SearchResults
                    data={pagingData(100000)}
                    onLoadMore={loadMore}
                />,
            );
            openAmounts();
            fireEvent.click(screen.getByTestId("results-load-amount-10000"));

            const dialog = await screen.findByTestId(
                "results-load-amount-confirmation",
            );
            expect(loadMore).not.toHaveBeenCalled();
            fireEvent.click(
                within(dialog).getByRole("button", {name: "Load 10000 more"}),
            );
            await vi.waitFor(() =>
                expect(loadMore).toHaveBeenCalledWith(false, 10000),
            );
        });

        it("should say so when an amount comes up short", async () => {
            const loadMore = vi.fn().mockResolvedValue(320);
            renderResults(
                <SearchResults
                    data={pagingData(10000)}
                    onLoadMore={loadMore}
                />,
            );
            openAmounts();
            fireEvent.click(screen.getByTestId("results-load-amount-5000"));

            expect(
                await screen.findByText(
                    "Loaded 320 of 5000 requested results.",
                ),
            ).toBeVisible();
        });
    });

    // FM-150. The expand controls are icons in the title cell, so a row that
    // has none would otherwise start its title further left than a row that
    // has one -- the ragged left edge the owner asked to remove. Every row
    // reserves the widest control set any *rendered* row carries, so the proof
    // is per result set, not per row.
    // Maintenance fix: the sticky toolbar's own text carries the "N of M
    // loaded / N filtered / N selected" counters, so its `MutationObserver`
    // fires on every checkbox click -- and the callback reads layout, which
    // forces a synchronous reflow. The re-measure still has to happen (the
    // toolbar's `<Select>`s populate asynchronously); it just has to happen
    // once per frame instead of once per mutation.
    it("coalesces toolbar re-measurements into one animation frame per burst", async () => {
        const frames: (FrameRequestCallback | undefined)[] = [];
        vi.stubGlobal(
            "requestAnimationFrame",
            (callback: FrameRequestCallback) => frames.push(callback),
        );
        vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
            frames[handle - 1] = undefined;
        });
        const measured = vi.fn();
        const realRect = Element.prototype.getBoundingClientRect;
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
            function (this: Element) {
                if (this.getAttribute("data-testid") === "results-toolbar") {
                    measured();
                }
                return realRect.call(this);
            },
        );
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 2,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Alpha Result",
                            indexer: "Mock",
                            category: "All",
                        },
                        {
                            searchResultId: "2",
                            title: "Bravo Result",
                            indexer: "Mock",
                            category: "All",
                        },
                    ],
                }}
            />,
        );
        measured.mockClear();

        // Two separate selections, so the toolbar's counter text changes
        // twice and the observer delivers twice.
        await act(async () => {
            fireEvent.click(
                screen.getByRole("checkbox", {name: "Select Alpha Result"}),
            );
        });
        await act(async () => {
            fireEvent.click(
                screen.getByRole("checkbox", {name: "Select Bravo Result"}),
            );
        });
        // Nothing has read layout yet: both deliveries only queued a frame,
        // and the second cancelled the first.
        expect(measured).not.toHaveBeenCalled();

        await act(async () => {
            for (const frame of frames) {
                frame?.(0);
            }
        });
        expect(measured).toHaveBeenCalledTimes(1);
    });

    describe("expand-control width reservation", () => {
        it("should reserve nothing when no rendered row can expand anything", () => {
            renderResults(<SearchResults data={mixedExpandData([])} />);

            expect(
                screen.queryAllByTestId("search-result-expand-spacer"),
            ).toHaveLength(0);
            expect(
                screen.queryAllByRole("button", {
                    name: /^(Expand|Collapse) (group|duplicates)$/,
                }),
            ).toHaveLength(0);
        });

        // FM-176: with the option off the duplicate control is not merely
        // hidden -- it does not exist, reserves no width, and its group stays
        // collapsed under its first row, which is exactly legacy's behavior
        // when `duplicatesDisplayed` was false.
        it("should render no duplicate control and reserve no width for one while the option is off", () => {
            renderResults(
                <SearchResults data={mixedExpandData(["duplicate"])} />,
            );

            expect(
                screen.queryAllByTestId("search-result-expand-spacer"),
            ).toHaveLength(0);
            expect(
                screen.queryAllByRole("button", {
                    name: /^(Expand|Collapse) duplicates$/,
                }),
            ).toHaveLength(0);
            expect(document.body.textContent).not.toContain(
                "Expand duplicates",
            );
            expect(document.body.textContent).not.toContain(
                "Collapse duplicates",
            );
            // Both duplicates of "Alpha release" stay folded into one row.
            expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
        });

        it("should reserve one slot on the bare rows when the widest row carries one control", () => {
            renderResults(
                <SearchResults data={mixedExpandData(["duplicate"])} />,
            );
            toggleDuplicateControls();

            expect(expandSlotsByRow()).toEqual([
                ["Alpha release", ["Expand duplicates"]],
                ["Zulu release", ["spacer"]],
            ]);
        });

        it("should reserve two slots when the widest row carries both controls", () => {
            renderResults(
                <SearchResults
                    data={mixedExpandData(["duplicate", "title"])}
                />,
            );
            toggleDuplicateControls();

            expect(expandSlotsByRow()).toEqual([
                ["Alpha release", ["Expand group", "Expand duplicates"]],
                ["Zulu release", ["spacer", "spacer"]],
            ]);
        });

        // FM-176: the slots are positional, so a row that can only expand
        // duplicates leaves the group slot empty rather than sliding its
        // duplicate control into the x where the neighbouring row shows its
        // group control.
        it("should keep the group slot left and the duplicate slot right on a duplicate-only row", () => {
            renderResults(<SearchResults data={groupAndDuplicateOnlyRows()} />);
            toggleDuplicateControls();

            expect(expandSlotsByRow()).toEqual([
                ["Alpha release", ["Expand group", "spacer"]],
                ["Bravo release", ["spacer", "Expand duplicates"]],
            ]);
        });

        it("should keep every row's reservation equal while a group is expanded", () => {
            renderResults(
                <SearchResults
                    data={mixedExpandData(["duplicate", "title"])}
                />,
            );
            toggleDuplicateControls();

            fireEvent.click(screen.getByRole("button", {name: "Expand group"}));

            // The revealed row carries no control of its own, so it spends
            // both slots on spacers -- in the same positions.
            expect(expandSlotsByRow()).toEqual([
                ["Alpha release", ["Collapse group", "Expand duplicates"]],
                ["Alpha release", ["spacer", "spacer"]],
                ["Zulu release", ["spacer", "spacer"]],
            ]);
        });

        // FM-176: turning the option off while a duplicate group is expanded
        // must not leave that group expanded with no control to collapse it.
        it("should collapse an expanded duplicate group when the option is switched off", () => {
            renderResults(
                <SearchResults data={mixedExpandData(["duplicate"])} />,
            );
            toggleDuplicateControls();
            fireEvent.click(
                screen.getByRole("button", {name: "Expand duplicates"}),
            );
            expect(screen.getAllByTestId("search-result-row")).toHaveLength(3);

            toggleDuplicateControls();

            expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
            expect(
                screen.queryAllByRole("button", {
                    name: /^(Expand|Collapse) duplicates$/,
                }),
            ).toHaveLength(0);
            expect(
                screen.queryAllByTestId("search-result-expand-spacer"),
            ).toHaveLength(0);

            // Switching it back on starts from the collapsed state.
            toggleDuplicateControls();
            expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
            expect(
                screen.getByRole("button", {name: "Expand duplicates"}),
            ).toBeInTheDocument();
        });

        it("should render both expand controls as icon buttons that keep their accessible names", () => {
            renderResults(
                <SearchResults
                    data={mixedExpandData(["duplicate", "title"])}
                />,
            );
            toggleDuplicateControls();

            const group = screen.getByRole("button", {name: "Expand group"});
            const duplicates = screen.getByRole("button", {
                name: "Expand duplicates",
            });
            for (const control of [group, duplicates]) {
                expect(control).toHaveClass("MuiIconButton-root");
                expect(control).toHaveAttribute("aria-expanded", "false");
                expect(control).toHaveTextContent("");
            }

            fireEvent.click(group);
            fireEvent.click(duplicates);
            expect(
                screen.getByRole("button", {name: "Collapse group"}),
            ).toHaveAttribute("aria-expanded", "true");
            expect(
                screen.getByRole("button", {name: "Collapse duplicates"}),
            ).toHaveAttribute("aria-expanded", "true");
        });
    });

    // FM-150: the results row opts into `DirectDownloadActions`' icon form so
    // the download sits on the detail-links line. The download history page
    // keeps the text form (asserted in `DownloadHistoryPage.test.tsx`).
    it("should render the row's download control as an icon anchor beside the detail links", () => {
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 1,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "NZB result",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "NZB",
                        },
                    ],
                }}
            />,
        );

        const download = screen.getByTestId("download-nzb");
        expect(download.tagName).toBe("A");
        expect(download).toHaveClass("MuiIconButton-root");
        expect(download).toHaveAttribute("aria-label", "Download NZB");
        // FM-160: `target="_blank"`/no `download` so a cross-origin indexer
        // redirect opens in a disposable tab instead of navigating the app
        // in-tab (the `download` attribute is dropped on cross-origin
        // redirects).
        expect(download).toHaveAttribute("target", "_blank");
        expect(download).toHaveAttribute("rel", "noopener");
        expect(download).not.toHaveAttribute("download");
        expect(download).toHaveTextContent("");
        // Same Actions stack as the NFO/detail icons, which is what puts them
        // on one line.
        const links = screen.getByTestId("result-links");
        expect(links.parentElement).toBe(download.parentElement);
    });
});

// --- FM-181: the phone chrome ------------------------------------------
//
// Every difference between the phone and desktop renderings is one
// JavaScript branch (`useCompactRefineSurface`, below 768px), so these cases
// state a viewport width rather than relying on a CSS media query jsdom does
// not evaluate. The geometry itself -- bar heights, the footer sitting under
// the last card -- is asserted in a real browser by
// `tests/system/tests/results.spec.ts`.
describe("SearchResults phone chrome", () => {
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    const phoneData = {
        ...response,
        numberOfAvailableResults: 2,
        searchResults: [
            {
                searchResultId: "1",
                title: "Phone One",
                indexer: "Alpha",
                category: "Movies",
                downloadType: "NZB",
            },
            {
                searchResultId: "2",
                title: "Phone Two",
                indexer: "Beta",
                category: "TV",
                downloadType: "NZB",
            },
        ],
    };

    function renderPhone(
        node: React.ReactNode = <SearchResults data={phoneData} />,
        width = 390,
    ) {
        stubViewportWidth(width);
        return renderResults(node);
    }

    function selectFirstRow(): void {
        fireEvent.click(
            within(screen.getAllByTestId("search-result-row")[0]).getByRole(
                "checkbox",
            ),
        );
    }

    it("should carry every row-1 control exactly once, in order, with no paging button", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {baseUrl: "/"};
        renderPhone(
            <SearchResults
                data={phoneData}
                onLoadMore={vi.fn()}
                onSaveSearch={vi.fn()}
            />,
        );
        const row = screen.getByTestId("results-toolbar").firstElementChild
            ?.firstElementChild as HTMLElement;
        // `save-search` is an `id`, not a `data-testid` -- the compatibility
        // contract `search.spec.ts` and `focus-indication.spec.ts` query.
        const selectors = [
            '[data-testid="toolbar-selection-menu"]',
            '[data-testid="search-results-summary"]',
            '[data-testid="results-sort-toggle"]',
            '[data-testid="display-options-toggle"]',
            '[data-testid="refine-sidebar-toggle"]',
            "#save-search",
        ];
        for (const selector of selectors) {
            expect(document.querySelectorAll(selector)).toHaveLength(1);
            expect(row).toContainElement(
                document.querySelector(selector) as HTMLElement,
            );
        }
        // Row order, left to right. FM-182: the Sort toggle sits between the
        // count and Display, same as the mock orders the equivalent controls.
        expect(
            [...row.querySelectorAll(selectors.join(", "))].map(
                (element) => element.getAttribute("data-testid") ?? element.id,
            ),
        ).toEqual([
            "toolbar-selection-menu",
            "search-results-summary",
            "results-sort-toggle",
            "display-options-toggle",
            "refine-sidebar-toggle",
            "save-search",
        ]);
        // The two-number count, and nothing else the desktop phrase carries.
        const summary = screen.getByTestId("search-results-summary");
        expect(summary).toHaveTextContent(/^2 \/ 2$/);
        // Paging is in the footer, not the sticky bar.
        expect(row).not.toContainElement(
            screen.getByTestId("results-load-more"),
        );
        expect(screen.getAllByTestId("results-load-more")).toHaveLength(1);
    });

    it("should render the row-1 icon controls with their labels and states", () => {
        renderPhone(
            <SearchResults
                data={phoneData}
                onSaveSearch={vi.fn()}
                savingSearch
            />,
        );
        const display = screen.getByTestId("display-options-toggle");
        expect(display).toHaveClass("MuiIconButton-root");
        expect(display).toHaveAccessibleName("Display options");
        // The same popover, with the same entries.
        fireEvent.click(display);
        expect(
            within(screen.getByTestId("display-options")).getByRole(
                "checkbox",
                {
                    name: "Show refine sidebar",
                },
            ),
        ).toBeInTheDocument();
        fireEvent.click(display);

        const refine = screen.getByTestId("refine-sidebar-toggle");
        expect(refine).toHaveAccessibleName("Expand refine sidebar");
        expect(refine).toHaveAttribute("aria-expanded", "false");
        expect(refine).toHaveAttribute("aria-haspopup", "dialog");

        const save = document.querySelector("#save-search") as HTMLElement;
        expect(save).toHaveClass("MuiIconButton-root");
        expect(save).toHaveAccessibleName("Save search");
        expect(save).toHaveAttribute("aria-busy", "true");
        expect(save).toBeDisabled();
    });

    it("should badge the refine trigger with the active-filter count and open the sheet", async () => {
        renderPhone();
        const refine = screen.getByTestId("refine-sidebar-toggle");
        // Nothing active: MUI hides a zero badge.
        expect(
            refine.parentElement?.querySelector(".MuiBadge-badge"),
        ).toHaveClass("MuiBadge-invisible");

        fireEvent.click(refine);
        expect(refine).toHaveAttribute("aria-expanded", "true");
        const sheet = within(screen.getByTestId("refine-sidebar"));
        expect(sheet.getByTestId("refine-clear-all")).toBeDisabled();
        expect(screen.getByTestId("refine-sidebar-done")).toHaveTextContent(
            "Show 2 results",
        );

        // "two", not "one": every title here contains "Phone", which
        // contains "one".
        fireEvent.change(sheet.getByTestId("refine-filter-title"), {
            target: {value: "two"},
        });
        await settleFilterCommits();
        // The filters apply live -- no draft state -- so the footer's count
        // and the badge both move before the sheet is dismissed.
        expect(screen.getByTestId("refine-sidebar-done")).toHaveTextContent(
            "Show 1 result",
        );
        expect(sheet.getByTestId("refine-clear-all")).toBeEnabled();
        expect(
            refine.parentElement?.querySelector(".MuiBadge-badge"),
        ).toHaveTextContent("1");

        fireEvent.click(screen.getByTestId("refine-sidebar-done"));
        expect(refine).toHaveAttribute("aria-expanded", "false");
        await waitFor(() =>
            expect(
                screen.queryByTestId("refine-sidebar"),
            ).not.toBeInTheDocument(),
        );
    });

    it("should render row 2 only while something is selected", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {downloaders: [{name: "SAB", enabled: true}]},
            },
        };
        renderPhone();
        const toolbarRows = () =>
            screen.getByTestId("results-toolbar").firstElementChild
                ?.childElementCount;
        expect(toolbarRows()).toBe(1);
        expect(
            screen.queryByTestId("results-bulk-actions"),
        ).not.toBeInTheDocument();

        selectFirstRow();
        expect(toolbarRows()).toBe(2);
        const bar = within(screen.getByTestId("results-bulk-actions"));
        expect(bar.getByTestId("results-selection-count")).toHaveTextContent(
            "1 selected",
        );
        // The desktop summary's `· N selected` fragment does not also render.
        expect(
            screen.getByTestId("search-results-summary"),
        ).not.toHaveTextContent("selected");

        fireEvent.click(
            within(screen.getAllByTestId("search-result-row")[0]).getByRole(
                "checkbox",
            ),
        );
        expect(toolbarRows()).toBe(1);
    });

    it("should offer the desktop row's downloader, category, and secondary actions through row 2's two menus", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [
                        {name: "SAB", enabled: true},
                        {name: "NZBGet", enabled: true},
                    ],
                    fileDownloadAccessType: "PROXY",
                    saveTorrentsTo: "/tmp",
                },
            },
        };
        renderPhone();
        selectFirstRow();
        const bar = within(screen.getByTestId("results-bulk-actions"));
        const send = bar.getByTestId("send-to-downloader");
        expect(send).toHaveTextContent("Send to downloader");
        expect(send).toBeEnabled();
        // No `Select` survives into this row: the two selects' values are the
        // menu's own radio groups.
        expect(bar.queryByRole("combobox")).not.toBeInTheDocument();

        const options = bar.getByTestId("send-to-downloader-options");
        expect(options).toHaveAccessibleName("Send options");
        expect(options).toHaveAttribute("aria-haspopup", "menu");
        fireEvent.click(options);
        const menu = within(screen.getByTestId("send-to-downloader-menu"));
        expect(menu.getByText("Downloader")).toBeInTheDocument();
        expect(menu.getByText("Category")).toBeInTheDocument();
        const sab = menu.getByRole("menuitemradio", {name: "SAB"});
        expect(sab).toHaveAttribute("aria-checked", "true");
        expect(
            menu.getByRole("menuitemradio", {name: "NZBGet"}),
        ).toHaveAttribute("aria-checked", "false");
        expect(
            menu.getByRole("menuitemradio", {name: "Use downloader default"}),
        ).toHaveAttribute("aria-checked", "true");
        fireEvent.click(menu.getByRole("menuitemradio", {name: "NZBGet"}));
        fireEvent.click(bar.getByTestId("send-to-downloader-options"));
        expect(
            within(screen.getByTestId("send-to-downloader-menu")).getByRole(
                "menuitemradio",
                {name: "NZBGet"},
            ),
        ).toHaveAttribute("aria-checked", "true");
        fireEvent.keyDown(screen.getByTestId("send-to-downloader-menu"), {
            key: "Escape",
        });

        const more = bar.getByTestId("results-more-actions");
        expect(more).toHaveAccessibleName("More actions");
        fireEvent.click(more);
        const overflow = within(
            screen.getByTestId("results-more-actions-menu"),
        );
        for (const name of [
            "Download selected NZBs as ZIP",
            "Send selected to black hole",
            "Copy selected links",
        ]) {
            expect(overflow.getByRole("menuitem", {name})).toBeInTheDocument();
        }
        // The ZIP entry keeps the desktop button's own gating: enabled here
        // because the selected result is an NZB.
        expect(
            overflow.getByRole("menuitem", {
                name: "Download selected NZBs as ZIP",
            }),
        ).not.toHaveAttribute("aria-disabled", "true");
    });

    it("should render the paging footer under the table, even with nothing loaded", () => {
        const {rerender} = renderPhone(
            <SearchResults data={phoneData} onLoadMore={vi.fn()} />,
        );
        const footer = screen.getByTestId("results-paging-footer");
        const results = screen.getByTestId("search-results");
        // Last child of the results region -- after the table, not inside the
        // sticky toolbar.
        expect(results.lastElementChild).toBe(footer);
        expect(screen.getByTestId("results-toolbar").contains(footer)).toBe(
            false,
        );
        expect(
            within(footer).getByTestId("results-load-more"),
        ).toBeInTheDocument();
        expect(
            within(footer).getByTestId("results-load-all"),
        ).toBeInTheDocument();

        // The available-results phrase the desktop summary carries instead.
        rerender(
            <DialogProvider>
                <ToastProvider>
                    <SearchResults
                        data={{
                            ...phoneData,
                            searchResults: [],
                            numberOfAvailableResults: 500,
                            numberOfProcessedResults: 0,
                            pagingState: "ready" as const,
                            indexerSearchMetaDatas: [
                                {
                                    indexerName: "Alpha",
                                    wasSuccessful: true,
                                    hasMoreResults: true,
                                    totalResultsKnown: false,
                                },
                            ],
                        }}
                        onLoadMore={vi.fn()}
                    />
                </ToastProvider>
            </DialogProvider>,
        );
        expect(screen.getByTestId("results-paging-footer")).toHaveTextContent(
            ">500 available",
        );
    });

    it("should keep select-all reachable between 600px and the 768px stacking breakpoint", () => {
        renderPhone(<SearchResults data={phoneData} />, 700);
        // The gap FM-181 closes: `thead` is already hidden at 700px while the
        // toolbar copy used to be hidden from 600px up, leaving no select-all
        // at all between the two.
        expect(screen.getAllByTestId("toolbar-selection-menu")).toHaveLength(1);
        fireEvent.click(
            within(screen.getByTestId("toolbar-selection-menu")).getByRole(
                "button",
                {name: "Selection options (mobile)"},
            ),
        );
        fireEvent.click(screen.getByRole("menuitem", {name: "Select all"}));
        expect(
            within(screen.getByTestId("toolbar-selection-menu")).getByRole(
                "checkbox",
                {name: "Select all visible results (mobile)"},
            ),
        ).toBeChecked();
    });

    it("should render none of the phone controls at desktop width", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {baseUrl: "/"};
        stubViewportWidth(1280);
        renderResults(
            <SearchResults
                data={phoneData}
                onLoadMore={vi.fn()}
                onSaveSearch={vi.fn()}
            />,
        );
        for (const testId of [
            "toolbar-selection-menu",
            "results-paging-footer",
            "results-selection-count",
            "results-more-actions",
            "send-to-downloader-options",
            // FM-182: no hidden desktop copy of the phone's sort menu.
            "results-sort-toggle",
            "results-sort-menu",
        ]) {
            expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
        }
        // And the desktop chrome is what it always was.
        expect(screen.getByTestId("display-options-toggle")).toHaveTextContent(
            "Display",
        );
        expect(screen.getByTestId("search-results-summary")).toHaveTextContent(
            "2 of 2 loaded",
        );
        expect(
            screen
                .getByTestId("results-toolbar")
                .contains(screen.getByTestId("results-load-more")),
        ).toBe(true);
    });
});

// FM-182: the phone Sort menu writes the same `sorting` state the desktop
// headers write (`onSortingChange: setSorting` in `SearchResults.tsx`), so a
// pick made here is exactly the same state change a header click makes --
// there is no parallel state to keep in sync by hand.
describe("SearchResults phone sort menu", () => {
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    const sortData = {
        ...response,
        numberOfAvailableResults: 2,
        searchResults: [
            {
                searchResultId: "1",
                title: "Bravo release",
                indexer: "Beta",
                category: "Movies",
                size: 200,
                grabs: 2,
                age: "2d",
                epoch: 200,
                downloadType: "NZB",
            },
            {
                searchResultId: "2",
                title: "Alpha release",
                indexer: "Alpha",
                category: "TV",
                size: 100,
                grabs: 1,
                age: "1d",
                epoch: 100,
                downloadType: "NZB",
            },
        ],
    };

    function renderSortPhone(choices?: Record<string, unknown>) {
        if (choices) {
            seedChoices(JSON.stringify(choices));
        }
        stubViewportWidth(390);
        return renderResults(<SearchResults data={sortData} />);
    }

    function openMenu(): void {
        fireEvent.click(screen.getByTestId("results-sort-toggle"));
    }

    it("should list the six sortable columns in table order with none checked while sorting is empty", () => {
        renderSortPhone({sorting: []});
        openMenu();
        const menu = within(screen.getByTestId("results-sort-menu"));
        const items = menu.getAllByRole("menuitemradio");
        expect(items.map((item) => item.textContent)).toEqual([
            "Title",
            "Indexer",
            "Category",
            "Size",
            "Details",
            "Age",
            "Ascending",
            "Descending",
        ]);
        for (const label of [
            "Title",
            "Indexer",
            "Category",
            "Size",
            "Details",
            "Age",
        ]) {
            expect(
                menu.getByRole("menuitemradio", {name: label}),
            ).toHaveAttribute("aria-checked", "false");
        }
        const ascending = menu.getByRole("menuitemradio", {
            name: "Ascending",
        });
        const descending = menu.getByRole("menuitemradio", {
            name: "Descending",
        });
        expect(ascending).toHaveAttribute("aria-checked", "false");
        expect(descending).toHaveAttribute("aria-checked", "false");
        // `MenuItem` renders an `<li>`, which carries no native `disabled`
        // attribute -- MUI expresses it as `aria-disabled` instead.
        expect(ascending).toHaveAttribute("aria-disabled", "true");
        expect(descending).toHaveAttribute("aria-disabled", "true");
    });

    it("should check the active column and its direction, both enabled, when a sort is active", () => {
        renderSortPhone({sorting: [{id: "size", desc: true}]});
        openMenu();
        const menu = within(screen.getByTestId("results-sort-menu"));
        expect(menu.getByRole("menuitemradio", {name: "Size"})).toHaveAttribute(
            "aria-checked",
            "true",
        );
        for (const label of [
            "Title",
            "Indexer",
            "Category",
            "Details",
            "Age",
        ]) {
            expect(
                menu.getByRole("menuitemradio", {name: label}),
            ).toHaveAttribute("aria-checked", "false");
        }
        const ascending = menu.getByRole("menuitemradio", {
            name: "Ascending",
        });
        const descending = menu.getByRole("menuitemradio", {
            name: "Descending",
        });
        expect(ascending).toHaveAttribute("aria-checked", "false");
        expect(descending).toHaveAttribute("aria-checked", "true");
        expect(ascending).not.toHaveAttribute("aria-disabled");
        expect(descending).not.toHaveAttribute("aria-disabled");
    });

    it("should sort by a column's own auto direction when picked with no sort active, and close the menu", () => {
        const {rerender} = renderSortPhone({sorting: []});
        openMenu();
        // Size is numeric: `column.getAutoSortDir()` is "desc".
        fireEvent.click(
            within(screen.getByTestId("results-sort-menu")).getByRole(
                "menuitemradio",
                {name: "Size"},
            ),
        );
        // Every pick closes the menu (the toggle no longer reports it open).
        expect(screen.getByTestId("results-sort-toggle")).toHaveAttribute(
            "aria-expanded",
            "false",
        );

        openMenu();
        expect(
            within(screen.getByTestId("results-sort-menu")).getByRole(
                "menuitemradio",
                {name: "Size"},
            ),
        ).toHaveAttribute("aria-checked", "true");
        expect(
            within(screen.getByTestId("results-sort-menu")).getByRole(
                "menuitemradio",
                {name: "Descending"},
            ),
        ).toHaveAttribute("aria-checked", "true");
        fireEvent.keyDown(screen.getByTestId("results-sort-menu"), {
            key: "Escape",
        });

        // Trap: `column.getAutoSortDir()` reads off the column instance
        // (`table.getColumn(id)`), not the column def -- a string column's
        // instance reports "asc".
        seedChoices(JSON.stringify({sorting: []}));
        rerender(<SearchResults data={sortData} />);
        openMenu();
        fireEvent.click(
            within(screen.getByTestId("results-sort-menu")).getByRole(
                "menuitemradio",
                {name: "Indexer"},
            ),
        );
        openMenu();
        expect(
            within(screen.getByTestId("results-sort-menu")).getByRole(
                "menuitemradio",
                {name: "Ascending"},
            ),
        ).toHaveAttribute("aria-checked", "true");
    });

    it("should keep the current sort's direction when picking a different column while a sort is active", () => {
        renderSortPhone({sorting: [{id: "size", desc: true}]});
        openMenu();
        // Title is a string column (auto direction "asc"), but a sort is
        // already active -- the current descending direction survives.
        fireEvent.click(
            within(screen.getByTestId("results-sort-menu")).getByRole(
                "menuitemradio",
                {name: "Title"},
            ),
        );
        openMenu();
        const menu = within(screen.getByTestId("results-sort-menu"));
        expect(
            menu.getByRole("menuitemradio", {name: "Title"}),
        ).toHaveAttribute("aria-checked", "true");
        expect(
            menu.getByRole("menuitemradio", {name: "Descending"}),
        ).toHaveAttribute("aria-checked", "true");
    });

    it("should keep the column and change only the direction when a direction is picked, and close the menu", () => {
        renderSortPhone({sorting: [{id: "title", desc: false}]});
        openMenu();
        fireEvent.click(
            within(screen.getByTestId("results-sort-menu")).getByRole(
                "menuitemradio",
                {name: "Descending"},
            ),
        );
        // Every pick closes the menu (the toggle no longer reports it open).
        expect(screen.getByTestId("results-sort-toggle")).toHaveAttribute(
            "aria-expanded",
            "false",
        );

        openMenu();
        const menu = within(screen.getByTestId("results-sort-menu"));
        expect(
            menu.getByRole("menuitemradio", {name: "Title"}),
        ).toHaveAttribute("aria-checked", "true");
        expect(
            menu.getByRole("menuitemradio", {name: "Ascending"}),
        ).toHaveAttribute("aria-checked", "false");
        expect(
            menu.getByRole("menuitemradio", {name: "Descending"}),
        ).toHaveAttribute("aria-checked", "true");
    });

    it("should write the same `sorting` state the desktop header reads, agreeing after a viewport change", () => {
        const {rerender} = renderSortPhone({sorting: []});
        openMenu();
        fireEvent.click(
            within(screen.getByTestId("results-sort-menu")).getByRole(
                "menuitemradio",
                {name: "Indexer"},
            ),
        );

        // Unstub to a desktop width and re-render the same tree: this is the
        // same `SearchResults` instance and the same `sorting` state the pick
        // just wrote, not a fresh mount reading persisted storage back.
        stubViewportWidth(1280);
        rerender(<SearchResults data={sortData} />);
        expect(
            screen.queryByTestId("results-sort-toggle"),
        ).not.toBeInTheDocument();
        const indexerSort = screen.getByTestId("sort-indexer");
        expect(indexerSort).toHaveAttribute("data-sort-direction", "asc");
        expect(indexerSort.closest("th")).toHaveAttribute(
            "aria-sort",
            "ascending",
        );
    });
});

// --- FM-186: the per-row send-to-downloader buttons ----------------------
//
// Legacy's `addable-nzb` control, one per enabled compatible downloader, in
// every row's Actions cell. The send itself is the bulk bar's own flow
// (`runSendFlow`), so what these cases pin is the row control's own contract:
// which buttons exist, what one click sends, what it does with the answer,
// and the Actions track the buttons have to fit into.
describe("SearchResults per-row send to downloader", () => {
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        delete window.__NZBHYDRA_BOOTSTRAP__;
    });

    // Routed by URL rather than by call order: the bulk bar fetches the first
    // downloader's categories on mount, so a positional mock would make every
    // assertion below depend on when that unrelated request lands.
    function routedFetch(addNzbsBody: string, withFindings = false) {
        return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
            (url) => {
                if (url.endsWith("/categories")) {
                    return Promise.resolve(jsonResponse([]));
                }
                if (url.endsWith("/abort")) {
                    return Promise.resolve(new Response(null, {status: 200}));
                }
                if (url.includes("internalapi/downloadcheck")) {
                    return Promise.resolve(
                        jsonResponse(
                            withFindings
                                ? {
                                      checkId: "check-1",
                                      findings: [
                                          {
                                              message:
                                                  "The Matrix (1999) is on disk",
                                          },
                                      ],
                                  }
                                : {checkId: null, findings: []},
                        ),
                    );
                }
                if (url.includes("addNzbs")) {
                    return Promise.resolve(
                        new Response(addNzbsBody, {
                            headers: {"Content-Type": "application/json"},
                        }),
                    );
                }
                return Promise.resolve(new Response("", {status: 404}));
            },
        );
    }

    function bootstrapWith(downloaders: unknown[]) {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {downloading: {downloaders}},
        };
    }

    const sab = {name: "SAB", enabled: true, downloaderType: "SABNZBD"};
    // A configured default category is what keeps a row send at one click
    // (`SendToDownloaderButtons`), so every case whose subject is the send
    // itself rather than the category uses this one.
    const sabWithCategory = {...sab, defaultCategory: "Movies HD"};
    const nzbget = {name: "NZBGet", enabled: true, downloaderType: "NZBGET"};
    const torbox = {name: "Torbox", enabled: true, downloaderType: "TORBOX"};

    function sendButtons(row?: HTMLElement) {
        return (row ? within(row) : screen).queryAllByTestId(
            "result-send-to-downloader",
        );
    }

    it("should show an error icon after each failed send until one succeeds, also over the downloaded checkmark", async () => {
        bootstrapWith([{...torbox, defaultCategory: "Use no category"}]);
        const addResponses = [
            {successful: true, addedIds: [1], missedIds: []},
            {successful: false, message: "Torbox returned error", addedIds: []},
            {successful: false, message: "Torbox still failing", addedIds: []},
            {successful: true, addedIds: [1], missedIds: []},
        ];
        vi.stubGlobal(
            "fetch",
            vi.fn((url: string) => {
                if (url.includes("addNzbs")) {
                    return Promise.resolve(jsonResponse(addResponses.shift()));
                }
                return routedFetch("{}")(url);
            }),
        );
        renderResults(
            <SearchResults data={downloadActionResponse("TORBOX")} />,
        );
        const row = screen.getByTestId("search-result-row");
        const [button] = sendButtons();
        const errorIcon = () =>
            within(button).queryByTestId("result-send-to-downloader-error");
        const checkmark = () =>
            within(row).queryByRole("img", {name: "Downloaded"});

        fireEvent.click(button);
        expect(await screen.findByText("Sent to Torbox.")).toBeVisible();
        await waitFor(() => expect(checkmark()).toBeVisible());

        fireEvent.click(button);
        expect(await screen.findByText("Torbox returned error")).toBeVisible();
        expect(errorIcon()).toBeVisible();
        expect(button).toBeEnabled();
        expect(button).toHaveAccessibleName(
            "Send to Torbox (last send failed)",
        );
        // The checkmark would hide the failure again once the pointer left.
        expect(checkmark()).not.toBeInTheDocument();

        fireEvent.click(button);
        expect(await screen.findByText("Torbox still failing")).toBeVisible();
        expect(errorIcon()).toBeVisible();

        fireEvent.click(button);
        await waitFor(() => expect(errorIcon()).toBeNull());
        expect(button).toHaveAccessibleName("Send to Torbox");
        await waitFor(() => expect(checkmark()).toBeVisible());
    });

    it("should mark the torrents Torbox has cached (#1136)", async () => {
        bootstrapWith([torbox]);
        const cachedHash = "0123456789abcdef0123456789abcdef01234567";
        const uncachedHash = "fedcba9876543210fedcba9876543210fedcba98";
        const checkCached = vi.fn<(body: unknown) => string[]>(() => [
            cachedHash,
        ]);
        vi.stubGlobal(
            "fetch",
            vi.fn((url: string, init?: RequestInit) => {
                if (url.includes("internalapi/downloader/Torbox/checkCached")) {
                    return Promise.resolve(
                        jsonResponse(
                            checkCached(JSON.parse(String(init?.body))),
                        ),
                    );
                }
                return routedFetch("{}")(url);
            }),
        );
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Cached torrent",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "TORRENT",
                            infohash: cachedHash,
                        },
                        {
                            searchResultId: "2",
                            title: "Uncached torrent",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "TORRENT",
                            infohash: uncachedHash,
                        },
                        {
                            searchResultId: "3",
                            title: "NZB result",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "NZB",
                        },
                    ],
                }}
            />,
        );

        const marks = await screen.findAllByTestId(
            "search-result-torbox-cached",
        );
        expect(marks).toHaveLength(1);
        expect(
            within(
                marks[0].closest(
                    "[data-testid='search-result-row']",
                ) as HTMLElement,
            ).getByText("Cached torrent"),
        ).toBeVisible();
        expect(checkCached).toHaveBeenCalledTimes(1);
        expect(checkCached).toHaveBeenCalledWith([cachedHash, uncachedHash]);
    });

    it("should not check the Torbox cache without a Torbox downloader (#1136)", () => {
        bootstrapWith([sab]);
        const fetchMock = vi.fn(routedFetch("{}"));
        vi.stubGlobal("fetch", fetchMock);
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    searchResults: [
                        {
                            searchResultId: "1",
                            title: "Torrent",
                            indexer: "Mock",
                            category: "Movies",
                            downloadType: "TORRENT",
                            infohash:
                                "0123456789abcdef0123456789abcdef01234567",
                        },
                    ],
                }}
            />,
        );

        expect(
            fetchMock.mock.calls.some(([url]) =>
                String(url).includes("checkCached"),
            ),
        ).toBe(false);
    });

    it("should show a spinner in place of the downloader icon while a send is running", async () => {
        bootstrapWith([{...torbox, defaultCategory: "Use no category"}]);
        let finishAdd: (response: Response) => void = () => undefined;
        vi.stubGlobal(
            "fetch",
            vi.fn((url: string) => {
                if (url.includes("addNzbs")) {
                    return new Promise<Response>((resolve) => {
                        finishAdd = resolve;
                    });
                }
                return routedFetch("{}")(url);
            }),
        );
        renderResults(
            <SearchResults data={downloadActionResponse("TORBOX")} />,
        );
        const [button] = sendButtons();
        expect(
            within(button).queryByTestId("result-send-to-downloader-spinner"),
        ).toBeNull();

        fireEvent.click(button);

        expect(
            await within(button).findByTestId(
                "result-send-to-downloader-spinner",
            ),
        ).toBeVisible();
        expect(button).toBeDisabled();
        finishAdd(
            jsonResponse({successful: true, addedIds: [1], missedIds: []}),
        );
        await waitFor(() =>
            expect(
                within(button).queryByTestId(
                    "result-send-to-downloader-spinner",
                ),
            ).toBeNull(),
        );
        expect(
            within(button).queryByTestId("result-send-to-downloader-error"),
        ).toBeNull();
        // Torbox has no glyph class, so its mark is the decorative image.
        expect(button.querySelector("img")).not.toBeNull();
    });

    it("should not show the spinner while the download check prompt is open", async () => {
        bootstrapWith([sabWithCategory]);
        vi.stubGlobal("fetch", routedFetch("{}", true));
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const [button] = sendButtons();

        fireEvent.click(button);

        expect(await screen.findByText("Already downloaded")).toBeVisible();
        expect(
            within(button).queryByTestId("result-send-to-downloader-spinner"),
        ).toBeNull();
        expect(button).not.toHaveAttribute("aria-busy");
    });

    it("should render one send button per enabled compatible downloader, after the direct download", () => {
        bootstrapWith([sab, nzbget]);
        vi.stubGlobal("fetch", routedFetch("{}"));
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const buttons = sendButtons();
        expect(
            buttons.map((button) => button.getAttribute("data-downloader")),
        ).toEqual(["SAB", "NZBGet"]);
        for (const [name, button] of [
            ["SAB", buttons[0]],
            ["NZBGet", buttons[1]],
        ] as const) {
            // The accessible name and the tooltip are the same string, so
            // what is announced and what is shown can never diverge.
            expect(button).toHaveAttribute("aria-label", `Send to ${name}`);
            fireEvent.mouseOver(button);
            expect(button).toHaveAccessibleName(`Send to ${name}`);
            const glyph = within(button).getByRole("presentation", {
                hidden: true,
            });
            expect(glyph).toHaveAttribute("width", "16");
            expect(glyph).toHaveAttribute("height", "16");
        }
        // Legacy's order: the direct download first, then one icon per
        // downloader, all inside the row's non-wrapping icon group.
        const download = screen.getByTestId("download-nzb");
        expect(
            download.compareDocumentPosition(buttons[0]) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(download.parentElement).toContainElement(buttons[0]);
        // Icons only: no stray text (such as a `//` comment that slipped into
        // JSX) may render in the Actions cell.
        expect(download.closest("td")?.textContent).toBe("");
    });

    // Owner request (2026-11-07): a downloaded row's mark is one checkmark
    // over the downloader icons, not a chip that makes the row taller. Hover
    // over the checkmark-and-icons area reveals the icons for a re-send, moving
    // between them keeps them shown, and leaving the area covers them again.
    it("should cover a downloaded row's send buttons with one checkmark except while the pointer is over them", () => {
        bootstrapWith([sab, nzbget]);
        vi.stubGlobal("fetch", routedFetch("{}"));
        renderResults(
            <SearchResults
                data={{
                    ...downloadActionResponse("NZB"),
                    searchResults: downloadActionResponse(
                        "NZB",
                    ).searchResults.map((result) => ({
                        ...result,
                        downloadedAt: "2026-11-07T00:00:00Z",
                    })),
                }}
            />,
        );
        const row = screen.getByTestId("search-result-row");
        expect(
            within(row).getAllByRole("img", {name: "Downloaded"}),
        ).toHaveLength(1);
        const [first, second] = sendButtons();
        expect(first).not.toBeVisible();
        expect(second).not.toBeVisible();
        const group = first.closest("span")?.parentElement
            ?.parentElement as HTMLElement;
        fireEvent.mouseEnter(group);
        expect(
            within(row).queryByRole("img", {name: "Downloaded"}),
        ).not.toBeInTheDocument();
        expect(first).toBeVisible();
        expect(second).toBeVisible();
        // From one icon to the next stays inside the group.
        fireEvent.mouseOut(first, {relatedTarget: second});
        fireEvent.mouseOver(second, {relatedTarget: first});
        expect(first).toBeVisible();
        expect(second).toBeVisible();
        fireEvent.mouseLeave(group);
        expect(first).not.toBeVisible();
        expect(second).not.toBeVisible();
        expect(
            within(row).getAllByRole("img", {name: "Downloaded"}),
        ).toHaveLength(1);
    });

    it("should keep a re-sent row's buttons shown while hovered and cover them with the checkmark once the pointer leaves", async () => {
        bootstrapWith([sabWithCategory]);
        vi.stubGlobal(
            "fetch",
            routedFetch(
                '{"successful":true,"addedIds":[1],"missedIds":[],"invalidIds":[]}',
            ),
        );
        renderResults(
            <SearchResults
                data={{
                    ...downloadActionResponse("NZB"),
                    searchResults: downloadActionResponse(
                        "NZB",
                    ).searchResults.map((result) => ({
                        ...result,
                        downloadedAt: "2026-11-07T00:00:00Z",
                    })),
                }}
            />,
        );
        const row = screen.getByTestId("search-result-row");
        const [button] = sendButtons();
        const group = button.closest("span")?.parentElement
            ?.parentElement as HTMLElement;
        fireEvent.mouseEnter(group);
        expect(button).toBeVisible();
        fireEvent.click(button);
        expect(await screen.findByText("Sent to SAB.")).toBeVisible();
        expect(button).toBeVisible();
        fireEvent.mouseLeave(group);
        expect(
            within(row).getByRole("img", {name: "Downloaded"}),
        ).toBeVisible();
        expect(button).not.toBeVisible();
    });

    it("should cover a downloaded row's send buttons again when the pointer leaves after clicking one", () => {
        bootstrapWith([sab]);
        vi.stubGlobal("fetch", routedFetch("{}"));
        renderResults(
            <SearchResults
                data={{
                    ...downloadActionResponse("NZB"),
                    searchResults: downloadActionResponse(
                        "NZB",
                    ).searchResults.map((result) => ({
                        ...result,
                        downloadedAt: "2026-11-07T00:00:00Z",
                    })),
                }}
            />,
        );
        const [button] = sendButtons();
        const group = button.closest("span")?.parentElement
            ?.parentElement as HTMLElement;
        fireEvent.mouseEnter(group);
        // What a browser does on a click: press, focus the button, release.
        fireEvent.mouseDown(button);
        act(() => button.focus());
        fireEvent.mouseUp(button);
        fireEvent.mouseLeave(group);
        expect(button).toHaveFocus();
        expect(button).not.toBeVisible();
    });

    it("should cover a downloaded row's send buttons again after its category dialog is cancelled with the mouse", async () => {
        bootstrapWith([sab]);
        vi.stubGlobal(
            "fetch",
            routedFetch(
                '{"successful":true,"addedIds":[1],"missedIds":[],"invalidIds":[]}',
            ),
        );
        renderResults(
            <SearchResults
                data={{
                    ...downloadActionResponse("NZB"),
                    searchResults: downloadActionResponse(
                        "NZB",
                    ).searchResults.map((result) => ({
                        ...result,
                        downloadedAt: "2026-11-07T00:00:00Z",
                    })),
                }}
            />,
        );
        const [button] = sendButtons();
        const group = button.closest("span")?.parentElement
            ?.parentElement as HTMLElement;
        fireEvent.mouseEnter(group);
        fireEvent.mouseDown(button);
        act(() => button.focus());
        fireEvent.mouseUp(button);
        fireEvent.click(button);
        const dialog = await screen.findByTestId("send-category-dialog");
        // The pointer moves from the button onto the dialog's Cancel...
        const cancel = within(dialog).getByRole("button", {name: "Cancel"});
        fireEvent.mouseOut(button, {relatedTarget: cancel});
        fireEvent.mouseOver(cancel, {relatedTarget: button});
        // ...and clicks it, after which MUI restores focus to the button.
        fireEvent.mouseDown(cancel);
        fireEvent.mouseUp(cancel);
        fireEvent.click(cancel);
        await vi.waitFor(() =>
            expect(screen.queryByTestId("send-category-dialog")).toBeNull(),
        );
        act(() => button.focus());
        expect(button).not.toBeVisible();
        expect(
            within(screen.getByTestId("search-result-row")).getByRole("img", {
                name: "Downloaded",
            }),
        ).toBeVisible();
    });

    it("should reveal a downloaded row's covered send buttons while one has keyboard focus", () => {
        bootstrapWith([sab]);
        vi.stubGlobal("fetch", routedFetch("{}"));
        renderResults(
            <SearchResults
                data={{
                    ...downloadActionResponse("NZB"),
                    searchResults: downloadActionResponse(
                        "NZB",
                    ).searchResults.map((result) => ({
                        ...result,
                        downloadedAt: "2026-11-07T00:00:00Z",
                    })),
                }}
            />,
        );
        const [button] = sendButtons();
        expect(button).not.toBeVisible();
        fireEvent.keyDown(document.body, {key: "Tab"});
        act(() => button.focus());
        expect(button).toBeVisible();
        act(() => button.blur());
        expect(button).not.toBeVisible();
    });

    it("should render a downloader's configured Font Awesome icon instead of its type's mark", () => {
        bootstrapWith([{...sab, iconCssClass: "film"}, nzbget]);
        vi.stubGlobal("fetch", routedFetch("{}"));
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const [sabButton, nzbgetButton] = sendButtons();
        const icon = within(sabButton).getByTestId(
            "result-send-to-downloader-icon",
        );
        expect(icon).toHaveClass("fa", "fa-film");
        expect(icon).toHaveAttribute("aria-hidden", "true");
        expect(within(sabButton).queryByRole("presentation")).toBeNull();
        expect(sabButton).toHaveAccessibleName("Send to SAB");
        expect(
            within(nzbgetButton).queryByTestId(
                "result-send-to-downloader-icon",
            ),
        ).toBeNull();
    });

    it("should fall back to the downloader type's mark when Font Awesome has no such icon", () => {
        const computedStyle = window.getComputedStyle.bind(window);
        const spy = vi
            .spyOn(window, "getComputedStyle")
            .mockImplementation((element, pseudo) =>
                pseudo === "::before"
                    ? ({content: "none"} as CSSStyleDeclaration)
                    : computedStyle(element, pseudo),
            );
        bootstrapWith([{...sab, iconCssClass: "no-such-icon"}]);
        vi.stubGlobal("fetch", routedFetch("{}"));
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const [sabButton] = sendButtons();
        expect(
            within(sabButton).queryByTestId("result-send-to-downloader-icon"),
        ).toBeNull();
        expect(
            within(sabButton).getByRole("presentation", {hidden: true}),
        ).toHaveAttribute("src", expect.stringContaining("sab"));
        spy.mockRestore();
    });

    it("should offer TORBOX results and torrents (#1136) only to the TORBOX downloader", () => {
        bootstrapWith([sab, torbox]);
        vi.stubGlobal("fetch", routedFetch("{}"));
        renderResults(
            <SearchResults data={downloadActionResponse("TORBOX", true)} />,
        );
        const rowFor = (title: string) =>
            screen.getByText(title).closest("tr") as HTMLElement;
        expect(
            sendButtons(rowFor("NZB result")).map((button) =>
                button.getAttribute("data-downloader"),
            ),
        ).toEqual(["SAB", "Torbox"]);
        expect(
            sendButtons(rowFor("TORBOX result")).map((button) =>
                button.getAttribute("data-downloader"),
            ),
        ).toEqual(["Torbox"]);
        cleanup();
        bootstrapWith([sab, torbox]);
        renderResults(
            <SearchResults data={downloadActionResponse("TORRENT", true)} />,
        );
        expect(
            sendButtons(rowFor("TORRENT result")).map((button) =>
                button.getAttribute("data-downloader"),
            ),
        ).toEqual(["Torbox"]);
    });

    it("should render no send button and keep the bare Actions track with no downloader configured", () => {
        bootstrapWith([]);
        vi.stubGlobal("fetch", routedFetch("{}"));
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        expect(sendButtons()).toHaveLength(0);
        expect(actionsTrackRules()).toEqual({
            narrow: "14.96%",
            pixel: "140px",
        });
    });

    it("should widen the Actions track by one slot per downloader in both width sets", () => {
        bootstrapWith([sab]);
        vi.stubGlobal("fetch", routedFetch("{}"));
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        expect(actionsTrackRules()).toEqual({
            narrow: "17.95%",
            pixel: "168px",
        });
        cleanup();
        bootstrapWith([sab, nzbget]);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        expect(actionsTrackRules()).toEqual({
            narrow: "20.94%",
            pixel: "196px",
        });
        // The percentage is the pixel track over the 936px basis table, so
        // both sets describe the same table there.
        expect(196 / 936).toBeCloseTo(0.2094, 4);
    });

    it("should send one row through the shared flow and raise its Downloaded chip", async () => {
        bootstrapWith([sabWithCategory]);
        const fetchImplementation = routedFetch(
            '{"successful":true,"addedIds":[1],"missedIds":[],"invalidIds":[]}',
        );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(sendButtons()[0]);
        await vi.waitFor(() =>
            expect(
                fetchImplementation.mock.calls.some(([url]) =>
                    String(url).includes("addNzbs"),
                ),
            ).toBe(true),
        );
        const [, addInit] = fetchImplementation.mock.calls.find(([url]) =>
            String(url).includes("addNzbs"),
        ) as [string, RequestInit];
        expect(JSON.parse(String(addInit.body))).toEqual({
            downloaderName: "SAB",
            // This downloader has a configured default, so nothing is asked
            // and the client resolves that default -- the same resolution the
            // bulk bar makes for an unset category choice. The picker's own
            // cases below cover the downloader that has none.
            category: "Movies HD",
            reason: null,
            checkId: null,
            searchResults: [
                {
                    searchResultId: "1",
                    mappedCategory: "Movies",
                    originalCategory: undefined,
                },
            ],
        });
        // The duplicate probe still carries no category.
        const [, probeInit] = fetchImplementation.mock.calls.find(([url]) =>
            String(url).includes("internalapi/downloadcheck"),
        ) as [string, RequestInit];
        expect(requestCategory(probeInit)).toBeNull();
        const row = screen.getByTestId("search-result-row");
        await vi.waitFor(() =>
            expect(
                within(row).getByRole("img", {name: "Downloaded"}),
            ).toBeVisible(),
        );
        expect(await screen.findByText("Sent to SAB.")).toBeVisible();
    });

    // Owner request (2026-09-18): a downloader without a configured default
    // category asks which one to use, the way legacy's
    // `NzbDownloadService.download` did -- it opened
    // `addable-nzb-modal.html` whenever `downloader.defaultCategory` was
    // empty, and the results table never passed `alwaysAsk`. Before this, a
    // row send resolved the (missing) default and sent without a category,
    // with no way to choose.
    it("should ask for the category when the downloader has no configured default, and send the picked one", async () => {
        bootstrapWith([sab]);
        const fetchImplementation = vi.fn<
            (url: string, init?: RequestInit) => Promise<Response>
        >((url) => {
            if (url.endsWith("/categories")) {
                return Promise.resolve(jsonResponse(["movies", "tv"]));
            }
            if (url.includes("internalapi/downloadcheck")) {
                return Promise.resolve(
                    jsonResponse({checkId: null, findings: []}),
                );
            }
            if (url.includes("addNzbs")) {
                return Promise.resolve(
                    jsonResponse({
                        successful: true,
                        addedIds: [1],
                        missedIds: [],
                        invalidIds: [],
                    }),
                );
            }
            return Promise.resolve(new Response("", {status: 404}));
        });
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(sendButtons()[0]);

        const dialog = await screen.findByTestId("send-category-dialog");
        // The title names the downloader, because a row offers one button per
        // configured downloader and they are three 16px icons apart.
        expect(screen.getByRole("dialog", {name: "Send to SAB"})).toBeVisible();
        // Legacy's own offer: "No category" first, then the downloader's
        // categories. Nothing is sent while the dialog stands.
        expect(
            within(dialog)
                .getAllByTestId("send-category-option")
                .map((option) => option.textContent),
        ).toEqual(["No category", "movies", "tv"]);
        expect(
            fetchImplementation.mock.calls.some(([url]) =>
                String(url).includes("addNzbs"),
            ),
        ).toBe(false);

        fireEvent.click(within(dialog).getByRole("button", {name: "movies"}));
        await vi.waitFor(() =>
            expect(
                fetchImplementation.mock.calls.some(([url]) =>
                    String(url).includes("addNzbs"),
                ),
            ).toBe(true),
        );
        const [, addInit] = fetchImplementation.mock.calls.find(([url]) =>
            String(url).includes("addNzbs"),
        ) as [string, RequestInit];
        expect(requestCategory(addInit)).toBe("movies");
        await vi.waitFor(() =>
            expect(screen.queryByTestId("send-category-dialog")).toBeNull(),
        );
        expect(await screen.findByText("Sent to SAB.")).toBeVisible();
    });

    it("should offer No category alone when the downloader reports none", async () => {
        bootstrapWith([sab]);
        // `routedFetch` answers every category request with an empty list.
        const fetchImplementation = routedFetch(
            '{"successful":true,"addedIds":[1],"missedIds":[],"invalidIds":[]}',
        );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(sendButtons()[0]);

        const dialog = await screen.findByTestId("send-category-dialog");
        expect(
            within(dialog)
                .getAllByTestId("send-category-option")
                .map((option) => option.textContent),
        ).toEqual(["No category"]);
    });

    // The reason the dialog names a downloader at all: a row offers one button
    // per compatible downloader, and only the ones without a configured
    // default ask.
    it("should ask only for the downloader that has no default, and name it", async () => {
        bootstrapWith([sabWithCategory, nzbget]);
        const fetchImplementation = routedFetch(
            '{"successful":true,"addedIds":[1],"missedIds":[],"invalidIds":[]}',
        );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);

        // The one with a default sends straight away.
        fireEvent.click(sendButtons()[0]);
        await vi.waitFor(() =>
            expect(
                fetchImplementation.mock.calls.some(([url]) =>
                    String(url).includes("addNzbs"),
                ),
            ).toBe(true),
        );
        expect(screen.queryByTestId("send-category-dialog")).toBeNull();

        // The one without asks, and says which downloader is asking.
        fireEvent.click(sendButtons()[1]);
        await screen.findByTestId("send-category-dialog");
        expect(
            screen.getByRole("dialog", {name: "Send to NZBGet"}),
        ).toBeVisible();
    });

    it("should send without a category when No category is picked", async () => {
        bootstrapWith([sab]);
        const fetchImplementation = routedFetch(
            '{"successful":true,"addedIds":[1],"missedIds":[],"invalidIds":[]}',
        );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(sendButtons()[0]);

        const dialog = await screen.findByTestId("send-category-dialog");
        fireEvent.click(
            within(dialog).getByRole("button", {name: "No category"}),
        );
        await vi.waitFor(() =>
            expect(
                fetchImplementation.mock.calls.some(([url]) =>
                    String(url).includes("addNzbs"),
                ),
            ).toBe(true),
        );
        const [, addInit] = fetchImplementation.mock.calls.find(([url]) =>
            String(url).includes("addNzbs"),
        ) as [string, RequestInit];
        expect(requestCategory(addInit)).toBeNull();
    });

    it("should send nothing when the category dialog is cancelled", async () => {
        bootstrapWith([sab]);
        const fetchImplementation = routedFetch("{}");
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(sendButtons()[0]);

        const dialog = await screen.findByTestId("send-category-dialog");
        fireEvent.click(within(dialog).getByRole("button", {name: "Cancel"}));
        await vi.waitFor(() =>
            expect(screen.queryByTestId("send-category-dialog")).toBeNull(),
        );
        expect(
            fetchImplementation.mock.calls.some(([url]) =>
                String(url).includes("addNzbs"),
            ),
        ).toBe(false);
        expect(
            within(screen.getByTestId("search-result-row")).queryByRole("img", {
                name: "Downloaded",
            }),
        ).not.toBeInTheDocument();
    });

    it("should refuse the send when the downloader's categories cannot be loaded", async () => {
        bootstrapWith([sab]);
        const fetchImplementation = vi.fn<
            (url: string, init?: RequestInit) => Promise<Response>
        >((url) => {
            if (url.endsWith("/categories")) {
                return Promise.resolve(new Response("", {status: 500}));
            }
            return Promise.resolve(new Response("", {status: 404}));
        });
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(sendButtons()[0]);

        expect(
            await screen.findByText("Unable to load the categories of SAB."),
        ).toBeVisible();
        expect(screen.queryByTestId("send-category-dialog")).toBeNull();
        expect(
            fetchImplementation.mock.calls.some(([url]) =>
                String(url).includes("addNzbs"),
            ),
        ).toBe(false);
    });

    it("should send nothing when the download check prompt is cancelled", async () => {
        bootstrapWith([sabWithCategory]);
        const fetchImplementation = routedFetch("{}", true);
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(sendButtons()[0]);
        expect(await screen.findByText("Already downloaded")).toBeVisible();
        fireEvent.click(screen.getByRole("button", {name: "Cancel"}));
        await vi.waitFor(() =>
            expect(
                screen.queryByText("Already downloaded"),
            ).not.toBeInTheDocument(),
        );
        expect(
            fetchImplementation.mock.calls.some(([url]) =>
                String(url).includes("addNzbs"),
            ),
        ).toBe(false);
        expect(
            within(screen.getByTestId("search-result-row")).queryByRole("img", {
                name: "Downloaded",
            }),
        ).not.toBeInTheDocument();
    });

    it("should report a rejected send and leave the row unmarked", async () => {
        bootstrapWith([sabWithCategory]);
        vi.stubGlobal(
            "fetch",
            routedFetch(
                '{"successful":false,"message":"Downloader rejected the NZB.","addedIds":[],"missedIds":[],"invalidIds":[]}',
            ),
        );
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(sendButtons()[0]);
        expect(
            await screen.findByText("Downloader rejected the NZB."),
        ).toBeVisible();
        expect(
            within(screen.getByTestId("search-result-row")).queryByRole("img", {
                name: "Downloaded",
            }),
        ).not.toBeInTheDocument();
    });

    // A successful response that does not name this row's id is legacy's own
    // `-error` case (`addable-nzb.js` tested `addedIds.indexOf(...)`, not just
    // `successful`), and it must not raise the chip.
    it("should not mark a row whose id is missing from a successful response", async () => {
        bootstrapWith([sabWithCategory]);
        vi.stubGlobal(
            "fetch",
            routedFetch(
                '{"successful":true,"addedIds":[99],"missedIds":[1],"invalidIds":[]}',
            ),
        );
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(sendButtons()[0]);
        expect(
            await screen.findByText("The download action failed."),
        ).toBeVisible();
        expect(
            within(screen.getByTestId("search-result-row")).queryByRole("img", {
                name: "Downloaded",
            }),
        ).not.toBeInTheDocument();
    });
});

// --- FM-187: the per-row send-to-black-hole button -----------------------
//
// Legacy's `save-or-send-file` control (`save-or-send-torrent.js` at
// `1982886e2`), rendered after the downloader icons on every non-TORBOX row,
// with one directive switching label, enable rule and endpoint on the result's
// download type. These cases pin that switch, the reporting, and the Actions
// slot the button is reserved.
describe("SearchResults per-row send to black hole", () => {
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        delete window.__NZBHYDRA_BOOTSTRAP__;
    });

    // The stock `sendMagnetLinks: true` (`config/baseConfig.yml:281-283`) is
    // the default here too, because it is the case the results-aware slot
    // exists for: it must not reserve a slot for an NZB-only result set.
    function bootstrapWith(downloading: Record<string, unknown>) {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {sendMagnetLinks: true, ...downloading},
            },
        };
    }

    const blackHoleButtons = (row?: HTMLElement) =>
        (row ? within(row) : screen).queryAllByTestId(
            "result-send-to-black-hole",
        );
    const rowFor = (title: string) =>
        screen.getByText(title).closest("tr") as HTMLElement;

    function blackHoleFetch(body: string) {
        return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
            (url) => {
                if (url.endsWith("/categories")) {
                    return Promise.resolve(jsonResponse([]));
                }
                if (
                    url.includes("saveNzbsToBlackhole") ||
                    url.includes("saveOrSendTorrents")
                ) {
                    return Promise.resolve(
                        new Response(body, {
                            headers: {"Content-Type": "application/json"},
                        }),
                    );
                }
                return Promise.resolve(new Response("", {status: 404}));
            },
        );
    }

    it("should offer an NZB row the button only with an NZB black hole configured", () => {
        bootstrapWith({});
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        expect(blackHoleButtons()).toHaveLength(0);
        cleanup();
        bootstrapWith({saveNzbsTo: "/nzbs"});
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const [button] = blackHoleButtons();
        // Legacy's string verbatim, as both the accessible name and the
        // tooltip, so what is announced and what is shown cannot diverge.
        expect(button).toHaveAttribute("aria-label", "Save NZB to black hole");
        fireEvent.mouseOver(button);
        expect(button).toHaveAccessibleName("Save NZB to black hole");
        // An unconfigured target renders nothing rather than a disabled
        // button (legacy's `ng-if="::enableButton"`), so the one that does
        // render is never disabled at rest.
        expect(button).toBeEnabled();
    });

    it("should offer a torrent row the button on either torrent target, and neither NZB nor TORBOX rules", () => {
        for (const downloading of [
            {saveTorrentsTo: "/torrents", sendMagnetLinks: false},
            {sendMagnetLinks: true},
        ]) {
            bootstrapWith(downloading);
            renderResults(
                <SearchResults data={downloadActionResponse("TORRENT")} />,
            );
            expect(blackHoleButtons()[0]).toHaveAttribute(
                "aria-label",
                "Save torrent to black hole or send magnet link",
            );
            cleanup();
        }
        // Neither torrent target, and the NZB target is not one of them.
        bootstrapWith({saveNzbsTo: "/nzbs", sendMagnetLinks: false});
        renderResults(
            <SearchResults data={downloadActionResponse("TORRENT")} />,
        );
        expect(blackHoleButtons()).toHaveLength(0);
    });

    it("should never offer a TORBOX row the button, whatever is configured", () => {
        bootstrapWith({saveNzbsTo: "/nzbs", saveTorrentsTo: "/torrents"});
        renderResults(
            <SearchResults data={downloadActionResponse("TORBOX", true)} />,
        );
        expect(blackHoleButtons(rowFor("TORBOX result"))).toHaveLength(0);
        expect(blackHoleButtons(rowFor("NZB result"))).toHaveLength(1);
    });

    it("should place the button last in the row's icon group, after the send-to-downloader buttons", () => {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [
                        {name: "SAB", enabled: true, downloaderType: "SABNZBD"},
                    ],
                    saveNzbsTo: "/nzbs",
                },
            },
        };
        vi.stubGlobal("fetch", blackHoleFetch("{}"));
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const [button] = blackHoleButtons();
        const sendToDownloader = screen.getByTestId(
            "result-send-to-downloader",
        );
        const download = screen.getByTestId("download-nzb");
        for (const earlier of [download, sendToDownloader]) {
            expect(
                earlier.compareDocumentPosition(button) &
                    Node.DOCUMENT_POSITION_FOLLOWING,
            ).toBeTruthy();
        }
        // Inside the same non-wrapping icon group, so it stays on the
        // download's line rather than pushing the row taller.
        expect(button.closest("span")?.parentElement).toBe(
            download.parentElement,
        );
    });

    it("should save an NZB row to the black hole and raise its Downloaded chip", async () => {
        bootstrapWith({saveNzbsTo: "/nzbs"});
        const fetchImplementation = blackHoleFetch(
            '{"successful":true,"addedIds":[1],"missedIds":[],"invalidIds":[]}',
        );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(blackHoleButtons()[0]);
        expect(
            await screen.findByText("Saved NZB to black hole."),
        ).toBeVisible();
        const [url, init] = fetchImplementation.mock.calls[0] as [
            string,
            RequestInit,
        ];
        expect(url).toMatch(/saveNzbsToBlackhole$/);
        expect(init.method).toBe("PUT");
        // The endpoint takes bare download ids, not the `addNzbs` request
        // shape.
        expect(JSON.parse(String(init.body))).toEqual(["1"]);
        expect(
            within(screen.getByTestId("search-result-row")).getByRole("img", {
                name: "Downloaded",
            }),
        ).toBeVisible();
    });

    it("should save or send a torrent row through the torrent endpoint", async () => {
        bootstrapWith({saveTorrentsTo: "/torrents"});
        const fetchImplementation = blackHoleFetch(
            '{"successful":true,"addedIds":[2],"missedIds":[],"invalidIds":[]}',
        );
        vi.stubGlobal("fetch", fetchImplementation);
        renderResults(
            <SearchResults data={downloadActionResponse("TORRENT", true)} />,
        );
        fireEvent.click(blackHoleButtons(rowFor("TORRENT result"))[0]);
        expect(await screen.findByText("Saved or sent torrent.")).toBeVisible();
        const [url, init] = fetchImplementation.mock.calls[0] as [
            string,
            RequestInit,
        ];
        expect(url).toMatch(/saveOrSendTorrents$/);
        expect(init.method).toBe("PUT");
        expect(JSON.parse(String(init.body))).toEqual(["2"]);
        expect(
            within(rowFor("TORRENT result")).getByRole("img", {
                name: "Downloaded",
            }),
        ).toBeVisible();
        // The NZB row beside it is untouched -- only the sent result is
        // marked.
        expect(
            within(rowFor("NZB result")).queryByRole("img", {
                name: "Downloaded",
            }),
        ).not.toBeInTheDocument();
    });

    it("should report an unsuccessful response and leave the row unmarked", async () => {
        bootstrapWith({saveNzbsTo: "/nzbs"});
        vi.stubGlobal(
            "fetch",
            blackHoleFetch(
                '{"successful":false,"message":"The black hole folder does not exist.","addedIds":[],"missedIds":[],"invalidIds":[]}',
            ),
        );
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(blackHoleButtons()[0]);
        expect(
            await screen.findByText("The black hole folder does not exist."),
        ).toBeVisible();
        expect(
            within(screen.getByTestId("search-result-row")).queryByRole("img", {
                name: "Downloaded",
            }),
        ).not.toBeInTheDocument();
    });

    // A successful response that does not name this row's id is legacy's own
    // error case for the send buttons beside it (`addedIds.indexOf(...)`), and
    // is strictly better than legacy's `save-or-send-file`, which read only
    // `successful` and so marked a *skipped* file as downloaded.
    it("should not mark a row whose id is missing from a successful response", async () => {
        bootstrapWith({saveNzbsTo: "/nzbs"});
        vi.stubGlobal(
            "fetch",
            blackHoleFetch(
                '{"successful":true,"addedIds":[99],"missedIds":[1],"invalidIds":[]}',
            ),
        );
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(blackHoleButtons()[0]);
        expect(
            await screen.findByText("The download action failed."),
        ).toBeVisible();
        expect(
            within(screen.getByTestId("search-result-row")).queryByRole("img", {
                name: "Downloaded",
            }),
        ).not.toBeInTheDocument();
    });

    it("should report a request that never answers with the shared wording", async () => {
        bootstrapWith({saveNzbsTo: "/nzbs"});
        vi.stubGlobal(
            "fetch",
            vi.fn().mockRejectedValue(new Error("Network is unreachable")),
        );
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        fireEvent.click(blackHoleButtons()[0]);
        expect(
            await screen.findByText("Unable to complete the download action."),
        ).toBeVisible();
        expect(
            within(screen.getByTestId("search-result-row")).queryByRole("img", {
                name: "Downloaded",
            }),
        ).not.toBeInTheDocument();
    });

    it("should disable the button and mark it busy while the save is in flight", async () => {
        bootstrapWith({saveNzbsTo: "/nzbs"});
        let release: (() => void) | undefined;
        vi.stubGlobal(
            "fetch",
            vi.fn(
                () =>
                    new Promise<Response>((resolve) => {
                        release = () =>
                            resolve(
                                jsonResponse({
                                    successful: true,
                                    addedIds: [1],
                                    missedIds: [],
                                    invalidIds: [],
                                }),
                            );
                    }),
            ),
        );
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        const [button] = blackHoleButtons();
        expect(button).not.toHaveAttribute("aria-busy");
        fireEvent.click(button);
        await vi.waitFor(() => expect(button).toBeDisabled());
        expect(button).toHaveAttribute("aria-busy", "true");
        await act(async () => {
            release?.();
        });
        await vi.waitFor(() => expect(button).toBeEnabled());
        expect(button).not.toHaveAttribute("aria-busy");
    });

    it("should reserve the Actions slot only when a loaded result would render the button", () => {
        // Stock defaults over an NZB-only result set: `sendMagnetLinks` is
        // true, so a config-only rule would reserve a slot here for a button
        // no row can show. The track must stay FM-175's 140px.
        bootstrapWith({});
        renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
        expect(blackHoleButtons()).toHaveLength(0);
        expect(actionsTrackRules()).toEqual({
            narrow: "14.96%",
            pixel: "140px",
        });
        cleanup();
        // One torrent result under those same defaults does render it, so the
        // slot is reserved: one 28px slot on top of the 140px inventory.
        bootstrapWith({});
        renderResults(
            <SearchResults data={downloadActionResponse("TORRENT")} />,
        );
        expect(blackHoleButtons()).toHaveLength(1);
        expect(actionsTrackRules()).toEqual({
            narrow: "17.95%",
            pixel: "168px",
        });
        cleanup();
        // Plus one enabled downloader: the two slots are the same size and
        // both width sets still describe one table at the 936px basis.
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {
                downloading: {
                    downloaders: [
                        {name: "SAB", enabled: true, downloaderType: "SABNZBD"},
                    ],
                    sendMagnetLinks: true,
                },
            },
        };
        vi.stubGlobal("fetch", blackHoleFetch("{}"));
        renderResults(
            <SearchResults data={downloadActionResponse("TORRENT", true)} />,
        );
        expect(actionsTrackRules()).toEqual({
            narrow: "20.94%",
            pixel: "196px",
        });
        expect(196 / 936).toBeCloseTo(0.2094, 4);
    });

    it("should keep the slot while a refine filter hides every result that renders the button", async () => {
        bootstrapWith({});
        renderResults(
            <SearchResults data={downloadActionResponse("TORRENT", true)} />,
        );
        expect(actionsTrackRules().pixel).toBe("168px");
        expandRefineSidebar();
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "NZB result"},
        });
        await settleFilterCommits();
        expect(screen.queryByText("TORRENT result")).not.toBeInTheDocument();
        // The slot is derived from the unfiltered loaded results, so the
        // columns do not shift while the user types into the refine bar.
        expect(actionsTrackRules().pixel).toBe("168px");
    });
});

// FM-199: the per-indexer summary's wiring -- where it renders, the two
// display choices it adds to the `hydra.search-results.table` payload, and the
// toolbar hint that stands in for it while it is hidden.
describe("SearchResults indexer summary", () => {
    const withFailure = {
        ...response,
        numberOfAvailableResults: 1,
        searchResults: [
            {
                searchResultId: "1",
                title: "Summary result",
                indexer: "Working",
                category: "Movies",
            },
        ],
        indexerSearchMetaDatas: [
            {
                indexerName: "Working",
                wasSuccessful: true,
                didSearch: true,
                responseTime: 300,
                numberOfFoundResults: 1,
                numberOfAvailableResults: 1,
            },
            {
                indexerName: "Broken",
                wasSuccessful: false,
                didSearch: true,
                errorMessage: "Connection refused",
            },
        ],
        notPickedIndexersWithReason: {Idle: "Disabled"},
    };

    function storedPayload(): Record<string, unknown> {
        return JSON.parse(storedChoicesJson() ?? "{}") as Record<
            string,
            unknown
        >;
    }

    // The summary is only for users who may see the indexer selection.
    beforeEach(() => {
        window.__NZBHYDRA_BOOTSTRAP__ = {showIndexerSelection: true};
    });

    afterEach(() => {
        delete window.__NZBHYDRA_BOOTSTRAP__;
    });

    // Owner (2026-09-27): a user who may not see the indexer selection
    // (`auth.restrictIndexerSelection` without the user's
    // `showIndexerSelection`) may not see the indexer summary either.
    for (const bootstrap of [{showIndexerSelection: false}, {}] as const) {
        it(`should hide the summary and its display option without the indexer selection permission (${JSON.stringify(bootstrap)})`, () => {
            window.__NZBHYDRA_BOOTSTRAP__ = bootstrap;
            // Even with the summary stored as shown and expanded.
            seedChoices(
                JSON.stringify({
                    indexerSummaryOpen: true,
                    showIndexerSummary: true,
                }),
            );
            renderResults(<SearchResults data={withFailure} />);

            expect(screen.queryByTestId("indexer-summary")).toBeNull();
            expect(screen.queryByText("Broken")).toBeNull();
            expect(
                within(openDisplayOptions()).queryByTestId(
                    "display-option-indexer-summary",
                ),
            ).toBeNull();
            // The failure count stays, as text that names no indexer and
            // opens nothing.
            const hint = within(
                screen.getByTestId("search-results-summary"),
            ).getByTestId("results-indexer-failures");
            expect(hint).toHaveTextContent("1 indexer failed");
            expect(hint.tagName).toBe("SPAN");
            fireEvent.click(hint);
            expect(screen.queryByTestId("indexer-summary")).toBeNull();
        });
    }

    it("should render the summary collapsed above the toolbar by default", () => {
        renderResults(<SearchResults data={withFailure} />);
        const summary = screen.getByTestId("indexer-summary");
        const toolbar = screen.getByTestId("results-toolbar");
        expect(
            summary.compareDocumentPosition(toolbar) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(screen.getByTestId("indexer-summary-toggle")).toHaveAttribute(
            "aria-expanded",
            "false",
        );
        expect(screen.queryByTestId("results-indexer-failures")).toBeNull();
        expect(storedPayload()).toMatchObject({
            indexerSummaryOpen: false,
            showIndexerSummary: true,
        });
    });

    it("should keep the summary expanded and a hidden summary hidden across a remount", () => {
        const {unmount} = renderResults(<SearchResults data={withFailure} />);
        fireEvent.click(screen.getByTestId("indexer-summary-toggle"));
        expect(screen.getByTestId("indexer-summary-details")).toBeVisible();
        expect(storedPayload()).toMatchObject({indexerSummaryOpen: true});
        unmount();

        const second = renderResults(<SearchResults data={withFailure} />);
        expect(screen.getByTestId("indexer-summary-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        fireEvent.click(
            within(openDisplayOptions()).getByTestId(
                "display-option-indexer-summary",
            ),
        );
        expect(screen.queryByTestId("indexer-summary")).toBeNull();
        expect(storedPayload()).toMatchObject({showIndexerSummary: false});
        second.unmount();

        // A stored `false` must survive: `??`, not `||`.
        renderResults(<SearchResults data={withFailure} />);
        expect(screen.queryByTestId("indexer-summary")).toBeNull();
        expect(
            within(openDisplayOptions()).getByTestId(
                "display-option-indexer-summary",
            ),
        ).not.toBeChecked();
    });

    it("should name failed indexers in the toolbar while hidden and bring the summary back expanded", () => {
        seedChoices(
            JSON.stringify({
                indexerSummaryOpen: false,
                showIndexerSummary: false,
            }),
        );
        renderResults(<SearchResults data={withFailure} />);
        expect(screen.queryByTestId("indexer-summary")).toBeNull();
        const hint = within(
            screen.getByTestId("search-results-summary"),
        ).getByTestId("results-indexer-failures");
        expect(hint).toHaveTextContent("1 indexer failed");

        fireEvent.click(hint);
        expect(screen.getByTestId("indexer-summary-toggle")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        expect(
            screen.getByTestId("indexer-summary-row-Broken"),
        ).toHaveTextContent("Connection refused");
        expect(screen.queryByTestId("results-indexer-failures")).toBeNull();
        expect(storedPayload()).toMatchObject({
            indexerSummaryOpen: true,
            showIndexerSummary: true,
        });
    });

    it("should not add a failure hint when every searched indexer succeeded", () => {
        seedChoices(JSON.stringify({showIndexerSummary: false}));
        renderResults(
            <SearchResults
                data={{
                    ...withFailure,
                    indexerSearchMetaDatas: [
                        withFailure.indexerSearchMetaDatas[0],
                    ],
                }}
            />,
        );
        expect(screen.queryByTestId("results-indexer-failures")).toBeNull();
    });

    it("should keep the all-failed and none-picked alerts beside the summary", () => {
        const {rerender} = renderResults(
            <SearchResults
                data={{
                    ...response,
                    indexerSearchMetaDatas: [
                        {indexerName: "Broken", wasSuccessful: false},
                    ],
                }}
            />,
        );
        expect(screen.getByText(/Unable to search any indexer/)).toBeVisible();
        expect(screen.getByTestId("indexer-summary-toggle")).toHaveTextContent(
            "1 failed",
        );
        rerender(
            <SearchResults
                data={{
                    ...response,
                    notPickedIndexersWithReason: {Idle: "Disabled"},
                }}
            />,
        );
        expect(
            screen.getByText("No indexers were picked for this search"),
        ).toBeVisible();
        expect(screen.getByTestId("indexer-summary-toggle")).toHaveTextContent(
            "1 not searched",
        );
    });
});

// FM-200 (owner request, 2026-09-27): the Display popover's "Columns"
// subsection hides the Category and Details columns at every width, persisted
// in the ADR-0054 payload; hiding one also hides its refine section and clears
// that section's filter.
describe("SearchResults hideable columns", () => {
    const columnData = {
        ...response,
        numberOfAvailableResults: 2,
        searchResults: [
            {
                searchResultId: "movie",
                title: "Movie release",
                indexer: "One",
                category: "Movies",
                size: 200,
                grabs: 10,
                age: "2d",
                epoch: 200,
            },
            {
                searchResultId: "tv",
                title: "TV release",
                indexer: "Two",
                category: "TV",
                size: 100,
                grabs: 1,
                age: "1d",
                epoch: 100,
            },
        ],
    };

    function storedPayload(): Record<string, unknown> {
        return JSON.parse(storedChoicesJson() ?? "{}") as Record<
            string,
            unknown
        >;
    }

    function renderColumns(choices: Record<string, unknown> = {}) {
        // The docked sidebar expanded, so its sections are rendered.
        seedChoices(JSON.stringify({sidebarCollapsed: false, ...choices}));
        return renderResults(<SearchResults data={columnData} />);
    }

    function toggleColumn(testId: string): void {
        fireEvent.click(within(openDisplayOptions()).getByTestId(testId));
        closeDisplayOptions();
    }

    function colIds(): string[] {
        return [
            ...screen
                .getByTestId("search-results-table")
                .querySelectorAll("colgroup > col"),
        ].map((col) => col.getAttribute("data-column") ?? "");
    }

    function headerLabels(): string[] {
        return [
            ...screen
                .getByTestId("search-results-table")
                .querySelectorAll("thead th"),
        ].map((cell) => cell.getAttribute("data-label") ?? "");
    }

    function rowCellLabels(row: HTMLElement): string[] {
        return [...row.querySelectorAll("td")].map(
            (cell) => cell.getAttribute("data-label") ?? "",
        );
    }

    it("should show both columns, their checked entries and their refine sections by default", () => {
        renderColumns();
        expect(displayOption("Category")).toBeChecked();
        expect(displayOption("Details")).toBeChecked();
        closeDisplayOptions();
        expect(colIds()).toEqual([
            "select",
            "title",
            "indexer",
            "category",
            "size",
            "grabs",
            "epoch",
            "actions",
        ]);
        expect(headerLabels()).toEqual([
            "Select",
            "Title",
            "Indexer",
            "Category",
            "Size",
            "Details",
            "Age",
            "Actions",
        ]);
        for (const row of screen.getAllByTestId("search-result-row")) {
            expect(rowCellLabels(row)).toEqual(headerLabels());
        }
        expect(screen.getByTestId("refine-category-toggle")).toBeVisible();
        expect(
            screen.getByTestId("number-filter-min-refine-grabs"),
        ).toBeVisible();
        expect(storedPayload()).toMatchObject({
            showCategoryColumn: true,
            showDetailsColumn: true,
        });
    });

    it("should drop the Category header, cells, track and refine section, keeping every other track's own width", () => {
        renderColumns();
        toggleColumn("display-option-column-category");
        expect(colIds()).toEqual([
            "select",
            "title",
            "indexer",
            "size",
            "grabs",
            "epoch",
            "actions",
        ]);
        expect(headerLabels()).not.toContain("Category");
        expect(screen.queryByTestId("sort-category")).toBeNull();
        for (const row of screen.getAllByTestId("search-result-row")) {
            expect(rowCellLabels(row)).toEqual(headerLabels());
        }
        // The later tracks keep their own widths rather than shifting onto
        // their left neighbour's, and the hidden one leaves no rule behind.
        expect(trackRuleCount("category")).toBe(0);
        expect(trackRules("size")).toEqual({narrow: "7.05%", pixel: "66px"});
        expect(trackRules("grabs")).toEqual({narrow: "9.62%", pixel: "90px"});
        expect(trackRules("epoch")).toEqual({narrow: "5.66%", pixel: "53px"});
        expect(actionsTrackRules()).toEqual({
            narrow: "14.96%",
            pixel: "140px",
        });
        expect(trackRuleCount("title")).toBe(0);
        expect(screen.queryByTestId("refine-category-toggle")).toBeNull();
        expect(
            screen.getByTestId("number-filter-min-refine-grabs"),
        ).toBeVisible();
        expect(storedPayload()).toMatchObject({
            showCategoryColumn: false,
            showDetailsColumn: true,
        });
    });

    it("should drop the Details header, cells, track and grabs refine section", () => {
        renderColumns();
        toggleColumn("display-option-column-details");
        expect(colIds()).toEqual([
            "select",
            "title",
            "indexer",
            "category",
            "size",
            "epoch",
            "actions",
        ]);
        expect(screen.queryByTestId("sort-grabs")).toBeNull();
        expect(screen.queryAllByTestId("search-result-details")).toHaveLength(
            0,
        );
        for (const row of screen.getAllByTestId("search-result-row")) {
            expect(rowCellLabels(row)).toEqual(headerLabels());
        }
        expect(trackRuleCount("grabs")).toBe(0);
        expect(trackRules("category")).toEqual({
            narrow: "10.47%",
            pixel: "98px",
        });
        expect(trackRules("epoch")).toEqual({narrow: "5.66%", pixel: "53px"});
        expect(
            screen.queryByTestId("number-filter-min-refine-grabs"),
        ).toBeNull();
        expect(screen.getByTestId("refine-category-toggle")).toBeVisible();
        expect(storedPayload()).toMatchObject({
            showCategoryColumn: true,
            showDetailsColumn: false,
        });
    });

    it("should render six tracks with both hidden", () => {
        renderColumns({showCategoryColumn: false, showDetailsColumn: false});
        expect(colIds()).toEqual([
            "select",
            "title",
            "indexer",
            "size",
            "epoch",
            "actions",
        ]);
        expect(headerLabels()).toEqual([
            "Select",
            "Title",
            "Indexer",
            "Size",
            "Age",
            "Actions",
        ]);
        expect(trackRules("indexer")).toEqual({
            narrow: "9.62%",
            pixel: "90px",
        });
        expect(trackRules("size")).toEqual({narrow: "7.05%", pixel: "66px"});
        expect(trackRules("epoch")).toEqual({narrow: "5.66%", pixel: "53px"});
        expect(screen.queryByTestId("refine-category-toggle")).toBeNull();
        expect(
            screen.queryByTestId("number-filter-min-refine-grabs"),
        ).toBeNull();
        expect(displayOption("Category")).not.toBeChecked();
        expect(displayOption("Details")).not.toBeChecked();
    });

    it("should span the virtualization spacer rows over the visible tracks only", () => {
        seedChoices(JSON.stringify({showCategoryColumn: false}));
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 80,
                    searchResults: Array.from({length: 80}, (_, index) => ({
                        searchResultId: `row-${index}`,
                        title: `Release ${index}`,
                        indexer: "One",
                        category: "Movies",
                        epoch: 1000 - index,
                    })),
                }}
            />,
        );
        const spacer = screen.getByTestId("results-virtual-spacer-bottom");
        expect(spacer.querySelector("td")).toHaveAttribute("colspan", "7");
        expect(colIds()).toHaveLength(7);
    });

    it("should keep a hidden column hidden across a remount, and restore it when switched back on", () => {
        const first = renderColumns();
        toggleColumn("display-option-column-category");
        toggleColumn("display-option-column-details");
        first.unmount();

        // A stored `false` must survive: `??`, not `||`.
        const second = renderResults(<SearchResults data={columnData} />);
        expect(headerLabels()).not.toContain("Category");
        expect(headerLabels()).not.toContain("Details");
        toggleColumn("display-option-column-category");
        expect(headerLabels()).toContain("Category");
        second.unmount();

        renderResults(<SearchResults data={columnData} />);
        expect(headerLabels()).toContain("Category");
        expect(headerLabels()).not.toContain("Details");
        expect(storedPayload()).toMatchObject({
            showCategoryColumn: true,
            showDetailsColumn: false,
        });
    });

    it("should fall back to the default sort, and store it, when the sorted column is hidden", () => {
        renderColumns({sorting: [{id: "category", desc: false}]});
        expect(screen.getByTestId("sort-category")).toHaveAttribute(
            "data-sort-direction",
            "asc",
        );
        toggleColumn("display-option-column-category");
        expect(screen.getByTestId("sort-epoch")).toHaveAttribute(
            "data-sort-direction",
            "desc",
        );
        expect(storedPayload().sorting).toEqual([{id: "epoch", desc: true}]);
        // Newest first again.
        expect(
            screen
                .getAllByTestId("search-result-row")
                .map((row) => row.getAttribute("data-result-id")),
        ).toEqual(["movie", "tv"]);

        // A sort on a column that stays visible is left alone.
        fireEvent.click(screen.getByTestId("sort-size"));
        const sizeSort = storedPayload().sorting;
        toggleColumn("display-option-column-details");
        expect(storedPayload().sorting).toEqual(sizeSort);
    });

    it("should drop a stored sort on a column that is stored hidden", () => {
        renderColumns({
            showDetailsColumn: false,
            sorting: [{id: "grabs", desc: true}],
        });
        expect(screen.getByTestId("sort-epoch")).toHaveAttribute(
            "data-sort-direction",
            "desc",
        );
        expect(storedPayload().sorting).toEqual([{id: "epoch", desc: true}]);
    });

    it("should offer only the visible columns in the phone sort menu", () => {
        stubViewportWidth(390);
        renderColumns({showCategoryColumn: false, showDetailsColumn: false});
        expect(
            screen.getByTestId("search-results-table").querySelector("col"),
        ).not.toBeNull();
        fireEvent.click(screen.getByTestId("results-sort-toggle"));
        expect(
            within(screen.getByTestId("results-sort-menu"))
                .getAllByRole("menuitemradio")
                .map((item) => item.textContent),
        ).toEqual([
            "Title",
            "Indexer",
            "Size",
            "Age",
            "Ascending",
            "Descending",
        ]);
    });

    it("should clear an active category filter when Category is hidden, and restore the section unfiltered", () => {
        renderColumns();
        fireEvent.click(refineOption("refine-category-option", "TV"));
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);

        toggleColumn("display-option-column-category");
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
        expect(screen.queryByTestId("refine-category-toggle")).toBeNull();
        expect(screen.getByTestId("refine-clear-all")).toBeDisabled();

        toggleColumn("display-option-column-category");
        expect(screen.getByTestId("refine-category-toggle")).toBeVisible();
        expect(selectedFilterValues("refine-category-option")).toEqual([
            "Movies",
            "TV",
        ]);
    });

    it("should not let a hidden Category filter out a category that arrives with Load more", () => {
        seedChoices(JSON.stringify({sidebarCollapsed: false}));
        const {rerender} = renderResults(
            <SearchResults
                data={columnData}
                onLoadMore={vi.fn()}
                searchRequestId={1}
            />,
        );
        toggleColumn("display-option-column-category");
        rerender(
            <DialogProvider>
                <ToastProvider>
                    <SearchResults
                        data={{
                            ...columnData,
                            numberOfAvailableResults: 3,
                            searchResults: [
                                ...columnData.searchResults,
                                {
                                    searchResultId: "audio",
                                    title: "Audio release",
                                    indexer: "One",
                                    category: "Audio",
                                    epoch: 50,
                                },
                            ],
                        }}
                        onLoadMore={vi.fn()}
                        searchRequestId={1}
                    />
                </ToastProvider>
            </DialogProvider>,
        );
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(3);
        expect(screen.getByTestId("refine-clear-all")).toBeDisabled();
    });

    it("should clear an active grabs filter when Details is hidden, and restore the section unfiltered", async () => {
        renderColumns();
        fireEvent.change(screen.getByTestId("number-filter-min-refine-grabs"), {
            target: {value: "5"},
        });
        await settleFilterCommits();
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(1);

        toggleColumn("display-option-column-details");
        expect(screen.getAllByTestId("search-result-row")).toHaveLength(2);
        expect(
            screen.queryByTestId("number-filter-min-refine-grabs"),
        ).toBeNull();
        expect(screen.getByTestId("refine-clear-all")).toBeDisabled();

        toggleColumn("display-option-column-details");
        expect(
            screen.getByTestId("number-filter-min-refine-grabs"),
        ).toHaveValue(null);
    });

    it("should leave the refine drawer without the hidden sections on a phone", () => {
        stubViewportWidth(390);
        renderColumns({showCategoryColumn: false, showDetailsColumn: false});
        fireEvent.click(screen.getByTestId("refine-sidebar-toggle"));
        const drawer = screen.getByTestId("refine-sidebar");
        expect(
            within(drawer).queryByTestId("refine-category-toggle"),
        ).toBeNull();
        expect(
            within(drawer).queryByTestId("number-filter-min-refine-grabs"),
        ).toBeNull();
        expect(
            within(drawer).getByTestId("refine-indexer-toggle"),
        ).toBeVisible();
    });

    it("should render the same cell set on grouped, duplicate and nested rows", () => {
        seedChoices(
            JSON.stringify({
                expandGroupsByDefault: true,
                showCategoryColumn: false,
                showDetailsColumn: false,
                showDuplicateControls: true,
            }),
        );
        renderResults(
            <SearchResults
                data={{
                    ...response,
                    numberOfAvailableResults: 3,
                    searchResults: [
                        {
                            searchResultId: "one",
                            title: "Example release",
                            indexer: "One",
                            category: "TV",
                            hash: 1,
                        },
                        {
                            searchResultId: "two",
                            title: "Example release",
                            indexer: "Two",
                            category: "TV",
                            hash: 1,
                        },
                        {
                            searchResultId: "three",
                            title: "Example release",
                            indexer: "Three",
                            category: "TV",
                            hash: 2,
                        },
                    ],
                }}
            />,
        );
        fireEvent.click(
            screen.getAllByRole("button", {name: "Expand duplicates"})[0],
        );
        const rows = screen.getAllByTestId("search-result-row");
        expect(rows).toHaveLength(3);
        expect(
            rows.some((row) => row.getAttribute("data-nesting-level") !== "0"),
        ).toBe(true);
        for (const row of rows) {
            expect(rowCellLabels(row)).toEqual([
                "Select",
                "Title",
                "Indexer",
                "Size",
                "Age",
                "Actions",
            ]);
        }
    });
});

// Movie quality indicator badge (`search-result.html:33-38`, restored).
// `qualityRating`/`qualityWarnings` are only ever populated together by the
// backend. Since FM-201 the badge lives in the quality column, which also
// needs the safe config's `showQualityIndicator`.
const QUALITY_CONFIG = {searching: {showQualityIndicator: true}};

function renderWithConfig(
    ui: React.ReactNode,
    config: SafeConfig = QUALITY_CONFIG,
) {
    return renderResults(
        <SafeConfigContext.Provider value={config}>
            {ui}
        </SafeConfigContext.Provider>,
    );
}

describe("SearchResults quality badge", () => {
    afterEach(() => {
        cleanup();
    });

    function resultWithQuality(
        qualityRating?: number,
        qualityWarnings?: string[],
    ) {
        return {
            ...response,
            numberOfAvailableResults: 1,
            searchResults: [
                {
                    searchResultId: "1",
                    title: "Quality result",
                    indexer: "Mock",
                    category: "Movies",
                    qualityRating,
                    qualityWarnings,
                },
            ],
        };
    }

    it("should not render a badge when qualityRating is absent", () => {
        renderWithConfig(<SearchResults data={resultWithQuality(undefined)} />);
        expect(
            screen.queryByTestId("search-result-quality-badge"),
        ).not.toBeInTheDocument();
    });

    it("should not render a badge for a rating of 0 (legacy's truthiness ng-if)", () => {
        renderWithConfig(<SearchResults data={resultWithQuality(0)} />);
        expect(
            screen.queryByTestId("search-result-quality-badge"),
        ).not.toBeInTheDocument();
    });

    it("should render the rating as the badge label", () => {
        renderWithConfig(<SearchResults data={resultWithQuality(8)} />);
        expect(
            screen.getByTestId("search-result-quality-badge"),
        ).toHaveTextContent("8");
    });

    it.each([
        [8, "success"],
        [5, "warning"],
        [2, "error"],
    ] as const)(
        "should map rating %i onto the %s chip colour",
        (rating, colorClassFragment) => {
            renderWithConfig(
                <SearchResults data={resultWithQuality(rating)} />,
            );
            const badge = screen.getByTestId("search-result-quality-badge");
            expect(badge.className).toContain(
                `MuiChip-color${
                    colorClassFragment.charAt(0).toUpperCase() +
                    colorClassFragment.slice(1)
                }`,
            );
        },
    );
});

// #1113: a result without a size, grabs/seeders or date sorts after the
// others whichever way the column is sorted.
describe("SearchResults blank value sorting", () => {
    afterEach(() => {
        cleanup();
        window.localStorage.clear();
    });

    const result = (
        id: string,
        values: {size?: number; grabs?: number; epoch?: number},
    ) => ({
        searchResultId: id,
        title: `Release ${id}`,
        indexer: "One",
        category: "Movies",
        age: values.epoch === undefined ? undefined : "1d",
        ...values,
    });
    const blankData = {
        ...response,
        numberOfAvailableResults: 3,
        searchResults: [
            result("blank", {}),
            result("small", {size: 100, grabs: 1, epoch: 100}),
            result("large", {size: 300, grabs: 9, epoch: 300}),
        ],
    };

    function rowIds(): string[] {
        return screen
            .getAllByTestId("search-result-row")
            .map((row) => row.getAttribute("data-result-id") ?? "");
    }

    it.each(["size", "grabs", "epoch"])(
        "should sort results with a blank %s last in both directions",
        (column) => {
            seedChoices(
                JSON.stringify({
                    showDetailsColumn: true,
                    sorting: [{id: column, desc: true}],
                }),
            );
            const first = renderResults(<SearchResults data={blankData} />);
            expect(rowIds()).toEqual(["large", "small", "blank"]);
            first.unmount();

            seedChoices(
                JSON.stringify({
                    showDetailsColumn: true,
                    sorting: [{id: column, desc: false}],
                }),
            );
            renderResults(<SearchResults data={blankData} />);
            expect(rowIds()).toEqual(["small", "large", "blank"]);
        },
    );
});

// FM-201 (owner request, 2026-09-27): the badge in its own sortable column
// left of Title, with a "Quality rating" range in the refine surface, while
// the quality indicator is on and some loaded result is rated.
describe("SearchResults quality column", () => {
    afterEach(() => {
        cleanup();
        window.localStorage.clear();
    });

    const rated = (
        id: string,
        qualityRating: number | undefined,
        epoch = 0,
    ) => ({
        searchResultId: id,
        title: `Release ${id}`,
        indexer: "One",
        category: "Movies",
        size: 100,
        age: "1d",
        epoch,
        qualityRating,
        qualityWarnings: qualityRating === undefined ? undefined : [],
    });
    const qualityData = {
        ...response,
        numberOfAvailableResults: 4,
        searchResults: [
            rated("mid", 6, 400),
            rated("unrated-a", undefined, 300),
            rated("high", 9, 200),
            rated("low", 2, 100),
            rated("unrated-b", undefined, 50),
        ],
    };
    const unratedData = {
        ...qualityData,
        searchResults: qualityData.searchResults.map((result) => ({
            ...result,
            qualityRating: undefined,
            qualityWarnings: undefined,
        })),
    };

    function renderQuality(
        data: typeof qualityData = qualityData,
        config: SafeConfig = QUALITY_CONFIG,
        choices: Record<string, unknown> = {},
    ) {
        seedChoices(JSON.stringify({sidebarCollapsed: false, ...choices}));
        return renderWithConfig(<SearchResults data={data} />, config);
    }

    function rerenderQuality(
        rendered: ReturnType<typeof renderResults>,
        data: typeof qualityData,
        config: SafeConfig = QUALITY_CONFIG,
    ) {
        rendered.rerender(
            <DialogProvider>
                <ToastProvider>
                    <SafeConfigContext.Provider value={config}>
                        <SearchResults data={data} />
                    </SafeConfigContext.Provider>
                </ToastProvider>
            </DialogProvider>,
        );
    }

    function colIds(): string[] {
        return [
            ...screen
                .getByTestId("search-results-table")
                .querySelectorAll("colgroup > col"),
        ].map((col) => col.getAttribute("data-column") ?? "");
    }

    function rowIds(): string[] {
        return screen
            .getAllByTestId("search-result-row")
            .map((row) => row.getAttribute("data-result-id") ?? "");
    }

    function storedSorting(): unknown {
        return (
            JSON.parse(storedChoicesJson() ?? "{}") as Record<string, unknown>
        ).sorting;
    }

    function expectNoQualityColumn(): void {
        expect(colIds()).not.toContain("quality");
        expect(screen.queryByTestId("sort-quality")).toBeNull();
        expect(
            screen
                .getByTestId("search-results-table")
                .querySelectorAll('[data-label="Quality"]'),
        ).toHaveLength(0);
        expect(screen.queryByTestId("search-result-quality-badge")).toBeNull();
        expect(
            screen.queryByTestId("number-filter-min-refine-quality-rating"),
        ).toBeNull();
    }

    it("should render no column, badge or refine section without the config flag, even for rated results", () => {
        renderQuality(qualityData, {searching: {showQualityIndicator: false}});
        expectNoQualityColumn();
        expect(colIds()[1]).toBe("title");
    });

    it("should render no column with the flag on but no rated result", () => {
        renderQuality(unratedData);
        expectNoQualityColumn();
    });

    it("should render the column between the checkbox and Title, with the badge moved out of the Title cell", () => {
        renderQuality();
        expect(colIds().slice(0, 3)).toEqual(["select", "quality", "title"]);
        expect(trackRuleCount("quality")).toBe(2);
        const header = screen.getByTestId("sort-quality");
        expect(header).toHaveAccessibleName("Quality rating");
        expect(header.closest("th")).toHaveAttribute(
            "data-label",
            "Quality rating",
        );
        expect(header.textContent).toBe("");
        expect(
            header.querySelector('[data-testid="HighQualityOutlinedIcon"]'),
        ).not.toBeNull();
        for (const row of screen.getAllByTestId("search-result-row")) {
            const labels = [...row.querySelectorAll("td")].map((cell) =>
                cell.getAttribute("data-label"),
            );
            expect(labels.slice(0, 3)).toEqual(["Select", "Quality", "Title"]);
        }
        // One badge per rated result, each in its quality cell, none in a
        // title cell; unrated rows leave the cell empty.
        const badges = screen.getAllByTestId("search-result-quality-badge");
        expect(badges.map((badge) => badge.textContent)).toEqual([
            "6",
            "9",
            "2",
        ]);
        for (const badge of badges) {
            expect(badge.closest("td")).toHaveAttribute(
                "data-label",
                "Quality",
            );
        }
        for (const title of screen.getAllByTestId("search-result-title")) {
            expect(
                within(title).queryByTestId("search-result-quality-badge"),
            ).toBeNull();
        }
        const unratedCell = screen
            .getAllByTestId("search-result-row")
            .find((row) => row.getAttribute("data-result-id") === "unrated-a")
            ?.querySelector('td[data-label="Quality"]');
        expect(unratedCell).toBeEmptyDOMElement();
    });

    it("should sort by rating with unrated results last in both directions", () => {
        renderQuality();
        const header = screen.getByTestId("sort-quality");
        fireEvent.click(header);
        expect(header).toHaveAttribute("data-sort-direction", "desc");
        expect(header).toHaveAccessibleName("Quality rating (descending)");
        expect(rowIds().slice(0, 3)).toEqual(["high", "mid", "low"]);
        expect(rowIds().slice(3).sort()).toEqual(["unrated-a", "unrated-b"]);

        fireEvent.click(header);
        expect(header).toHaveAttribute("data-sort-direction", "asc");
        expect(rowIds().slice(0, 3)).toEqual(["low", "mid", "high"]);
        expect(rowIds().slice(3).sort()).toEqual(["unrated-a", "unrated-b"]);
    });

    it("should fall back to the default sort, and store it, when the column goes away", () => {
        const rendered = renderQuality(qualityData, QUALITY_CONFIG, {
            sorting: [{id: "quality", desc: false}],
        });
        expect(screen.getByTestId("sort-quality")).toHaveAttribute(
            "data-sort-direction",
            "asc",
        );
        rerenderQuality(rendered, qualityData, {
            searching: {showQualityIndicator: false},
        });
        expect(screen.queryByTestId("sort-quality")).toBeNull();
        expect(screen.getByTestId("sort-epoch")).toHaveAttribute(
            "data-sort-direction",
            "desc",
        );
        expect(storedSorting()).toEqual([{id: "epoch", desc: true}]);
        expect(rowIds()).toEqual([
            "mid",
            "unrated-a",
            "high",
            "low",
            "unrated-b",
        ]);
    });

    it("should drop a stored quality sort for a result set without ratings", () => {
        renderQuality(unratedData, QUALITY_CONFIG, {
            sorting: [{id: "quality", desc: true}],
        });
        expect(screen.getByTestId("sort-epoch")).toHaveAttribute(
            "data-sort-direction",
            "desc",
        );
        expect(storedSorting()).toEqual([{id: "epoch", desc: true}]);
    });

    it("should add the column when a load brings the first rated result", () => {
        const firstPage = {
            ...unratedData,
            searchResults: unratedData.searchResults.slice(0, 2),
        };
        const rendered = renderQuality(firstPage);
        expect(colIds()).not.toContain("quality");
        rerenderQuality(rendered, {
            ...firstPage,
            searchResults: [...firstPage.searchResults, rated("late", 7, 10)],
        });
        expect(colIds().slice(0, 3)).toEqual(["select", "quality", "title"]);
        expect(
            screen.getByTestId("search-result-quality-badge"),
        ).toHaveTextContent("7");
    });

    it("should filter by the rating range, excluding unrated results, counted by Clear all", async () => {
        renderQuality();
        expect(screen.getByTestId("refine-clear-all")).toBeDisabled();
        fireEvent.change(
            screen.getByTestId("number-filter-min-refine-quality-rating"),
            {target: {value: "5"}},
        );
        await settleFilterCommits();
        expect(rowIds()).toEqual(["mid", "high"]);
        expect(screen.getByTestId("refine-clear-all")).toBeEnabled();

        fireEvent.click(screen.getByTestId("refine-clear-all"));
        expect(rowIds()).toHaveLength(5);
        expect(
            screen.getByTestId("number-filter-min-refine-quality-rating"),
        ).toHaveValue(null);
    });

    it("should reset the rating filter when the column goes away", async () => {
        const rendered = renderQuality();
        fireEvent.change(
            screen.getByTestId("number-filter-max-refine-quality-rating"),
            {target: {value: "3"}},
        );
        await settleFilterCommits();
        expect(rowIds()).toEqual(["low"]);

        rerenderQuality(rendered, qualityData, {
            searching: {showQualityIndicator: false},
        });
        expect(rowIds()).toHaveLength(5);
        expect(screen.getByTestId("refine-clear-all")).toBeDisabled();

        rerenderQuality(rendered, qualityData);
        expect(
            screen.getByTestId("number-filter-max-refine-quality-rating"),
        ).toHaveValue(null);
        expect(rowIds()).toHaveLength(5);
    });

    it("should place the refine section after the Quality quick filters and before Title contains", () => {
        renderQuality(qualityData, {
            searching: {
                showQualityIndicator: true,
                showQuickFilterButtons: true,
                customQuickFilterButtons: ["Resolution:1080p=1080p"],
            },
        });
        const sidebar = screen.getByTestId("refine-sidebar");
        const label = (text: string) =>
            within(sidebar).getByText(text, {selector: "div"});
        const follows = (first: string, second: string) =>
            Boolean(
                label(first).compareDocumentPosition(label(second)) &
                Node.DOCUMENT_POSITION_FOLLOWING,
            );
        expect(follows("Quality", "Quality rating")).toBe(true);
        expect(follows("Quality rating", "Title contains")).toBe(true);
    });

    it("should offer the column first in the phone sort menu while it exists", () => {
        stubViewportWidth(390);
        renderQuality();
        fireEvent.click(screen.getByTestId("results-sort-toggle"));
        const items = within(screen.getByTestId("results-sort-menu"))
            .getAllByRole("menuitemradio")
            .map((item) => item.textContent);
        expect(items[0]).toBe("Quality rating");
        fireEvent.click(screen.getByTestId("results-sort-column-quality"));
        expect(rowIds().slice(0, 3)).toEqual(["high", "mid", "low"]);
    });

    it("should leave the phone sort menu without the column when it is absent", () => {
        stubViewportWidth(390);
        renderQuality(unratedData);
        fireEvent.click(screen.getByTestId("results-sort-toggle"));
        expect(
            within(screen.getByTestId("results-sort-menu"))
                .getAllByRole("menuitemradio")
                .map((item) => item.textContent),
        ).not.toContain("Quality rating");
    });
});

/**
 * The two Actions `<col>` widths the table currently rendered declares -- the
 * pixel one (used at and above 1280px) and the percentage one below it. Both
 * are emotion rules on the table's own `sx` rather than inline `<col>` widths
 * (an inline width cannot be swapped at a breakpoint), and jsdom resolves no
 * media query, so the rules' text is what is read here. Filtered by the
 * table's own generated class, because emotion's stylesheet keeps every rule
 * an earlier render in this document inserted.
 */
function actionsTrackRules(): {narrow: string; pixel: string} {
    return trackRules("actions");
}

/**
 * FM-200: the same, for any track, addressed by the `data-column` id its
 * `<col>` and its rule carry. Throws unless exactly one pixel and one
 * percentage rule exist for it -- so a hidden column's track must have none,
 * which `trackRuleCount` checks.
 */
function trackRules(columnId: string): {narrow: string; pixel: string} {
    const widths = trackRuleWidths(columnId);
    const pixel = widths.filter((width) => width.endsWith("px"));
    const narrow = widths.filter((width) => width.endsWith("%"));
    if (pixel.length !== 1 || narrow.length !== 1) {
        throw new Error(
            `Unexpected ${columnId} track rules: ${widths.join(", ")}`,
        );
    }
    return {narrow: narrow[0], pixel: pixel[0]};
}

function trackRuleCount(columnId: string): number {
    return trackRuleWidths(columnId).length;
}

function trackRuleWidths(columnId: string): string[] {
    const classes = [
        ...screen.getByTestId("search-results-table").classList,
    ].filter((name) => name.startsWith("css-"));
    return [...document.querySelectorAll("style")]
        .flatMap((style) => (style.textContent ?? "").split("}"))
        .filter(
            (rule) =>
                rule.includes(`col[data-column="${columnId}"]{`) &&
                classes.some((name) => rule.includes(`.${name} `)),
        )
        .map((rule) => rule.split("width:")[1]?.replace(";", "") ?? "");
}

/**
 * FM-150 fixture: "Alpha release" plus an unrelated "Zulu release" that can
 * never expand anything, with the alpha group shaped to carry the requested
 * controls -- a second same-hash result gives it "Expand duplicates", a
 * different-hash result gives it "Expand group".
 */
function mixedExpandData(controls: ("duplicate" | "title")[]) {
    const alpha = [
        {
            searchResultId: "alpha-one",
            title: "Alpha release",
            indexer: "One",
            category: "TV",
            hash: 1,
        },
    ];
    if (controls.includes("duplicate")) {
        alpha.push({
            searchResultId: "alpha-two",
            title: "Alpha release",
            indexer: "Two",
            category: "TV",
            hash: 1,
        });
    }
    if (controls.includes("title")) {
        alpha.push({
            searchResultId: "alpha-three",
            title: "Alpha release",
            indexer: "Three",
            category: "TV",
            hash: 2,
        });
    }
    const searchResults = [
        ...alpha,
        {
            searchResultId: "zulu",
            title: "Zulu release",
            indexer: "Four",
            category: "TV",
            hash: 9,
        },
    ];
    return {
        ...response,
        numberOfAvailableResults: searchResults.length,
        searchResults,
    };
}

/**
 * FM-176 fixture: a title-group-only row ("Alpha release", two differently
 * hashed results under one title) above a duplicate-only row ("Bravo
 * release", two same-hash results). The pair is what makes a positional slot
 * observable -- with the slots padded rather than positional, Bravo's
 * duplicate control renders in the x Alpha spends on its group control.
 */
function groupAndDuplicateOnlyRows() {
    const searchResults = [
        {
            searchResultId: "alpha-one",
            title: "Alpha release",
            indexer: "One",
            category: "TV",
            hash: 1,
        },
        {
            searchResultId: "alpha-two",
            title: "Alpha release",
            indexer: "Two",
            category: "TV",
            hash: 2,
        },
        {
            searchResultId: "bravo-one",
            title: "Bravo release",
            indexer: "Three",
            category: "TV",
            hash: 3,
        },
        {
            searchResultId: "bravo-two",
            title: "Bravo release",
            indexer: "Four",
            category: "TV",
            hash: 3,
        },
    ];
    return {
        ...response,
        numberOfAvailableResults: searchResults.length,
        searchResults,
    };
}

/**
 * Every rendered row's title paired with what occupies its expand slots, both
 * in render order: a control's accessible name, or "spacer" for the invisible
 * placeholder that reserves the same box. Asserting the sequence (not a
 * count) is what pins FM-176's rule that slot 1 is always the title-group
 * control and slot 2 always the duplicate one.
 */
function expandSlotsByRow(): [string, string[]][] {
    return screen.getAllByTestId("search-result-row").map((row) => {
        const title = row.getAttribute("data-result-title") ?? "";
        const slots = [
            ...(row
                .querySelector('td[data-label="Title"]')
                ?.querySelectorAll(".MuiIconButton-root") ?? []),
        ].map((button) =>
            button.getAttribute("data-testid") === "search-result-expand-spacer"
                ? "spacer"
                : (button.getAttribute("aria-label") ?? ""),
        );
        return [title, slots];
    });
}

// The `data-filter-value`s currently selected in one of the refine sidebar's
// toggle-row lists, in the list's own (alphabetical) render order.
function selectedFilterValues(optionTestId: string): string[] {
    return screen
        .getAllByTestId(optionTestId)
        .filter((option) => option.getAttribute("aria-pressed") === "true")
        .map((option) => option.getAttribute("data-filter-value") ?? "");
}

// The same, for the refine sidebar's download-type chip group, which carries
// no per-chip test id and is addressed by accessible name instead.
function selectedTypeChips(): string[] {
    return within(screen.getByTestId("refine-type-chips"))
        .getAllByRole("button")
        .filter((chip) => chip.getAttribute("aria-pressed") === "true")
        .map((chip) => chip.textContent ?? "");
}

function typeChip(label: string): HTMLElement {
    return within(screen.getByTestId("refine-type-chips")).getByRole("button", {
        name: label,
    });
}

// The same title from two download types: ungrouped they are two title groups,
// grouped they become one.
const duplicateAcrossDownloadTypes = [
    {
        searchResultId: "1",
        title: "Shared Release",
        indexer: "One",
        category: "Movies",
        downloadType: "NZB",
    },
    {
        searchResultId: "2",
        title: "Shared Release",
        indexer: "Two",
        category: "Movies",
        downloadType: "TORRENT",
    },
];

// One result inside the mock's three-day recency window, one well outside it,
// and one with no `epoch` at all (no computable age, so never flagged).
function agedResults() {
    const now = Math.floor(Date.now() / 1_000);
    return [
        {
            searchResultId: "recent",
            title: "Recent release",
            indexer: "Mock",
            category: "All",
            epoch: now - 86_400,
            age: "1 day",
        },
        {
            searchResultId: "old",
            title: "Older release",
            indexer: "Mock",
            category: "All",
            epoch: now - 40 * 86_400,
            age: "40 days",
        },
        {
            searchResultId: "ageless",
            title: "Ageless release",
            indexer: "Mock",
            category: "All",
        },
    ];
}

function resultRow(title: string): HTMLElement {
    const row = screen
        .getAllByTestId("search-result-row")
        .find((element) => element.getAttribute("data-result-title") === title);
    if (!row) {
        throw new Error(`No result row titled ${title}`);
    }
    return row;
}

// FM-179: the cover preview is a MUI `Popover`, which stays mounted through
// its own exit transition -- "closed" is therefore awaited, not asserted on
// the next line.
async function popoverClosed(): Promise<void> {
    await waitFor(() =>
        expect(
            screen.queryByTestId("search-result-cover-popover"),
        ).not.toBeInTheDocument(),
    );
}

// FM-196: the lightbox leaves the DOM at the end of MUI's exit transition,
// like the popover above.
async function lightboxClosed(): Promise<void> {
    await waitFor(() =>
        expect(
            screen.queryByTestId("search-result-cover-lightbox"),
        ).not.toBeInTheDocument(),
    );
}

// FM-196: close an open lightbox the way a user does -- a click on the image
// -- and settle the preview the returning focus reopens on the trigger, so the
// next gesture in a case starts from the same state as the first.
async function dismissLightbox(tile: HTMLElement): Promise<void> {
    fireEvent.click(screen.getByTestId("search-result-cover-lightbox-image"));
    await lightboxClosed();
    act(() => tile.blur());
    await popoverClosed();
}

// ADR-0057: the choices are the `searchResults` section of the user's
// preferences, which every test starts with empty (`vitest.setup.ts`).
function seedChoices(json: string): void {
    userPreferences().write("searchResults", JSON.parse(json));
}

function storedChoicesJson(): string | null {
    const stored = userPreferences().read("searchResults");
    return stored === undefined ? null : JSON.stringify(stored);
}

function storedChoices(): Record<string, unknown> {
    return JSON.parse(storedChoicesJson() ?? "{}") as Record<string, unknown>;
}

// FM-181: `stubNarrowViewport`, but width-aware, because two of the phone chrome's
// cases turn on *which* width is compact rather than merely that one is: the
// 600-767px band (where the table already stacks but the old CSS switch had
// already hidden the toolbar's select-all) and the 1280px desktop control.
function stubViewportWidth(width: number): void {
    vi.stubGlobal("matchMedia", (query: string) => {
        const max = /max-width:\s*([\d.]+)px/.exec(query);
        const min = /min-width:\s*([\d.]+)px/.exec(query);
        return {
            matches:
                (max === null || width <= Number(max[1])) &&
                (min === null || width >= Number(min[1])),
            media: query,
            onchange: null,
            addEventListener: () => {},
            removeEventListener: () => {},
            addListener: () => {},
            removeListener: () => {},
            dispatchEvent: () => false,
        };
    });
}

// The display-options popover is a MUI `Modal`, so while it is open the rest
// of the document is marked `aria-hidden` and role queries outside it
// legitimately find nothing -- hence `closeDisplayOptions` before any
// assertion about the surrounding page. `data-testid` queries are unaffected.
function openDisplayOptions(): HTMLElement {
    const toggle = screen.getByTestId("display-options-toggle");
    if (toggle.getAttribute("aria-expanded") !== "true") {
        fireEvent.click(toggle);
    }
    return screen.getByTestId("display-options");
}

function closeDisplayOptions(): void {
    const toggle = screen.getByTestId("display-options-toggle");
    if (toggle.getAttribute("aria-expanded") === "true") {
        fireEvent.click(toggle);
    }
}

function displayOption(label: string): HTMLElement {
    return within(openDisplayOptions()).getByRole("checkbox", {name: label});
}

describe("SearchResults with main.resultsPageSize", () => {
    afterEach(() => {
        delete window.__NZBHYDRA_BOOTSTRAP__;
        window.localStorage.clear();
    });

    // Five titles, newest first under the default age sort, plus a second
    // release of "Title 1" that shares its title group.
    const pagedResponse = {
        ...response,
        numberOfAvailableResults: 6,
        searchResults: [1, 2, 3, 4, 5].map((index) => ({
            searchResultId: `r${index}`,
            title: `Title ${index}`,
            indexer: "Mock",
            category: "Movies",
            epoch: 1_000 - index,
        })),
    };
    const withSecondRelease = {
        ...pagedResponse,
        searchResults: [
            ...pagedResponse.searchResults,
            {
                searchResultId: "r1b",
                title: "Title 1",
                indexer: "Other",
                category: "Movies",
                epoch: 100,
            },
        ],
    };

    function renderPaged(
        data: typeof pagedResponse,
        resultsPageSize: unknown,
        searchRequestId = 1,
    ) {
        return renderResults(
            <SafeConfigContext.Provider value={{resultsPageSize}}>
                <SearchResults data={data} searchRequestId={searchRequestId} />
            </SafeConfigContext.Provider>,
        );
    }

    function rowTitles(): string[] {
        return screen
            .getAllByTestId("search-result-row")
            .map(
                (row) => within(row).getByText(/^Title \d$/).textContent ?? "",
            );
    }

    function bottomPager(): HTMLElement {
        return screen.getByTestId("results-pager-bottom");
    }

    it("should show one unpaged list without a page size", () => {
        renderPaged(pagedResponse, null);
        expect(rowTitles()).toHaveLength(5);
        expect(screen.queryByTestId("results-pager-top")).toBeNull();
        expect(screen.queryByTestId("results-pager-bottom")).toBeNull();
    });

    it("should ignore a page size that is not a positive whole number", () => {
        renderPaged(pagedResponse, 0);
        expect(rowTitles()).toHaveLength(5);
        expect(screen.queryByTestId("results-pager-bottom")).toBeNull();
    });

    it("should hide the pager when everything fits on one page", () => {
        renderPaged(pagedResponse, 5);
        expect(rowTitles()).toHaveLength(5);
        expect(screen.queryByTestId("results-pager-bottom")).toBeNull();
    });

    it("should page result groups with a pager above and below the table", () => {
        renderPaged(pagedResponse, 2);
        expect(rowTitles()).toEqual(["Title 1", "Title 2"]);
        expect(screen.getByTestId("results-pager-top")).toBeVisible();
        expect(
            within(bottomPager()).getByRole("button", {name: "Page 1"}),
        ).toHaveAttribute("aria-current", "page");

        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 3"}),
        );
        expect(rowTitles()).toEqual(["Title 5"]);

        fireEvent.click(
            within(screen.getByTestId("results-pager-top")).getByRole(
                "button",
                {name: "Previous page"},
            ),
        );
        expect(rowTitles()).toEqual(["Title 3", "Title 4"]);
    });

    it("should keep a group on one page and let its expansion lengthen that page", () => {
        renderPaged(withSecondRelease, 1);
        expect(rowTitles()).toEqual(["Title 1"]);
        fireEvent.click(screen.getByRole("button", {name: "Expand group"}));
        expect(rowTitles()).toEqual(["Title 1", "Title 1"]);
        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 2"}),
        );
        expect(rowTitles()).toEqual(["Title 2"]);
    });

    it("should go back to the first page when the sort changes", () => {
        renderPaged(pagedResponse, 2);
        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 2"}),
        );
        expect(rowTitles()).toEqual(["Title 3", "Title 4"]);
        fireEvent.click(screen.getByTestId("sort-title"));
        expect(
            within(bottomPager()).getByRole("button", {name: "Page 1"}),
        ).toHaveAttribute("aria-current", "page");
    });

    it("should go back to the first page for a new search but not for loaded results", () => {
        const rendered = renderPaged(pagedResponse, 2);
        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 2"}),
        );
        const loadedMore = {
            ...pagedResponse,
            searchResults: [
                ...pagedResponse.searchResults,
                {
                    searchResultId: "r6",
                    title: "Title 6",
                    indexer: "Mock",
                    category: "Movies",
                    epoch: 1,
                },
            ],
        };
        const rerenderPaged = (
            data: typeof pagedResponse,
            searchRequestId: number,
        ) =>
            rendered.rerender(
                <DialogProvider>
                    <ToastProvider>
                        <SafeConfigContext.Provider
                            value={{resultsPageSize: 2}}
                        >
                            <SearchResults
                                data={data}
                                searchRequestId={searchRequestId}
                            />
                        </SafeConfigContext.Provider>
                    </ToastProvider>
                </DialogProvider>,
            );
        rerenderPaged(loadedMore, 1);
        expect(rowTitles()).toEqual(["Title 3", "Title 4"]);

        rerenderPaged(loadedMore, 2);
        expect(rowTitles()).toEqual(["Title 1", "Title 2"]);
    });

    it("should go back to the first page when a refine filter changes", async () => {
        renderPaged(pagedResponse, 2);
        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 3"}),
        );
        expect(rowTitles()).toEqual(["Title 5"]);
        expandRefineSidebar();
        fireEvent.change(screen.getByTestId("refine-filter-title"), {
            target: {value: "Title"},
        });
        await settleFilterCommits();
        expect(rowTitles()).toEqual(["Title 1", "Title 2"]);
    });

    it("should keep a clamped page when more results are loaded", () => {
        const rendered = renderPaged(pagedResponse, 2);
        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 3"}),
        );
        const rerenderPaged = (data: typeof pagedResponse) =>
            rendered.rerender(
                <DialogProvider>
                    <ToastProvider>
                        <SafeConfigContext.Provider
                            value={{resultsPageSize: 2}}
                        >
                            <SearchResults data={data} searchRequestId={1} />
                        </SafeConfigContext.Provider>
                    </ToastProvider>
                </DialogProvider>,
            );
        // Four results left: page 3 no longer exists and page 2 shows.
        rerenderPaged({
            ...pagedResponse,
            searchResults: pagedResponse.searchResults.slice(0, 4),
        });
        expect(rowTitles()).toEqual(["Title 3", "Title 4"]);
        // Back to five: page 2 stays rather than jumping to page 3 again.
        rerenderPaged(pagedResponse);
        expect(rowTitles()).toEqual(["Title 3", "Title 4"]);
    });

    it("should deselect and invert on the current page only", () => {
        renderPaged(pagedResponse, 2);
        const [firstRow] = screen.getAllByTestId("search-result-row");
        fireEvent.click(within(firstRow).getByRole("checkbox"));
        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 2"}),
        );
        const headerMenu = screen.getByTestId("header-selection-menu");
        const runMenuAction = (name: string) => {
            fireEvent.click(
                within(headerMenu).getByRole("button", {
                    name: "Selection options",
                }),
            );
            fireEvent.click(screen.getByRole("menuitem", {name}));
        };
        runMenuAction("Invert selection");
        expect(screen.getByText(/3 selected/)).toBeVisible();
        runMenuAction("Deselect all");
        expect(screen.getByText(/1 selected/)).toBeVisible();

        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 1"}),
        );
        const rows = screen.getAllByTestId("search-result-row");
        expect(within(rows[0]).getByRole("checkbox")).toBeChecked();
    });

    it("should keep a selection across pages and select all on the current page only", () => {
        renderPaged(pagedResponse, 2);
        const [firstRow] = screen.getAllByTestId("search-result-row");
        fireEvent.click(within(firstRow).getByRole("checkbox"));
        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 2"}),
        );
        fireEvent.click(
            within(screen.getByTestId("header-selection-menu")).getByRole(
                "checkbox",
                {name: "Select all visible results"},
            ),
        );
        expect(screen.getByText(/3 selected/)).toBeVisible();

        fireEvent.click(
            within(bottomPager()).getByRole("button", {name: "Go to page 1"}),
        );
        const rows = screen.getAllByTestId("search-result-row");
        expect(within(rows[0]).getByRole("checkbox")).toBeChecked();
        expect(within(rows[1]).getByRole("checkbox")).not.toBeChecked();
    });
});

// FM-176: the duplicate expand control is opt-in and off by default, so every
// case that addresses it flips "Show duplicate expand controls" the way a user
// would -- and back off again on the next call, hence the name.
function toggleDuplicateControls(): void {
    fireEvent.click(displayOption("Show duplicate expand controls"));
    closeDisplayOptions();
}

// The sidebar defaults collapsed in this non-browser test environment
// (matching the below-`sm` default; see SearchResults.tsx's
// prefersExpandedSidebarByDefault()). Since FM-045 it is the only filter
// surface, so every filter assertion has to expand it first.
function expandRefineSidebar(): void {
    const toggle = screen.getByTestId("refine-sidebar-toggle");
    if (toggle.getAttribute("aria-expanded") !== "true") {
        fireEvent.click(toggle);
    }
}

// One Category/Indexer toggle row, addressed by the value it filters on.
function refineOption(testId: string, value: string): HTMLElement {
    const row = screen
        .getAllByTestId(testId)
        .find((element) => element.getAttribute("data-filter-value") === value);
    if (!row) {
        throw new Error(`No ${testId} row for ${value}`);
    }
    return row;
}

// FM-114: renders the bulk-actions bar for one downloader with a given
// configured default and a given fetched category list, and returns the
// category select once that list has loaded.
async function renderCategorySelect({
    defaultCategory,
    fetchedCategories,
    fetchImplementation = vi
        .fn()
        .mockResolvedValue(jsonResponse(fetchedCategories)),
}: {
    defaultCategory?: string;
    fetchedCategories: string[];
    fetchImplementation?: typeof fetch;
}): Promise<HTMLElement> {
    vi.stubGlobal("fetch", fetchImplementation);
    window.__NZBHYDRA_BOOTSTRAP__ = {
        baseUrl: "/",
        safeConfig: {
            downloading: {
                downloaders: [{name: "SAB", enabled: true, defaultCategory}],
            },
        },
    };
    renderResults(<SearchResults data={downloadActionResponse("NZB")} />);
    const select = categorySelect();
    // The list arrives asynchronously and its entries exist in the DOM only
    // while the menu is open, so opening it and waiting for the first fetched
    // entry is what proves the load has been applied. Escape closes it again.
    fireEvent.mouseDown(select);
    const listbox = screen.getByRole("listbox");
    await within(listbox).findByRole("option", {name: fetchedCategories[0]});
    fireEvent.keyDown(listbox, {key: "Escape"});
    return select;
}

// FM-114: drives one complete bulk send and returns the categories of the two
// requests it makes -- the duplicate probe and the add request. The fetch
// stub answers, in order, the category list, the duplicate probe, and the add.
async function bulkSendCategoryRequest({
    defaultCategory,
    fetchedCategories,
    chooseCategory,
}: {
    defaultCategory?: string;
    fetchedCategories: string[];
    chooseCategory?: string;
}): Promise<{category: unknown; duplicateCheckCategory: unknown}> {
    const fetchImplementation = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(fetchedCategories))
        .mockResolvedValueOnce(jsonResponse({checkId: null, findings: []}))
        .mockResolvedValueOnce(jsonResponse({successful: true, addedIds: [1]}));
    const select = await renderCategorySelect({
        defaultCategory,
        fetchedCategories,
        fetchImplementation: fetchImplementation as unknown as typeof fetch,
    });
    if (chooseCategory !== undefined) {
        fireEvent.mouseDown(select);
        fireEvent.click(screen.getByRole("option", {name: chooseCategory}));
    }
    fireEvent.click(screen.getByRole("checkbox", {name: "Select NZB result"}));
    fireEvent.click(
        screen.getByRole("button", {name: "Send selected to downloader"}),
    );
    await vi.waitFor(() =>
        expect(fetchImplementation).toHaveBeenCalledTimes(3),
    );
    expect(fetchImplementation.mock.calls[1][0]).toMatch(
        /internalapi\/downloadcheck$/,
    );
    expect(fetchImplementation.mock.calls[2][0]).toMatch(/addNzbs$/);
    return {
        category: requestCategory(fetchImplementation.mock.calls[2][1]),
        duplicateCheckCategory: requestCategory(
            fetchImplementation.mock.calls[1][1],
        ),
    };
}

// FM-159: the shared parts of the three live-safe-config downloader cases.
// The fetch stub answers by URL rather than in call order, because a
// reconciled selection refetches the category list and would otherwise
// consume the response the send expects.
function liveDownloaderFetch(): (url: RequestInfo | URL) => Promise<Response> {
    return (url) => {
        const target = String(url);
        if (target.includes("/categories")) {
            return Promise.resolve(jsonResponse([]));
        }
        if (target.includes("internalapi/downloadcheck")) {
            return Promise.resolve(jsonResponse({checkId: null, findings: []}));
        }
        return Promise.resolve(jsonResponse({successful: true, addedIds: [1]}));
    };
}

function liveDownloaderTree(
    downloading: Record<string, unknown>,
    rest: Record<string, unknown> = {},
): React.ReactElement {
    return (
        <DialogProvider>
            <ToastProvider>
                <SafeConfigContext.Provider value={{...rest, downloading}}>
                    <SearchResults data={downloadActionResponse("NZB")} />
                </SafeConfigContext.Provider>
            </ToastProvider>
        </DialogProvider>
    );
}

function chooseDownloader(name: string): void {
    const select = screen
        .getByTestId("results-bulk-actions")
        .querySelector('[role="combobox"][aria-label="Downloader"]');
    if (!select) {
        throw new Error("No downloader select");
    }
    fireEvent.mouseDown(select);
    fireEvent.click(screen.getByRole("option", {name}));
}

// Selects the single result, sends it, and reports which downloader the add
// request named.
async function sendToFirstDownloader(
    fetchImplementation: MockedFunction<typeof fetch>,
): Promise<unknown> {
    fireEvent.click(screen.getByRole("checkbox", {name: "Select NZB result"}));
    fireEvent.click(
        screen.getByRole("button", {name: "Send selected to downloader"}),
    );
    const addRequest = await vi.waitFor(() => {
        const call = fetchImplementation.mock.calls.find(([url]) =>
            String(url).includes("internalapi/downloader/addNzbs"),
        );
        if (!call) {
            throw new Error("No add request");
        }
        return call[1] as RequestInit;
    });
    return JSON.parse(String(addRequest.body)).downloaderName;
}

// FM-183: `@mui/material` 9 puts the bare `Select`'s `aria-label` on the
// `role="combobox"` element itself (`Select/SelectInput.mjs`); through 7.3.9 it
// sat on the `MuiInputBase-root` wrapper and the combobox was addressed as its
// descendant. The element this returns is unchanged either way -- the combobox
// is what carries the displayed value and takes the open/close events.
function categorySelect(): HTMLElement {
    const combobox = screen
        .getByTestId("results-bulk-actions")
        .querySelector('[role="combobox"][aria-label="Downloader category"]');
    if (!combobox) {
        throw new Error("No downloader category select");
    }
    return combobox as HTMLElement;
}

function requestCategory(init: RequestInit): unknown {
    return (JSON.parse(String(init.body)) as {category: unknown}).category;
}

function jsonResponse(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        headers: {"Content-Type": "application/json"},
    });
}

function downloadActionResponse(
    downloadType: "NZB" | "TORRENT" | "TORBOX",
    includeTorrent = false,
) {
    return {
        ...response,
        numberOfAvailableResults: includeTorrent ? 2 : 1,
        searchResults: includeTorrent
            ? [
                  {
                      searchResultId: "1",
                      title: "NZB result",
                      indexer: "Mock",
                      category: "Movies",
                      downloadType: "NZB",
                  },
                  {
                      searchResultId: "2",
                      title: `${downloadType} result`,
                      indexer: "Mock",
                      category: "Movies",
                      downloadType,
                  },
              ]
            : [
                  {
                      searchResultId: "1",
                      title: `${downloadType} result`,
                      indexer: "Mock",
                      category: "Movies",
                      downloadType,
                  },
              ],
    };
}

// #1131: "Show languages" -- an icon on results whose indexer sent audio or
// subtitle languages, and the refine sidebar's language filters, which exist
// only for the configured `searching.languagesToDisplay`.
describe("SearchResults with languages", () => {
    afterEach(() => {
        delete window.__NZBHYDRA_BOOTSTRAP__;
    });

    const languageData = {
        ...response,
        numberOfAvailableResults: 3,
        searchResults: [
            {
                searchResultId: "1",
                title: "English subs",
                indexer: "One",
                category: "Movies",
                epoch: 1_700_000_000,
                audioLanguages: ["English"],
                subtitleLanguages: ["English", "French"],
            },
            {
                searchResultId: "2",
                title: "German only",
                indexer: "One",
                category: "Movies",
                epoch: 1_600_000_000,
                audioLanguages: ["German"],
                subtitleLanguages: ["German"],
            },
            {
                searchResultId: "3",
                title: "No language info",
                indexer: "Two",
                category: "Movies",
                epoch: 1_500_000_000,
            },
        ],
    };

    function configureLanguages(languages: string[]): void {
        window.__NZBHYDRA_BOOTSTRAP__ = {
            baseUrl: "/",
            safeConfig: {searching: {languagesToDisplay: languages}},
        };
    }

    const languageLabels = () =>
        screen
            .queryAllByTestId("search-result-languages")
            .map((icon) => [
                icon.closest("tr")?.getAttribute("data-result-title"),
                icon.querySelector("title")?.textContent,
            ]);

    const visibleTitles = () =>
        screen
            .getAllByTestId("search-result-row")
            .map((row) => row.getAttribute("data-result-title"));

    it("should show no icon and no filters while the option is off", () => {
        configureLanguages(["English"]);
        renderResults(<SearchResults data={languageData} />);
        expandRefineSidebar();
        expect(languageLabels()).toEqual([]);
        expect(screen.queryByTestId("refine-audio-languages")).toBeNull();
    });

    it("should list the configured languages a result has and say when it has none of them", () => {
        configureLanguages(["English"]);
        renderResults(<SearchResults data={languageData} />);
        fireEvent.click(displayOption("Show languages"));
        closeDisplayOptions();
        expect(languageLabels()).toEqual([
            ["English subs", "Audio: English. Subtitles: English"],
            [
                "German only",
                "Audio: none of your languages (1 other). Subtitles: none of your languages (1 other)",
            ],
        ]);
        expect(storedChoices()).toMatchObject({showLanguages: true});
    });

    it("should list every language and hint at the configuration while none are configured", () => {
        configureLanguages([]);
        seedChoices(JSON.stringify({showLanguages: true}));
        renderResults(<SearchResults data={languageData} />);
        expect(languageLabels()).toEqual([
            ["English subs", "Audio: English. Subtitles: English, French"],
            ["German only", "Audio: German. Subtitles: German"],
        ]);
        expect(
            within(openDisplayOptions()).getByTestId(
                "display-option-show-languages-hint",
            ),
        ).toHaveTextContent("Languages to display");
        closeDisplayOptions();
        expandRefineSidebar();
        expect(screen.queryByTestId("refine-audio-languages")).toBeNull();
        expect(screen.queryByTestId("refine-subtitle-languages")).toBeNull();
    });

    it("should not hint at the configuration once languages are configured", () => {
        configureLanguages(["English"]);
        seedChoices(JSON.stringify({showLanguages: true}));
        renderResults(<SearchResults data={languageData} />);
        expect(
            within(openDisplayOptions()).queryByTestId(
                "display-option-show-languages-hint",
            ),
        ).toBeNull();
    });

    it("should filter by subtitle language and hide results without language info", () => {
        configureLanguages(["English", "German"]);
        seedChoices(JSON.stringify({showLanguages: true}));
        renderResults(<SearchResults data={languageData} />);
        expandRefineSidebar();
        expect(visibleTitles()).toEqual([
            "English subs",
            "German only",
            "No language info",
        ]);
        fireEvent.click(
            within(screen.getByTestId("refine-subtitle-languages")).getByRole(
                "button",
                {name: "English"},
            ),
        );
        expect(visibleTitles()).toEqual(["English subs"]);
        fireEvent.click(
            within(screen.getByTestId("refine-subtitle-languages")).getByRole(
                "button",
                {name: "German"},
            ),
        );
        expect(visibleTitles()).toEqual(["English subs", "German only"]);
    });

    it("should filter by audio language and drop the filter when the option is switched off", () => {
        configureLanguages(["German"]);
        seedChoices(JSON.stringify({showLanguages: true}));
        renderResults(<SearchResults data={languageData} />);
        expandRefineSidebar();
        fireEvent.click(
            within(screen.getByTestId("refine-audio-languages")).getByRole(
                "button",
                {name: "German"},
            ),
        );
        expect(visibleTitles()).toEqual(["German only"]);
        fireEvent.click(displayOption("Show languages"));
        closeDisplayOptions();
        expect(visibleTitles()).toEqual([
            "English subs",
            "German only",
            "No language info",
        ]);
        expect(screen.queryByTestId("refine-audio-languages")).toBeNull();
    });
});
