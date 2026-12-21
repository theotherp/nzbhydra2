import {z} from "zod";
import type {SearchResult} from "../../api/search";
import {ApiTransport} from "../../api/transport";

export type Downloader = {
    name: string;
    enabled?: boolean;
    defaultCategory?: string | null;
    downloadType?: string;
    downloaderType?: string;
    iconCssClass?: string | null;
};
export type AddFilesRequest = {
    downloaderName: string;
    searchResults: Array<{
        searchResultId: string;
        originalCategory?: string;
        mappedCategory: string;
    }>;
    category: string | null;
    reason: string | null;
    /** Set when the user confirmed sending after a download check. */
    checkId: string | null;
};
// FM-128: every download action's `addedIds`/`missedIds` is a
// `Collection<Long>` of search-result ids server-side
// (`AddNzbsResponse.java:23`, `SaveOrSendResultsResponse.java:22`,
// `FileZipResponse.java:22`), and those ids are 64-bit hashes -- a live one is
// `-4934754469460477069`. Zod 4's `.int()` bounds integers by
// `Number.MAX_SAFE_INTEGER`, so it rejected every real response and turned
// each successful bulk action into a `MalformedDownloadResponseError` the UI
// reported as "Unable to complete the download action.". Integrality is still
// checked here, without the safe-range bound `.int()` adds; a non-integer
// (and a non-number) is still rejected.
const resultIdSchema = z
    .number()
    .refine(Number.isInteger, {message: "Expected an integer result id"});
const actionResponseSchema = z.object({
    successful: z.boolean(),
    message: z
        .string()
        .nullish()
        .transform((value) => value ?? undefined),
    addedIds: z
        .array(resultIdSchema)
        .nullish()
        .transform((value) => value ?? []),
    missedIds: z
        .array(resultIdSchema)
        .nullish()
        .transform((value) => value ?? []),
    invalidIds: z
        .array(z.string())
        .nullish()
        .transform((value) => value ?? []),
});
const categoriesSchema = z.array(z.string().min(1));
const infohashesSchema = z.array(z.string());
const downloadCheckSchema = z.object({
    checkId: z
        .string()
        .min(1)
        .nullish()
        .transform((value) => value ?? null),
    findings: z
        .array(
            z.object({
                resultTitle: z
                    .string()
                    .min(1)
                    .nullish()
                    .transform((value) => value ?? null),
                message: z.string().min(1),
            }),
        )
        .nullish()
        .transform((value) => value ?? []),
});
export type DownloadCheck = z.infer<typeof downloadCheckSchema>;
const zipResponseSchema = actionResponseSchema
    .extend({
        zipFilepath: z
            .string()
            .min(1)
            .nullish()
            .transform((value) => value ?? undefined),
    })
    .superRefine((response, context) => {
        if (response.successful && !response.zipFilepath) {
            context.addIssue({
                code: "custom",
                message:
                    "A successful ZIP preparation response requires a ZIP file path",
            });
        }
    });

export type ActionResponse = z.infer<typeof actionResponseSchema>;

export class MalformedDownloadResponseError extends Error {
    constructor() {
        super("The download service returned an invalid response");
    }
}

function validate<T>(schema: z.ZodType<T>, response: unknown): T {
    const parsed = schema.safeParse(response);
    if (!parsed.success) {
        throw new MalformedDownloadResponseError();
    }
    return parsed.data;
}

export function downloadId(result: SearchResult): string {
    return result.downloadId ?? result.searchResultId;
}

// Download-history rows (F-HISTORY-DOWNLOADS) reuse the search-results
// direct-download action against their embedded, already-downloaded search
// result rather than a live search result; only the fields the direct
// action reads (identifier, download type) are populated.
export function historyDownloadResult(searchResult: {
    id: string;
    title: string;
    downloadType?: string;
}): SearchResult {
    return {
        searchResultId: searchResult.id,
        title: searchResult.title,
        indexer: "",
        category: "",
        downloadType: searchResult.downloadType,
    };
}

export function addFilesRequest(
    downloader: Downloader,
    results: SearchResult[],
    category: string | null,
    reason: string | null,
): AddFilesRequest {
    return {
        downloaderName: downloader.name,
        category,
        reason,
        checkId: null,
        searchResults: results.map((result) => ({
            searchResultId: downloadId(result),
            originalCategory: result.originalCategory,
            mappedCategory: result.category,
        })),
    };
}

export function configuredDownloaders(safeConfig: unknown): Downloader[] {
    const downloading =
        record(safeConfig) && record(safeConfig.downloading)
            ? safeConfig.downloading
            : undefined;
    const downloaders =
        downloading && Array.isArray(downloading.downloaders)
            ? downloading.downloaders
            : [];
    return downloaders
        .filter(record)
        .filter(
            (value) => value.enabled === true && typeof value.name === "string",
        )
        .map((value) => value as Downloader);
}

const FONT_AWESOME_STYLES: Record<string, string> = {
    fa: "fa",
    fas: "fa",
    "fa-solid": "fa",
    far: "far",
    "fa-regular": "far",
    fab: "fab",
    "fa-brands": "fab",
};

/**
 * The Font Awesome 5 classes for a downloader's configured `iconCssClass`, or
 * `null` when it has none. Legacy accepted a bare icon name ("film") as well
 * as one with its `fa-`/`fa ` prefix, and users copy names from the Font
 * Awesome site in whatever form it shows them ("fa-solid fa-film", "fab
 * fa-github"), so the style token is kept when there is one and the icon name
 * is the last remaining token. The default style is `fa`, which the v4 shims
 * also resolve for Font Awesome 4.7 names that version 5 renamed.
 */
export function downloaderIconClassName(downloader: Downloader): string | null {
    const tokens = (downloader.iconCssClass ?? "").trim().split(/\s+/);
    const style =
        tokens.map((token) => FONT_AWESOME_STYLES[token]).find(Boolean) ?? "fa";
    const name = tokens
        .filter((token) => FONT_AWESOME_STYLES[token] === undefined)
        .pop()
        ?.replace(/^fa-/, "");
    return name ? `${style} fa-${name}` : null;
}

/**
 * The downloader's configured default category, or `null` when it has none.
 * An unconfigured `defaultCategory` reaches the UI as `undefined` (the Java
 * field has no initializer) or as `""`; both mean "no default", and both must
 * send `null` rather than an empty category. FM-114.
 *
 * FM-186 moved this here from `features/search/results/DownloadActions.tsx`,
 * unchanged: the bulk bar and the per-row send control both resolve a
 * category with it, so it is downloader domain logic rather than one
 * component's private helper.
 */
export function configuredDefaultCategory(
    downloader: Downloader,
): string | null {
    return downloader.defaultCategory ? downloader.defaultCategory : null;
}

/**
 * Whether one result can be sent to one downloader at all.
 *
 * Legacy's `addable-nzbs.js` filtered the row's downloader list with the same
 * two rules, and the bulk bar has enforced them since FM-159: a TORBOX result
 * goes only to a TORBOX downloader, and a torrent goes to no downloader at all
 * (torrents are saved or sent by `saveOrSendTorrents` instead). #1136 lets a
 * torrent go to a TORBOX downloader as well. Moved here by
 * FM-186 with its semantics untouched, for the same reason as
 * `configuredDefaultCategory` above.
 */
export function isCompatibleWithDownloader(
    result: SearchResult,
    downloader: Downloader,
): boolean {
    if (result.downloadType === "TORBOX") {
        return downloader.downloaderType === "TORBOX";
    }
    if (result.downloadType === "TORRENT") {
        // #1136: Torbox takes torrents (the backend uploads the .torrent or
        // sends the magnet link); usenet downloaders do not.
        return downloader.downloaderType === "TORBOX";
    }
    return true;
}

export function downloadSettings(safeConfig: unknown): {
    saveNzbs: boolean;
    saveTorrents: boolean;
    sendMagnets: boolean;
    zip: boolean;
} {
    const downloading =
        record(safeConfig) && record(safeConfig.downloading)
            ? safeConfig.downloading
            : {};
    return {
        saveNzbs:
            typeof downloading.saveNzbsTo === "string" &&
            downloading.saveNzbsTo.length > 0,
        saveTorrents:
            typeof downloading.saveTorrentsTo === "string" &&
            downloading.saveTorrentsTo.length > 0,
        sendMagnets: downloading.sendMagnetLinks === true,
        // FM-197: a server-built ZIP needs proxied downloads, matching
        // legacy's `allowZipDownload` (`search-results-controller.js:19`
        // at `3ce28441e^`). The browser-local "show the button" preference
        // is a separate gate; see `useResultDisplayChoices`'s
        // `showZipButton`.
        zip: downloading.fileDownloadAccessType === "PROXY",
    };
}

export async function categories(
    transport: ApiTransport,
    downloader: Downloader,
): Promise<string[]> {
    return validate(
        categoriesSchema,
        await transport.request<unknown>(
            `internalapi/downloader/${encodeURIComponent(downloader.name)}/categories`,
        ),
    );
}

/**
 * #1136: which of the given torrent infohashes the downloader has cached, so
 * adding them makes the files available at once. Only Torbox caches; the
 * backend answers with none for any other downloader.
 */
export async function cachedInfohashes(
    transport: ApiTransport,
    downloader: Downloader,
    infohashes: string[],
): Promise<string[]> {
    return validate(
        infohashesSchema,
        await transport.request<unknown>(
            `internalapi/downloader/${encodeURIComponent(downloader.name)}/checkCached`,
            {method: "POST", json: infohashes},
        ),
    );
}

/**
 * Asks the server whether the results should be sent without asking the user.
 * Findings (a movie downloaded recently, a release already on disk) come with a
 * `checkId`, which the confirmed `addNzbs` request or the abort must carry.
 */
export async function checkDownload(
    transport: ApiTransport,
    request: AddFilesRequest,
): Promise<DownloadCheck> {
    const response = await transport.request<unknown>(
        "internalapi/downloadcheck",
        {method: "PUT", json: request},
    );
    return validate(downloadCheckSchema, response);
}

export async function abortDownloadCheck(
    transport: ApiTransport,
    checkId: string,
): Promise<void> {
    await transport.request<unknown>(
        `internalapi/downloadcheck/${encodeURIComponent(checkId)}/abort`,
        {method: "PUT"},
    );
}

export async function sendToDownloader(
    transport: ApiTransport,
    request: AddFilesRequest,
): Promise<ActionResponse> {
    return validate(
        actionResponseSchema,
        await transport.request<unknown>("internalapi/downloader/addNzbs", {
            method: "PUT",
            json: request,
        }),
    );
}

export async function saveNzbs(
    transport: ApiTransport,
    results: SearchResult[],
): Promise<ActionResponse> {
    return validate(
        actionResponseSchema,
        await transport.request<unknown>("internalapi/saveNzbsToBlackhole", {
            method: "PUT",
            json: results.map(downloadId),
        }),
    );
}

export async function saveOrSendTorrents(
    transport: ApiTransport,
    results: SearchResult[],
): Promise<ActionResponse> {
    return validate(
        actionResponseSchema,
        await transport.request<unknown>("internalapi/saveOrSendTorrents", {
            method: "PUT",
            json: results.map(downloadId),
        }),
    );
}

export async function prepareZip(
    transport: ApiTransport,
    results: SearchResult[],
): Promise<ActionResponse & {zipFilepath?: string}> {
    return validate(
        zipResponseSchema,
        await transport.request<unknown>("internalapi/nzbzip", {
            method: "POST",
            json: results.map(downloadId),
        }),
    );
}

export async function downloadZip(
    transport: ApiTransport,
    zipFilepath: string,
): Promise<Blob> {
    // The endpoint binds the raw request body to a `String` and compares it
    // with the ZIP's absolute path, so the path must go unquoted. Sending it
    // as JSON wrapped it in quotes (and escaped Windows backslashes), no path
    // matched and every ZIP download failed. See #1104.
    return transport.requestBlob("internalapi/nzbzipDownload", {
        method: "POST",
        body: zipFilepath,
        headers: {"Content-Type": "text/plain;charset=UTF-8"},
    });
}

function record(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}
