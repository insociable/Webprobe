import { Readable } from "node:stream";

export async function readBoundedStream(
  stream: Readable,
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let receivedBytes = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    receivedBytes += buffer.length;
    if (receivedBytes > maxBytes) {
      stream.destroy();
      const error = new Error(
        "Response body exceeds configured limit",
      ) as NodeJS.ErrnoException;
      error.code = "ERR_RESPONSE_TOO_LARGE";
      throw error;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}
