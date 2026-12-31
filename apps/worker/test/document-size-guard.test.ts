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
            if (method === "Page.getFrameTree") {
              return { frameTree: { frame: { id: "main" } } };
            }
            return {};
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
      frameId: "main",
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

  it("ignores iframe documents so a large main document still trips the limit", async () => {
    const handlers = new Map<
      string,
      (event: Record<string, unknown>) => void
    >();
    const page = {
      context: () => ({
        newCDPSession: async () => ({
          send: async (method: string) => {
            if (method === "Page.getFrameTree") {
              return { frameTree: { frame: { id: "main" } } };
            }
            return {};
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
      requestId: "main-doc",
      frameId: "main",
    });
    handlers.get("Network.dataReceived")?.({
      requestId: "main-doc",
      dataLength: 10,
      encodedDataLength: 10,
    });
    handlers.get("Network.responseReceived")?.({
      type: "Document",
      requestId: "iframe-doc",
      frameId: "iframe",
    });
    handlers.get("Network.dataReceived")?.({
      requestId: "iframe-doc",
      dataLength: 100,
      encodedDataLength: 100,
    });
    expect(guard.exceeded()).toBe(false);
    expect(guard.receivedBytes()).toBe(10);
    handlers.get("Network.dataReceived")?.({
      requestId: "main-doc",
      dataLength: 10,
      encodedDataLength: 10,
    });
    expect(guard.exceeded()).toBe(true);
    expect(guard.receivedBytes()).toBe(20);
    await guard.close();
  });
});
