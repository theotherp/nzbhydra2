// FM-111: the results toolbar's two small popovers, moved verbatim out
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SortIcon from "@mui/icons-material/Sort";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import type {MenuListProps} from "@mui/material";
// of `SearchResults.tsx`. They share this file because they share the
// density constants and the section-heading treatment below -- the
// alternatives were a per-feature style module, which ADR-0014 forbids,
// or a second copy of the same constants, which this task forbids.
import {
    Box,
    Button,
    Checkbox,
    Divider,
    FormControlLabel,
    FormGroup,
    IconButton,
    Link,
    Menu,
    MenuItem,
    Popover,
    Stack,
    Tooltip,
    Typography,
} from "@mui/material";
import type {Column, SortingState} from "@tanstack/react-table";
import type {MouseEvent} from "react";
import {useMemo, useState} from "react";

import type {SearchResult} from "../../../api/search";
import {denseControlFontSize} from "../../../app/theme";

// FM-041/FM-054: the Display popover's own density constants -- again local,
// not exported tokens, since none of them is a color value. The popover's
// surface color, border, and outer radius come entirely from the theme's
// `MuiPopover` default (`app/theme.ts`); no local override remains. Its rows'
// hover-highlight corner is the plain 8px action radius (`borderRadius: 1` in
// `sx`), shared with every other list row and menu row in these surfaces --
// stadium corners are reserved for state pills, which these rows are not.
// FM-129: the density values are theme spacing units now (the sx spacing
// scale's 8px step and its quarter steps), not px strings, so these popovers
// sit on the same grid as every other surface in the feature. Their row text
// is the shared `denseControlFontSize` role rather than a constant here.
const DISPLAY_MENU_MIN_WIDTH = 220;
const DISPLAY_MENU_PADDING = 1;
const DISPLAY_MENU_ITEM_PADDING_X = 1;
const DISPLAY_MENU_ITEM_PADDING_Y = 0.75;
const DISPLAY_MENU_ITEM_GAP = 1;

// FM-129: the checkbox glyph in a display-options row. Not a text role: it
// sizes the `SvgIcon` box of a checkbox that has to stay visually balanced
// against a single line of row text, so it is this one consumer's own metric
// and stays a named local constant. `size="small"` alone leaves it a step
// too large for this deliberately dense row.
const DISPLAY_MENU_ITEM_ICON_SIZE = "18px";

// FM-041/FM-055: the shared section-heading treatment for this file's two
// small popovers (display options and, since FM-055, rejection reasons), so
// the second one inherits the first's density instead of restating it. Only
// the muted text *role* is named here; its color comes from the theme.
// FM-129: the heading is the theme's `refineSectionLabel` variant now,
// consumed through the `variant` prop at both sites below -- it is the same
// muted, uppercase, tracked caption role the refine sidebar's section labels
// render, and it was restating that variant's color, weight, tracking and
// transform verbatim at a font size half a pixel under it. Only this
// surface's own box padding is left here.
const POPOVER_HEADING_SX = {pb: 1, pt: 0.5, px: 1} as const;

// FM-055: the `{n} rejected` fragment of `search-results-summary` is a
// control that opens the per-reason breakdown. This restores parity with
// legacy, which exposed exactly this data from exactly this summary badge
// through a click-triggered tooltip (`search-results.html:170-190` and
// `getRejectedReasonsTooltip()` in `search-results-controller.js`); React has
// rendered no rejection reasons at all until now.
//
// A stock `Link component="button"` rather than a restyled `Button`: the
// trigger is one word inside a running sentence, which is the inline
// text-trigger anatomy `Link` already provides (underline included, and
// ADR-0015 keeps the authored focus ring for the `Link` family). Only its
// color is overridden, to the surrounding sentence's own `inherit`, so the
// summary does not read as two competing accent colors next to the
// `primary.main` selected count.
export function RejectedResultsTrigger({
    count,
    reasons,
}: {
    count: number;
    reasons: Record<string, number>;
}) {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const open = Boolean(anchorEl);
    const entries = useMemo(
        () =>
            Object.entries(reasons).sort(
                (first, second) => second[1] - first[1],
            ),
        [reasons],
    );
    return (
        <>
            <Link
                aria-expanded={open ? "true" : "false"}
                aria-haspopup="true"
                component="button"
                data-testid="results-rejected-trigger"
                onClick={(event) =>
                    setAnchorEl(anchorEl ? null : event.currentTarget)
                }
                sx={{color: "inherit"}}
                type="button"
            >
                {count} rejected
            </Link>
            <Popover
                anchorEl={anchorEl}
                anchorOrigin={{horizontal: "left", vertical: "bottom"}}
                onClose={() => setAnchorEl(null)}
                open={open}
                slotProps={{paper: {sx: {maxWidth: "100%"}}}}
                transformOrigin={{horizontal: "left", vertical: "top"}}
            >
                <Box
                    data-testid="results-rejected-popover"
                    sx={{
                        minWidth: DISPLAY_MENU_MIN_WIDTH,
                        p: DISPLAY_MENU_PADDING,
                    }}
                >
                    <Typography
                        component="div"
                        sx={POPOVER_HEADING_SX}
                        variant="refineSectionLabel"
                    >
                        Rejection reasons
                    </Typography>
                    {entries.length === 0 ? (
                        <Typography
                            component="div"
                            sx={{
                                fontSize: denseControlFontSize,
                                px: DISPLAY_MENU_ITEM_PADDING_X,
                                py: DISPLAY_MENU_ITEM_PADDING_Y,
                            }}
                        >
                            No rejection reasons were reported.
                        </Typography>
                    ) : (
                        <Stack
                            component="ul"
                            sx={{listStyle: "none", m: 0, p: 0}}
                        >
                            {entries.map(([reason, reasonCount]) => (
                                <Stack
                                    component="li"
                                    direction="row"
                                    key={reason}
                                    sx={{
                                        fontSize: denseControlFontSize,
                                        gap: DISPLAY_MENU_ITEM_GAP,
                                        px: DISPLAY_MENU_ITEM_PADDING_X,
                                        py: DISPLAY_MENU_ITEM_PADDING_Y,
                                    }}
                                >
                                    <Box
                                        component="span"
                                        sx={{fontWeight: 600}}
                                    >
                                        {reasonCount}
                                    </Box>
                                    <Box component="span">{reason}</Box>
                                </Stack>
                            ))}
                        </Stack>
                    )}
                </Box>
            </Popover>
        </>
    );
}

// Every display preference for the results list, gathered into the mock's own
// "⚙ Display" popover (FM-041): the two grouping toggles this toolbar used to
// render inline (relocated with their labels and behavior unchanged), the two
// new opt-in row treatments, and a second entry point to the refine surface's
// existing visibility affordance.
//
// A `Popover` of real `Checkbox` controls rather than a `role="menu"` of
// `menuitem`s: every entry is a persistent on/off preference, so `checkbox`
// semantics (an accessible name plus a queryable checked state) describe it
// correctly, where `menuitem` would not. The toggle still advertises the
// popover with `aria-haspopup`/`aria-expanded`.
export function DisplayOptionsMenu({
    compact = false,
    compactRows,
    downloadedCount,
    expandGroupsByDefault,
    groupEpisodes,
    groupTitles,
    groupTorrentAndUsenet,
    hideDownloaded,
    highlightRecent,
    languagesConfigured,
    markDownloadedGroups,
    onToggleCategoryColumn,
    onToggleCompactRows,
    onToggleDetailsColumn,
    onToggleExpandGroupsByDefault,
    onToggleGroupEpisodes,
    onToggleGroupTitles,
    onToggleGroupTorrentAndUsenet,
    onToggleHideDownloaded,
    onToggleHighlightRecent,
    onToggleMarkDownloadedGroups,
    onToggleRefineSurface,
    onToggleShowCovers,
    onToggleShowDuplicateControls,
    indexerSummaryAllowed,
    onToggleShowIndexerSummary,
    onToggleShowLanguages,
    onToggleShowZipButton,
    refineSurfaceShown,
    showCategoryColumn,
    showCovers,
    showDetailsColumn,
    showDuplicateControls,
    showIndexerSummary,
    showLanguages,
    showZipButton,
    zipButtonAllowed,
}: {
    /**
     * FM-181: below 768px the whole results chrome is one sticky row, which
     * has no width for a labelled button, so this toggle renders as its icon
     * alone -- same `data-testid`, same `aria-label`, same popover and
     * entries. The two forms are one JavaScript branch rather than two
     * CSS-hidden copies, so `display-options-toggle` exists exactly once at
     * every width.
     */
    compact?: boolean;
    compactRows: boolean;
    // FM-198: the entry's count -- every loaded result carrying a
    // `downloadedAt`, computed once in `SearchResults` regardless of
    // `hideDownloaded`'s own state.
    downloadedCount: number;
    // Owner (2026-09-18): "Expand groups by default", legacy's option of the
    // same name. Its entry is rendered only while something can form a group
    // to expand (see `entries` below).
    expandGroupsByDefault: boolean;
    groupEpisodes: boolean;
    // Owner (2026-09-18): "Group same titles". Title grouping was
    // unconditional before; on is the unchanged behavior.
    groupTitles: boolean;
    groupTorrentAndUsenet: boolean;
    // FM-198: legacy's "Hide already downloaded results"
    // (`search-results-controller.js:170,210` at `3ce28441e^`), off by
    // default here (owner asked for off, as with `showCovers`).
    hideDownloaded: boolean;
    highlightRecent: boolean;
    // #1131: whether `searching.languagesToDisplay` holds any language. While
    // it does not, "Show languages" says where to configure them, because the
    // language filters only exist for configured languages.
    languagesConfigured: boolean;
    // #1128: marks the head of a group holding a downloaded result. Always
    // offered: duplicate groups form whatever the grouping options say.
    markDownloadedGroups: boolean;
    onToggleCategoryColumn: () => void;
    onToggleCompactRows: () => void;
    onToggleDetailsColumn: () => void;
    onToggleExpandGroupsByDefault: () => void;
    onToggleGroupEpisodes: () => void;
    onToggleGroupTitles: () => void;
    onToggleGroupTorrentAndUsenet: () => void;
    onToggleHideDownloaded: () => void;
    onToggleHighlightRecent: () => void;
    onToggleMarkDownloadedGroups: () => void;
    onToggleRefineSurface: () => void;
    onToggleShowCovers: () => void;
    onToggleShowDuplicateControls: () => void;
    onToggleShowIndexerSummary: () => void;
    onToggleShowLanguages: () => void;
    onToggleShowZipButton: () => void;
    // "Is the refine surface currently shown", resolved by the parent from
    // whichever per-viewport mechanism is live, so this entry's checked state
    // can never disagree with the live `refine-sidebar-toggle`'s
    // `aria-expanded`.
    refineSurfaceShown: boolean;
    // FM-200: the "Columns" subsection -- whether the table renders its
    // Category and Details columns; both shown by default (owner,
    // 2026-09-27).
    showCategoryColumn: boolean;
    // FM-177: legacy's "Show movie covers in results"
    // (`search-results-controller.js:197`), which defaulted on there; the
    // owner asked for off.
    showCovers: boolean;
    showDetailsColumn: boolean;
    // FM-176: legacy's "Show duplicate display triggers"
    // (`search-results-controller.js:162,205`), off by default there too.
    showDuplicateControls: boolean;
    // Whether this user may see the indexer summary at all; like the ZIP
    // entry, the summary entry is omitted while it does not hold.
    indexerSummaryAllowed: boolean;
    // FM-199: whether the per-indexer summary renders above the toolbar;
    // shown by default (owner, 2026-09-26).
    showIndexerSummary: boolean;
    // #1131: the languages icon on each result and the language filters.
    showLanguages: boolean;
    // FM-197: legacy's "Show button to download results as ZIP"
    // (`search-results-controller.js:171`), on by default there and here.
    showZipButton: boolean;
    // Whether a server-built ZIP is even possible (`downloadSettings().zip`,
    // proxied downloads). Legacy pushed this entry only when allowed
    // (`:212-213`); the entry is omitted rather than disabled while it does
    // not hold, and the stored preference survives being hidden.
    zipButtonAllowed: boolean;
}) {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const open = Boolean(anchorEl);
    // Owner (2026-09-18): the two entries that only qualify a grouping --
    // whether torrent and Usenet results may share one, and whether groups
    // start expanded -- are shown only while a grouping can form at all. With
    // both "Group TV episodes" and "Group same titles" off, the only groups
    // left are the duplicate ones: those have their own control, never start
    // expanded, and can never hold a torrent
    // (`DuplicateDetector.testForSameness` refuses any pair involving one),
    // so neither entry could change what is rendered. Both keep their stored
    // values while hidden.
    const groupingPossible = groupEpisodes || groupTitles;
    // Owner (2026-09-18): the two conditional entries come *after* the two
    // that decide whether they are shown. Order is what keeps the pointer on
    // the entry it clicked: a row that appears or disappears above the
    // pointer slides every later row under it, so clicking "Group same
    // titles" used to leave the pointer on a different option than the one
    // it just toggled. Below, the entries that move are all below the click.
    // This also reads as what it is: first what forms a group, then the two
    // qualifications that only mean something once one can.
    const entries: {
        checked: boolean;
        hint?: string;
        label: string;
        onToggle: () => void;
        testId?: string;
        tooltip?: string;
    }[] = [
        {
            checked: groupEpisodes,
            label: "Group TV episodes",
            onToggle: onToggleGroupEpisodes,
        },
        {
            checked: groupTitles,
            label: "Group same titles",
            onToggle: onToggleGroupTitles,
        },
        ...(groupingPossible
            ? [
                  {
                      checked: groupTorrentAndUsenet,
                      label: "Group torrent and Usenet results",
                      onToggle: onToggleGroupTorrentAndUsenet,
                  },
                  {
                      checked: expandGroupsByDefault,
                      label: "Expand groups by default",
                      onToggle: onToggleExpandGroupsByDefault,
                  },
              ]
            : []),
        {
            checked: compactRows,
            label: "Compact rows",
            onToggle: onToggleCompactRows,
        },
        {
            checked: highlightRecent,
            label: "Highlight recent",
            onToggle: onToggleHighlightRecent,
        },
        {
            checked: showDuplicateControls,
            label: "Show duplicate expand controls",
            onToggle: onToggleShowDuplicateControls,
        },
        {
            checked: showCovers,
            label: "Show covers",
            onToggle: onToggleShowCovers,
        },
        {
            checked: hideDownloaded,
            label: `Hide downloaded results (${downloadedCount})`,
            onToggle: onToggleHideDownloaded,
            testId: "display-option-hide-downloaded",
            // Owner (2026-09-19): the count and the hide both read only
            // `downloadedAt` -- a persisted download, from an earlier
            // session or an earlier query -- never `downloadedIds`, this
            // session's own sends. The "Downloaded" chip a just-sent row
            // shows is unaffected either way.
            tooltip:
                "Counts and hides only results already known as downloaded from an earlier session or search, not one you just downloaded in this search",
        },
        {
            checked: markDownloadedGroups,
            label: "Mark groups with downloaded results",
            onToggle: onToggleMarkDownloadedGroups,
            testId: "display-option-mark-downloaded-groups",
            tooltip:
                "Marks the first result of a group: a filled check if it was downloaded itself, an outlined one if another result in the group was",
        },
        {
            checked: showLanguages,
            // #1131: shown for as long as the option is on and nothing is
            // configured, not once, so it cannot be dismissed and forgotten.
            hint:
                showLanguages && !languagesConfigured
                    ? "Language filters appear once languages are configured in Config > Searching > Languages to display"
                    : undefined,
            label: "Show languages",
            onToggle: onToggleShowLanguages,
            testId: "display-option-show-languages",
            tooltip:
                "Shows an icon on results whose indexer provides audio or subtitle languages, listing them in its tooltip",
        },
        ...(zipButtonAllowed
            ? [
                  {
                      checked: showZipButton,
                      label: "Show button to download results as ZIP",
                      onToggle: onToggleShowZipButton,
                  },
              ]
            : []),
        ...(indexerSummaryAllowed
            ? [
                  {
                      checked: showIndexerSummary,
                      label: "Show indexer summary",
                      onToggle: onToggleShowIndexerSummary,
                      testId: "display-option-indexer-summary",
                  },
              ]
            : []),
    ];
    const toggleProps = {
        "aria-expanded": open ? ("true" as const) : ("false" as const),
        "aria-haspopup": "true" as const,
        "aria-label": "Display options",
        "data-testid": "display-options-toggle",
        onClick: (event: MouseEvent<HTMLElement>) =>
            setAnchorEl(anchorEl ? null : event.currentTarget),
        size: "small" as const,
    };
    return (
        <>
            {compact ? (
                <IconButton {...toggleProps}>
                    {/* Owner (2026-09-03): the eye rather than `Tune`'s
                        sliders -- every entry in this menu is about what is
                        *shown* (density, covers, duplicate controls,
                        highlighting), and sliders read as settings or filters
                        beside the funnel and the sort bars. Same glyph on
                        the desktop button below, so the two viewports agree. */}
                    <VisibilityOutlinedIcon fontSize="small" />
                </IconButton>
            ) : (
                <Button
                    {...toggleProps}
                    // The shared neutral-secondary action (`app/theme.ts`'s
                    // `variant="control"`), which is where this button's surface,
                    // hairline, radius, and 13px type now come from -- it used to
                    // author the same four rules itself, one of six such copies.
                    // The eye and caret are real icons rather than the `⚙`/`▼`
                    // text glyphs that stood here: those did not scale with the
                    // label, sat on a different baseline, and matched nothing
                    // else in the icon set. (The eye replaced `Tune`'s sliders
                    // on 2026-09-03; see the compact branch above.)
                    endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                    startIcon={<VisibilityOutlinedIcon />}
                    variant="control"
                >
                    Display
                </Button>
            )}
            {/* FM-054 (ADR-0014): the paper surface, border, radius, and
                shadow are the `MuiPopover` theme default now
                (`app/theme.ts`); only the non-token responsive `maxWidth`
                safety net is authored locally. */}
            <Popover
                anchorEl={anchorEl}
                anchorOrigin={{horizontal: "right", vertical: "bottom"}}
                onClose={() => setAnchorEl(null)}
                open={open}
                slotProps={{
                    paper: {sx: {maxWidth: "100%"}},
                }}
                transformOrigin={{horizontal: "right", vertical: "top"}}
            >
                <Box
                    data-testid="display-options"
                    sx={{
                        minWidth: DISPLAY_MENU_MIN_WIDTH,
                        p: DISPLAY_MENU_PADDING,
                    }}
                >
                    <Typography
                        component="div"
                        sx={POPOVER_HEADING_SX}
                        variant="refineSectionLabel"
                    >
                        Display options
                    </Typography>
                    <FormGroup>
                        {entries.map((entry) => (
                            <DisplayOption
                                checked={entry.checked}
                                hint={entry.hint}
                                key={entry.label}
                                label={entry.label}
                                onToggle={entry.onToggle}
                                testId={entry.testId}
                                tooltip={entry.tooltip}
                            />
                        ))}
                        {/* FM-200 (owner, 2026-09-27): which optional
                            columns the table renders, as a subsection of its
                            own below the row/grouping treatments and above
                            the refine-surface entry, headed like the popover
                            itself. */}
                        <PopoverHairline />
                        <Typography
                            component="div"
                            sx={POPOVER_HEADING_SX}
                            variant="refineSectionLabel"
                        >
                            Columns
                        </Typography>
                        <DisplayOption
                            checked={showCategoryColumn}
                            label="Category"
                            onToggle={onToggleCategoryColumn}
                            testId="display-option-column-category"
                        />
                        <DisplayOption
                            checked={showDetailsColumn}
                            label="Details"
                            onToggle={onToggleDetailsColumn}
                            testId="display-option-column-details"
                        />
                        {/* The mock's own hairline before the refine-surface
                            entry, separating the row/grouping treatments from
                            the surrounding-layout one. */}
                        <PopoverHairline />
                        {/* The only entry that closes the popover: below `sm`
                            the refine surface is a temporary `Drawer`, and
                            leaving this popover open behind it would stack two
                            overlays over the results (and hide the popover's
                            own entries from the accessibility tree). Closing
                            unconditionally keeps the behavior the same at
                            every viewport rather than viewport-dependent. */}
                        <DisplayOption
                            checked={refineSurfaceShown}
                            label="Show refine sidebar"
                            onToggle={() => {
                                onToggleRefineSurface();
                                setAnchorEl(null);
                            }}
                        />
                    </FormGroup>
                </Box>
            </Popover>
        </>
    );
}

// FM-182: below 768px `thead` is hidden and with it the only sort control, so
// this icon button and its menu are the phone's entry point to the same
// `sorting` state the desktop headers write (`onSortingChange: setSorting` in
// `SearchResults.tsx`). It renders on the phone branch only -- there is no
// hidden desktop copy, which would break a strict-mode locator for
// `results-sort-toggle` at every width.
//
// The column entries (one per *visible* column -- FM-200 hides Category and
// Details here too when their columns are off) and the two direction entries are `menuitemradio`s
// (`aria-checked`, not MUI's paint-only `selected`), the same non-stock-but-
// precedented shape `AppShell.tsx`'s theme selector and `DownloadActions.tsx`'s
// send menu already use for "one of several mutually exclusive values". Rows
// share `SelectionMenu.tsx`'s density (`borderRadius: 1`, `denseControlFontSize`,
// `py: 1`) rather than restating it.
export function ResultsSortMenu({
    columns,
    onSortingChange,
    sorting,
}: {
    // `table.getVisibleLeafColumns()` -- column *instances*, not the column defs
    // `useReactTable` was given. `getAutoSortDir()` lives only on the
    // instance; reading it off a plain `ColumnDef` does not compile.
    columns: Column<SearchResult, unknown>[];
    onSortingChange: (next: SortingState) => void;
    sorting: SortingState;
}) {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const open = Boolean(anchorEl);
    const close = () => setAnchorEl(null);
    const activeId = sorting[0]?.id;
    const activeDesc = sorting[0]?.desc;

    const chooseColumn = (column: Column<SearchResult, unknown>) => {
        const desc =
            sorting.length > 0
                ? activeDesc === true
                : column.getAutoSortDir() === "desc";
        onSortingChange([{id: column.id, desc}]);
        close();
    };
    const chooseDirection = (desc: boolean) => {
        if (activeId === undefined) {
            return;
        }
        onSortingChange([{id: activeId, desc}]);
        close();
    };

    return (
        <>
            <IconButton
                aria-expanded={open ? "true" : "false"}
                aria-haspopup="menu"
                aria-label="Sort results"
                data-testid="results-sort-toggle"
                onClick={(event) => setAnchorEl(event.currentTarget)}
                size="small"
            >
                {/* Owner (2026-09-03): the conventional sort bars rather
                    than `SwapVert`'s arrows, which read as "swap"; the bars
                    are unambiguous now that Refine is a funnel. */}
                <SortIcon fontSize="small" />
            </IconButton>
            <Menu
                anchorEl={anchorEl}
                onClose={close}
                open={open}
                slotProps={{
                    // See `DownloadActions.tsx`'s identical cast: the list
                    // slot is typed as `MenuListProps`, which carries no
                    // index signature for `data-*`.
                    list: {
                        "data-testid": "results-sort-menu",
                        sx: {
                            "& .MuiMenuItem-root": {
                                borderRadius: 1,
                                fontSize: denseControlFontSize,
                                mx: 0.5,
                                py: 1,
                            },
                        },
                    } as MenuListProps,
                }}
            >
                {columns.map((column) => {
                    const label =
                        typeof column.columnDef.header === "string"
                            ? column.columnDef.header
                            : column.id;
                    const checked = column.id === activeId;
                    return (
                        <MenuItem
                            aria-checked={checked}
                            data-testid={`results-sort-column-${column.id}`}
                            key={column.id}
                            onClick={() => chooseColumn(column)}
                            role="menuitemradio"
                            selected={checked}
                        >
                            {label}
                        </MenuItem>
                    );
                })}
                <Divider />
                <MenuItem
                    aria-checked={activeDesc === false}
                    data-testid="results-sort-direction-asc"
                    disabled={sorting.length === 0}
                    onClick={() => chooseDirection(false)}
                    role="menuitemradio"
                    selected={activeDesc === false}
                >
                    Ascending
                </MenuItem>
                <MenuItem
                    aria-checked={activeDesc === true}
                    data-testid="results-sort-direction-desc"
                    disabled={sorting.length === 0}
                    onClick={() => chooseDirection(true)}
                    role="menuitemradio"
                    selected={activeDesc === true}
                >
                    Descending
                </MenuItem>
            </Menu>
        </>
    );
}

// The mock's hairline between the Display popover's groups of entries.
function PopoverHairline() {
    return (
        <Box
            sx={{
                backgroundColor: "surfaces.hairlineFaint",
                height: "1px",
                mx: 0.5,
                my: 0.75,
            }}
        />
    );
}

// One popover entry, matching the mock's `<label>` + `<input type=checkbox>`
// shape: a row at `7px 8px` padding with a 9px gap, at the shared 8px action
// radius.
function DisplayOption({
    checked,
    hint,
    label,
    onToggle,
    testId,
    tooltip,
}: {
    checked: boolean;
    // #1131: a line of help below the entry, for an option that needs
    // configuring before it does all it can ("Show languages").
    hint?: string;
    label: string;
    onToggle: () => void;
    // FM-198: `Hide downloaded results (N)`'s only stable handle, since its
    // label carries a count and so is not a fixed string like every other
    // entry's. FM-199's indexer-summary entry and FM-200's two column entries
    // carry one too.
    testId?: string;
    // FM-198 (owner, 2026-09-19): "Hide downloaded results"' clarification
    // that the count and the hide read only a persisted `downloadedAt`, not
    // this session's own sends -- the one entry whose scope is otherwise
    // easy to conflate with the row's unconditional `Downloaded` chip. No
    // other entry needs one.
    tooltip?: string;
}) {
    const option = (
        <FormControlLabel
            control={
                <Checkbox
                    checked={checked}
                    data-testid={testId}
                    onChange={onToggle}
                    size="small"
                />
            }
            label={label}
            sx={{
                // As with the selection menu's rows above: the 8px action
                // radius, not the 56px `pillRadius` used to resolve to here.
                borderRadius: 1,
                gap: DISPLAY_MENU_ITEM_GAP,
                m: 0,
                px: DISPLAY_MENU_ITEM_PADDING_X,
                py: DISPLAY_MENU_ITEM_PADDING_Y,
                // The label's color is `text.primary` -- already the
                // `FormControlLabel` label's own default, so it needs no
                // override (the mock's `#d6dad9` item text is the theme's
                // `text.primary` exactly).
                "& .MuiFormControlLabel-label": {
                    fontSize: denseControlFontSize,
                },
                "& .MuiCheckbox-root": {p: 0},
                "& .MuiSvgIcon-root": {fontSize: DISPLAY_MENU_ITEM_ICON_SIZE},
            }}
        />
    );
    // `describeChild`: this entry's accessible *name* stays its label text
    // (every other query in this feature addresses entries by that name,
    // exact-matched), and the tooltip adds an `aria-describedby` /native
    // `title` rather than replacing the name the way Tooltip's default
    // `aria-label` fallback would.
    const described = tooltip ? (
        <Tooltip describeChild title={tooltip}>
            {option}
        </Tooltip>
    ) : (
        option
    );
    return hint ? (
        <>
            {described}
            <Typography
                color="text.secondary"
                data-testid={testId ? `${testId}-hint` : undefined}
                sx={{
                    maxWidth: DISPLAY_MENU_MIN_WIDTH,
                    pb: DISPLAY_MENU_ITEM_PADDING_Y,
                    px: DISPLAY_MENU_ITEM_PADDING_X,
                }}
                variant="caption"
            >
                {hint}
            </Typography>
        </>
    ) : (
        described
    );
}
