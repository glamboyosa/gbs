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
