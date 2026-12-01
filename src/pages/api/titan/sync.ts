import type { APIRoute } from "astro";

import { isAuthorizedCronRequest } from "@/server/cron-auth";
import { parseTitanBackup, readTitanBackup, saveTitanBackup } from "@/server/titan";

const authorized = (request: Request) =>
  isAuthorizedCronRequest(request.headers.get("authorization"), import.meta.env.TITAN_SYNC_TOKEN);

const unauthorized = () => new Response("Unauthorized", { status: 401 });

export const GET: APIRoute = async ({ request }) => {
  if (!authorized(request)) return unauthorized();
  const shared = await readTitanBackup();
  if (!shared) return Response.json({ status: "unconfigured" }, { status: 503 });
  return Response.json(shared, { headers: { "Cache-Control": "no-store" } });
};

export const PUT: APIRoute = async ({ request }) => {
  if (!authorized(request)) return unauthorized();
  const text = await request.text();
  const body: unknown = (() => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  })();
  const fields = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const backup = parseTitanBackup(fields.backup, new TextEncoder().encode(text).length);
  if (!backup) return Response.json({ status: "invalid" }, { status: 400 });
  const result = await saveTitanBackup(backup, fields.baseRevision);
  const status = { saved: 200, stale: 409, invalid: 400, unconfigured: 503 }[result.status];
  return Response.json(result, { status });
};
