import { describe, expect, it } from "vitest";
import { safeInternalPath } from "../safe-internal-path";

describe("safeInternalPath", () => {
  it("accepts invitation return paths and rejects open redirects", () => {
    expect(safeInternalPath("/invitations/accepter?jeton=abc")).toBe(
      "/invitations/accepter?jeton=abc",
    );
    expect(safeInternalPath("https://evil.example")).toBeNull();
    expect(safeInternalPath("//evil.example")).toBeNull();
    expect(safeInternalPath("/\\evil")).toBeNull();
    expect(safeInternalPath("/sign-in")).toBeNull();
  });
});
