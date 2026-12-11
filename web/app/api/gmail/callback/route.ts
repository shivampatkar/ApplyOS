import { randomUUID } from "node:crypto";
import { db } from "../../../lib/db";
import {
  exchangeCodeForTokens,
  localCallbackOrigin,
  loadOAuthClientConfig,
  parseGrantedScopes,
  saveAccountToken,
} from "../../../lib/gmailAuth";
import { createFetchGmailTransport } from "../../../lib/gmailTransport";

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

function redirectHome(origin: string, query: string) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${origin}/${query}`,
      "Set-Cookie":
        "applyos-gmail-oauth=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = localCallbackOrigin(request);
  if (!origin) {
    return new Response("Forbidden origin", { status: 403 });
  }

  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    return redirectHome(
      origin,
      `?gmail_error=${encodeURIComponent(oauthError === "access_denied" ? "Consent declined. Manual tracking remains active." : oauthError)}`,
    );
  }

  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const cookies = parseCookies(request.headers.get("cookie"));
  const rawState = cookies["applyos-gmail-oauth"];
  if (!code || !state || !rawState) {
    return redirectHome(origin, "?gmail_error=invalid_state");
  }

  let saved: {
    state: string;
    codeVerifier: string;
    redirectUri: string;
    mode: string;
    createdAt: number;
  };
  try {
    saved = JSON.parse(Buffer.from(rawState, "base64url").toString("utf8"));
  } catch {
    return redirectHome(origin, "?gmail_error=invalid_state");
  }

  if (
    saved.state !== state ||
    Date.now() - saved.createdAt > 10 * 60_000 ||
    saved.redirectUri !== `${origin}/api/gmail/callback`
  ) {
    return redirectHome(origin, "?gmail_error=invalid_state");
  }

  const client = await loadOAuthClientConfig();
  if (!client) {
    return redirectHome(origin, "?gmail_error=missing_credentials");
  }

  try {
    const tokens = await exchangeCodeForTokens({
      client,
      code,
      codeVerifier: saved.codeVerifier,
      redirectUri: saved.redirectUri,
    });
    const transport = createFetchGmailTransport();
    const profile = await transport.getProfile(tokens.accessToken);
    const email = profile.emailAddress.toLowerCase();
    const { draftScopeGranted, trackingScopeGranted } = parseGrantedScopes(
      tokens.scope,
    );

    await saveAccountToken({
      emailAddress: email,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiryDate: tokens.expiryDate,
      scope: tokens.scope,
      updatedAt: new Date().toISOString(),
    });

    await db.gmailAccount.upsert({
      where: { emailAddress: email },
      create: {
        id: randomUUID(),
        emailAddress: email,
        status: "connected",
        draftScopeGranted,
        trackingScopeGranted,
        historyId: profile.historyId || "",
        lastSyncError: "",
      },
      update: {
        status: "connected",
        draftScopeGranted,
        trackingScopeGranted,
        // Resume from the last durable cursor, including time spent disconnected.
        autoSync: false,
        lastSyncError: "",
        syncFailureCount: 0,
        nextRetryAt: null,
      },
    });

    const notice =
      saved.mode === "tracking" && !trackingScopeGranted
        ? "?gmail=connected_without_tracking"
        : "?gmail=connected";
    return redirectHome(origin, notice);
  } catch {
    return redirectHome(origin, "?gmail_error=oauth_exchange_failed");
  }
}
