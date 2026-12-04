import assert from "node:assert/strict";
import test from "node:test";

import { parseItunesArtwork, parseListen } from "./listenbrainz-data.ts";

test("reads a finished listen with its play time and cover art", () => {
  const track = parseListen({
    payload: {
      count: 1,
      listens: [
        {
          listened_at: 1_796_400_000,
          track_metadata: {
            track_name: "Test Song",
            artist_name: "Test Artist",
            mbid_mapping: { caa_release_mbid: "00000000-0000-0000-0000-000000000130", caa_id: 130 },
          },
        },
      ],
    },
  });

  assert.deepEqual(track, {
    isPlaying: false,
    title: "Test Song",
    artist: "Test Artist",
    albumImageUrl: "https://coverartarchive.org/release/00000000-0000-0000-0000-000000000130/130-250.jpg",
    playedAt: new Date(1_796_400_000_000).toISOString(),
  });
});

test("marks a playing-now listen as playing, with no cover when MusicBrainz has none", () => {
  const track = parseListen({
    payload: { count: 1, playing_now: true, listens: [{ playing_now: true, track_metadata: { track_name: "Live", artist_name: "X" } }] },
  });

  assert.equal(track?.isPlaying, true);
  assert.equal(track?.playedAt, undefined);
  assert.equal(track?.albumImageUrl, "");
});

test("returns null when nothing is playing or the response is malformed", () => {
  assert.equal(parseListen({ payload: { count: 0, listens: [], playing_now: true } }), null);
  assert.equal(parseListen({ payload: { listens: [{ track_metadata: { track_name: "No time", artist_name: "X" } }] } }), null);
  assert.equal(parseListen({ code: 404, error: "Cannot find user" }), null);
});

test("reads artwork from the iTunes result with the same song title, at a larger size", () => {
  const payload = {
    results: [
      { trackName: "Test Song (Karaoke)", artworkUrl100: "https://example.com/karaoke/100x100bb.jpg" },
      { trackName: "test song", artworkUrl100: "https://example.com/real/100x100bb.jpg" },
    ],
  };
  assert.equal(parseItunesArtwork(payload, "Test Song"), "https://example.com/real/300x300bb.jpg");
});

test("returns no iTunes artwork when no result has the same song title", () => {
  assert.equal(parseItunesArtwork({ results: [{ trackName: "Other", artworkUrl100: "https://example.com/100x100bb.jpg" }] }, "Test Song"), null);
  assert.equal(parseItunesArtwork({ resultCount: 0, results: [] }, "Test Song"), null);
});
