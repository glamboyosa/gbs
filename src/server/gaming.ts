import { Redis } from "@upstash/redis";
import { getImage } from "astro:assets";
import type { GamingGame } from "@/types";
import { gamingAdditions } from "@/data/gaming";
import { mergeGamingLibrary, parseNintendoLibrary, parsePlayStationLibrary } from "./gaming-data";
import { fetchNintendoHistory } from "./nintendo-auth";
import { fetchPlayStationLibrary } from "./playstation";

const redis = new Redis({
  url: import.meta.env.UPSTASH_REDIS_REST_URL,
  token: import.meta.env.UPSTASH_REDIS_REST_TOKEN,
});
type LibraryCache = { fetchedAt: number; games: GamingGame[] };

const getProviderLibrary = async (source: "playstation" | "nintendo"): Promise<GamingGame[]> => {
  const key = `gaming_${source}_v2`;
  const cached = await redis.get<LibraryCache>(key);
  const maxAge = source === "nintendo" ? 900_000 : 21_600_000;
  if (cached && Date.now() - cached.fetchedAt < maxAge) return cached.games;
  try {
    let games: GamingGame[];
    if (source === "playstation") games = parsePlayStationLibrary(await fetchPlayStationLibrary());
    else {
      const token = await redis.get<string>("nintendo_session_v1");
      if (!token) return cached?.games ?? [];
      games = parseNintendoLibrary(await fetchNintendoHistory(token));
    }
    await redis.set(key, { fetchedAt: Date.now(), games } satisfies LibraryCache);
    return games;
  } catch {
    // A platform outage should preserve the last imported library.
    return cached?.games ?? [];
  }
};

export const getGamingLibrary = async (): Promise<GamingGame[]> => {
  const results = await Promise.allSettled([
    getProviderLibrary("playstation"),
    getProviderLibrary("nintendo"),
  ]);
  const games = mergeGamingLibrary(
    results.flatMap((result) => (result.status === "fulfilled" ? result.value : [])),
    gamingAdditions,
  );
  return Promise.all(
    games.map(async (game) => {
      if (!game.imageUrl) return game;
      const image = await getImage({
        src: game.imageUrl,
        width: 640,
        height: 640,
        quality: 75,
        format: "webp",
      });
      return { ...game, imageUrl: image.src };
    }),
  );
};
