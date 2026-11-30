import type { StravaSummary } from "@/types";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Includes authorized non-public runs, which Strava's aggregate stats endpoint omits. */
export const summarizeStravaActivities = (
  activities: unknown[],
  athleteId: string,
): StravaSummary => {
  const summary: StravaSummary = {
    athleteId,
    activityCount: 0,
    distanceKilometers: 0,
    movingTimeSeconds: 0,
    elevationMeters: 0,
  };
  for (const activity of activities) {
    if (!isRecord(activity) || typeof activity.type !== "string")
      throw new Error("Invalid Strava activity");
    if (!["Run", "VirtualRun", "Ride", "VirtualRide", "Swim"].includes(activity.type)) continue;
    if (
      !isRecord(activity.athlete) ||
      typeof activity.athlete.id !== "number" ||
      activity.athlete.id.toString() !== athleteId
    )
      throw new Error("Strava activity belongs to a different athlete");
    const { distance, moving_time, total_elevation_gain } = activity;
    if (
      typeof distance !== "number" ||
      typeof moving_time !== "number" ||
      typeof total_elevation_gain !== "number" ||
      ![distance, moving_time, total_elevation_gain].every(
        (value) => Number.isFinite(value) && value >= 0,
      )
    )
      throw new Error("Invalid Strava activity totals");
    summary.activityCount += 1;
    summary.distanceKilometers += distance / 1000;
    summary.movingTimeSeconds += moving_time;
    summary.elevationMeters += total_elevation_gain;
  }
  return summary;
};

/**
 * Formats seconds as compact hours and minutes.
 *
 * @param {number} seconds - Duration in seconds.
 * @returns {string} Compact duration.
 */
export const formatMovingTime = (seconds: number): string => {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
};
