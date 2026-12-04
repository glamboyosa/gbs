import type { ListeningTrack, SpotifyTrackSummary } from "@/types";

const playedTime = (track: SpotifyTrackSummary) => {
  if (track.isPlaying) return Number.POSITIVE_INFINITY;
  return track.playedAt ? Date.parse(track.playedAt) : 0;
};

/**
 * Picks the track that played last across Spotify and Apple Music (read from ListenBrainz).
 * A track playing right now wins, and Spotify wins a tie.
 */
export const pickLatestTrack = (
  spotify: SpotifyTrackSummary | null,
  appleMusic: SpotifyTrackSummary | null,
): ListeningTrack | null => {
  const spotifyTrack: ListeningTrack | null = spotify ? { ...spotify, source: "Spotify" } : null;
  const appleTrack: ListeningTrack | null = appleMusic ? { ...appleMusic, source: "Apple Music" } : null;
  if (!spotifyTrack || !appleTrack) return spotifyTrack ?? appleTrack;
  return playedTime(appleTrack) > playedTime(spotifyTrack) ? appleTrack : spotifyTrack;
};
