import { Redis } from "@upstash/redis";

import type { SpotifyTrackSummary } from "@/types";
import { parseItunesArtwork, parseListen } from "./listenbrainz-data";

const redis = new Redis({
  url: import.meta.env.UPSTASH_REDIS_REST_URL,
  token: import.meta.env.UPSTASH_REDIS_REST_TOKEN,
});

const summaryKey = "listenbrainz_recent_v1";
const summaryMaxAgeMs = 2 * 60_000;

type StoredSummary = { fetchedAt: number; track: SpotifyTrackSummary | null };

const fetchListen = async (path: string): Promise<SpotifyTrackSummary | null> => {
  // The homepage waits on this call, so a slow ListenBrainz response must not hold the page.
  const response = await fetch(`https://api.listenbrainz.org/1/user/${path}`, { signal: AbortSignal.timeout(3_000) });
  if (!response.ok) throw new Error(`ListenBrainz request failed (${response.status})`);
  return parseListen(await response.json());
};

// MusicBrainz has no cover for many Apple Music tracks, so look the song up on the Apple catalogue instead.
const findItunesArtwork = async (track: SpotifyTrackSummary): Promise<string> => {
  const term = encodeURIComponent(`${track.artist} ${track.title}`);
  const response = await fetch(`https://itunes.apple.com/search?term=${term}&entity=song&limit=5`, {
    signal: AbortSignal.timeout(1_500),
  });
  if (!response.ok) throw new Error(`iTunes search failed (${response.status})`);
  return parseItunesArtwork(await response.json(), track.title) ?? "";
};

/**
 * Gets what is playing now on ListenBrainz, or else the latest listen.
 * This is how Apple Music plays reach the site. Checks at most every two minutes and keeps the last track on failure.
 */
export const getListenBrainzTrack = async (): Promise<SpotifyTrackSummary | null> => {
  const username = import.meta.env.LISTENBRAINZ_USERNAME;
  if (!username) return null;
  const cached = await redis.get<StoredSummary>(summaryKey);
  if (cached && Date.now() - cached.fetchedAt < summaryMaxAgeMs) return cached.track;

  const user = encodeURIComponent(username);
  const [playingNow, latest] = await Promise.allSettled([
    fetchListen(`${user}/playing-now`),
    fetchListen(`${user}/listens?count=1`),
  ]);
  for (const result of [playingNow, latest]) {
    if (result.status === "rejected") console.error("Failed to load ListenBrainz", result.reason);
  }
  const fresh = (playingNow.status === "fulfilled" ? playingNow.value : null)
    ?? (latest.status === "fulfilled" ? latest.value : null);

  if (fresh && !fresh.albumImageUrl) {
    fresh.albumImageUrl = await findItunesArtwork(fresh).catch((error) => {
      console.error("Failed to find iTunes artwork", error);
      return "";
    });
  }

  let track = fresh ?? cached?.track ?? null;
  // Without fresh data, a cached "playing now" track would otherwise stay playing until ListenBrainz answers again.
  if (!fresh && track?.isPlaying && cached) {
    track = { ...track, isPlaying: false, playedAt: new Date(cached.fetchedAt).toISOString() };
  }
  // A failed cache write should not hide a track that ListenBrainz just returned.
  await redis.set(summaryKey, { fetchedAt: Date.now(), track } satisfies StoredSummary).catch(() => undefined);
  return track;
};
