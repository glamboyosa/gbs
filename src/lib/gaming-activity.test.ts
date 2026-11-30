import assert from "node:assert/strict";
import test from "node:test";
import type { GamingGame } from "../types/index.ts";
import { getRecentGamingActivity } from "./gaming-activity.ts";

const game: GamingGame = {
  id: "test:1",
  title: "Test Game",
  platform: "Switch",
  source: "nintendo",
  played: true,
  imageUrl: null,
  lastPlayedAt: "2026-11-30T20:28:53Z",
  playedSeconds: 1320,
};

test("shows a recently played Switch-edition game ahead of an older native Switch 2 game", () => {
  const latest = getRecentGamingActivity([
    game,
    { ...game, id: "test:2", platform: "Switch 2", lastPlayedAt: "2026-11-29T10:00:00Z" },
  ]);
  assert.equal(latest.nintendo?.id, game.id);
  assert.equal(latest.nintendo?.playedSeconds, 1320);
});

test("keeps PS5 activity separate and excludes unplayed additions", () => {
  const ps5: GamingGame = { ...game, id: "test:ps5", source: "playstation", platform: "PS5" };
  const latest = getRecentGamingActivity([{ ...game, lastPlayedAt: null, played: false }, ps5]);
  assert.equal(latest.ps5?.id, ps5.id);
  assert.equal(latest.nintendo, undefined);
});
