import type { Clock } from "./types.ts";

export const defaultClock: Clock = () => new Date();

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function toLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
}

export function computeNextReviewDate(now: Date): string {
  const nextLocal = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
  );
  return toLocalIsoDate(nextLocal);
}

export function isValidIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function parseIsoCalendarDateUtc(isoDate: string): Date {
  const [yearStr, monthStr, dayStr] = isoDate.split("-");
  return new Date(
    Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)),
  );
}

export function formatReviewDateShortEs(isoDate: string): string {
  if (!isValidIsoCalendarDate(isoDate)) {
    return isoDate;
  }
  return new Intl.DateTimeFormat("es-MX", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(parseIsoCalendarDateUtc(isoDate));
}

export function formatReviewDateEs(isoDate: string): string {
  if (!isValidIsoCalendarDate(isoDate)) {
    return isoDate;
  }
  return new Intl.DateTimeFormat("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(parseIsoCalendarDateUtc(isoDate));
}

export function describeReviewDayLabel(dueDate: string, now: Date): string {
  const tomorrow = computeNextReviewDate(now);
  if (dueDate === tomorrow) {
    return `Mañana · ${formatReviewDateShortEs(dueDate)}`;
  }
  const today = toLocalIsoDate(now);
  if (dueDate === today) {
    return `Hoy · ${formatReviewDateShortEs(dueDate)}`;
  }
  if (dueDate < today) {
    return `Pendiente · ${formatReviewDateShortEs(dueDate)}`;
  }
  return formatReviewDateEs(dueDate);
}
