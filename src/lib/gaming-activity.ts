import type { GamingGame } from "../types/index.ts";

// The library is ordered by last play date. Switch-edition games can be played on Switch 2.
export const getRecentGamingActivity = (games: GamingGame[]) => ({
  ps5: games.find((game) => game.platform === "PS5" && game.lastPlayedAt),
  nintendo: games.find((game) => game.source === "nintendo" && game.lastPlayedAt),
});
