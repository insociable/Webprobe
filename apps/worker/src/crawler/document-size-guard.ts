import type { Page } from "playwright";
import { DEFAULT_MAX_DOCUMENT_BYTES } from "./config.js";

export type DocumentSizeGuard = {
  exceeded: () => boolean;
  receivedBytes: () => number;
  close: () => Promise<void>;
};

export async function watchMainDocumentSize(
  page: Page,
  maxBytes = DEFAULT_MAX_DOCUMENT_BYTES,
): Promise<DocumentSizeGuard> {
  let received = 0;
  let exceeded = false;
  let documentRequestId: string | null = null;
  let closed = false;

  const context = page.context?.();
  if (!context || typeof context.newCDPSession !== "function") {
    return {
      exceeded: () => false,
      receivedBytes: () => 0,
      close: async () => undefined,
    };
  }

  try {
    const session = await context.newCDPSession(page);
    await session.send("Network.enable");
    await session.send("Page.enable").catch(() => undefined);
    session.on("Network.responseReceived", (event) => {
      if (event.type === "Document") {
        documentRequestId = event.requestId;
        received = 0;
        exceeded = false;
      }
    });
    session.on("Network.dataReceived", (event) => {
      if (closed || event.requestId !== documentRequestId) return;
      received += event.dataLength || event.encodedDataLength || 0;
      if (received > maxBytes) {
        exceeded = true;
        void session.send("Page.stopLoading").catch(() => undefined);
      }
    });
    return {
      exceeded: () => exceeded,
      receivedBytes: () => received,
      close: async () => {
        closed = true;
        await session.detach().catch(() => undefined);
      },
    };
  } catch {
    return {
      exceeded: () => false,
      receivedBytes: () => 0,
      close: async () => undefined,
    };
  }
}
