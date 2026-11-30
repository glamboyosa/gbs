import { Redis } from "@upstash/redis";
import type { StravaSummary, StravaToken } from "@/types";
import { summarizeStravaActivities } from "@/utils/strava";

const redis = new Redis({
  url: import.meta.env.UPSTASH_REDIS_REST_URL,
  token: import.meta.env.UPSTASH_REDIS_REST_TOKEN,
});

const tokenKey = "strava_token";
const tokenRefreshLockKey = "strava_token_refresh_lock";
const summaryKey = "strava_summary_v3";
export const stravaAthleteId = "198718162";

/**
 * Creates the stored token from the initial credentials in the environment.
 *
 * @returns {Promise<StravaToken | null>} Stored token or null when setup is incomplete.
 */
const createInitialStravaToken = async (): Promise<StravaToken | null> => {
  if (!import.meta.env.STRAVA_REFRESH_TOKEN) return null;
  const initialToken = await refreshStravaTokenOnce({
    access_token: import.meta.env.STRAVA_ACCESS_TOKEN,
    refresh_token: import.meta.env.STRAVA_REFRESH_TOKEN,
    expires_at: 0,
  });
  return initialToken;
};

/**
 * Refreshes the Strava token and stores the latest rotating refresh token.
 *
 * @param {StravaToken} token - Current stored Strava token.
 * @returns {Promise<StravaToken>} Valid Strava token.
 */
const refreshStravaToken = async (token: StravaToken): Promise<StravaToken> => {
  const body = new URLSearchParams({
    client_id: import.meta.env.STRAVA_CLIENT_ID,
    client_secret: import.meta.env.STRAVA_CLIENT_SECRET,
    grant_type: "refresh_token",
    refresh_token: token.refresh_token,
  });
  const response = await fetch("https://www.strava.com/api/v3/oauth/token", { method: "POST", body });
  if (!response.ok) throw new Error(`Strava token refresh failed with ${response.status}`);
  const refreshed = await response.json();
  const nextToken: StravaToken = {
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token,
    expires_at: refreshed.expires_at,
    scope: token.scope,
  };
  await redis.set(tokenKey, nextToken);
  return nextToken;
};

/**
 * Refreshes an expired token once across concurrent server requests.
 *
 * @param {StravaToken} token - Current stored Strava token.
 * @param {boolean} requireNewToken - Wait for a different access token after a rejected API request.
 * @returns {Promise<StravaToken>} Current token or the newly refreshed token.
 */
const refreshStravaTokenOnce = async (token: StravaToken, requireNewToken = false): Promise<StravaToken> => {
  const lock = await redis.set(tokenRefreshLockKey, "locked", { nx: true, ex: 15 });
  if (lock) return refreshStravaToken(token);

  const now = Math.floor(Date.now() / 1000);
  if (!requireNewToken && token.expires_at > now) return token;

  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const latestToken = await redis.get<StravaToken>(tokenKey);
    if (latestToken && latestToken.expires_at > now && latestToken.access_token !== token.access_token) return latestToken;
  }

  throw new Error("Strava token refresh did not complete");
};

/**
 * Gets a valid stored Strava token.
 *
 * @returns {Promise<StravaToken | null>} Valid token or null before setup.
 */
const getStravaToken = async (): Promise<StravaToken | null> => {
  const storedToken = await redis.get<StravaToken>(tokenKey);
  if (!storedToken) return createInitialStravaToken();
  const refreshThreshold = Math.floor(Date.now() / 1000) + 3600;
  return storedToken.expires_at <= refreshThreshold ? refreshStravaTokenOnce(storedToken) : storedToken;
};

const fetchStravaActivities = async (
  after: number,
  page: number,
  accessToken: string,
): Promise<Response> => {
  const query = new URLSearchParams({ after: String(after), page: String(page), per_page: "100" });
  return fetch(`https://www.strava.com/api/v3/athlete/activities?${query}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15_000),
  });
};

/** Caches four-week run, ride and swim totals, including authorized non-public activities. */
export const getStravaSummary = async (): Promise<StravaSummary | null> => {
  const cached = await redis.get<StravaSummary>(summaryKey);
  if (cached && typeof cached.athleteId === "string") return cached;
  let token = await getStravaToken();
  if (!token) return null;
  if (!token.scope?.includes("activity:read_all"))
    throw new Error("Reconnect Strava and grant activity access to update totals");
  const after = Math.floor(Date.now() / 1000) - 28 * 86_400;
  const activities: unknown[] = [];
  for (let page = 1; ; page += 1) {
    let response = await fetchStravaActivities(after, page, token.access_token);
    if (response.status === 401) {
      const fault: unknown = await response.json();
      const missingPermission =
        typeof fault === "object" &&
        fault !== null &&
        "errors" in fault &&
        Array.isArray(fault.errors) &&
        fault.errors.some(
          (error) =>
            typeof error === "object" &&
            error !== null &&
            error.field === "activity:read_permission",
        );
      if (missingPermission)
        throw new Error("Reconnect Strava and grant activity access to update totals");
      token = await refreshStravaTokenOnce(token, true);
      response = await fetchStravaActivities(after, page, token.access_token);
    }
    if (!response.ok) throw new Error(`Strava activity request failed with ${response.status}`);
    const batch: unknown = await response.json();
    if (!Array.isArray(batch)) throw new Error("Invalid Strava activity response");
    activities.push(...batch);
    if (batch.length < 100) break;
  }
  const summary = summarizeStravaActivities(activities, stravaAthleteId);
  await redis.set(summaryKey, summary, { ex: 900 });
  return summary;
};

/**
 * Stores credentials returned by the Strava authorization exchange.
 *
 * @param {StravaToken} token - New Strava token.
 * @returns {Promise<void>} Resolves after the token is stored.
 */
export const setStravaToken = async (token: StravaToken): Promise<void> => {
  await redis.set(tokenKey, token);
  await redis.del(summaryKey);
};
