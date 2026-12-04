import assert from "node:assert/strict";
import test from "node:test";

import { pickLatestTrack } from "./listening.ts";

const spotify = { isPlaying: false, title: "Spotify Song", artist: "A", albumImageUrl: "", playedAt: "2026-12-04T10:00:00.000Z" };
const apple = { isPlaying: false, title: "Apple Song", artist: "B", albumImageUrl: "", playedAt: "2026-12-04T11:00:00.000Z" };

test("shows Apple Music when it played after Spotify", () => {
  assert.equal(pickLatestTrack(spotify, apple)?.source, "Apple Music");
});

test("shows Spotify when it played after Apple Music", () => {
  assert.equal(pickLatestTrack({ ...spotify, playedAt: "2026-12-04T12:00:00.000Z" }, apple)?.source, "Spotify");
});

test("a track playing right now beats a newer finished one", () => {
  assert.equal(pickLatestTrack(spotify, { ...apple, isPlaying: true, playedAt: undefined })?.source, "Apple Music");
  assert.equal(pickLatestTrack({ ...spotify, isPlaying: true, playedAt: undefined }, apple)?.source, "Spotify");
});

test("Spotify wins when both are playing", () => {
  const playing = { isPlaying: true, playedAt: undefined };
  assert.equal(pickLatestTrack({ ...spotify, ...playing }, { ...apple, ...playing })?.source, "Spotify");
});

test("falls back to whichever service has a track", () => {
  assert.equal(pickLatestTrack(null, apple)?.source, "Apple Music");
  assert.equal(pickLatestTrack(spotify, null)?.source, "Spotify");
  assert.equal(pickLatestTrack(null, null), null);
});
