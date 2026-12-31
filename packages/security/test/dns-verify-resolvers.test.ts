import { describe, expect, it } from "vitest";
import {
  parseDnsVerifyResolvers,
  resolveTxtWithPublicResolvers,
} from "../src/index.js";

describe("public DNS verification resolvers", () => {
  it("parses and validates configured resolver IPs", () => {
    expect(parseDnsVerifyResolvers({})).toEqual([
      "1.1.1.1",
      "1.0.0.1",
      "8.8.8.8",
      "9.9.9.9",
    ]);
    expect(
      parseDnsVerifyResolvers({
        WEBPROBE_DNS_VERIFY_RESOLVERS: "1.1.1.1, 8.8.8.8",
      }),
    ).toEqual(["1.1.1.1", "8.8.8.8"]);
    expect(() =>
      parseDnsVerifyResolvers({
        WEBPROBE_DNS_VERIFY_RESOLVERS: "dns.google",
      }),
    ).toThrow();
  });

  it("treats a match from any public resolver as success", async () => {
    const records = await resolveTxtWithPublicResolvers(
      "_agency-monitor.example",
      {
        servers: ["1.1.1.1", "8.8.8.8"],
        queryServer: async (server) => {
          if (server === "8.8.8.8") return [["agency-monitor=token"]];
          throw Object.assign(new Error("nx"), { code: "ENOTFOUND" });
        },
      },
    );
    expect(records).toEqual([["agency-monitor=token"]]);
  });

  it("falls back to the system resolver only when every public resolver errors", async () => {
    const records = await resolveTxtWithPublicResolvers(
      "_agency-monitor.example",
      {
        servers: ["1.1.1.1", "8.8.8.8"],
        queryServer: async () => {
          throw Object.assign(new Error("timeout"), { code: "ETIMEOUT" });
        },
        systemLookup: async () => [["from-system"]],
      },
    );
    expect(records).toEqual([["from-system"]]);
  });

  it("falls back after public timeouts within the overall budget", async () => {
    const started = Date.now();
    const records = await resolveTxtWithPublicResolvers(
      "_agency-monitor.example",
      {
        servers: ["1.1.1.1"],
        timeoutMs: 30,
        queryServer: async () => {
          await new Promise((resolve) => setTimeout(resolve, 80));
          throw Object.assign(new Error("timeout"), { code: "ETIMEOUT" });
        },
        systemLookup: async () => [["from-fallback"]],
      },
    );
    expect(records).toEqual([["from-fallback"]]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("does not fall back on NXDOMAIN", async () => {
    await expect(
      resolveTxtWithPublicResolvers("_agency-monitor.example", {
        servers: ["1.1.1.1", "8.8.8.8"],
        queryServer: async () => {
          throw Object.assign(new Error("nx"), { code: "ENOTFOUND" });
        },
        systemLookup: async () => [["should-not-run"]],
      }),
    ).rejects.toMatchObject({ code: "ENOTFOUND" });
  });
});
