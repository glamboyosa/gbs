import type { GamingGame } from "../types/index.ts";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const date = (value: unknown): string | null =>
  typeof value === "string" && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : null;
const image = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
};

export const parsePlayDuration = (value: unknown): number | null => {
  if (typeof value !== "string") return null;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(value);
  return match && match.slice(1).some(Boolean)
    ? Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
    : null;
};

export const parsePlayStationLibrary = (titles: unknown): GamingGame[] => {
  if (!Array.isArray(titles)) throw new Error("Invalid PlayStation library");
  return titles.flatMap((game): GamingGame[] => {
    if (!record(game) || typeof game.titleId !== "string" || typeof game.name !== "string")
      return [];
    const platform =
      game.category === "ps5_native_game" ? "PS5" : game.category === "ps4_game" ? "PS4" : null;
    if (!platform) return [];
    return [
      {
        id: `psn:${game.titleId}`,
        title: game.name,
        platform,
        source: "playstation",
        played: true,
        imageUrl: image(game.imageUrl),
        lastPlayedAt: date(game.lastPlayedDateTime),
        playedSeconds: parsePlayDuration(game.playDuration),
      },
    ];
  });
};

export const parseNintendoLibrary = (payload: unknown): GamingGame[] => {
  if (!record(payload) || !Array.isArray(payload.playHistories))
    throw new Error("Invalid Nintendo library");
  return payload.playHistories.flatMap((game): GamingGame[] => {
    if (!record(game) || typeof game.titleId !== "string" || typeof game.titleName !== "string")
      return [];
    const platform =
      game.platform === "BEE" ? "Switch 2" : game.platform === "HAC" ? "Switch" : "Nintendo";
    return [
      {
        id: `nintendo:${game.titleId}:${platform}`,
        title: game.titleName,
        platform,
        source: "nintendo",
        played: true,
        imageUrl: image(game.imageUrl),
        lastPlayedAt: date(game.lastPlayedAt),
        playedSeconds:
          typeof game.totalPlayedMinutes === "number" &&
          Number.isFinite(game.totalPlayedMinutes) &&
          game.totalPlayedMinutes >= 0
            ? game.totalPlayedMinutes * 60
            : null,
      },
    ];
  });
};

const titleKey = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[™®]/g, "")
    .replace(/\s*[-–:]?\s*complete edition$/i, "")
    .replace(/[^a-z0-9]/g, "");

export const mergeGamingLibrary = (played: GamingGame[], additions: GamingGame[]): GamingGame[] => {
  const games = played.map((game) => ({ ...game }));
  for (const addition of additions) {
    const matches = games.filter(
      (game) =>
        game.source === addition.source &&
        game.platform === addition.platform &&
        titleKey(game.title) === titleKey(addition.title),
    );
    if (!matches.length) games.push(addition);
    else
      for (const game of matches) {
        game.title = addition.title;
        game.imageUrl ??= addition.imageUrl;
      }
  }
  return games.sort(
    (a, b) =>
      (b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : 0) -
      (a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : 0),
  );
};
