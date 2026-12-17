import react from "@vitejs/plugin-react";
import {defineConfig} from "vitest/config";

import {devBackendPlugin} from "./vite/devBackend";
import {FailureArtifactReporter} from "./vite/failureArtifactReporter";

export default defineConfig({
    base: process.env.VITE_BASE_PATH ?? "./",
    define: {
        // SockJS still references the Node-style global in its browser bundle.
        global: "globalThis",
    },
    plugins: [react(), devBackendPlugin()],
    server: {
        // Vite's default host "localhost" resolves to ::1 first on this kind
        // of system, so the dev server listened on IPv6 only and
        // http://127.0.0.1:5173 was refused. Binding IPv4 loopback keeps
        // localhost working too, since browsers fall back to 127.0.0.1.
        host: "127.0.0.1",
    },
    build: {
        outDir: process.env.VITE_OUT_DIR ?? "dist",
        emptyOutDir: true,
        // The entry below is pinned to an unhashed name, so a browser has to
        // re-download it on every Hydra release. The `vendor` chunk carved
        // out in `manualChunks` is what keeps that download small: React,
        // MUI core and Emotion change only when a dependency is upgraded, and
        // as a content-hashed chunk they stay cached across releases. That
        // chunk is expected to be well over Vite's default 500 kB warning
        // threshold (~600 kB minified, ~185 kB gzipped); the limit is raised
        // to say so rather than to hide a regression -- an *entry* chunk
        // approaching it again is the signal the default was there to give.
        chunkSizeWarningLimit: 1000,
        rollupOptions: {
            output: {
                manualChunks: (id) =>
                    /node_modules\/(react|react-dom|scheduler|@emotion\/[^/]+|@mui\/(material|system|utils|styled-engine|private-theming|types))\//.test(
                        id,
                    )
                        ? "vendor"
                        : undefined,
                entryFileNames: "assets/[name].js",
                // ADR-0010 (Option A, accepted): pin the entry stylesheet to
                // `assets/index.css` -- unhashed -- so the hand-maintained
                // Thymeleaf shell `core/src/main/resources/templates/react.html`
                // can `<link>` it, mirroring the deliberate `entryFileNames`
                // pin above. Only the entry CSS is special-cased: every other
                // emitted asset (the `@fontsource` font files, any future
                // route-level code-split chunk) keeps Vite's default
                // content-hashed name, which is also what keeps a split chunk
                // from colliding with this pinned name.
                assetFileNames: (asset) =>
                    asset.names.includes("index.css")
                        ? "assets/index.css"
                        : "assets/[name]-[hash][extname]",
            },
        },
    },
    test: {
        environment: "jsdom",
        setupFiles: "./vitest.setup.ts",
        // Vitest's default is 5s per test. The GitHub runner is about five
        // times slower than a developer machine: in run 36306721397 (2026-09-27)
        // a SearchResults test taking ~1.2s locally hit 5.3s and failed, and
        // fourteen others took 2.2-4.5s. 15s leaves room for that runner while
        // a genuinely hanging test still fails quickly.
        testTimeout: 15_000,
        // `default` first, unchanged: every agent and every gate chain reads
        // the console output, so it must keep its current shape. The `json`
        // reporter is additive and writes to a file because this suite fails
        // intermittently -- roughly once in ten to thirteen full runs -- and
        // three separate tasks lost the failing test's name to a truncated
        // pipe before it could be investigated. A file survives scrollback.
        //
        // Both `json`'s `outputFile` and this instance of the custom
        // `FailureArtifactReporter` share the fixed-path problem's fix and
        // its non-fix: `json` still overwrites `test-results/vitest-results.json`
        // every run (unchanged shape -- gate chains that parse it are not
        // touched), but `FailureArtifactReporter` additionally writes a
        // uniquely-named `test-results/vitest-failures-<timestamp>-<suffix>.json`
        // whenever a run has at least one failure, and never deletes an
        // older one -- so a reflexive green re-run can no longer destroy the
        // evidence of the run before it (FM-123).
        reporters: ["default", "json", "junit", new FailureArtifactReporter()],
        outputFile: {
            // Git-ignored via `.gitignore`, mirroring how `tests/system`'s
            // Playwright `test-results/` output is ignored rather than
            // committed.
            json: "test-results/vitest-results.json",
            // Consumed in CI by junit-to-ctrf to feed the ctrf-io/github-test-reporter
            // insights/flaky-rate/slowest/fail-rate report (see frontend-ci.yml).
            junit: "test-results/vitest-junit.xml",
        },
    },
});
