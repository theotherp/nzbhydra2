import {describe, expect, it, vi} from "vitest";

import {ApiTransport} from "../../../api/transport";
import type {
    DialogContextValue,
    PromptResult,
} from "../../../components/dialogs/dialogs";
import type {ToastContextValue} from "../../../components/toasts/toasts";
import {runSendFlow} from "./sendFlow";

const results = [
    {searchResultId: "1", title: "A", indexer: "Mock", category: "Movies"},
];

function jsonResponse(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        headers: {"Content-Type": "application/json"},
    });
}

function setUp(check: unknown, promptResult: PromptResult) {
    const fetchImplementation = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("internalapi/downloadcheck")) {
            return Promise.resolve(jsonResponse(check));
        }
        if (url.endsWith("/abort")) {
            return Promise.resolve(new Response(null, {status: 200}));
        }
        return Promise.resolve(jsonResponse({successful: true, addedIds: [1]}));
    });
    const dialogs: DialogContextValue = {
        confirm: vi.fn(),
        prompt: vi.fn().mockResolvedValue(promptResult),
    };
    const toasts: ToastContextValue = {showToast: vi.fn()};
    const busy: boolean[] = [];
    const run = () =>
        runSendFlow({
            category: null,
            dialogs,
            downloader: {name: "SAB", defaultCategory: "movies"},
            onBusyChange: (value) => busy.push(value),
            results,
            toasts,
            transport: new ApiTransport("/", fetchImplementation),
        });
    return {busy, dialogs, fetchImplementation, run};
}

function addRequestBody(fetchImplementation: ReturnType<typeof vi.fn>) {
    const call = fetchImplementation.mock.calls.find(([url]) =>
        String(url).endsWith("addNzbs"),
    );
    return call === undefined
        ? undefined
        : (JSON.parse(String((call[1] as RequestInit).body)) as Record<
              string,
              unknown
          >);
}

describe("runSendFlow", () => {
    it("should name each finding's result and show identical lines once", async () => {
        const finding = {
            resultTitle: "The.Matrix.1999.1080p",
            message: "The Matrix (1999) is already on disk",
        };
        const {dialogs, fetchImplementation, run} = setUp(
            {
                checkId: "check-1",
                findings: [
                    finding,
                    finding,
                    {
                        resultTitle: null,
                        message: "A movie was downloaded recently",
                    },
                ],
            },
            {result: "confirmed", value: "4K"},
        );

        await expect(run()).resolves.toMatchObject({status: "sent"});

        expect(dialogs.prompt).toHaveBeenCalledWith(
            expect.objectContaining({
                details: [
                    "The.Matrix.1999.1080p: The Matrix (1999) is already on disk",
                    "A movie was downloaded recently",
                ],
            }),
        );
        expect(addRequestBody(fetchImplementation)).toMatchObject({
            checkId: "check-1",
            reason: "4K",
        });
    });

    it("should send without asking when the check found nothing", async () => {
        const {dialogs, fetchImplementation, run} = setUp(
            {checkId: null, findings: []},
            {result: "cancelled"},
        );

        await expect(run()).resolves.toMatchObject({status: "sent"});

        expect(dialogs.prompt).not.toHaveBeenCalled();
        expect(addRequestBody(fetchImplementation)).toMatchObject({
            checkId: null,
            reason: null,
        });
    });

    it("should not ask without a check id the answer could be sent with", async () => {
        const {dialogs, run} = setUp(
            {checkId: null, findings: [{message: "On disk"}]},
            {result: "cancelled"},
        );

        await expect(run()).resolves.toMatchObject({status: "sent"});

        expect(dialogs.prompt).not.toHaveBeenCalled();
    });

    it("should not ask about a check id without findings", async () => {
        const {dialogs, run} = setUp(
            {checkId: "check-1", findings: []},
            {result: "cancelled"},
        );

        await expect(run()).resolves.toMatchObject({status: "sent"});

        expect(dialogs.prompt).not.toHaveBeenCalled();
    });

    it("should abort the check and send nothing when the prompt is cancelled", async () => {
        const {fetchImplementation, run} = setUp(
            {checkId: "check-1", findings: [{message: "On disk"}]},
            {result: "cancelled"},
        );

        await expect(run()).resolves.toEqual({status: "cancelled"});

        expect(addRequestBody(fetchImplementation)).toBeUndefined();
        expect(
            fetchImplementation.mock.calls.some(([url]) =>
                String(url).endsWith("internalapi/downloadcheck/check-1/abort"),
            ),
        ).toBe(true);
    });

    it("should be busy during the check and the send but not while asking", async () => {
        const {busy, dialogs, run} = setUp(
            {checkId: "check-1", findings: [{message: "On disk"}]},
            {result: "confirmed", value: "reason"},
        );
        let busyWhileAsking: boolean | undefined;
        vi.mocked(dialogs.prompt).mockImplementation(() => {
            busyWhileAsking = busy.at(-1);
            return Promise.resolve({result: "confirmed", value: "reason"});
        });

        await run();

        expect(busy).toEqual([true, false, true, false]);
        expect(busyWhileAsking).toBe(false);
    });
});
