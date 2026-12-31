import type { Page } from "playwright";
import { DEFAULT_MAX_DOCUMENT_BYTES } from "./config.js";

export class DocumentTooLargeError extends Error {
  constructor() {
    super("Document too large");
    this.name = "DocumentTooLargeError";
  }
}

export function isDocumentTooLargeError(error: unknown): boolean {
  return (
    error instanceof DocumentTooLargeError ||
    (error instanceof Error && error.name === "DocumentTooLargeError")
  );
}

export type DocumentSizeGuard = {
  exceeded: () => boolean;
  receivedBytes: () => number;
  beginNavigation: () => number;
  waitUntilExceeded: (generation: number) => Promise<void>;
  close: () => Promise<void>;
};

type FrameTreeResult = {
  frameTree?: { frame?: { id?: string } };
};

export async function watchMainDocumentSize(
  page: Page,
  maxBytes = DEFAULT_MAX_DOCUMENT_BYTES,
): Promise<DocumentSizeGuard> {
  let received = 0;
  let exceeded = false;
  let documentRequestId: string | null = null;
  let mainFrameId: string | null = null;
  let generation = 0;
  let closed = false;
  const waiters: Array<{ generation: number; resolve: () => void }> = [];

  const notifyExceeded = () => {
    exceeded = true;
    for (const waiter of waiters.splice(0)) {
      if (waiter.generation === generation) waiter.resolve();
    }
  };

  const noop: DocumentSizeGuard = {
    exceeded: () => false,
    receivedBytes: () => 0,
    beginNavigation: () => {
      generation += 1;
      return generation;
    },
    waitUntilExceeded: () => new Promise(() => undefined),
    close: async () => undefined,
  };

  const context = page.context?.();
  if (!context || typeof context.newCDPSession !== "function") {
    return noop;
  }

  try {
    const session = await context.newCDPSession(page);
    await session.send("Network.enable");
    await session.send("Page.enable").catch(() => undefined);
    try {
      const tree = (await session.send("Page.getFrameTree")) as FrameTreeResult;
      mainFrameId = tree.frameTree?.frame?.id ?? null;
    } catch {
      mainFrameId = null;
    }
    session.on("Page.frameNavigated", (event) => {
      const frame = (event as { frame?: { id?: string; parentId?: string } })
        .frame;
      if (frame?.id && !frame.parentId) {
        mainFrameId = frame.id;
      }
    });
    session.on("Network.responseReceived", (event) => {
      if (closed || event.type !== "Document") return;
      if (mainFrameId && event.frameId && event.frameId !== mainFrameId) {
        return;
      }
      if (exceeded) return;
      documentRequestId = event.requestId;
      received = 0;
    });
    session.on("Network.dataReceived", (event) => {
      if (closed || event.requestId !== documentRequestId) return;
      received += event.dataLength || event.encodedDataLength || 0;
      if (received > maxBytes && !exceeded) {
        notifyExceeded();
        void session.send("Page.stopLoading").catch(() => undefined);
      }
    });
    return {
      exceeded: () => exceeded,
      receivedBytes: () => received,
      beginNavigation: () => {
        generation += 1;
        received = 0;
        exceeded = false;
        documentRequestId = null;
        return generation;
      },
      waitUntilExceeded: (expectedGeneration) => {
        if (exceeded && expectedGeneration === generation) {
          return Promise.resolve();
        }
        return new Promise((resolve) => {
          waiters.push({ generation: expectedGeneration, resolve });
        });
      },
      close: async () => {
        closed = true;
        await session.detach().catch(() => undefined);
      },
    };
  } catch {
    return noop;
  }
}
