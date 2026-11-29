import type {SearchResult} from "../../../api/search";
import {isRecord} from "./storedChoices";

/**
 * #1131: the audio and subtitle languages of search results, as shown by the
 * "Show languages" display option's icon and filtered by the refine
 * sidebar's language sections.
 *
 * The backend normalizes both the results' languages and the configured
 * `searching.languagesToDisplay` to English language names
 * (`LanguageNormalizer`), so comparing them only has to ignore case.
 */

/** What one result's tooltip says about one kind of language. */
export type LanguageSummary =
    // The indexer sent no languages of this kind.
    | {kind: "unknown"}
    // The languages to list: the configured ones the result has, or every
    // one it has while none are configured.
    | {kind: "match"; languages: string[]}
    // The result has languages of this kind, but none of the configured ones.
    | {kind: "noMatch"; others: number};

/**
 * The safe config's `searching.languagesToDisplay`
 * (`SafeSearchingConfig`), already normalized by the backend. Anything that
 * is not a non-blank string is dropped.
 */
export function languagesToDisplayFromSafeConfig(value: unknown): string[] {
    if (
        !isRecord(value) ||
        !isRecord(value.searching) ||
        !Array.isArray(value.searching.languagesToDisplay)
    ) {
        return [];
    }
    return value.searching.languagesToDisplay.filter(
        (entry): entry is string =>
            typeof entry === "string" && entry.trim() !== "",
    );
}

export function hasLanguageInfo(result: SearchResult): boolean {
    return (
        (result.audioLanguages?.length ?? 0) > 0 ||
        (result.subtitleLanguages?.length ?? 0) > 0
    );
}

export function languageSummary(
    languages: string[] | undefined,
    configured: string[],
): LanguageSummary {
    if (languages === undefined || languages.length === 0) {
        return {kind: "unknown"};
    }
    if (configured.length === 0) {
        return {kind: "match", languages};
    }
    const wanted = new Set(configured.map(lowerCase));
    const matching = languages.filter((language) =>
        wanted.has(lowerCase(language)),
    );
    return matching.length > 0
        ? {kind: "match", languages: matching}
        : {kind: "noMatch", others: languages.length};
}

/** The tooltip line for one summary, after its "Audio:"/"Subtitles:" label. */
export function languageSummaryText(summary: LanguageSummary): string {
    switch (summary.kind) {
        case "unknown":
            return "not provided by indexer";
        case "match":
            return summary.languages.join(", ");
        case "noMatch":
            return summary.others === 1
                ? "none of your languages (1 other)"
                : `none of your languages (${summary.others} others)`;
    }
}

/**
 * Whether a result passes one language filter. Nothing selected filters
 * nothing; otherwise the result needs at least one of the selected languages,
 * so a result whose indexer sent no languages of this kind is hidden.
 */
export function matchesLanguageFilter(
    languages: string[] | undefined,
    selected: string[],
): boolean {
    if (selected.length === 0) {
        return true;
    }
    const wanted = new Set(selected.map(lowerCase));
    return (languages ?? []).some((language) =>
        wanted.has(lowerCase(language)),
    );
}

function lowerCase(value: string): string {
    return value.toLocaleLowerCase();
}
