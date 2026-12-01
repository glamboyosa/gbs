import assert from "node:assert/strict";
import test from "node:test";

import { averageTitanSteps, parseTitanBackup, parseTitanSummary, readTitanSummary, saveTitanBackup, saveTitanSummary, type TitanSummary } from "./titan.ts";

const summary = (overrides: Partial<TitanSummary> = {}): TitanSummary => ({
  version: 1,
  generatedAt: "2026-12-01T09:00:00.000Z",
  timeZone: "Europe/London",
  latestSession: {
    id: "titan-2026-11-30",
    date: "2026-11-30",
    name: "Chest + Triceps",
    sets: 13,
    volumeKg: 4280,
    completedAt: "2026-11-30T19:42:10.000Z",
  },
  days: [{ date: "2026-11-30", strength: true, run: false, walk: true, steps: 10432 }],
  ...overrides,
});

/** Redis with the two Lua scripts played out in JavaScript, keyed the same way. */
const fakeStore = () => {
  const values = new Map<string, string>();
  return {
    values,
    eval: async (script: string, keys: string[], args: unknown[]) => {
      if (script.includes("generatedAt")) {
        const current = values.get(keys[0]);
        if (current && JSON.parse(current).generatedAt >= String(args[0])) return 0;
        values.set(keys[0], String(args[1]));
        return 1;
      }
      const revision = Number(values.get(keys[1]) ?? 0);
      if (revision !== Number(args[0])) return -1;
      values.set(keys[0], String(args[1]));
      values.set(keys[1], String(revision + 1));
      return revision + 1;
    },
    mget: async () => [],
  };
};

test("accepts a well-formed summary and drops unknown fields", () => {
  const parsed = parseTitanSummary({ ...summary(), extra: "nope", latestSession: { ...summary().latestSession, sets: 13, route: [1, 2] } });
  assert.deepEqual(parsed, summary());
});

test("reads a day from an older Titan build without walks or steps", () => {
  const parsed = parseTitanSummary({ ...summary(), days: [{ date: "2026-11-30", strength: true, run: false }] });
  assert.deepEqual(parsed?.days, [{ date: "2026-11-30", strength: true, run: false, walk: false, steps: null }]);
});

test("accepts a summary with no lifting session yet", () => {
  assert.deepEqual(parseTitanSummary(summary({ latestSession: null })), summary({ latestSession: null }));
});

test("rejects malformed summaries", () => {
  assert.equal(parseTitanSummary(null), null);
  assert.equal(parseTitanSummary({ ...summary(), version: 2 }), null);
  assert.equal(parseTitanSummary({ ...summary(), generatedAt: "yesterday" }), null);
  assert.equal(parseTitanSummary({ ...summary(), days: [{ date: "2026-11-30", strength: "yes", run: false }] }), null);
  assert.equal(parseTitanSummary({ ...summary(), days: [{ date: "2026-11-30", strength: true, run: false, steps: -5 }] }), null);
  assert.equal(parseTitanSummary({ ...summary(), latestSession: { ...summary().latestSession, sets: 0 } }), null);
  assert.equal(parseTitanSummary({ ...summary(), latestSession: { ...summary().latestSession, volumeKg: -1 } }), null);
  assert.equal(parseTitanSummary({ ...summary(), days: Array.from({ length: 32 }, () => ({ date: "2026-11-30", strength: true, run: true })) }), null);
});

test("keeps the newer summary when an older upload arrives late", async () => {
  const store = fakeStore();
  assert.equal(await saveTitanSummary(summary({ generatedAt: "2026-12-01T09:00:00.000Z" }), store as never), "saved");
  assert.equal(await saveTitanSummary(summary({ generatedAt: "2026-12-01T08:59:00.000Z", latestSession: null }), store as never), "older");
  assert.equal(JSON.parse(store.values.get("titan_summary_v1")!).latestSession.id, "titan-2026-11-30");
});

test("accepts a backup's outer shape and rejects bad rows or oversized bodies", () => {
  const backup = {
    app: "titan",
    schemaVersion: 8,
    exportedAt: "2026-12-01T09:00:00.000Z",
    tables: { set_logs: { columns: ["date", "weight_kg", "rir"], rows: [["2026-11-30", 60, null]] } },
  };
  assert.deepEqual(parseTitanBackup(backup, 200), backup);
  assert.equal(parseTitanBackup({ ...backup, app: "other" }, 200), null);
  assert.equal(parseTitanBackup({ ...backup, tables: { set_logs: { columns: ["date"], rows: [[{ a: 1 }]] } } }, 200), null);
  assert.equal(parseTitanBackup({ ...backup, tables: { set_logs: { columns: ["date", "reps"], rows: [["2026-11-30"]] } } }, 200), null);
  assert.equal(parseTitanBackup({ ...backup, tables: { set_logs: [{ date: "2026-11-30" }] } }, 200), null);
  assert.equal(parseTitanBackup({ ...backup, tables: { set_logs: { columns: ["date", "date"], rows: [["a", "b"]] } } }, 200), null);
  assert.equal(parseTitanBackup(backup, 2_000_000), null);
});

test("saves a backup only on top of the revision the phone merged", async () => {
  const store = fakeStore();
  const backup = { app: "titan" as const, schemaVersion: 6, exportedAt: "2026-12-01T09:00:00.000Z", tables: {} };
  assert.deepEqual(await saveTitanBackup(backup, 0, store as never), { status: "saved", revision: 1 });
  assert.deepEqual(await saveTitanBackup(backup, 0, store as never), { status: "stale" });
  assert.deepEqual(await saveTitanBackup(backup, 1, store as never), { status: "saved", revision: 2 });
  assert.deepEqual(await saveTitanBackup(backup, "1", store as never), { status: "invalid" });
});

test("reads only the public Titan summary and handles missing or invalid data", async () => {
  const keys: string[][] = [];
  let value: unknown = summary();
  const store = {
    mget: async (...requested: string[]) => {
      keys.push(requested);
      return [value];
    },
  };
  assert.deepEqual(await readTitanSummary(store as never), summary());
  assert.deepEqual(keys, [["titan_summary_v1"]]);
  value = null;
  assert.equal(await readTitanSummary(store as never), null);
  value = { version: 99 };
  assert.equal(await readTitanSummary(store as never), null);
  assert.equal(await readTitanSummary(null), null);
  value = summary({ timeZone: "invalid-zone" });
  await assert.rejects(readTitanSummary(store as never), RangeError);
});


test("averages only recorded steps from the seven complete days, including recorded zeroes", () => {
  const day = (date: string, steps: number | null): TitanSummary["days"][number] => ({ date, steps, strength: false, run: false, walk: false });
  assert.deepEqual(averageTitanSteps([
    day("2026-11-23", 99000),
    day("2026-11-24", 3000),
    day("2026-11-25", null),
    day("2026-11-26", 0),
    day("2026-11-30", 6000),
    day("2026-12-01", 50000),
    day("2026-12-02", 50000),
  ], "2026-12-01"), { average: 3000, days: 3 });
  assert.equal(averageTitanSteps([], "2026-12-01"), null);
  assert.equal(averageTitanSteps([day("2026-11-30", null)], "2026-12-01"), null);
  assert.deepEqual(averageTitanSteps([day("2026-12-31", 8000)], "2027-01-01"), { average: 8000, days: 1 });
});
