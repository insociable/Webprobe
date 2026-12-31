import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { watchMainDocumentSize } from "../src/crawler/document-size-guard.js";

describe("main document size guard", () => {
  it("aborts the main document once streamed bytes exceed the limit", async () => {
    const handlers = new Map<
      string,
      (event: Record<string, unknown>) => void
    >();
    const sent: string[] = [];
    const page = {
      context: () => ({
        newCDPSession: async () => ({
          send: async (method: string) => {
            sent.push(method);
          },
          on: (
            event: string,
            handler: (payload: Record<string, unknown>) => void,
          ) => {
            handlers.set(event, handler);
          },
          detach: async () => undefined,
        }),
      }),
    } as unknown as Page;

    const guard = await watchMainDocumentSize(page, 16);
    handlers.get("Network.responseReceived")?.({
      type: "Document",
      requestId: "doc-1",
    });
    handlers.get("Network.dataReceived")?.({
      requestId: "doc-1",
      dataLength: 10,
      encodedDataLength: 10,
    });
    expect(guard.exceeded()).toBe(false);
    handlers.get("Network.dataReceived")?.({
      requestId: "doc-1",
      dataLength: 10,
      encodedDataLength: 10,
    });
    expect(guard.exceeded()).toBe(true);
    expect(guard.receivedBytes()).toBe(20);
    expect(sent).toContain("Page.stopLoading");
    await guard.close();
  });
});
