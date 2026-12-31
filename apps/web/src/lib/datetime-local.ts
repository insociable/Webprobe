const DATETIME_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export function parseDatetimeLocalToUtc(
  value: string | null | undefined,
  offsetMinutes: number,
): string | null {
  if (!value?.trim()) return null;
  const match = DATETIME_LOCAL.exec(value.trim());
  if (!match) return null;
  if (!Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > 14 * 60) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const utcMs =
    Date.UTC(year, month - 1, day, hour, minute) + offsetMinutes * 60_000;
  const date = new Date(utcMs);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function timezoneOffsetForDatetimeLocal(value: string): number {
  const match = DATETIME_LOCAL.exec(value.trim());
  if (!match) return new Date().getTimezoneOffset();
  const local = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
  );
  return local.getTimezoneOffset();
}

export function formatUtcToDatetimeLocal(
  iso: string | null,
  offsetMinutes: number,
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - offsetMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
}
