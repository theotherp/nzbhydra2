import {ThemeProvider} from "@mui/material";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {cleanup, render, screen} from "@testing-library/react";
import type {ReactNode} from "react";
import {FormProvider, useForm} from "react-hook-form";
import {afterEach, describe, expect, it, vi} from "vitest";

import type {ConfigValues} from "../../../api/config/schema";
import {ApiTransport} from "../../../api/transport";
import {createHydraTheme} from "../../../app/theme";
import {DialogProvider} from "../../../components/dialogs/DialogProvider";
import {ToastProvider} from "../../../components/toasts/ToastProvider";
import {ShowAdvancedContext} from "../advancedFields";
import {AuthConfigTab} from "../auth/AuthConfigTab";
import {CategoriesConfigTab} from "../categories/CategoriesConfigTab";
import {settingHelpId} from "../components/settings";
import {CustomMappingsConfigTab} from "../customMappings/CustomMappingsConfigTab";
import {DownloadingConfigTab} from "../downloading/DownloadingConfigTab";
import {ExternalToolsConfigTab} from "../external-tools/ExternalToolsConfigTab";
import {IndexersConfigTab} from "../indexers/IndexersConfigTab";
import {MainConfigTab} from "../main/MainConfigTab";
import {NotificationsConfigTab} from "../notifications/NotificationsConfigTab";
import {SearchingConfigTab} from "../searching/SearchingConfigTab";
import {type SettingsIndexEntry, settingsIndexForTab} from "./settingsIndex";

/**
 * The drift test that keeps `C-CONFIG-SETTINGS-INDEX` honest.
 *
 * The index is hand-maintained over ~140 settings, so the only thing standing
 * between it and silent rot is this file. It renders every tab and compares
 * both directions:
 *
 *   (a) every non-conditional index entry is actually on screen — an entry for
 *       a setting that was renamed or removed fails here;
 *   (b) every setting row on screen is in the index — a task that adds a
 *       setting and forgets to index it fails here, by name;
 *   (c) every indexed list *section*'s anchor is an id its tab renders — a
 *       task that reshapes a list and drops the anchor search navigates to
 *       fails here, by name. Neither (a) nor (b) can see a section anchor:
 *       (a) filters `kind === "row"`, and (b) matches only `config-setting-*`.
 *   (d) every rendered row's label and help *text* are the ones the index
 *       declares. Before FM-193 those were two hand-kept copies and this is
 *       the direction that would have caught them disagreeing; now that the
 *       tabs read the index, it is what proves they still do. A control that
 *       goes back to a literal, or that stops passing the help along, passes
 *       (a) to (c) untouched — all three compare ids and flags, never a
 *       string — while search, the review-changes panel and the feedback
 *       banner go on quoting words no row on screen uses.
 *

 * Direction (b) is the one that matters most and the one that is easiest to
 * make vacuous, so it also asserts that it is looking at a non-trivial number
 * of rows and that its one exclusion (below) cannot swallow a real one.
 */

/**
 * The trap direction (b) has to avoid. A list section renders its *entries*
 * through the same `C-CONFIG-FIELDS` controls as a tab does, so
 * `categoriesConfig.categories.0.name` produces a perfectly ordinary
 * `config-setting-*` test id. Those are per-entry fields, explicitly out of the
 * index's vocabulary (a list section contributes one entry, not one per field
 * per row), so they are excluded — but *narrowly*: only a path with a numeric
 * segment, which is the array index and nothing else. A blunter rule (skipping
 * anything under a list's path prefix) would also hide a genuinely unindexed
 * top-level row and make this direction pass vacuously.
 */
const ENTRY_FIELD_INDEX = /(?:^|-)\d+(?:-|$)/;

function isListEntryField(testId: string): boolean {
    return ENTRY_FIELD_INDEX.test(testId.replace("config-setting-", ""));
}

function renderedSettingTestIds(): string[] {
    return screen
        .queryAllByTestId(/^config-setting-/)
        .map((element) => element.getAttribute("data-testid") ?? "");
}

type TabCase = {
    /** Extra fixtures rendered for direction (b) only, to reach gated rows. */
    alternativeFixtures?: readonly {label: string; values: ConfigValues}[];
    body: (transport: ApiTransport) => ReactNode;
    label: string;
    tab: string;
    /** Chosen so that every non-conditional row of the tab renders. */
    values: ConfigValues;
};

const MAIN_VALUES: ConfigValues = {
    main: {
        apiKey: "abc123",
        backupFolder: "backup",
        host: "0.0.0.0",
        keepHistory: true,
        logging: {
            consolelevel: "DEBUG",
            historyUserInfoType: "NONE",
            logIpAddresses: true,
            logfilelevel: "INFO",
            markersToLog: [],
        },
        port: 5076,
        proxyIgnoreDomains: [],
        proxyType: "SOCKS",
        sniDisabledFor: [],
        ssl: true,
        theme: "grey",
        urlBase: "/",
        verifySslDisabledFor: [],
    },
};

const AUTH_VALUES: ConfigValues = {
    auth: {
        authHeader: "X-Forwarded-User",
        authHeaderIpRanges: [],
        authType: "FORM",
        oidcScopes: [],
        users: [{username: "admin", maySeeAdmin: true}],
    },
};

const AUTH_OIDC_VALUES: ConfigValues = {
    auth: {
        authType: "OIDC",
        // Empty on purpose: the explicit endpoint fields hide once discovery
        // has an issuer URI, so only an empty one renders all of them.
        oidcIssuerUri: "",
        oidcScopes: [],
        users: [],
    },
};

const SEARCHING_VALUES: ConfigValues = {
    searching: {
        applyRestrictions: "ALL",
        customMappings: [],
        customQuickFilterButtons: [],
        forbiddenGroups: [],
        forbiddenPosters: [],
        forbiddenWords: [],
        language: "en",
        languagesToKeep: [],
        languagesToDisplay: [],
        preselectQuickFilterButtons: [],
        removeTrailing: [],
        requiredWords: [],
        showQuickFilterButtons: true,
        userAgents: [],
    },
};

const CUSTOM_MAPPINGS_VALUES: ConfigValues = {
    searching: {
        customMappings: [
            {
                affectedValue: "QUERY",
                from: "{show:.*} s{s:[0-9]+}",
                matchAll: true,
                name: "Season pattern",
                searchType: "TVSEARCH",
                to: "{show} S{s}",
            },
        ],
    },
};

const CATEGORIES_VALUES: ConfigValues = {
    categoriesConfig: {
        categories: [
            {
                name: "Movies",
                forbiddenWords: [],
                newznabCategories: [],
                requiredWords: [],
            },
        ],
        defaultCategory: "All",
    },
};

const DOWNLOADING_VALUES: ConfigValues = {
    downloading: {
        downloaders: [{name: "nzbget", downloaderType: "NZBGET"}],
        nzbAccessType: "PROXY",
        showDownloaderStatus: true,
    },
};

const EXTERNAL_TOOLS_VALUES: ConfigValues = {
    externalTools: {externalTools: [], syncOnConfigChange: false},
};

const INDEXERS_VALUES: ConfigValues = {
    categoriesConfig: {categories: [{name: "All"}]},
    indexers: [{name: "Mock", state: "ENABLED", score: 0}],
};

const NOTIFICATIONS_VALUES: ConfigValues = {
    notificationConfig: {
        appriseType: "API",
        displayNotifications: true,
        entries: [
            {
                eventType: "RESULT_DOWNLOAD",
                appriseUrls: [],
                messageType: "INFO",
            },
        ],
        filterOuts: [],
    },
};

const TAB_CASES: readonly TabCase[] = [
    {
        body: (transport) => <MainConfigTab transport={transport} />,
        label: "Main",
        tab: "main",
        values: MAIN_VALUES,
    },
    {
        alternativeFixtures: [{label: "OIDC", values: AUTH_OIDC_VALUES}],
        body: () => <AuthConfigTab />,
        label: "Authorization",
        tab: "auth",
        values: AUTH_VALUES,
    },
    {
        body: () => <SearchingConfigTab />,
        label: "Searching",
        tab: "searching",
        values: SEARCHING_VALUES,
    },
    {
        // FM-195: the one tab whose whole body is a single list section, so
        // it contributes no `config-setting-*` row at all -- which is exactly
        // what direction (c) is for, and why the section's anchor surviving
        // the move off Searching is asserted here rather than nowhere.
        body: (transport) => <CustomMappingsConfigTab transport={transport} />,
        label: "Custom Mappings",
        tab: "customMappings",
        values: CUSTOM_MAPPINGS_VALUES,
    },
    {
        body: () => <CategoriesConfigTab />,
        label: "Categories",
        tab: "categories",
        values: CATEGORIES_VALUES,
    },
    {
        body: (transport) => <DownloadingConfigTab transport={transport} />,
        label: "Downloading",
        tab: "downloading",
        values: DOWNLOADING_VALUES,
    },
    {
        body: (transport) => <ExternalToolsConfigTab transport={transport} />,
        label: "External Tools",
        tab: "externalTools",
        values: EXTERNAL_TOOLS_VALUES,
    },
    {
        body: (transport) => <IndexersConfigTab transport={transport} />,
        label: "Indexers",
        tab: "indexers",
        values: INDEXERS_VALUES,
    },
    {
        alternativeFixtures: [
            {
                label: "Apprise CLI",
                values: {
                    notificationConfig: {
                        ...NOTIFICATIONS_VALUES.notificationConfig,
                        appriseType: "CLI",
                    },
                },
            },
        ],
        body: (transport) => <NotificationsConfigTab transport={transport} />,
        label: "Notifications",
        tab: "notifications",
        values: NOTIFICATIONS_VALUES,
    },
];

function renderTab(
    tabCase: TabCase,
    values: ConfigValues,
    showAdvanced = true,
): void {
    const transport = new ApiTransport(
        "/",
        vi.fn<typeof fetch>(() => {
            throw new Error("no request expected");
        }),
    );
    const queryClient = new QueryClient({
        defaultOptions: {queries: {retry: false}},
    });
    function Host() {
        const form = useForm<ConfigValues>({
            defaultValues: structuredClone(values),
            shouldUnregister: false,
        });
        return (
            <ThemeProvider theme={createHydraTheme("grey")}>
                <QueryClientProvider client={queryClient}>
                    <DialogProvider>
                        <ToastProvider>
                            <FormProvider {...form}>
                                {/*
                                 * Advanced shown, so no row is missing merely
                                 * because a disclosure is collapsed: the index
                                 * covers advanced settings too, and FM-098's
                                 * expanders are not what this test is about.
                                 */}
                                <ShowAdvancedContext.Provider
                                    value={showAdvanced}
                                >
                                    {tabCase.body(transport)}
                                </ShowAdvancedContext.Provider>
                            </FormProvider>
                        </ToastProvider>
                    </DialogProvider>
                </QueryClientProvider>
            </ThemeProvider>
        );
    }
    render(<Host />);
}

function indexRows(tab: string): SettingsIndexEntry[] {
    return settingsIndexForTab(tab).filter((entry) => entry.kind === "row");
}

/**
 * The text of a labelling element, minus the parts a screen reader is told to
 * ignore — which here is exactly MUI's required marker, an `aria-hidden`
 * asterisk. Reading it this way states the rule ("what the user is told this
 * row is called") instead of naming an internal MUI class, which ADR-0014
 * keeps out of feature code and this file has no more business knowing.
 */
function announcedText(element: Element): string {
    const copy = element.cloneNode(true) as HTMLElement;
    for (const decoration of copy.querySelectorAll('[aria-hidden="true"]')) {
        decoration.remove();
    }
    return (copy.textContent ?? "").trim();
}

/**
 * Direction (d)'s reading of a row's label: the control's accessible name, by
 * whichever of the two mechanisms MUI used for that control kind. A text-
 * shaped control gets a real `<label for>`; a `select` gets a `<div>` the
 * combobox points at with `aria-labelledby`, because a `<label>` may not wrap
 * a `role="combobox"`. Both are the name the user is given, so both are what
 * the index has to agree with.
 */
function renderedLabel(row: HTMLElement): string {
    const labelled = row.querySelector("[aria-labelledby]");
    if (labelled !== null) {
        const named = (labelled.getAttribute("aria-labelledby") ?? "")
            .split(/\s+/)
            .map((id) => row.querySelector(`[id="${id}"]`))
            .filter(
                (element): element is Element =>
                    element !== null && element !== labelled,
            );
        if (named.length > 0) {
            return named.map(announcedText).join(" ").trim();
        }
    }
    const label = row.querySelector("label");
    return label === null ? "" : announcedText(label);
}

/**
 * Direction (d)'s reading of a row's help. `SettingRow` gives the help node
 * the id `aria-describedby` points at, so this is the text the control itself
 * declares as its description — and it is read as `textContent`, which inlines
 * a link's text exactly the way `flattenHelp` does, so the string search
 * matches over and the string on screen are compared as the same thing.
 */
function renderedHelpText(row: HTMLElement, path: string): string {
    const help = row.querySelector(`[id="${settingHelpId(path)}"]`);
    return help === null ? "" : (help.textContent ?? "");
}

/** Direction (d) over one rendered tab; the messages are the assertion. */
function labelAndHelpMismatches(tab: string): string[] {
    return indexRows(tab)
        .filter((entry) => !entry.conditional)
        .flatMap((entry) => {
            const row = screen.queryByTestId(entry.anchorTestId);
            if (row === null) {
                // Direction (a) owns "indexed but not rendered"; reporting it
                // again here would only duplicate that failure.
                return [];
            }
            const label = renderedLabel(row);
            const helpText = renderedHelpText(row, entry.path);
            return [
                label === entry.label
                    ? null
                    : `${entry.path} is indexed with the label ${JSON.stringify(entry.label)} but renders ${JSON.stringify(label)}`,
                helpText === entry.helpText
                    ? null
                    : `${entry.path} is indexed with the help ${JSON.stringify(entry.helpText)} but renders ${JSON.stringify(helpText)}`,
            ].filter((message): message is string => message !== null);
        });
}

/**
 * Direction (c)'s subject. A list section contributes one entry pointing at the
 * list itself, and its anchor is *not* a `config-setting-*` id, so neither of
 * the directions above can see it: (a) filters `kind === "row"`, and (b) only
 * ever looks at what `renderedSettingTestIds()` matched. That blind spot hid a
 * live defect for two tasks — FM-105 replaced the Auth users `RepeatSection`
 * with a table and dropped `config-repeat-auth-users`, which `settingsIndex.ts`
 * still pointed at, so every Auth Users search hit navigated to an id in no DOM
 * and silently did nothing while this file stayed green.
 */
function indexSections(tab: string): SettingsIndexEntry[] {
    return settingsIndexForTab(tab).filter((entry) => entry.kind === "section");
}

afterEach(cleanup);

describe("C-CONFIG-SETTINGS-INDEX drift", () => {
    for (const tabCase of TAB_CASES) {
        it(`should render every indexed setting of the ${tabCase.label} tab`, () => {
            renderTab(tabCase, tabCase.values);

            const rendered = new Set(renderedSettingTestIds());
            const missing = indexRows(tabCase.tab)
                .filter((entry) => !entry.conditional)
                .filter((entry) => !rendered.has(entry.anchorTestId))
                .map((entry) => entry.path);

            expect(
                missing,
                `indexed but not rendered on the ${tabCase.label} tab — the index names settings this tab does not render`,
            ).toEqual([]);
        });

        const fixtures = [
            {label: "default", values: tabCase.values},
            ...(tabCase.alternativeFixtures ?? []),
        ];
        for (const fixture of fixtures) {
            it(`should index every setting the ${tabCase.label} tab renders (${fixture.label} fixture)`, () => {
                renderTab(tabCase, fixture.values);

                const indexed = new Set(
                    indexRows(tabCase.tab).map((entry) => entry.anchorTestId),
                );
                const rendered = renderedSettingTestIds();
                const unindexed = rendered
                    .filter((testId) => !isListEntryField(testId))
                    .filter((testId) => !indexed.has(testId));

                expect(
                    unindexed,
                    `rendered on the ${tabCase.label} tab but missing from settingsIndex.ts — add a record for each of these, or settings search cannot find them`,
                ).toEqual([]);
            });
        }
    }

    for (const tabCase of TAB_CASES) {
        /**
         * Direction (c): every list section's anchor is an id something on its
         * tab actually renders. A section anchor is what a search hit and the
         * "on this page" list scroll to, and losing one fails silently — the
         * anchor poll expires and no highlight is ever painted — so it is
         * asserted here by name rather than left to a per-feature test that a
         * later task may not think to update.
         *
         * A section may be conditional (Auth's Users renders only for some auth
         * types), so the anchor has to render in *at least one* of the tab's
         * fixtures rather than in the default one, which is the same latitude
         * direction (b) gives its alternative fixtures.
         */
        it(`should render the anchor of every indexed section of the ${tabCase.label} tab`, () => {
            const fixtures = [
                {label: "default", values: tabCase.values},
                ...(tabCase.alternativeFixtures ?? []),
            ];
            const found = new Set<string>();
            for (const fixture of fixtures) {
                renderTab(tabCase, fixture.values);
                for (const entry of indexSections(tabCase.tab)) {
                    if (screen.queryByTestId(entry.anchorTestId) !== null) {
                        found.add(entry.anchorTestId);
                    }
                }
                cleanup();
            }

            const missing = indexSections(tabCase.tab)
                .filter((entry) => !found.has(entry.anchorTestId))
                .map(
                    (entry) =>
                        `${entry.path} is indexed with anchor ${entry.anchorTestId}, which nothing on the ${tabCase.label} tab renders`,
                );

            expect(
                missing,
                `indexed list sections whose anchor is in no DOM — settings search and the "on this page" list navigate to these and silently do nothing`,
            ).toEqual([]);
        });

        /**
         * The section-level counterpart of the row `advanced` check below.
         * Direction (b)'s row-only exclusions (`isListEntryField`) and the
         * `advanced` check right after this one both filter to `kind ===
         * "row"`, so a *section* wrongly marked (or left unmarked) advanced
         * escaped every existing direction — which is exactly how
         * `searching.customMappings` stayed undocumented as one (FM-131).
         * With the global toggle off, a section behind a wholly-advanced
         * `ConfigFieldset` renders no anchor at all until its own expander is
         * used (`C-CONFIG-FIELDS`), so *not* rendering is what an
         * `advanced: true` section claims for itself.
         */
        it(`should mark exactly the advanced list sections of the ${tabCase.label} tab`, () => {
            renderTab(tabCase, tabCase.values, false);

            const wrong = indexSections(tabCase.tab)
                .filter((entry) => !entry.conditional)
                .filter((entry) => {
                    const rendered =
                        screen.queryByTestId(entry.anchorTestId) !== null;
                    return entry.advanced === rendered;
                })
                .map(
                    (entry) =>
                        `${entry.path} is indexed as ${entry.advanced ? "advanced" : "not advanced"} but the toggle-off tab ${screen.queryByTestId(entry.anchorTestId) !== null ? "shows" : "hides"} it`,
                );

            expect(wrong).toEqual([]);
        });

        /**
         * The `advanced` column, checked against the thing it claims to
         * describe rather than against itself. It is what decides whether a
         * hit has to be revealed before it can be scrolled to, so a row
         * mislabelled here produces a search result that navigates to a row
         * that never appears — and no amount of path-level agreement would
         * catch it. With the global toggle off, `SettingRow` renders nothing
         * for a hidden row, so what remains on screen *is* the non-advanced
         * set.
         */
        it(`should mark exactly the advanced settings of the ${tabCase.label} tab`, () => {
            renderTab(tabCase, tabCase.values, false);

            const rendered = new Set(renderedSettingTestIds());
            const wrong = indexRows(tabCase.tab)
                .filter((entry) => !entry.conditional)
                .filter(
                    (entry) =>
                        entry.advanced === rendered.has(entry.anchorTestId),
                )
                .map(
                    (entry) =>
                        `${entry.path} is indexed as ${entry.advanced ? "advanced" : "not advanced"} but the toggle-off tab ${rendered.has(entry.anchorTestId) ? "shows" : "hides"} it`,
                );

            expect(wrong).toEqual([]);
        });

        /**
         * The `fieldset` column, likewise. Revealing a hit behind an advanced
         * gate drives FM-098's per-fieldset expander *by label*, so a row
         * attributed to the wrong fieldset would open the wrong group and
         * leave the row hidden.
         */
        it(`should place every ${tabCase.label} setting in the fieldset it actually renders in`, () => {
            renderTab(tabCase, tabCase.values);

            const wrong = indexRows(tabCase.tab)
                .map((entry) => {
                    const row = screen.queryByTestId(entry.anchorTestId);
                    if (row === null) {
                        return null;
                    }
                    const enclosing = row.closest(
                        "[data-testid^='config-fieldset-']",
                    );
                    const actual =
                        enclosing === null
                            ? null
                            : (enclosing.getAttribute("data-testid") ?? "")
                                  .replace("config-fieldset-", "")
                                  .toLowerCase();
                    const claimed = entry.fieldset?.toLowerCase() ?? null;
                    return actual === claimed
                        ? null
                        : `${entry.path} is indexed under ${String(claimed)} but renders under ${String(actual)}`;
                })
                .filter((message): message is string => message !== null);

            expect(wrong).toEqual([]);
        });

        /**
         * Direction (d). Since FM-193 the index *is* the label and the help
         * and each control reads them back through `indexedSetting()`, so this
         * is not a comparison of two copies — it is the assertion that the
         * reading actually happened. Which is also its honest limit: editing a
         * string here now changes the row too, by construction, and no test
         * can (or should) object to that; what this catches is a control that
         * went back to a literal or dropped the help on the way to the DOM,
         * either of which leaves every id-and-flag direction above green.
         *
         * Conditional rows are excluded for the same reason direction (a)
         * excludes them — no single fixture renders them all — and the rows
         * that never render under the default fixture are skipped rather than
         * reported, because "indexed but not rendered" is direction (a)'s
         * failure and duplicating it here would only obscure a real mismatch.
         */
        it(`should render this index's label and help text for every ${tabCase.label} setting`, () => {
            renderTab(tabCase, tabCase.values);

            expect(
                labelAndHelpMismatches(tabCase.tab),
                `settings whose rendered text is not what settingsIndex.ts declares — search, the review-changes panel and the feedback banner quote the index, so these settings are described to the user in words their row does not use`,
            ).toEqual([]);
        });
    }

    /**
     * Direction (d), like (b), is worth nothing if it compares nothing: every
     * row it cannot find is skipped, so a selector that stopped matching would
     * leave it silently green over an empty list. The pin is lower than
     * direction (b)'s because this one compares only the non-conditional rows
     * over each tab's default fixture, where (b) counts every row every
     * fixture renders.
     */
    it("should compare a non-trivial number of rendered labels and help texts", () => {
        let compared = 0;
        for (const tabCase of TAB_CASES) {
            renderTab(tabCase, tabCase.values);
            compared += indexRows(tabCase.tab)
                .filter((entry) => !entry.conditional)
                .filter(
                    (entry) =>
                        screen.queryByTestId(entry.anchorTestId) !== null,
                ).length;
            cleanup();
        }

        expect(compared).toBeGreaterThan(80);
    });

    /**
     * Direction (b) is only worth anything if it is actually looking at rows.
     * An exclusion that grew too broad, a fixture that stopped rendering, or a
     * selector that stopped matching would all turn the assertions above green
     * while checking nothing, so the volume is pinned here.
     */
    it("should compare a non-trivial number of rendered rows, not zero", () => {
        let compared = 0;
        for (const tabCase of TAB_CASES) {
            renderTab(tabCase, tabCase.values);
            compared += renderedSettingTestIds().filter(
                (testId) => !isListEntryField(testId),
            ).length;
            cleanup();
        }

        expect(compared).toBeGreaterThan(100);
    });

    /**
     * Direction (c), like (b), is only worth anything if it is looking at
     * something. Every list in the configuration is one section entry, so if
     * this count ever drops the tabs above stopped contributing them and the
     * per-tab assertions went vacuous rather than the lists disappearing.
     */
    it("should check an anchor for every list section the index holds", () => {
        const sections = TAB_CASES.flatMap((tabCase) =>
            indexSections(tabCase.tab).map((entry) => entry.path),
        );

        expect(sections.length).toBeGreaterThanOrEqual(7);
    });

    /**
     * The narrowness of the one exclusion direction (b) makes. If the rule
     * ever matched a path the index actually holds, that setting could be
     * dropped from the index without any test noticing.
     */
    it("should exclude only list-entry fields, never an indexed setting", () => {
        const wronglyExcluded = TAB_CASES.flatMap((tabCase) =>
            indexRows(tabCase.tab)
                .filter((entry) => isListEntryField(entry.anchorTestId))
                .map((entry) => entry.path),
        );

        expect(wronglyExcluded).toEqual([]);
    });

    it("should actually exercise the exclusion on the list sections", () => {
        const excluded: string[] = [];
        for (const tabCase of TAB_CASES) {
            renderTab(tabCase, tabCase.values);
            excluded.push(...renderedSettingTestIds().filter(isListEntryField));
            cleanup();
        }

        // Categories, Auth users, and the notification entries each render a
        // seeded entry in the fixtures above; if none of them did, the
        // exclusion would be untested and could quietly widen.
        expect(excluded.length).toBeGreaterThan(0);
    });
});
