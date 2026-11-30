import assert from "node:assert/strict";
import test from "node:test";
import { summarizeStravaActivities } from "../utils/strava.ts";

test("includes authorized runs regardless of visibility and excludes strength workouts", () => {
  const summary = summarizeStravaActivities(
    [
      {
        type: "Run",
        athlete: { id: 130 },
        distance: 14478.6,
        moving_time: 3600,
        total_elevation_gain: 100,
      },
      {
        type: "Run",
        athlete: { id: 130 },
        visibility: "only_me",
        distance: 5200,
        moving_time: 2400,
        total_elevation_gain: 20,
      },
      {
        type: "VirtualRun",
        athlete: { id: 130 },
        distance: 1000,
        moving_time: 600,
        total_elevation_gain: 0,
      },
      { type: "WeightTraining", distance: 0, moving_time: 1800, total_elevation_gain: 0 },
    ],
    "130",
  );
  assert.equal(summary.activityCount, 3);
  assert.equal(summary.distanceKilometers.toFixed(1), "20.7");
  assert.equal(summary.movingTimeSeconds, 6600);
  assert.equal(summary.elevationMeters, 120);
});

test("retains ride and swim totals and handles an empty period", () => {
  assert.equal(
    summarizeStravaActivities(
      [
        {
          type: "Ride",
          athlete: { id: 130 },
          distance: 1000,
          moving_time: 60,
          total_elevation_gain: 0,
        },
        {
          type: "Swim",
          athlete: { id: 130 },
          distance: 500,
          moving_time: 60,
          total_elevation_gain: 0,
        },
      ],
      "130",
    ).distanceKilometers,
    1.5,
  );
  assert.equal(summarizeStravaActivities([], "130").activityCount, 0);
});

test("rejects malformed run data rather than caching misleading totals", () => {
  for (const activity of [
    null,
    { type: "Run", athlete: { id: 130 }, distance: "5", moving_time: 1, total_elevation_gain: 0 },
    { type: "Run", athlete: { id: 130 }, distance: -1, moving_time: 1, total_elevation_gain: 0 },
  ]) {
    assert.throws(() => summarizeStravaActivities([activity], "130"));
  }
});

test("does not publish another athlete's run totals", () => {
  assert.throws(
    () =>
      summarizeStravaActivities(
        [
          {
            type: "Run",
            athlete: { id: 131 },
            distance: 1000,
            moving_time: 300,
            total_elevation_gain: 0,
          },
        ],
        "130",
      ),
    /different athlete/,
  );
});
