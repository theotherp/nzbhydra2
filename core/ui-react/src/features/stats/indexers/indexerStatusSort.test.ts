import {describe, expect, it} from "vitest";

import type {IndexerStatus} from "../../../api/stats/indexerStatuses";
import {nextSort, sortStatuses} from "./indexerStatusSort";

const now = new Date("2025-01-01T12:00:00Z");

function names(statuses: IndexerStatus[]): string[] {
    return statuses.map((status) => status.indexer);
}

describe("indexer status sorting", () => {
    it("should list indexers needing attention first by default", () => {
        const statuses: IndexerStatus[] = [
            {indexer: "user off", state: "DISABLED_USER"},
            {indexer: "healthy b", state: "ENABLED"},
            {
                indexer: "Healthy a",
                state: "ENABLED",
                apiHits: 4,
                apiHitLimit: 5,
            },
            {
                indexer: "api limit",
                state: "ENABLED",
                apiHits: 5,
                apiHitLimit: 5,
            },
            {
                indexer: "download limit",
                state: "ENABLED",
                downloadHits: 2,
                downloadHitLimit: 2,
            },
            {indexer: "vip", state: "ENABLED", vipExpirationDate: "2025-01-03"},
            {
                indexer: "lifetime",
                state: "ENABLED",
                vipExpirationDate: "Lifetime",
            },
            {indexer: "temporary", state: "DISABLED_SYSTEM_TEMPORARY"},
            {indexer: "broken", state: "DISABLED_SYSTEM"},
        ];
        expect(names(sortStatuses(statuses, null, "UTC", now))).toEqual([
            "broken",
            "temporary",
            "api limit",
            "download limit",
            "vip",
            "Healthy a",
            "healthy b",
            "lifetime",
            "user off",
        ]);
    });

    it("should sort a column both ways, keep empty values last, and break ties by name", () => {
        const statuses: IndexerStatus[] = [
            {indexer: "none", state: "ENABLED"},
            {indexer: "b", state: "ENABLED", apiHits: 3},
            {indexer: "a", state: "ENABLED", apiHits: 3},
            {indexer: "c", state: "ENABLED", apiHits: 10},
        ];
        const asc = {column: "apiHits", direction: "asc"} as const;
        const desc = {column: "apiHits", direction: "desc"} as const;
        expect(names(sortStatuses(statuses, asc, "UTC", now))).toEqual([
            "a",
            "b",
            "c",
            "none",
        ]);
        expect(names(sortStatuses(statuses, desc, "UTC", now))).toEqual([
            "c",
            "a",
            "b",
            "none",
        ]);
    });

    it("should sort by the earliest reset and put lifetime VIP after dates", () => {
        const statuses: IndexerStatus[] = [
            {
                indexer: "late",
                state: "ENABLED",
                apiResetTime: "2025-01-05T00:00:00Z",
                vipExpirationDate: "Lifetime",
            },
            {
                indexer: "early",
                state: "ENABLED",
                apiResetTime: "2025-01-09T00:00:00Z",
                downloadResetTime: "2025-01-02T00:00:00Z",
                vipExpirationDate: "2026-01-01",
            },
        ];
        expect(
            names(
                sortStatuses(
                    statuses,
                    {column: "nextHit", direction: "asc"},
                    "UTC",
                    now,
                ),
            ),
        ).toEqual(["early", "late"]);
        expect(
            names(
                sortStatuses(
                    statuses,
                    {column: "vipExpiry", direction: "asc"},
                    "UTC",
                    now,
                ),
            ),
        ).toEqual(["early", "late"]);
    });

    it("should cycle ascending, descending, then back to the default order", () => {
        const asc = nextSort(null, "indexer");
        expect(asc).toEqual({column: "indexer", direction: "asc"});
        const desc = nextSort(asc, "indexer");
        expect(desc).toEqual({column: "indexer", direction: "desc"});
        expect(nextSort(desc, "indexer")).toBeNull();
        expect(nextSort(desc, "state")).toEqual({
            column: "state",
            direction: "asc",
        });
    });
});
