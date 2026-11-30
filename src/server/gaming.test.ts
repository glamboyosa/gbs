import assert from "node:assert/strict";
import test from "node:test";
import {
  mergeGamingLibrary,
  parseNintendoLibrary,
  parsePlayDuration,
  parsePlayStationLibrary,
} from "./gaming-data.ts";
import { createNintendoLogin, parseNintendoCallback } from "./nintendo-auth.ts";
import type { GamingGame } from "../types/index.ts";

const game: GamingGame = {
  id: "test:1",
  title: "Test Game",
  platform: "Switch",
  source: "nintendo",
  played: false,
  imageUrl: null,
  lastPlayedAt: null,
  playedSeconds: null,
};

test("imports PlayStation hours, dates and platforms, excluding unsupported titles", () => {
  const games = parsePlayStationLibrary([
    {
      titleId: "one",
      name: "Test Game",
      category: "ps5_native_game",
      playDuration: "PT2H30M10S",
      lastPlayedDateTime: "2026-11-01T00:00:00Z",
      imageUrl: "https://example.com/game.png",
    },
    { titleId: "two", name: "Test PC Game", category: "pspc_game" },
    { name: "Missing ID" },
  ]);
  assert.equal(games.length, 1);
  assert.equal(games[0].playedSeconds, 9010);
  assert.equal(games[0].platform, "PS5");
  assert.equal(games[0].lastPlayedAt, "2026-11-01T00:00:00.000Z");
});

test("keeps missing playtime unknown and parses zero and fractional durations", () => {
  for (const value of [null, 12, "PT", "bad", "PT-1H"])
    assert.equal(parsePlayDuration(value), null);
  assert.equal(parsePlayDuration("PT0S"), 0);
  assert.equal(parsePlayDuration("PT45M0.5S"), 2700.5);
});

test("imports Nintendo minutes without inventing a platform or date", () => {
  const games = parseNintendoLibrary({
    playHistories: [
      {
        titleId: "one",
        titleName: "Test Game",
        platform: "BEE",
        totalPlayedMinutes: 90,
        lastPlayedAt: "2026-11-01",
        imageUrl: "javascript:alert(1)",
      },
      {
        titleId: "two",
        titleName: "Test Older Game",
        platform: "UNKNOWN",
        totalPlayedMinutes: "90",
        lastPlayedAt: "invalid",
      },
      { titleId: "three", titleName: "Test Bad Time", totalPlayedMinutes: -1 },
    ],
  });
  assert.equal(games[0].platform, "Switch 2");
  assert.equal(games[0].playedSeconds, 5400);
  assert.equal(games[0].imageUrl, null);
  assert.equal(games[1].platform, "Nintendo");
  assert.equal(games[1].lastPlayedAt, null);
  assert.equal(games[1].playedSeconds, null);
  assert.equal(games[2].playedSeconds, null);
});

test("rejects malformed provider collections instead of replacing a cached collection", () => {
  assert.throws(() => parseNintendoLibrary({}));
  assert.throws(() => parsePlayStationLibrary({ titles: null }));
});

test("manual additions become played without duplication and preserve the owned edition", () => {
  const manual = {
    ...game,
    title: "Test Game – Complete Edition",
    imageUrl: "https://example.com/complete.png",
  };
  const played = {
    ...game,
    id: "imported",
    played: true,
    lastPlayedAt: "2026-11-01T00:00:00.000Z",
    playedSeconds: 500,
  };
  const otherPlatform = {
    ...game,
    id: "psn:one",
    source: "playstation" as const,
    platform: "PS5" as const,
  };
  const result = mergeGamingLibrary([played, otherPlatform], [manual]);
  assert.equal(result.length, 2);
  assert.equal(result[0].title, manual.title);
  assert.equal(result[0].playedSeconds, 500);
  assert.equal(result[0].played, true);
  assert.equal(played.title, "Test Game");
  assert.equal(result[0].imageUrl, manual.imageUrl);
  assert.equal(result[1].title, "Test Game");
});

test("retains unplayed additions without fabricating zero hours", () => {
  assert.deepEqual(mergeGamingLibrary([], [game]), [game]);
});

test("Nintendo login uses a matching SHA-256 proof and validates callback state", async () => {
  const login = await createNintendoLogin();
  const url = new URL(login.url);
  const challenge = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(login.verifier)),
  ).toString("base64url");
  assert.equal(url.searchParams.get("session_token_code_challenge"), challenge);
  assert.equal(url.searchParams.get("state"), login.state);
  const callback = `npf5c38e31cd085304b://auth#state=${login.state}&session_token_code=test-code`;
  assert.equal(parseNintendoCallback(callback, login.state), "test-code");
  assert.throws(() => parseNintendoCallback(callback, "other-state"));
  assert.throws(() =>
    parseNintendoCallback(callback.replace("npf5c38e31cd085304b:", "https:"), login.state),
  );
  assert.throws(() =>
    parseNintendoCallback(`npf5c38e31cd085304b://auth#state=${login.state}`, login.state),
  );
});

test("keeps an unplayed Nintendo edition separate from the same title on another platform", () => {
  const played: GamingGame = {
    ...game,
    id: "played",
    platform: "Switch 2",
    played: true,
    playedSeconds: 600,
  };
  const library = mergeGamingLibrary([played], [game]);
  assert.equal(library.length, 2);
  assert.equal(library.find((entry) => entry.platform === "Switch")?.played, false);
  assert.equal(library.find((entry) => entry.platform === "Switch 2")?.playedSeconds, 600);
});
