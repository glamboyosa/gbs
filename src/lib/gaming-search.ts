import type { GamingGame } from "../types/index.ts";

const normalize = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/(\p{L})(\p{N})/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Counts adjacent swapped letters as one typo as well as insertions, deletions and replacements. */
const editDistance = (left: string, right: string): number => {
  const rows = Array.from({ length: left.length + 1 }, (_, index) => [index]);
  rows[0] = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    for (let j = 1; j <= right.length; j += 1) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      }
    }
  }
  return rows[left.length][right.length];
};

export const searchGames = (games: GamingGame[], query: string): GamingGame[] => {
  const term = normalize(query);
  if (!term) return games;
  const ranked = games.map((game) => {
    const title = normalize(game.title);
    const words = title.split(" ");
    let score = 0;
    if (title === term) score = 0;
    else if (title.startsWith(term)) score = 1;
    else if (title.includes(term)) score = 2;
    else if (
      term.length > 1 &&
      words
        .map((word) => word[0])
        .join("")
        .includes(term.replaceAll(" ", ""))
    )
      score = 3;
    else {
      for (const token of term.split(" ")) {
        const distance = Math.min(
          ...words.map((word) => (word.startsWith(token) ? 0 : editDistance(token, word))),
        );
        const allowed = /^\d+$/.test(token) || token.length < 3 ? 0 : token.length < 6 ? 1 : 2;
        if (distance > allowed) {
          score = Infinity;
          break;
        }
        score += 4 + distance;
      }
    }
    return { game, score };
  });
  return ranked
    .filter(({ score }) => Number.isFinite(score))
    .sort((a, b) => a.score - b.score || a.game.title.localeCompare(b.game.title))
    .map(({ game }) => game);
};
