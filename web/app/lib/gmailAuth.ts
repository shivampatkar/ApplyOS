import { createHash, randomBytes } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { db } from "./db.ts";
import { GmailApiError } from "./gmailTransport.ts";

export const GMAIL_COMPOSE_SCOPE = "https://www.googleapis.com/auth/gmail.compose";
export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

export const OAUTH_SCOPE_EXPLANATIONS = {
  compose: {
    scope: GMAIL_COMPOSE_SCOPE,
    title: "Draft creation & management (gmail.compose)",
    description:
      "Create, inspect, and update drafts in your Gmail account. ApplyOS never sends emails automatically.",
  },
  readonly: {
    scope: GMAIL_READONLY_SCOPE,
    title: "Mailbox sent & reply tracking (gmail.readonly)",
    description:
      "Optional read-only access to match sent drafts, human replies, interviews, rejections, and bounces. Manual tracking works without this permission.",
  },
} as const;

export type StoredAccountToken = {
  emailAddress: string;
  accessToken: string;
  refreshToken: string;
  expiryDate: number;
  scope: string;
  updatedAt: string;
};

type TokenStore = {
  accounts: Record<string, StoredAccountToken>;
};

export type OAuthClientConfig = {
  clientId: string;
  clientSecret: string;
  redirectUris: string[];
  clientType: "installed" | "web";
};

function getTokenPath(): string {
  if (process.env.APPLYOS_GMAIL_TOKEN_PATH) {
    return path.resolve(process.env.APPLYOS_GMAIL_TOKEN_PATH);
  }
  const inWeb = fsSync.existsSync(path.resolve(process.cwd(), "prisma"));
  return inWeb
    ? path.resolve(process.cwd(), "prisma", "token-applyos.json")
    : path.resolve(process.cwd(), "web", "prisma", "token-applyos.json");
}

export function resolveCredentialsPath(): string | null {
  const candidates = [
    process.env.APPLYOS_GMAIL_CREDENTIALS_PATH,
    path.resolve(process.cwd(), "credentials.json"),
    path.resolve(process.cwd(), "..", "credentials.json"),
  ].filter((x): x is string => Boolean(x));

  for (const c of candidates) {
    if (fsSync.existsSync(c)) return c;
  }
  return null;
}

export async function loadOAuthClientConfig(): Promise<OAuthClientConfig | null> {
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    return {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      redirectUris: [],
      clientType: "web",
    };
  }
  const credPath = resolveCredentialsPath();
  if (!credPath) return null;
  try {
    const raw = JSON.parse(await fs.readFile(credPath, "utf8"));
    const installed = raw.installed;
    const web = raw.web;
    const cfg = installed || web;
    if (!cfg?.client_id || !cfg?.client_secret) return null;
    return {
      clientId: cfg.client_id,
      clientSecret: cfg.client_secret,
      redirectUris: Array.isArray(cfg.redirect_uris) ? cfg.redirect_uris : [],
      clientType: installed ? "installed" : "web",
    };
  } catch {
    return null;
  }
}

export function isLocalOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    return (
      (u.protocol === "http:" || u.protocol === "https:") &&
      (u.hostname === "127.0.0.1" || u.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

// Next can normalize request.url to localhost even when the browser used 127.0.0.1.
// OAuth must return to the host that received the state cookie.
export function localCallbackOrigin(request: Request): string | null {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  if (!/^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(host)) return null;
  const origin = `${url.protocol}//${host}`;
  return isLocalOrigin(origin) ? new URL(origin).origin : null;
}

export function createPkcePair(): {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
} {
  const state = randomBytes(24).toString("base64url");
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { state, codeVerifier, codeChallenge };
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  mode: "compose" | "tracking";
  state: string;
  codeChallenge: string;
  loginHint?: string;
}): string {
  const scopes =
    params.mode === "tracking"
      ? [GMAIL_COMPOSE_SCOPE, GMAIL_READONLY_SCOPE]
      : [GMAIL_COMPOSE_SCOPE];
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (params.loginHint) url.searchParams.set("login_hint", params.loginHint);
  return url.toString();
}

export async function exchangeCodeForTokens(params: {
  client: OAuthClientConfig;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<{
  accessToken: string;
  refreshToken: string;
  expiryDate: number;
  scope: string;
}> {
  const body = new URLSearchParams({
    client_id: params.client.clientId,
    client_secret: params.client.clientSecret,
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
    grant_type: "authorization_code",
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    throw new GmailApiError(
      res.status || 400,
      data?.error_description || data?.error || "OAuth token exchange failed.",
      data?.error || "oauth_exchange_failed",
    );
  }
  const expiresIn = Number(data.expires_in || 3600);
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || "",
    expiryDate: Date.now() + expiresIn * 1000,
    scope: typeof data.scope === "string" ? data.scope : "",
  };
}

export async function refreshAccessToken(params: {
  client: OAuthClientConfig;
  refreshToken: string;
}): Promise<{
  accessToken: string;
  expiryDate: number;
  scope: string;
}> {
  const body = new URLSearchParams({
    client_id: params.client.clientId,
    client_secret: params.client.clientSecret,
    refresh_token: params.refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    throw new GmailApiError(
      res.status || 401,
      data?.error_description || data?.error || "OAuth token refresh failed.",
      data?.error || "invalid_grant",
    );
  }
  const expiresIn = Number(data.expires_in || 3600);
  return {
    accessToken: data.access_token,
    expiryDate: Date.now() + expiresIn * 1000,
    scope: typeof data.scope === "string" ? data.scope : "",
  };
}

export async function revokeTokenBestEffort(token: string): Promise<void> {
  if (!token) return;
  try {
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
    });
  } catch {
    // Best-effort revocation when offline or already revoked.
  }
}

export async function readTokenStore(): Promise<TokenStore> {
  const tokenPath = getTokenPath();
  try {
    const raw = await fs.readFile(tokenPath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.accounts === "object" && parsed.accounts) {
      return parsed as TokenStore;
    }
  } catch {
    // Missing or unreadable token store starts empty.
  }
  return { accounts: {} };
}

async function writeTokenStore(store: TokenStore): Promise<void> {
  const tokenPath = getTokenPath();
  await fs.mkdir(path.dirname(tokenPath), { recursive: true });
  await fs.writeFile(tokenPath, JSON.stringify(store, null, 2), { mode: 0o600 });
}

export async function saveAccountToken(token: StoredAccountToken): Promise<void> {
  const key = token.emailAddress.toLowerCase();
  const store = await readTokenStore();
  const prev = store.accounts[key];
  store.accounts[key] = {
    ...token,
    emailAddress: key,
    refreshToken: token.refreshToken || prev?.refreshToken || "",
    updatedAt: new Date().toISOString(),
  };
  await writeTokenStore(store);
}

export async function deleteAccountToken(emailAddress: string): Promise<StoredAccountToken | null> {
  const key = emailAddress.toLowerCase();
  const store = await readTokenStore();
  const existing = store.accounts[key] ?? null;
  if (existing) {
    delete store.accounts[key];
    await writeTokenStore(store);
  }
  return existing;
}

export async function getStoredAccountToken(
  emailAddress: string,
): Promise<StoredAccountToken | null> {
  const store = await readTokenStore();
  return store.accounts[emailAddress.toLowerCase()] ?? null;
}

export type TokenRefreshFn = typeof refreshAccessToken;

export async function getValidAccessTokenForAccount(
  account: { id: string; emailAddress: string; status: string },
  options?: {
    refreshFn?: TokenRefreshFn;
    clientLoader?: () => Promise<OAuthClientConfig | null>;
  },
): Promise<string> {
  if (account.status === "disconnected") {
    throw new GmailApiError(401, "Gmail account is disconnected.", "disconnected");
  }
  const stored = await getStoredAccountToken(account.emailAddress);
  if (!stored || (!stored.accessToken && !stored.refreshToken)) {
    await db.gmailAccount
      .update({
        where: { id: account.id },
        data: {
          status: "needs_reconnect",
          lastSyncError: "OAuth credentials missing locally. Reconnect Gmail.",
        },
      })
      .catch(() => {});
    throw new GmailApiError(
      401,
      "Gmail credentials missing locally. Reconnect Gmail.",
      "missing_credentials",
    );
  }

  if (stored.accessToken && stored.expiryDate > Date.now() + 60_000) {
    return stored.accessToken;
  }

  if (!stored.refreshToken) {
    await db.gmailAccount
      .update({
        where: { id: account.id },
        data: {
          status: "needs_reconnect",
          lastSyncError: "Session expired without refresh token. Reconnect Gmail.",
        },
      })
      .catch(() => {});
    throw new GmailApiError(
      401,
      "Gmail session expired. Reconnect Gmail.",
      "expired",
    );
  }

  const loadClient = options?.clientLoader ?? loadOAuthClientConfig;
  const client = await loadClient();
  if (!client) {
    throw new GmailApiError(
      500,
      "OAuth client credentials.json not configured.",
      "missing_client",
    );
  }

  try {
    const refreshFn = options?.refreshFn ?? refreshAccessToken;
    const refreshed = await refreshFn({
      client,
      refreshToken: stored.refreshToken,
    });
    const mergedScope = refreshed.scope || stored.scope;
    await saveAccountToken({
      ...stored,
      accessToken: refreshed.accessToken,
      expiryDate: refreshed.expiryDate,
      scope: mergedScope,
    });
    return refreshed.accessToken;
  } catch (err) {
    const isRevoked =
      err instanceof GmailApiError &&
      (err.status === 400 || err.status === 401 || err.code === "invalid_grant");
    if (isRevoked) {
      await db.gmailAccount
        .update({
          where: { id: account.id },
          data: {
            status: "needs_reconnect",
            lastSyncError:
              "Gmail access expired or was revoked. Reconnect Gmail.",
          },
        })
        .catch(() => {});
    }
    throw err;
  }
}

export function parseGrantedScopes(scopeString: string) {
  const scopes = new Set(scopeString.split(/\s+/).filter(Boolean));
  return {
    draftScopeGranted:
      scopes.has(GMAIL_COMPOSE_SCOPE) ||
      scopes.has("https://www.googleapis.com/auth/gmail.modify") ||
      scopes.has("https://mail.google.com/"),
    trackingScopeGranted:
      scopes.has(GMAIL_READONLY_SCOPE) ||
      scopes.has("https://www.googleapis.com/auth/gmail.modify") ||
      scopes.has("https://mail.google.com/"),
  };
}
