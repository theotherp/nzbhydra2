import type {IndexerStatus} from "../../../api/stats/indexerStatuses";
import {parseServerDateTime} from "../../../domain/date-time/dateTime";
import {vipWarning} from "./vipWarning";

export type IndexerStatusColumn =
    | "indexer"
    | "state"
    | "disabledUntil"
    | "lastError"
    | "apiHits"
    | "downloadHits"
    | "nextHit"
    | "vipExpiry";

/** `null` is the default, attention-based order rather than a column. */
export type IndexerStatusSort = {
    column: IndexerStatusColumn;
    direction: "asc" | "desc";
} | null;

/**
 * Header clicks cycle a column ascending, then descending, then back to the
 * default order; clicking another column starts it ascending.
 */
export function nextSort(
    current: IndexerStatusSort,
    column: IndexerStatusColumn,
): IndexerStatusSort {
    if (current?.column !== column) return {column, direction: "asc"};
    return current.direction === "asc" ? {column, direction: "desc"} : null;
}

export function sortStatuses(
    statuses: IndexerStatus[],
    sort: IndexerStatusSort,
    timeZone: string | null,
    now = new Date(),
): IndexerStatus[] {
    const sorted = [...statuses];
    if (!sort) {
        return sorted.sort(
            (left, right) =>
                attentionRank(left, timeZone, now) -
                    attentionRank(right, timeZone, now) || byName(left, right),
        );
    }
    const key = sortKeys[sort.column];
    const sign = sort.direction === "asc" ? 1 : -1;
    return sorted.sort((left, right) => {
        const leftKey = key(left, timeZone);
        const rightKey = key(right, timeZone);
        // Rows without a value stay at the bottom in either direction, so a
        // descending sort does not open with a screenful of blank cells.
        if (leftKey === undefined || rightKey === undefined) {
            if (leftKey !== rightKey) return leftKey === undefined ? 1 : -1;
            return byName(left, right);
        }
        return sign * compareKeys(leftKey, rightKey) || byName(left, right);
    });
}

/**
 * The default order puts what needs the user first: indexers the system
 * disabled for good (they need fixing), then those it disabled for a while,
 * then enabled ones with a problem looming (an exhausted hit limit or a VIP
 * expiry), then healthy ones, and the ones the user switched off last.
 */
function attentionRank(
    status: IndexerStatus,
    timeZone: string | null,
    now: Date,
): number {
    switch (status.state) {
        case "DISABLED_SYSTEM":
            return 0;
        case "DISABLED_SYSTEM_TEMPORARY":
            return 1;
        case "ENABLED":
            return hasWarning(status, timeZone, now) ? 2 : 3;
        case "DISABLED_USER":
            return 4;
    }
}

function hasWarning(
    status: IndexerStatus,
    timeZone: string | null,
    now: Date,
): boolean {
    return (
        limitReached(status.apiHits, status.apiHitLimit) ||
        limitReached(status.downloadHits, status.downloadHitLimit) ||
        (!!status.vipExpirationDate &&
            vipWarning(status.vipExpirationDate, timeZone, now) !== undefined)
    );
}

function limitReached(
    hits: number | null | undefined,
    maximum: number | null | undefined,
): boolean {
    return hits != null && maximum != null && hits >= maximum;
}

type SortKey = number | string | undefined;

const STATE_ORDER: IndexerStatus["state"][] = [
    "ENABLED",
    "DISABLED_SYSTEM_TEMPORARY",
    "DISABLED_SYSTEM",
    "DISABLED_USER",
];

const sortKeys: Record<
    IndexerStatusColumn,
    (status: IndexerStatus, timeZone: string | null) => SortKey
> = {
    indexer: (status) => status.indexer,
    state: (status) => STATE_ORDER.indexOf(status.state),
    disabledUntil: (status, timeZone) =>
        status.state === "DISABLED_SYSTEM_TEMPORARY"
            ? time(status.disabledUntil, timeZone)
            : undefined,
    lastError: (status) => status.lastError || undefined,
    apiHits: (status) => status.apiHits ?? undefined,
    downloadHits: (status) => status.downloadHits ?? undefined,
    nextHit: (status, timeZone) => {
        const times = [
            time(status.apiResetTime, timeZone),
            time(status.downloadResetTime, timeZone),
        ].filter((value): value is number => value !== undefined);
        return times.length ? Math.min(...times) : undefined;
    },
    // ISO dates sort lexically; "Lifetime" sorts after every date.
    vipExpiry: (status) =>
        status.vipExpirationDate === "Lifetime"
            ? "9999-12-31"
            : status.vipExpirationDate || undefined,
};

function time(
    value: IndexerStatus["disabledUntil"],
    timeZone: string | null,
): number | undefined {
    return parseServerDateTime(value, timeZone)?.getTime();
}

function compareKeys(left: number | string, right: number | string): number {
    if (typeof left === "number" && typeof right === "number")
        return left - right;
    return String(left).localeCompare(String(right), undefined, {
        sensitivity: "base",
    });
}

function byName(left: IndexerStatus, right: IndexerStatus): number {
    return left.indexer.localeCompare(right.indexer, undefined, {
        sensitivity: "base",
    });
}
