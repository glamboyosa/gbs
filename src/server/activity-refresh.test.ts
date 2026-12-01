import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after, beforeEach } from "node:test";

const values = new Map<string, unknown>();
const writes: { key: string; options?: { ex?: number } }[] = [];
Object.assign(globalThis, { __activityStore: { values, writes } });
const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const root = new URL("../", import.meta.url).href;

// Exercise the real services in Node with Astro's environment and virtual imports supplied by the test.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@upstash/redis")
      return {
        url: moduleUrl(`export class Redis {
      async get(key) { return globalThis.__activityStore.values.get(key) ?? null; }
      async set(key, value, options) {
        const store = globalThis.__activityStore;
        if (options?.nx && store.values.has(key)) return null;
        store.values.set(key, value); store.writes.push({ key, options }); return "OK";
      }
      async del(key) { return Number(globalThis.__activityStore.values.delete(key)); }
    }`),
        shortCircuit: true,
      };
    if (specifier === "astro:assets")
      return {
        url: moduleUrl("export const getImage = async ({ src }) => ({ src });"),
        shortCircuit: true,
      };
    if (specifier.startsWith("@/"))
      return next(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    if (
      specifier.startsWith(".") &&
      context.parentURL?.startsWith(root) &&
      !/\.[a-z]+$/i.test(specifier)
    )
      return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    const loaded = next(url, context);
    if (url.startsWith(root) && loaded.source)
      return {
        ...loaded,
        source: loaded.source.toString().replaceAll("import.meta.env", "process.env"),
      };
    return loaded;
  },
});
after(() => hooks.deregister());
const { getGamingLibrary } = await import("./gaming.ts");
const { getStravaSummary, stravaAthleteId } = await import("./strava.ts");
const now = Date.parse("2026-11-30T22:00:00Z");
const minute = 60_000;
const oldGame = {
  id: "test:old",
  title: "Test Old Game",
  source: "nintendo",
  platform: "Switch 2",
  played: true,
  imageUrl: null,
  playedSeconds: 100,
  lastPlayedAt: "2026-11-29T10:00:00Z",
};

beforeEach((context) => {
  values.clear();
  writes.length = 0;
  context.mock.method(Date, "now", () => now);
  values.set("gaming_playstation_v2", { fetchedAt: now - 5 * 60 * minute, games: [] });
  values.set("nintendo_session_v1", "test-session");
  values.set("strava_token", {
    access_token: "test-access",
    refresh_token: "test-refresh",
    scope: ["read", "activity:read_all"],
    expires_at: now / 1000 + 7200,
  });
});

test("refreshes Nintendo after fifteen minutes while retaining the PlayStation interval", async (context) => {
  values.set("gaming_nintendo_v2", { fetchedAt: now - 16 * minute, games: [oldGame] });
  const requests: string[] = [];
  context.mock.method(globalThis, "fetch", async (input: string) => {
    requests.push(input);
    return Response.json(
      input.endsWith("/api/token")
        ? { access_token: "test-access" }
        : {
            playHistories: [
              {
                titleId: "new",
                titleName: "Test New Game",
                platform: "HAC",
                lastPlayedAt: "2026-11-30T21:00:00Z",
                totalPlayedMinutes: 22,
              },
            ],
          },
    );
  });
  const games = await getGamingLibrary();
  assert.ok(games.some((game) => game.title === "Test New Game"));
  assert.equal(requests.length, 2);
  assert.ok(requests.every((url) => new URL(url).hostname.endsWith("nintendo.com")));
  assert.ok(!writes.some(({ key }) => key === "gaming_playstation_v2"));
});

test("reuses fresh Nintendo data and preserves the last import during an outage", async (context) => {
  values.set("gaming_nintendo_v2", { fetchedAt: now - 14 * minute, games: [oldGame] });
  let requests = 0;
  context.mock.method(globalThis, "fetch", async () => {
    requests += 1;
    throw new Error("offline");
  });
  assert.ok((await getGamingLibrary()).some((game) => game.id === oldGame.id));
  assert.equal(requests, 0);
  values.set("gaming_nintendo_v2", { fetchedAt: now - 16 * minute, games: [oldGame] });
  assert.ok((await getGamingLibrary()).some((game) => game.id === oldGame.id));
  assert.equal(requests, 1);
});

test("paginates four weeks of authorized Strava activities and caches the result for fifteen minutes", async (context) => {
  const pages: number[] = [];
  context.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/api/v3/athlete/activities");
    assert.equal(url.searchParams.get("after"), String(now / 1000 - 28 * 86400));
    const page = Number(url.searchParams.get("page"));
    pages.push(page);
    const activity = {
      type: "Run",
      athlete: { id: Number(stravaAthleteId) },
      distance: 1000,
      moving_time: 300,
      total_elevation_gain: 0,
    };
    return Response.json(page === 1 ? Array.from({ length: 100 }, () => activity) : [activity]);
  });
  const summary = await getStravaSummary();
  assert.equal(summary?.activityCount, 101);
  assert.equal(summary?.distanceKilometers, 101);
  assert.deepEqual(pages, [1, 2]);
  assert.equal(writes.find(({ key }) => key === "strava_summary_v3")?.options?.ex, 900);
  assert.deepEqual(await getStravaSummary(), summary);
  assert.deepEqual(pages, [1, 2]);
});

test("reports missing Strava permission without rotating tokens or caching a partial total", async (context) => {
  let requests = 0;
  context.mock.method(globalThis, "fetch", async () => {
    requests += 1;
    return Response.json(
      { errors: [{ field: "activity:read_permission", code: "missing" }] },
      { status: 401 },
    );
  });
  await assert.rejects(getStravaSummary(), /Reconnect Strava/);
  assert.equal(requests, 1);
  assert.equal(writes.length, 0);
});

test("requires a recorded full-activity grant before accepting existing credentials", async (context) => {
  context.mock.method(globalThis, "fetch", async () => {
    throw new Error("Must not fetch with an unknown or partial grant");
  });
  for (const scope of [undefined, ["read", "activity:read"]]) {
    values.set("strava_token", {
      access_token: "test-access",
      refresh_token: "test-refresh",
      expires_at: now / 1000 + 7200,
      scope,
    });
    await assert.rejects(getStravaSummary(), /Reconnect Strava/);
  }
  assert.equal(writes.length, 0);
});

for (const reason of ["expired", "rejected"]) {
  test(`recovers from ${reason} Strava access without losing the activity grant`, async (context) => {
    const scope = ["read", "activity:read_all"];
    values.set("strava_token", {
      access_token: "test-access",
      refresh_token: "test-refresh",
      expires_at: now / 1000 + (reason === "expired" ? -1 : 7200),
      scope,
    });
    let refreshes = 0;
    let activityRequests = 0;
    context.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
      if (new URL(input).pathname.endsWith("/oauth/token")) {
        refreshes += 1;
        return Response.json({
          access_token: "test-new-access",
          refresh_token: "test-new-refresh",
          expires_at: now / 1000 + 7200,
        });
      }
      activityRequests += 1;
      if (new Headers(init?.headers).get("Authorization") === "Bearer test-access")
        return Response.json({ errors: [] }, { status: 401 });
      return Response.json([
        {
          type: "Run",
          athlete: { id: Number(stravaAthleteId) },
          distance: 1000,
          moving_time: 300,
          total_elevation_gain: 0,
        },
      ]);
    });
    assert.equal((await getStravaSummary())?.distanceKilometers, 1);
    assert.equal(refreshes, 1);
    assert.equal(activityRequests, reason === "expired" ? 1 : 2);
    assert.deepEqual(values.get("strava_token"), {
      access_token: "test-new-access",
      refresh_token: "test-new-refresh",
      expires_at: now / 1000 + 7200,
      scope,
    });
  });
}

test("does not cache another athlete's authorized activities as the configured profile", async (context) => {
  context.mock.method(globalThis, "fetch", async () =>
    Response.json([
      {
        type: "Run",
        athlete: { id: 130 },
        distance: 1000,
        moving_time: 300,
        total_elevation_gain: 0,
      },
    ]),
  );
  await assert.rejects(getStravaSummary(), /different athlete/);
  assert.ok(!values.has("strava_summary_v3"));
});

test("Strava OAuth uses the configured public site when the adapter request host is localhost", async () => {
  const previous = process.env.STRAVA_SETUP_TOKEN;
  process.env.STRAVA_SETUP_TOKEN = "test-setup";
  try {
    const { GET } = await import("../pages/api/strava/connect.ts");
    const response = await Reflect.apply(GET, undefined, [
      {
        request: new Request("https://localhost/api/strava/connect?token=test-setup"),
        site: new URL("https://site.example.com"),
        cookies: { set: () => {} },
        redirect: (url: string) => new Response(null, { status: 302, headers: { Location: url } }),
      },
    ]);
    const authorization = new URL(response.headers.get("location"));
    assert.equal(
      authorization.searchParams.get("redirect_uri"),
      "https://site.example.com/strava/callback",
    );
  } finally {
    if (previous === undefined) delete process.env.STRAVA_SETUP_TOKEN;
    else process.env.STRAVA_SETUP_TOKEN = previous;
  }
});
