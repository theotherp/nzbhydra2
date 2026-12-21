import type {DialogContextValue} from "../../../components/dialogs/dialogs";
import type {ToastContextValue} from "../../../components/toasts/toasts";
import type {ApiTransport} from "../../../api/transport";
import type {SearchResult} from "../../../api/search";
import {
    abortDownloadCheck,
    addFilesRequest,
    checkDownload,
    configuredDefaultCategory,
    sendToDownloader,
    type ActionResponse,
    type Downloader,
} from "../../../domain/downloads/actions";

/**
 * What one send attempt ended as. `failed` means the user has already been
 * told why (every failure path below raises its own toast); `cancelled` means
 * the download check's confirmation was dismissed, which sends nothing and says
 * nothing.
 */
export type SendOutcome =
    | {status: "sent"; response: ActionResponse}
    | {status: "cancelled"}
    | {status: "failed"};

/**
 * The one "send these results to this downloader" flow, shared by the bulk
 * action bar (`DownloadActions`) and the per-row send buttons FM-186 restored
 * from legacy's `addable-nzb` (`SendToDownloaderButtons`).
 *
 * It is deliberately *not* a hook: `DownloadActions` already holds a dialog and
 * a toast context of its own, and the row control resolves both from context
 * itself, so passing them in keeps this a plain function both can call and both
 * can be tested through.
 *
 * The steps are legacy's `NzbDownloadService.download` order, which the bulk
 * bar has implemented since FM-114 and which is preserved here verbatim:
 *
 * 1. run the download check with `category: null` -- it asks only whether
 *    the results were downloaded before or are already on disk, so the
 *    resolved category is attached afterwards, for the add request alone;
 * 2. on findings, ask for a reason; a cancelled prompt sends nothing and
 *    tells the server, the reason and the check's id go with the add request;
 * 3. resolve the category: the caller's explicit choice, else the downloader's
 *    configured default, else `null`. Never resolved on the server, which
 *    special-cases only the three sentinel strings and forwards anything else,
 *    `null` included, unchanged;
 * 4. `addNzbs`, and report a failure the same way for both callers.
 *
 * What each caller keeps for itself is what genuinely differs: the bulk bar
 * toasts one summary and marks every `addedIds` row, while a row's button
 * marks only its own result -- and only when that id actually came back.
 */
export async function runSendFlow({
    category,
    dialogs,
    downloader,
    onBusyChange,
    results,
    toasts,
    transport,
}: {
    /**
     * The user's explicit category choice, or `null` for "unset".
     *
     * The two meanings share one value, which line 96 resolves as "unset":
     * `null` falls back to the downloader's configured default. That is safe
     * only because the one caller that can mean "explicitly no category" --
     * `SendToDownloaderButtons`' picker -- opens exclusively for a downloader
     * that *has* no configured default, so the fallback resolves to `null`
     * again. A caller that asks for a category when a default exists (legacy's
     * `alwaysAsk`, were it ever migrated) would need a third value here to
     * tell "no category" from "use the default".
     */
    category: string | null;
    dialogs: DialogContextValue;
    downloader: Downloader;
    /**
     * Raised around the download check and around the add request, but not
     * while the check's prompt waits for the user.
     */
    onBusyChange?: (busy: boolean) => void;
    results: SearchResult[];
    toasts: ToastContextValue;
    transport: ApiTransport;
}): Promise<SendOutcome> {
    const request = addFilesRequest(downloader, results, null, null);
    let check;
    // The check may take a few seconds when Sonarr or Radarr are asked, so it
    // is shown as busy too -- but not while the prompt below waits for the
    // user.
    onBusyChange?.(true);
    try {
        check = await checkDownload(transport, request);
    } catch {
        toasts.showToast({
            severity: "error",
            message: "Unable to check the results before sending them.",
        });
        return {status: "failed"};
    } finally {
        onBusyChange?.(false);
    }
    if (check.checkId !== null && check.findings.length > 0) {
        const answer = await dialogs.prompt({
            title: "Already downloaded",
            message:
                "The selected results may already have been downloaded. Enter a reason to send them anyway.",
            details: findingLines(check.findings),
            inputLabel: "Reason",
            confirmLabel: "Send anyway",
        });
        if (answer.result === "cancelled") {
            // Only tells the server the user aborted; nothing for them to see
            // if that fails.
            void abortDownloadCheck(transport, check.checkId).catch(
                () => undefined,
            );
            return {status: "cancelled"};
        }
        request.reason = answer.value;
        request.checkId = check.checkId;
    }
    request.category = category ?? configuredDefaultCategory(downloader);
    onBusyChange?.(true);
    try {
        const response = await sendToDownloader(transport, request);
        if (!response.successful) {
            toasts.showToast({
                severity: "error",
                message: response.message ?? "The download action failed.",
            });
            return {status: "failed"};
        }
        return {status: "sent", response};
    } catch {
        toasts.showToast({
            severity: "error",
            message: "Unable to complete the download action.",
        });
        return {status: "failed"};
    } finally {
        onBusyChange?.(false);
    }
}

/**
 * One line per finding, naming the result it is about. Two releases of the
 * same movie produce the same line, which is shown once.
 */
function findingLines(
    findings: {resultTitle: string | null; message: string}[],
): string[] {
    const lines = findings.map((finding) =>
        finding.resultTitle === null
            ? finding.message
            : `${finding.resultTitle}: ${finding.message}`,
    );
    return [...new Set(lines)];
}
