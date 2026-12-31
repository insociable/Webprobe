export type CsvSeparator = ";" | ",";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function csvSeparatorFromParam(
  raw: string | null | undefined,
): CsvSeparator {
  return raw === "," || raw === "virgule" ? "," : ";";
}

export function sanitizeCsvCell(value: string): string {
  if (FORMULA_PREFIX.test(value)) {
    return `'${value}`;
  }
  return value;
}

export function encodeCsvCell(value: string, separator: CsvSeparator): string {
  const sanitized = sanitizeCsvCell(value);
  if (
    sanitized.includes('"') ||
    sanitized.includes("\n") ||
    sanitized.includes("\r") ||
    sanitized.includes(separator)
  ) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

export function buildCsvDocument(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string>>,
  separator: CsvSeparator = ";",
): string {
  const lines = [
    headers.map((header) => encodeCsvCell(header, separator)).join(separator),
    ...rows.map((row) =>
      row.map((cell) => encodeCsvCell(cell, separator)).join(separator),
    ),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
