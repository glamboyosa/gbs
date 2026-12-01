import type { APIRoute } from "astro";

import { isAuthorizedCronRequest } from "@/server/cron-auth";
import { parseTitanSummary, saveTitanSummary } from "@/server/titan";

export const PUT: APIRoute = async ({ request }) => {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), import.meta.env.TITAN_SYNC_TOKEN)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const summary = parseTitanSummary(await request.json().catch(() => null));
  if (!summary) return Response.json({ status: "invalid" }, { status: 400 });
  const status = await saveTitanSummary(summary);
  return Response.json({ status }, { status: status === "unconfigured" ? 503 : 200 });
};
