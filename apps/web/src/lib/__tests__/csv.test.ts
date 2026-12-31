import { describe, expect, it } from "vitest";
import {
  buildCsvDocument,
  csvSeparatorFromParam,
  sanitizeCsvCell,
} from "../csv";

describe("CSV export helpers", () => {
  it("defaults to a French Excel semicolon separator", () => {
    expect(csvSeparatorFromParam(null)).toBe(";");
    expect(csvSeparatorFromParam("virgule")).toBe(",");
  });

  it("prefixes formula-like cells to prevent CSV injection", () => {
    expect(sanitizeCsvCell("=1+1")).toBe("'=1+1");
    expect(sanitizeCsvCell("+cmd")).toBe("'+cmd");
    expect(sanitizeCsvCell("-2")).toBe("'-2");
    expect(sanitizeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeCsvCell("\tsecret")).toBe("'\tsecret");
    expect(sanitizeCsvCell("\rsecret")).toBe("'\rsecret");
    expect(sanitizeCsvCell("titre normal")).toBe("titre normal");
  });

  it("writes a UTF-8 BOM and French headers", () => {
    const csv = buildCsvDocument(
      ["Nom", "URL"],
      [["Site", "https://example.test/"]],
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Nom;URL");
    expect(csv).toContain("Site;https://example.test/");
  });
});
