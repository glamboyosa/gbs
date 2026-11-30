import { createInterface } from "node:readline/promises";
import { Redis } from "@upstash/redis";
import {
  createNintendoLogin,
  exchangeNintendoCallback,
  fetchNintendoHistory,
} from "../src/server/nintendo-auth.ts";
import { parseNintendoLibrary } from "../src/server/gaming-data.ts";

const connect = async () => {
  if (!process.stdin.isTTY) throw new Error("Run this command in an interactive terminal.");
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    throw new Error("Add the Redis URL and token to .env before connecting Nintendo.");
  }
  const redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  });
  const login = await createNintendoLogin();
  console.log(
    `Open this link in your phone browser:\n\n${login.url}\n\nSign in with Nintendo. Long-press “Select this person” and copy its link.\nPaste it below. The pasted link will be hidden. Do not paste it into chat.`,
  );
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  // Suppress terminal echo because the callback contains a single-use credential.
  const write = terminal._writeToOutput;
  let callback;
  try {
    const answer = terminal.question("Nintendo callback link: ");
    terminal._writeToOutput = () => {};
    callback = await answer;
  } finally {
    terminal._writeToOutput = write;
    terminal.close();
    console.log();
  }
  const sessionToken = await exchangeNintendoCallback(callback, login);
  await redis.set("nintendo_session_v1", sessionToken);
  console.log("Nintendo session saved. Importing played games…");
  const games = parseNintendoLibrary(await fetchNintendoHistory(sessionToken));
  await redis.set("gaming_nintendo_v2", { fetchedAt: Date.now(), games });
  console.log(
    `Nintendo connected. Imported ${games.length} played games. Open /gaming to see them.`,
  );
};
connect().catch((error) => {
  console.error(error instanceof Error ? error.message : "Nintendo connection failed");
  process.exitCode = 1;
});
