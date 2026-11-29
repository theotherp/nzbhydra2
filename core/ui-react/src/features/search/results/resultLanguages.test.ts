import {describe, expect, it} from "vitest";

import {
    hasLanguageInfo,
    languagesToDisplayFromSafeConfig,
    languageSummary,
    languageSummaryText,
    matchesLanguageFilter,
} from "./resultLanguages";
import {defaultFilters, languageFiltersWithin} from "./resultTable";

const result = {
    searchResultId: "1",
    title: "Title",
    indexer: "Indexer",
    category: "Movies",
};

describe("resultLanguages", () => {
    it("should read the configured languages from the safe config", () => {
        expect(
            languagesToDisplayFromSafeConfig({
                searching: {languagesToDisplay: ["English", "", 3, "German"]},
            }),
        ).toEqual(["English", "German"]);
        expect(languagesToDisplayFromSafeConfig({searching: {}})).toEqual([]);
        expect(languagesToDisplayFromSafeConfig(undefined)).toEqual([]);
    });

    it("should know whether a result carries any language", () => {
        expect(hasLanguageInfo(result)).toBe(false);
        expect(
            hasLanguageInfo({
                ...result,
                audioLanguages: [],
                subtitleLanguages: [],
            }),
        ).toBe(false);
        expect(
            hasLanguageInfo({...result, subtitleLanguages: ["English"]}),
        ).toBe(true);
    });

    it("should summarize unknown, matching and non-matching languages", () => {
        expect(languageSummary(undefined, ["English"])).toEqual({
            kind: "unknown",
        });
        expect(languageSummary([], [])).toEqual({kind: "unknown"});
        expect(languageSummary(["English", "French"], [])).toEqual({
            kind: "match",
            languages: ["English", "French"],
        });
        expect(
            languageSummary(
                ["English", "French", "German"],
                ["german", "French"],
            ),
        ).toEqual({kind: "match", languages: ["French", "German"]});
        expect(languageSummary(["Italian", "Greek"], ["English"])).toEqual({
            kind: "noMatch",
            others: 2,
        });
    });

    it("should describe a summary as text", () => {
        expect(languageSummaryText({kind: "unknown"})).toBe(
            "not provided by indexer",
        );
        expect(
            languageSummaryText({
                kind: "match",
                languages: ["English", "German"],
            }),
        ).toBe("English, German");
        expect(languageSummaryText({kind: "noMatch", others: 1})).toBe(
            "none of your languages (1 other)",
        );
        expect(languageSummaryText({kind: "noMatch", others: 3})).toBe(
            "none of your languages (3 others)",
        );
    });

    it("should filter by any selected language, ignoring case", () => {
        expect(matchesLanguageFilter(undefined, [])).toBe(true);
        expect(matchesLanguageFilter(["German"], [])).toBe(true);
        expect(matchesLanguageFilter(undefined, ["English"])).toBe(false);
        expect(matchesLanguageFilter(["German"], ["English"])).toBe(false);
        expect(matchesLanguageFilter(["German", "english"], ["English"])).toBe(
            true,
        );
    });

    it("should drop selected languages that are no longer offered", () => {
        const filters = {
            ...defaultFilters([], []),
            audioLanguages: ["English", "German"],
            subtitleLanguages: ["French"],
        };
        expect(languageFiltersWithin(filters, ["english", "French"])).toEqual({
            ...filters,
            audioLanguages: ["English"],
            subtitleLanguages: ["French"],
        });
        expect(languageFiltersWithin(filters, [])).toEqual({
            ...filters,
            audioLanguages: [],
            subtitleLanguages: [],
        });
        expect(
            languageFiltersWithin(filters, ["English", "German", "French"]),
        ).toBe(filters);
    });
});
