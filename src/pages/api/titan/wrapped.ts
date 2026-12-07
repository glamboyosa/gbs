import type { APIRoute } from "astro";

import { isAuthorizedCronRequest } from "@/server/cron-auth";
import { parseTitanWrapped, saveTitanWrapped } from "@/server/titan";

export const PUT: APIRoute = async ({ request }) => {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), import.meta.env.TITAN_SYNC_TOKEN)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const wrapped = parseTitanWrapped(await request.json().catch(() => null));
  if (!wrapped) return Response.json({ status: "invalid" }, { status: 400 });
  const status = await saveTitanWrapped(wrapped);
  return Response.json({ status }, { status: status === "unconfigured" ? 503 : 200 });
};
