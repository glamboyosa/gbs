const clientId = "5c38e31cd085304b";
const accounts = "https://accounts.nintendo.com/connect/1.0.0";

export const createNintendoLogin = async () => {
  const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const state = Buffer.from(crypto.getRandomValues(new Uint8Array(36))).toString("base64url");
  const challenge = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  ).toString("base64url");
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `npf${clientId}://auth`,
    response_type: "session_token_code",
    scope: "openid user user.mii user.email user.links[].id",
    session_token_code_challenge: challenge,
    session_token_code_challenge_method: "S256",
    state,
    theme: "login_form",
  });
  return { url: `${accounts}/authorize?${query}`, verifier, state };
};

export const parseNintendoCallback = (value: string, state: string): string => {
  const url = new URL(value.trim());
  const params = new URLSearchParams(url.hash.slice(1));
  const code = params.get("session_token_code");
  if (
    url.protocol !== `npf${clientId}:` ||
    url.hostname !== "auth" ||
    params.get("state") !== state ||
    !code
  )
    throw new Error("Invalid Nintendo callback. Start a fresh login.");
  return code;
};

const nintendoRequest = async (
  url: string,
  init: RequestInit = {},
): Promise<Record<string, unknown>> => {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(15_000),
    headers: {
      Accept: "application/json",
      "User-Agent": "com.nintendo.znej/3.0.3 (iOS/26.0.1)",
      ...init.headers,
    },
  });
  if (!response.ok) throw new Error(`Nintendo request failed (${response.status})`);
  const data: unknown = await response.json();
  if (typeof data !== "object" || data === null || Array.isArray(data))
    throw new Error("Invalid Nintendo response");
  // The JSON object is checked above; each token field is validated by its caller.
  return data as Record<string, unknown>;
};

export const exchangeNintendoCallback = async (
  callback: string,
  login: { verifier: string; state: string },
): Promise<string> => {
  const code = parseNintendoCallback(callback, login.state);
  const data = await nintendoRequest(`${accounts}/api/session_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      session_token_code: code,
      session_token_code_verifier: login.verifier,
    }),
  });
  if (typeof data.session_token !== "string" || !data.session_token)
    throw new Error("Nintendo returned no session token");
  return data.session_token;
};

export const fetchNintendoHistory = async (
  sessionToken: string,
): Promise<Record<string, unknown>> => {
  const token = await nintendoRequest(`${accounts}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      session_token: sessionToken,
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer-session-token",
    }),
  });
  if (typeof token.access_token !== "string") throw new Error("Nintendo returned no access token");
  return nintendoRequest("https://app-api.znej.nintendo.com/api/v2.0/users/me/play_histories", {
    headers: { Authorization: `Bearer ${token.access_token}`, "Gentry-Locale": "en-GB" },
  });
};
