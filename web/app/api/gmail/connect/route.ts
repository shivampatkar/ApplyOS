import { apiError, checkOrigin } from "../../../lib/db";
import {
  buildGoogleAuthUrl,
  createPkcePair,
  isLocalOrigin,
  loadOAuthClientConfig,
} from "../../../lib/gmailAuth";

export async function POST(request: Request) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;

  const body = await request.json().catch(() => ({}));
  const mode = body?.mode === "tracking" ? "tracking" : "compose";
  const loginHint =
    typeof body?.loginHint === "string" ? body.loginHint.trim().slice(0, 200) : "";

  const client = await loadOAuthClientConfig();
  if (!client) {
    return apiError(
      "OAuth client credentials.json not found. Place credentials.json in the repo root (or set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).",
      400,
    );
  }

  const reqUrl = new URL(request.url);
  const origin = `${reqUrl.protocol}//${reqUrl.host}`;
  if (!isLocalOrigin(origin)) {
    return apiError("OAuth callbacks are restricted to localhost / 127.0.0.1.", 403);
  }

  const redirectUri = `${origin}/api/gmail/callback`;
  const { state, codeVerifier, codeChallenge } = createPkcePair();
  const authUrl = buildGoogleAuthUrl({
    clientId: client.clientId,
    redirectUri,
    mode,
    state,
    codeChallenge,
    loginHint: loginHint || undefined,
  });

  const cookiePayload = Buffer.from(
    JSON.stringify({
      state,
      codeVerifier,
      redirectUri,
      mode,
      createdAt: Date.now(),
    }),
    "utf8",
  ).toString("base64url");

  return Response.json(
    { authUrl, mode, redirectUri },
    {
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": `applyos-gmail-oauth=${cookiePayload}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`,
      },
    },
  );
}
