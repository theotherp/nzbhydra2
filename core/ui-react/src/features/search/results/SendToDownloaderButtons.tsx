import CheckIcon from "@mui/icons-material/Check";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlineOutlined";
import {Box, CircularProgress, IconButton, Tooltip} from "@mui/material";
import {useContext, useState} from "react";

import type {SearchResult} from "../../../api/search";
import type {ApiTransport} from "../../../api/transport";
import {DialogContext} from "../../../components/dialogs/dialogs";
import {ToastContext} from "../../../components/toasts/toasts";
import {
    categories,
    configuredDefaultCategory,
    type Downloader,
    downloaderIconClassName,
    downloadId,
    isCompatibleWithDownloader,
} from "../../../domain/downloads/actions";
import {SendCategoryDialog} from "./SendCategoryDialog";
import {runSendFlow} from "./sendFlow";

/**
 * The per-downloader glyph, by `downloaderType`, as Vite asset references (the
 * base-URL-aware `new URL(..., import.meta.url)` form the shell's logo and the
 * downloader footer's wordmarks already use).
 *
 * These are legacy's own 16px row icons (`core/ui-src/img/{sab,nzbget,torbox}
 * .png` at `1982886e2`), vendored into the React bundle beside the component
 * that renders them -- the same reason `DownloaderStatusFooter` vendors its
 * own set: the React build owns its assets, and this packet's allowed files do
 * not reach `src/assets`.
 *
 * They are deliberately *not* the footer's `{sab,nzbget,torbox}logo.png`
 * wordmarks: those are ~35px-wide lettering built to be read at that size, and
 * scaled into a 16px row icon they are an illegible smear. These three are the
 * marks legacy drew in exactly this position, at exactly this size.
 *
 * Any downloader type without an entry falls back to the NZBGet mark, which is
 * what legacy's `getCssClass` did (`addable-nzb.js`: SABNZBD, TORBOX, else
 * nzbget).
 */
const DOWNLOADER_ICONS: Record<string, string> = {
    SABNZBD: new URL("./downloaders/sab.png", import.meta.url).href,
    TORBOX: new URL("./downloaders/torbox.png", import.meta.url).href,
};
const FALLBACK_DOWNLOADER_ICON = new URL(
    "./downloaders/nzbget.png",
    import.meta.url,
).href;

// The size legacy drew these at, and the size the row's other icons render at
// (FM-175's `ROW_ICON_GLYPH_SIZE`). `torbox.png` is a 16x18 source, so it is
// the one mark that is squashed by 2px here rather than letterboxed -- at this
// size that is not distinguishable, and a shorter box would misalign it with
// the SABnzbd and NZBGet marks beside it.
const DOWNLOADER_ICON_SIZE = 16;

/**
 * The downloader's configured Font Awesome icon when it has one, its type's
 * mark otherwise. A name Font Awesome 5 does not know renders no glyph at all
 * (its `::before` has no content), which would leave an empty button, so that
 * case falls back to the type's mark as well.
 */
function DownloaderIcon({downloader}: {downloader: Downloader}) {
    const className = downloaderIconClassName(downloader);
    const [unknownGlyph, setUnknownGlyph] = useState<string>();
    if (className !== null && unknownGlyph !== className) {
        return (
            <Box
                aria-hidden="true"
                className={className}
                component="i"
                data-testid="result-send-to-downloader-icon"
                ref={(glyph: HTMLElement | null) => {
                    if (
                        glyph !== null &&
                        window.getComputedStyle(glyph, "::before").content ===
                            "none"
                    ) {
                        setUnknownGlyph(className);
                    }
                }}
                sx={{
                    fontSize: DOWNLOADER_ICON_SIZE,
                    width: DOWNLOADER_ICON_SIZE,
                    textAlign: "center",
                }}
            />
        );
    }
    return (
        <Box
            // Decorative: the button's own `aria-label` is the name, so the
            // mark must not be announced a second time.
            alt=""
            component="img"
            height={DOWNLOADER_ICON_SIZE}
            src={
                DOWNLOADER_ICONS[downloader.downloaderType ?? ""] ??
                FALLBACK_DOWNLOADER_ICON
            }
            width={DOWNLOADER_ICON_SIZE}
        />
    );
}

/**
 * Whether the most recent input was a key press rather than a pointer press,
 * so a focus can be told apart as keyboard focus. `:focus-visible` would say
 * the same for a direct focus, but not reliably for the focus MUI restores to
 * the button when a dialog closes. One pair of capture listeners for the whole
 * page, registered when this module loads.
 */
let lastInputWasKeyboard = false;
if (typeof document !== "undefined") {
    document.addEventListener(
        "keydown",
        () => {
            lastInputWasKeyboard = true;
        },
        true,
    );
    document.addEventListener(
        "pointerdown",
        () => {
            lastInputWasKeyboard = false;
        },
        true,
    );
    document.addEventListener(
        "mousedown",
        () => {
            lastInputWasKeyboard = false;
        },
        true,
    );
}

/**
 * FM-186: one "send this result to that downloader" button per enabled,
 * compatible downloader, in every result row's Actions cell -- legacy's
 * `addable-nzb`/`addable-nzbs` directives (`1982886e2`), which the React
 * results table never had.
 *
 * The send itself is the bulk bar's own flow (`runSendFlow`), so a row send and
 * a one-result bulk send issue the identical duplicate probe, confirmation,
 * category resolution and add request. Only the reporting differs, and it
 * differs the way legacy's did: legacy's per-row control marked the row
 * `-success` only when the response's `addedIds` actually contained this
 * result's id, and `growl.error`ed the response message otherwise; here that
 * same test raises the row's downloaded checkmark (ADR-0006's React equivalent of
 * the `-success` icon variant) or an error toast.
 *
 * Owner request (2026-09-18): the category is asked for again, exactly when
 * legacy asked. `NzbDownloadService.download` sent silently with
 * `downloader.defaultCategory` when one was configured and opened
 * `addable-nzb-modal.html` when it was not, and the results table passed no
 * `alwaysAsk`, so in practice every row send without a configured default
 * prompted. Before this, a row send resolved the default and sent whatever
 * that was, with no way to choose and without consulting the bulk bar's
 * category `Select` -- which belongs to the selection, and below `sm` is not
 * even on screen until something is selected.
 *
 * A downloader's configured `iconCssClass` replaces its type's mark with that
 * Font Awesome icon, as it did in legacy.
 */
export function SendToDownloaderButtons({
    downloaded,
    downloaders,
    onDownloaded,
    result,
    transport,
}: {
    /**
     * Whether the row was downloaded. Owner request (2026-11-07): a downloaded
     * row shows a green checkmark in place of these buttons instead of the
     * old "Downloaded" chip, which wrapped onto a second line and made the row
     * taller. While the pointer is over the checkmark or the buttons it
     * reveals (or focus is in them), the buttons are shown for a re-send;
     * leaving brings the checkmark back.
     */
    downloaded: boolean;
    /**
     * The enabled downloaders, as one stable reference resolved by the parent
     * (like `indexerColors`) -- never the safe config itself, which would cost
     * `ResultRow` its `memo` comparison on every unrelated config save.
     */
    downloaders: Downloader[];
    onDownloaded: () => void;
    result: SearchResult;
    transport: ApiTransport;
}) {
    // Read as context rather than through `useDialogs`/`useToasts`, which
    // throw without a provider: `SearchResults` already gates its bulk bar on
    // exactly these two being present, and a row must render its other actions
    // in a focused test that mounts neither provider.
    const dialogs = useContext(DialogContext);
    const toasts = useContext(ToastContext);
    const [sendingTo, setSendingTo] = useState<string>();
    // Narrower than `sendingTo`: the category fetch and the add request only,
    // not the duplicate confirmation, during which nothing is loading.
    const [spinningFor, setSpinningFor] = useState<string>();
    // The downloaders whose last send from this row failed. Legacy switched
    // the icon to its `-error` variant until the next attempt; the error toast
    // alone is gone after a few seconds and leaves no trace on the row.
    const [failedTo, setFailedTo] = useState<readonly string[]>([]);
    const markFailed = (downloader: Downloader, failed: boolean) =>
        setFailedTo((current) => [
            ...current.filter((name) => name !== downloader.name),
            ...(failed ? [downloader.name] : []),
        ]);
    // The open picker, with the categories it offers: fetched before the
    // dialog opens, so it never renders an empty list that fills in later.
    const [picking, setPicking] = useState<{
        categories: string[];
        downloader: Downloader;
    }>();
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const compatible = downloaders.filter((downloader) =>
        isCompatibleWithDownloader(result, downloader),
    );
    if (compatible.length === 0 || dialogs === null || toasts === null) {
        // No button to put the checkmark over: the checkmark alone marks it.
        return downloaded ? <DownloadedMark /> : null;
    }
    /**
     * Legacy's rule (`nzb-download-service.js:23-33`): a downloader with a
     * configured default category -- the three sentinels included -- sends on
     * one click, and only a downloader without one asks. So configuring a
     * default is what buys back the single click, exactly as it did before.
     */
    const start = async (downloader: Downloader) => {
        markFailed(downloader, false);
        if (configuredDefaultCategory(downloader) !== null) {
            await send(downloader, null);
            return;
        }
        setSendingTo(downloader.name);
        setSpinningFor(downloader.name);
        try {
            // The buttons are enabled again in the same render that opens the
            // dialog, so what keeps a second send from starting behind it is
            // the dialog's modality, not this flag. The flag covers the fetch
            // above, which has no overlay of its own.
            setPicking({
                categories: await categories(transport, downloader),
                downloader,
            });
        } catch {
            markFailed(downloader, true);
            // Only a downloader without a configured default gets here, and
            // the bulk bar refuses such a send too when this list cannot be
            // loaded (its button is disabled behind `sendBlockedByCategories`);
            // sending a guessed category from here instead would be the very
            // thing this picker exists to stop.
            toasts.showToast({
                severity: "error",
                message: `Unable to load the categories of ${downloader.name}.`,
            });
        } finally {
            setSendingTo(undefined);
            setSpinningFor(undefined);
        }
    };
    const send = async (downloader: Downloader, category: string | null) => {
        setSendingTo(downloader.name);
        try {
            const outcome = await runSendFlow({
                // The picked category, or `null` for a downloader that has a
                // configured default -- which the flow then resolves.
                category,
                dialogs,
                downloader,
                onBusyChange: (busy) =>
                    setSpinningFor(busy ? downloader.name : undefined),
                results: [result],
                toasts,
                transport,
            });
            if (outcome.status === "failed") {
                markFailed(downloader, true);
            }
            if (outcome.status !== "sent") {
                return;
            }
            // The id-matching rounding `SearchResults` applies to a bulk
            // send's `addedIds`, and legacy's own
            // `addedIds.indexOf(Number(String(id).split('.')[0]))`: the
            // server's ids are 64-bit `Long`s, so both sides compare the
            // rounded `Number` of the id's part before the dot.
            const sentId = Number(downloadId(result).split(".")[0]);
            if (!outcome.response.addedIds.includes(sentId)) {
                markFailed(downloader, true);
                toasts.showToast({
                    severity: "error",
                    message:
                        outcome.response.message ??
                        "The download action failed.",
                });
                return;
            }
            onDownloaded();
            toasts.showToast({
                severity: "success",
                message: `Sent to ${downloader.name}.`,
            });
        } finally {
            setSendingTo(undefined);
        }
    };
    // A failed send is shown over the checkmark: hiding it again as soon as the
    // pointer leaves would leave the failure only in the toast.
    const covered = downloaded && failedTo.length === 0 && !hovered && !focused;
    return (
        <>
            {/* The buttons stay mounted (and focusable) under the checkmark,
                only transparent, so the slot keeps its width and a keyboard
                user tabbing into one reveals them through `onFocus`. Hover
                and focus are tracked on this span, not on the checkmark, so
                the buttons stay shown while the pointer moves from the
                checkmark onto them. The span is the flex item of the row's
                non-wrapping icon group in place of the buttons' own spans,
                with that group's gap between them. */}
            <Box
                component="span"
                onBlur={(event) => {
                    // Only when focus leaves the group, not when it moves between
                    // its buttons.
                    if (
                        !(event.relatedTarget instanceof Node) ||
                        !event.currentTarget.contains(event.relatedTarget)
                    ) {
                        setFocused(false);
                    }
                }}
                onFocus={() => {
                    // Keyboard focus only: a mouse click focuses the button too,
                    // and so does the focus MUI restores when the category dialog
                    // closes after a click on Cancel. Neither may keep the buttons
                    // shown once the pointer has left.
                    if (lastInputWasKeyboard) {
                        setFocused(true);
                    }
                }}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                sx={{
                    display: "inline-flex",
                    flexShrink: 0,
                    gap: 0.5,
                    position: "relative",
                }}
            >
                <Box
                    component="span"
                    sx={{
                        display: "inline-flex",
                        gap: 0.5,
                        opacity: covered ? 0 : 1,
                    }}
                >
                    {compatible.map((downloader) => {
                        const failed = failedTo.includes(downloader.name);
                        // The failure is part of the name so a screen reader
                        // announces it on the button, not only in the toast.
                        const label = failed
                            ? `Send to ${downloader.name} (last send failed)`
                            : `Send to ${downloader.name}`;
                        const busy = sendingTo === downloader.name;
                        const spinning = spinningFor === downloader.name;
                        return (
                            <Tooltip
                                // Repeats the accessible name verbatim, like the
                                // direct-download icon beside it, so the visible and
                                // the announced label never diverge.
                                key={downloader.name}
                                title={label}
                            >
                                {/* The span is MUI's documented wrapper for a tooltip
                            whose child can be disabled -- a disabled button
                            fires no pointer events, so without it the tooltip
                            would neither open nor be reachable while a send is
                            in flight. It carries the `flexShrink: 0` because
                            it, not the button, is the flex item of the row's
                            non-wrapping icon group (see `ResultRow`). */}
                                <Box
                                    component="span"
                                    sx={{display: "inline-flex", flexShrink: 0}}
                                >
                                    <IconButton
                                        aria-busy={
                                            spinning ? "true" : undefined
                                        }
                                        aria-label={label}
                                        data-downloader={downloader.name}
                                        data-testid="result-send-to-downloader"
                                        disabled={busy}
                                        onClick={() => void start(downloader)}
                                        size="small"
                                        sx={{flexShrink: 0}}
                                    >
                                        {/* Legacy swapped the icon for a spinner
                                            (`nzb-spinning`) while the category
                                            fetch or the send ran: adding to
                                            Torbox can take a while. */}
                                        {spinning ? (
                                            <CircularProgress
                                                data-testid="result-send-to-downloader-spinner"
                                                size={DOWNLOADER_ICON_SIZE}
                                            />
                                        ) : failed ? (
                                            <ErrorOutlineIcon
                                                color="error"
                                                data-testid="result-send-to-downloader-error"
                                                sx={{
                                                    fontSize:
                                                        DOWNLOADER_ICON_SIZE,
                                                }}
                                            />
                                        ) : (
                                            <DownloaderIcon
                                                downloader={downloader}
                                            />
                                        )}
                                    </IconButton>
                                </Box>
                            </Tooltip>
                        );
                    })}
                </Box>
                {covered && (
                    // One checkmark centred over all the buttons, however many
                    // there are. It takes no pointer events, so the hover lands on
                    // the wrapper and a click on the buttons beneath.
                    <Box
                        component="span"
                        sx={{
                            alignItems: "center",
                            display: "flex",
                            inset: 0,
                            justifyContent: "center",
                            pointerEvents: "none",
                            position: "absolute",
                        }}
                    >
                        <DownloadedMark />
                    </Box>
                )}
            </Box>
            {/* Outside the hover/focus span on purpose: React bubbles events
                from a portal through the component tree, so a dialog inside
                it would count the pointer and focus on the dialog as being on
                the buttons, and they would stay shown after it closes. */}
            {picking !== undefined && (
                <SendCategoryDialog
                    categories={picking.categories}
                    downloaderName={picking.downloader.name}
                    onCancel={() => setPicking(undefined)}
                    onPick={(category) => {
                        const {downloader} = picking;
                        setPicking(undefined);
                        void send(downloader, category);
                    }}
                    open
                />
            )}
        </>
    );
}

/**
 * The downloaded marker. `titleAccess` gives the glyph `role="img"` and the
 * accessible name "Downloaded", the name the old chip carried as its text.
 */
function DownloadedMark() {
    return (
        <CheckIcon color="success" fontSize="small" titleAccess="Downloaded" />
    );
}
