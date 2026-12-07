import { Redis } from "@upstash/redis";

type Store = Pick<Redis, "eval" | "mget">;

/** What the homepage reads: the latest lifting session and a short strip of training days. */
export type TitanSummary = {
  version: 1;
  generatedAt: string;
  timeZone: string;
  latestSession: {
    id: string;
    date: string;
    name: string;
    sets: number;
    volumeKg: number;
    completedAt: string;
  } | null;
  days: { date: string; strength: boolean; run: boolean; walk: boolean; steps: number | null }[];
};

/**
 * A training year in review, computed by Titan. `days` has one digit per day from 1 January to
 * `through`: bit 1 is a strength session, 2 a run and 4 a walk.
 */
export type TitanWrapped = {
  version: 1;
  generatedAt: string;
  year: string;
  through: string;
  activeDays: number;
  days: string;
  strength: {
    days: number;
    minutes: number;
    weeks: number;
    weeksAtThree: number;
    bestMonth: { month: number; days: number } | null;
    favouriteWeekday: number | null;
  };
  lifting: { sets: number; volumeKg: number; since: string } | null;
  /** The heaviest weight logged per exercise this year, heaviest first. `perHand` means the weight of one dumbbell or handle. */
  lifts: { exercise: string; kg: number; reps: number; perHand: boolean }[];
  runs: { count: number; km: number; minutes: number; longestKm: number; minutesByType: { long: number; speed: number; easy: number; untyped: number } };
  walks: { count: number; minutes: number; km: number };
  steps: { total: number; days: number; best: { date: string; steps: number } | null };
  visits: { count: number; byYear: { year: string; visits: number }[] };
};

type Cell = string | number | null;

/**
 * Titan's full history as one phone exported it, shared so every phone ends up with the same data.
 * Each table lists its column names once and its rows as plain arrays, which keeps years of synced
 * activities well under the size cap.
 */
export type TitanBackup = { app: "titan"; schemaVersion: number; exportedAt: string; tables: Record<string, { columns: string[]; rows: Cell[][] }> };

export type SyncWriteResult = { status: "saved"; revision: number } | { status: "stale" } | { status: "invalid" | "unconfigured" };

const summaryKey = "titan_summary_v1";
const backupKey = "titan_sync_backup_v2";
const revisionKey = "titan_sync_revision_v2";
const maxDays = 31;
// Upstash's free plan caps a request at 1 MB. The backup travels inside one as an escaped string,
// which grows it, so this leaves room.
const maxBackupBytes = 750_000;

const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const localDate = /^\d{4}-\d{2}-\d{2}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

const isShortText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isAmount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

const isYear = (value: unknown): value is string => typeof value === "string" && /^\d{4}$/.test(value);

/** A YYYY-MM-DD string naming a real day, so 2026-02-30 fails. */
const isCalendarDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !localDate.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
};

export const configuredStore = (): Store | null => {
  const url = import.meta.env?.UPSTASH_REDIS_REST_URL;
  const token = import.meta.env?.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new Redis({ url, token }) : null;
};

/**
 * Checks a summary from Titan field by field and rebuilds it, so nothing extra reaches Redis.
 *
 * @param {unknown} body - The parsed request body.
 * @returns {TitanSummary | null} The summary, or null when any field is missing or malformed.
 */
export const parseTitanSummary = (body: unknown): TitanSummary | null => {
  if (!isRecord(body) || body.version !== 1) return null;
  const { generatedAt, timeZone, latestSession, days } = body;
  if (typeof generatedAt !== "string" || !isoTime.test(generatedAt)) return null;
  if (!isShortText(timeZone, 64)) return null;
  if (!Array.isArray(days) || days.length > maxDays) return null;

  const parsedDays: TitanSummary["days"] = [];
  for (const day of days) {
    if (!isRecord(day) || typeof day.date !== "string" || !localDate.test(day.date)) return null;
    if (typeof day.strength !== "boolean" || typeof day.run !== "boolean") return null;
    // Walks and steps came later; phones on an older Titan build leave them out.
    const walk = day.walk ?? false;
    const steps = day.steps ?? null;
    if (typeof walk !== "boolean" || (steps !== null && !isCount(steps))) return null;
    parsedDays.push({ date: day.date, strength: day.strength, run: day.run, walk, steps });
  }

  if (latestSession === null) return { version: 1, generatedAt, timeZone, latestSession: null, days: parsedDays };
  if (!isRecord(latestSession)) return null;
  const { id, date, name, sets, volumeKg, completedAt } = latestSession;
  if (!isShortText(id, 64) || typeof date !== "string" || !localDate.test(date) || !isShortText(name, 80)) return null;
  if (!isCount(sets) || sets === 0 || typeof volumeKg !== "number" || !Number.isFinite(volumeKg) || volumeKg < 0) return null;
  if (typeof completedAt !== "string" || !isoTime.test(completedAt)) return null;
  return {
    version: 1,
    generatedAt,
    timeZone,
    latestSession: { id, date, name, sets, volumeKg, completedAt },
    days: parsedDays,
  };
};

/**
 * Checks the backup's outer shape and size. Titan validates every row again when it merges one.
 *
 * @param {unknown} body - The parsed request body.
 * @param {number} bytes - The request body's size.
 * @returns {TitanBackup | null} The backup, or null when it is malformed or too large.
 */
export const parseTitanBackup = (body: unknown, bytes: number): TitanBackup | null => {
  if (bytes > maxBackupBytes || !isRecord(body) || body.app !== "titan") return null;
  if (!isCount(body.schemaVersion) || typeof body.exportedAt !== "string" || !isRecord(body.tables)) return null;
  for (const table of Object.values(body.tables)) {
    if (!isRecord(table) || !Array.isArray(table.columns) || !Array.isArray(table.rows)) return null;
    const { columns, rows } = table;
    if (!columns.every((column) => isShortText(column, 64)) || new Set(columns).size !== columns.length) return null;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== columns.length) return null;
      if (!row.every((cell) => cell === null || typeof cell === "string" || typeof cell === "number")) return null;
    }
  }
  return body as TitanBackup;
};

type Check<T> = (value: unknown) => value is T;

/** Whether a value is a record whose listed fields each pass their check. Other fields are ignored. */
const hasShape = <T,>(value: unknown, checks: { [Key in keyof T]: Check<T[Key]> }): value is T =>
  isRecord(value) && Object.entries(checks).every(([key, check]) => (check as Check<unknown>)(value[key]));

const nullable = <T,>(check: Check<T>): Check<T | null> => (value): value is T | null => value === null || check(value);

const between = (min: number, max: number): Check<number> => (value): value is number => isCount(value) && value >= min && value <= max;

const isBestMonth = (value: unknown): value is { month: number; days: number } => hasShape(value, { month: between(1, 12), days: isCount });
const isBestDay = (value: unknown): value is { date: string; steps: number } => hasShape(value, { date: isCalendarDate, steps: isCount });
const isRunTypes = (value: unknown): value is TitanWrapped["runs"]["minutesByType"] => hasShape(value, { long: isAmount, speed: isAmount, easy: isAmount, untyped: isAmount });
const isLift = (value: unknown): value is TitanWrapped["lifts"][number] =>
  hasShape(value, {
    exercise: (field): field is string => isShortText(field, 80),
    kg: (field): field is number => isAmount(field) && field > 0,
    reps: (field): field is number => isCount(field) && field > 0,
    perHand: (field): field is boolean => typeof field === "boolean",
  });
const isLifts = (value: unknown): value is TitanWrapped["lifts"] => Array.isArray(value) && value.length <= 6 && value.every(isLift);
// A century of gym history is plenty, and the cap keeps the stored value small.
// Years run oldest first with no repeats, which the gym chart relies on.
const isVisitYears = (value: unknown): value is { year: string; visits: number }[] =>
  Array.isArray(value) && value.length <= 100 &&
  value.every((entry, index) => hasShape<{ year: string; visits: number }>(entry, { year: isYear, visits: isCount }) && (index === 0 || entry.year > value[index - 1].year));

/**
 * Checks a Wrapped from Titan against the contract and rebuilds it, so nothing extra reaches Redis.
 *
 * @param {unknown} body - The parsed request body.
 * @returns {TitanWrapped | null} The Wrapped, or null when any field is missing or malformed.
 */
export const parseTitanWrapped = (body: unknown): TitanWrapped | null => {
  if (!isRecord(body) || body.version !== 1) return null;
  const { generatedAt, year, through, activeDays, days, strength, lifting, lifts, runs, walks, steps, visits } = body;
  if (typeof generatedAt !== "string" || !isoTime.test(generatedAt)) return null;
  if (!isYear(year) || !isCalendarDate(through) || !through.startsWith(`${year}-`) || !isCount(activeDays)) return null;
  const dayCount = (Date.parse(`${through}T00:00:00Z`) - Date.parse(`${year}-01-01T00:00:00Z`)) / 86_400_000 + 1;
  if (typeof days !== "string" || days.length !== dayCount || !/^[0-7]*$/.test(days)) return null;
  if (!hasShape<TitanWrapped["strength"]>(strength, { days: isCount, minutes: isAmount, weeks: isCount, weeksAtThree: isCount, bestMonth: nullable(isBestMonth), favouriteWeekday: nullable(between(1, 7)) })) return null;
  if (lifting !== null && !hasShape<NonNullable<TitanWrapped["lifting"]>>(lifting, { sets: isCount, volumeKg: isAmount, since: isCalendarDate })) return null;
  if (!isLifts(lifts)) return null;
  if (!hasShape<TitanWrapped["runs"]>(runs, { count: isCount, km: isAmount, minutes: isAmount, longestKm: isAmount, minutesByType: isRunTypes })) return null;
  if (!hasShape<TitanWrapped["walks"]>(walks, { count: isCount, minutes: isAmount, km: isAmount })) return null;
  if (!hasShape<TitanWrapped["steps"]>(steps, { total: isCount, days: isCount, best: nullable(isBestDay) })) return null;
  if (!hasShape<TitanWrapped["visits"]>(visits, { count: isCount, byYear: isVisitYears })) return null;

  const { bestMonth, favouriteWeekday } = strength;
  const { minutesByType: byType } = runs;
  return {
    version: 1,
    generatedAt,
    year,
    through,
    activeDays,
    days,
    strength: {
      days: strength.days,
      minutes: strength.minutes,
      weeks: strength.weeks,
      weeksAtThree: strength.weeksAtThree,
      bestMonth: bestMonth && { month: bestMonth.month, days: bestMonth.days },
      favouriteWeekday,
    },
    lifting: lifting && { sets: lifting.sets, volumeKg: lifting.volumeKg, since: lifting.since },
    lifts: lifts.map((lift) => ({ exercise: lift.exercise, kg: lift.kg, reps: lift.reps, perHand: lift.perHand })),
    runs: {
      count: runs.count,
      km: runs.km,
      minutes: runs.minutes,
      longestKm: runs.longestKm,
      minutesByType: { long: byType.long, speed: byType.speed, easy: byType.easy, untyped: byType.untyped },
    },
    walks: { count: walks.count, minutes: walks.minutes, km: walks.km },
    steps: { total: steps.total, days: steps.days, best: steps.best && { date: steps.best.date, steps: steps.best.steps } },
    visits: { count: visits.count, byYear: visits.byYear.map((entry) => ({ year: entry.year, visits: entry.visits })) },
  };
};

// Two phones can publish at once. Both scripts run inside Redis, so a slower, older upload never
// replaces a newer one.
const newerSummaryScript = `
local current = redis.call('GET', KEYS[1])
if current and cjson.decode(current).generatedAt >= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
return 1`;

const nextRevisionScript = `
local revision = tonumber(redis.call('GET', KEYS[2]) or '0')
if revision ~= tonumber(ARGV[1]) then return -1 end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('SET', KEYS[2], revision + 1)
return revision + 1`;

/**
 * Stores a summary unless Redis already holds a newer one. A failed write leaves the last summary.
 *
 * @param {TitanSummary} summary - A summary from parseTitanSummary.
 * @param {Store | null} store - Redis, or null when it is not configured.
 * @returns {Promise<"saved" | "older" | "unconfigured">} Whether the summary replaced the stored one.
 */
export const saveTitanSummary = async (summary: TitanSummary, store: Store | null = configuredStore()) => {
  if (!store) return "unconfigured";
  const saved = await store.eval(newerSummaryScript, [summaryKey], [summary.generatedAt, JSON.stringify(summary)]);
  return saved === 1 ? "saved" : "older";
};

const wrappedKey = (year: string) => `titan_wrapped_v1:${year}`;

/**
 * Stores a Wrapped under its year unless Redis already holds a newer one, so past years stay.
 *
 * @param {TitanWrapped} wrapped - A Wrapped from parseTitanWrapped.
 * @param {Store | null} store - Redis, or null when it is not configured.
 * @returns {Promise<"saved" | "older" | "unconfigured">} Whether the Wrapped replaced the stored one.
 */
export const saveTitanWrapped = async (wrapped: TitanWrapped, store: Store | null = configuredStore()) => {
  if (!store) return "unconfigured";
  const saved = await store.eval(newerSummaryScript, [wrappedKey(wrapped.year)], [wrapped.generatedAt, JSON.stringify(wrapped)]);
  return saved === 1 ? "saved" : "older";
};

/**
 * Reads one year's Wrapped.
 *
 * @param {string} year - A four-digit year from the URL.
 * @param {Store | null} store - Redis, or null when it is not configured.
 * @returns {Promise<TitanWrapped | null>} Null when the year is malformed, missing or unreadable.
 */
export const readTitanWrapped = async (year: string, store: Store | null = configuredStore()): Promise<TitanWrapped | null> => {
  if (!store || !isYear(year)) return null;
  const [wrapped] = await store.mget<[unknown]>(wrappedKey(year));
  return parseTitanWrapped(wrapped);
};

/**
 * Reads the shared backup and its revision. A phone sends the revision back with its next upload.
 *
 * @param {Store | null} store - Redis, or null when it is not configured.
 * @returns {Promise<{ revision: number; backup: TitanBackup | null } | null>} Null when Redis is not configured.
 */
export const readTitanBackup = async (store: Store | null = configuredStore()) => {
  if (!store) return null;
  const [backup, revision] = await store.mget<[TitanBackup | null, number | null]>(backupKey, revisionKey);
  return { revision: revision ?? 0, backup };
};

/**
 * Replaces the shared backup if no other phone has uploaded since `baseRevision` was read.
 *
 * @param {TitanBackup} backup - A backup from parseTitanBackup.
 * @param {unknown} baseRevision - The revision the phone merged before uploading.
 * @param {Store | null} store - Redis, or null when it is not configured.
 * @returns {Promise<SyncWriteResult>} The new revision, or "stale" when the phone must merge again.
 */
export const saveTitanBackup = async (backup: TitanBackup, baseRevision: unknown, store: Store | null = configuredStore()): Promise<SyncWriteResult> => {
  if (!store) return { status: "unconfigured" };
  if (!isCount(baseRevision)) return { status: "invalid" };
  const revision = await store.eval(nextRevisionScript, [backupKey, revisionKey], [baseRevision, JSON.stringify(backup)]);
  return revision === -1 ? { status: "stale" } : { status: "saved", revision: revision as number };
};

/** Reads only the public summary; the phone backup stays private. */
export const readTitanSummary = async (store: Store | null = configuredStore()): Promise<TitanSummary | null> => {
  if (!store) return null;
  const [summary] = await store.mget<[unknown]>(summaryKey);
  const parsed = parseTitanSummary(summary);
  if (parsed) new Intl.DateTimeFormat("en-GB", { timeZone: parsed.timeZone });
  return parsed;
};

/** Averages recorded step counts in the seven complete local dates before today. */
export const averageTitanSteps = (days: TitanSummary["days"], today: string) => {
  const start = new Date(`${today}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 7);
  const firstDate = start.toISOString().slice(0, 10);
  const recorded = days.filter((day) => day.date >= firstDate && day.date < today && day.steps !== null);
  return recorded.length ? {
    average: Math.round(recorded.reduce((sum, day) => sum + day.steps!, 0) / recorded.length),
    days: recorded.length,
  } : null;
};
