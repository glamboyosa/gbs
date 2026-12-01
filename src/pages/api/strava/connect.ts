import type { APIRoute } from "astro";

export const GET: APIRoute = async ({ request, cookies, redirect, site }) => {
  const url = new URL(request.url);
  const setupToken = url.searchParams.get("token");
  if (!import.meta.env.STRAVA_SETUP_TOKEN || setupToken !== import.meta.env.STRAVA_SETUP_TOKEN) {
    return new Response("Not found", { status: 404 });
  }

  if (!site) return new Response("Strava callback site is not configured", { status: 500 });

  const state = crypto.randomUUID();
  cookies.set("strava_oauth_state", state, {
    path: "/strava/callback",
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: "lax",
    maxAge: 600,
  });

  const authorizeUrl = new URL("https://www.strava.com/oauth/authorize");
  authorizeUrl.search = new URLSearchParams({
    client_id: import.meta.env.STRAVA_CLIENT_ID,
    redirect_uri: new URL("/strava/callback", site).toString(),
    response_type: "code",
    approval_prompt: "force",
    scope: "read,activity:read_all",
    state,
  }).toString();
  return redirect(authorizeUrl.toString());
};
