import { describe, expect, it } from "vitest";
import { legalPagesEnabled } from "../legal-pages";

describe("legal pages flag", () => {
  it("stays disabled unless the server flag is explicitly 1", () => {
    expect(legalPagesEnabled({})).toBe(false);
    expect(legalPagesEnabled({ WEBPROBE_LEGAL_PAGES_ENABLED: "0" })).toBe(
      false,
    );
    expect(legalPagesEnabled({ WEBPROBE_LEGAL_PAGES_ENABLED: "true" })).toBe(
      false,
    );
    expect(legalPagesEnabled({ WEBPROBE_LEGAL_PAGES_ENABLED: "1" })).toBe(true);
  });
});
