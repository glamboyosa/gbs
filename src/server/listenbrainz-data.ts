import type { SpotifyTrackSummary } from "@/types";

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null;
};

/**
 * Reads the first listen from a ListenBrainz listens or playing-now response.
 * Playing-now listens carry no listened_at, so they come back as playing.
 */
export const parseListen = (payload: unknown): SpotifyTrackSummary | null => {
  if (!isRecord(payload) || !isRecord(payload.payload) || !Array.isArray(payload.payload.listens)) return null;
  const [listen] = payload.payload.listens;
  if (!isRecord(listen) || !isRecord(listen.track_metadata)) return null;
  const { track_name: title, artist_name: artist, mbid_mapping: mapping } = listen.track_metadata;
  if (typeof title !== "string" || typeof artist !== "string") return null;

  const isPlaying = listen.playing_now === true || payload.payload.playing_now === true;
  const listenedAt = typeof listen.listened_at === "number" ? listen.listened_at : Number.NaN;
  if (!isPlaying && !Number.isFinite(listenedAt)) return null;

  const releaseMbid = isRecord(mapping) && typeof mapping.caa_release_mbid === "string" ? mapping.caa_release_mbid : null;
  const coverId = isRecord(mapping) && typeof mapping.caa_id === "number" ? mapping.caa_id : null;
  return {
    isPlaying,
    title,
    artist,
    albumImageUrl: releaseMbid && coverId ? `https://coverartarchive.org/release/${releaseMbid}/${coverId}-250.jpg` : "",
    playedAt: isPlaying ? undefined : new Date(listenedAt * 1000).toISOString(),
  };
};

/**
 * Reads artwork, at 300px, from the iTunes search result whose song title matches the track.
 * A search can return covers or other artists first, so no match means no artwork.
 */
export const parseItunesArtwork = (payload: unknown, title: string): string | null => {
  if (!isRecord(payload) || !Array.isArray(payload.results)) return null;
  const song = payload.results.find(
    (result) => isRecord(result) && typeof result.trackName === "string" && result.trackName.toLowerCase() === title.toLowerCase(),
  );
  if (!isRecord(song) || typeof song.artworkUrl100 !== "string") return null;
  return song.artworkUrl100.replace("100x100bb", "300x300bb");
};
