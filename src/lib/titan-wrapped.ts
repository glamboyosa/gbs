import type { TitanWrapped } from "@/server/titan";

export const wrappedCards = ["year", "strength", "lifts", "running", "walking", "gym"] as const;
export type WrappedCardName = (typeof wrappedCards)[number];

export const activityColors = { strength: "#e85d20", run: "#258568", walk: "#6d64bf" } as const;

const strengthBit = 1;
const runBit = 2;
const walkBit = 4;

const dayMs = 86_400_000;

/** Days in a year: 365, or 366 in a leap year. */
const daysInYear = (year: string) => (Date.UTC(Number(year) + 1, 0, 1) - Date.UTC(Number(year), 0, 1)) / dayMs;

/**
 * Places every day of the year on a grid with one column per Monday-to-Sunday week, as calendars
 * of a year in review usually do. Days after `through` have no activity yet.
 *
 * @param {TitanWrapped} wrapped - The stored Wrapped.
 * @returns The grid's column count and one cell per day of the year.
 */
export const yearGrid = (wrapped: TitanWrapped) => {
  // getUTCDay counts Sunday as 0; the grid starts its weeks on Monday.
  const offset = (new Date(`${wrapped.year}-01-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const total = daysInYear(wrapped.year);
  const cells = Array.from({ length: total }, (_, index) => {
    const value = index < wrapped.days.length ? Number(wrapped.days[index]) : null;
    return { column: Math.floor((index + offset) / 7), row: (index + offset) % 7, value };
  });
  const months = Array.from({ length: 12 }, (_, month) => {
    const index = (Date.UTC(Number(wrapped.year), month, 1) - Date.UTC(Number(wrapped.year), 0, 1)) / dayMs;
    return { month, column: Math.floor((index + offset) / 7) };
  });
  return { columns: Math.floor((total - 1 + offset) / 7) + 1, cells, months };
};

/** The colour a grid day takes: lifting first, then running, then walking. */
export const dayColor = (value: number) =>
  value & strengthBit ? activityColors.strength : value & runBit ? activityColors.run : value & walkBit ? activityColors.walk : null;

/** How many recorded days include each activity. */
export const activityDays = (days: string) => {
  const counts = { strength: 0, run: 0, walk: 0 };
  for (const day of days) {
    const value = Number(day);
    if (value & strengthBit) counts.strength += 1;
    if (value & runBit) counts.run += 1;
    if (value & walkBit) counts.walk += 1;
  }
  return counts;
};

/** Strength days in each column of the year grid, up to `through`. */
export const strengthByWeek = (wrapped: TitanWrapped) => {
  const { columns, cells } = yearGrid(wrapped);
  const weeks = Array.from({ length: columns }, () => 0);
  for (const cell of cells) if (cell.value !== null && cell.value & strengthBit) weeks[cell.column] += 1;
  const recordedColumns = cells.filter((cell) => cell.value !== null).at(-1)?.column ?? -1;
  return weeks.slice(0, recordedColumns + 1);
};

const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const monthName = (month: number) => months[month - 1];
export const shortMonthName = (month: number) => months[month - 1].slice(0, 3);
export const weekdayName = (weekday: number) => weekdays[weekday - 1];

export const formatNumber = (value: number, fractionDigits = 0) =>
  value.toLocaleString("en-GB", { maximumFractionDigits: fractionDigits });

/** Kilometres with one decimal under 100 km, where the tenth still matters. */
export const formatKm = (km: number) => formatNumber(km, km < 100 ? 1 : 0);

export const formatHours = (minutes: number) => formatNumber(Math.round(minutes / 60));

/** "10 Sep" for a YYYY-MM-DD date. Intl writes "Sept" in en-GB, which reads oddly beside "Jun". */
export const formatDay = (date: string) => `${Number(date.slice(8))} ${shortMonthName(Number(date.slice(5, 7)))}`;

/** Minutes per kilometre as m:ss, or null with no distance. */
export const formatPace = (minutes: number, km: number) => {
  if (km <= 0) return null;
  const seconds = Math.round((minutes / km) * 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** Whether the Wrapped covers the whole year, so cards can drop "so far". */
export const coversWholeYear = (wrapped: TitanWrapped) => wrapped.through === `${wrapped.year}-12-31`;
