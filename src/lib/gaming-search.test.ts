import assert from "node:assert/strict";
import test from "node:test";
import type { GamingGame } from "../types/index.ts";
import { searchGames } from "./gaming-search.ts";

const games: GamingGame[] = [
  "Test Kart 27",
  "Test Kingdom Crown",
  "Test Kart",
  "Test Crown Complete Edition",
].map((title, index) => ({
  id: `test:${index}`,
  title,
  platform: "Switch 2",
  source: "nintendo",
  played: false,
  imageUrl: null,
  playedSeconds: null,
  lastPlayedAt: null,
}));

test("ranks exact titles before prefixes and supports punctuation and accents", () => {
  assert.deepEqual(
    searchGames(games, "Test Kárt!").map((game) => game.title),
    ["Test Kart", "Test Kart 27"],
  );
});
test("finds missing letters, adjacent typos and words in any order", () => {
  assert.equal(searchGames(games, "krt 27")[0]?.title, "Test Kart 27");
  assert.equal(searchGames(games, "kart27")[0]?.title, "Test Kart 27");
  assert.equal(searchGames(games, "katr 27")[0]?.title, "Test Kart 27");
  assert.equal(searchGames(games, "crown kingdom")[0]?.title, "Test Kingdom Crown");
});
test("matches abbreviations but does not fuzz game numbers or return unrelated titles", () => {
  assert.equal(searchGames(games, "tkc")[0]?.title, "Test Kingdom Crown");
  assert.deepEqual(searchGames(games, "kart 28"), []);
  assert.deepEqual(searchGames(games, "zzzzzz"), []);
});
test("empty queries preserve order and searches do not mutate the collection", () => {
  const original = [...games];
  assert.deepEqual(searchGames(games, "   "), original);
  searchGames(games, "kart");
  assert.deepEqual(games, original);
});
