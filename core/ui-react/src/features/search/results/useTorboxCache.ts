import {useEffect, useMemo, useRef, useState} from "react";

import type {SearchResult} from "../../../api/search";
import type {ApiTransport} from "../../../api/transport";
import {
    cachedInfohashes,
    type Downloader,
} from "../../../domain/downloads/actions";

const NONE: ReadonlySet<string> = new Set();

/**
 * #1136: the infohashes of the loaded torrent results that the first enabled
 * Torbox downloader has cached, so the rows can mark them. Empty while no
 * Torbox downloader is enabled or the check fails: a missing mark only means
 * "not known to be cached", so a failure needs no message of its own.
 *
 * Every hash is asked about once per downloader. Loading more results asks
 * only about the new ones, which keeps a "Load all" from repeating the check
 * for everything already on screen.
 */
export function useTorboxCache(
    transport: ApiTransport,
    downloaders: Downloader[],
    results: SearchResult[],
): ReadonlySet<string> {
    const torbox = downloaders.find(
        (downloader) => downloader.downloaderType === "TORBOX",
    );
    const torboxName = torbox?.name;
    // A string key, so the effect below runs only when the set of hashes
    // changes and not on every new `results` array.
    const hashesKey = useMemo(
        () =>
            [
                ...new Set(
                    results.flatMap((result) =>
                        result.infohash === undefined ? [] : [result.infohash],
                    ),
                ),
            ]
                .sort()
                .join(","),
        [results],
    );
    const [cached, setCached] = useState<{
        downloader: string;
        hashes: ReadonlySet<string>;
    }>();
    const asked = useRef<{downloader?: string; hashes: Set<string>}>({
        hashes: new Set(),
    });
    useEffect(() => {
        if (torboxName === undefined || hashesKey === "") {
            return;
        }
        if (asked.current.downloader !== torboxName) {
            asked.current = {downloader: torboxName, hashes: new Set()};
        }
        const askedHashes = asked.current.hashes;
        const toAsk = hashesKey
            .split(",")
            .filter((hash) => !askedHashes.has(hash));
        if (toAsk.length === 0) {
            return;
        }
        toAsk.forEach((hash) => askedHashes.add(hash));
        // No cleanup: an answer arriving after more results were loaded is
        // still right for the hashes it was asked about, so it is kept. Only
        // a switch to another Torbox downloader makes it stale.
        cachedInfohashes(transport, {name: torboxName}, toAsk)
            .then((found) => {
                if (
                    found.length === 0 ||
                    asked.current.downloader !== torboxName
                ) {
                    return;
                }
                setCached((previous) => ({
                    downloader: torboxName,
                    hashes: new Set([
                        ...(previous?.downloader === torboxName
                            ? previous.hashes
                            : []),
                        ...found,
                    ]),
                }));
            })
            .catch(() => {
                // Asked again with the next change of hashes, not in a loop.
                toAsk.forEach((hash) => askedHashes.delete(hash));
            });
    }, [hashesKey, torboxName, transport]);
    return cached !== undefined && cached.downloader === torboxName
        ? cached.hashes
        : NONE;
}
