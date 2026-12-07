import assert from "node:assert/strict";
import test from "node:test";

import type { TitanWrapped } from "../server/titan.ts";
import { activityDays, dayColor, formatKm, formatPace, strengthByWeek, yearGrid } from "./titan-wrapped.ts";

const wrapped = (year: string, days: string) => ({ year, through: `${year}-01-${String(days.length).padStart(2, "0")}`, days }) as TitanWrapped;

test("lays a year out in Monday-to-Sunday columns", () => {
  // 1 January 2025 was a Wednesday, so it sits in the third row of the first column.
  const grid = yearGrid(wrapped("2025", "1234567"));
  assert.equal(grid.cells.length, 365);
  assert.deepEqual(grid.cells[0], { column: 0, row: 2, value: 1 });
  assert.deepEqual(grid.cells[5], { column: 1, row: 0, value: 6 });
  assert.deepEqual(grid.cells[7], { column: 1, row: 2, value: null });
  assert.equal(grid.columns, 53);
  assert.deepEqual(grid.months[1], { month: 1, column: 4 });
});

test("gives a leap year that starts on a Sunday its 54th column", () => {
  // 2040 starts on a Sunday and has 366 days, so 31 December lands on a Monday.
  const grid = yearGrid(wrapped("2040", "0"));
  assert.equal(grid.cells.length, 366);
  assert.equal(grid.columns, 54);
  assert.deepEqual(grid.cells.at(-1), { column: 53, row: 0, value: null });
});

test("colours a day by lifting, then running, then walking", () => {
  assert.equal(dayColor(0), null);
  assert.equal(dayColor(7), dayColor(1));
  assert.equal(dayColor(6), dayColor(2));
  assert.notEqual(dayColor(4), dayColor(2));
});

test("counts days with each activity", () => {
  assert.deepEqual(activityDays("0137240"), { strength: 3, run: 3, walk: 2 });
});

test("counts strength days per week up to the last recorded day", () => {
  // Wednesday 1 to Sunday 5 January, then Monday 6 to Wednesday 8 January 2025.
  assert.deepEqual(strengthByWeek(wrapped("2025", "11010" + "121")), [3, 2]);
});

test("formats distances and paces", () => {
  assert.equal(formatKm(8.46), "8.5");
  assert.equal(formatKm(341.4), "341");
  assert.equal(formatPace(50, 10), "5:00");
  assert.equal(formatPace(61, 10), "6:06");
  assert.equal(formatPace(10, 0), null);
});
