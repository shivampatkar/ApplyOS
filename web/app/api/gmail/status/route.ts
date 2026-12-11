import { db } from "../../../lib/db";
import {
  getStoredAccountToken,
  loadOAuthClientConfig,
  OAUTH_SCOPE_EXPLANATIONS,
} from "../../../lib/gmailAuth";

export async function GET() {
  const [accounts, clientConfig] = await Promise.all([
    db.gmailAccount.findMany({ orderBy: { updatedAt: "desc" } }),
    loadOAuthClientConfig(),
  ]);

  const formatted = await Promise.all(
    accounts.map(async (acc) => {
      const token = await getStoredAccountToken(acc.emailAddress);
      const hasToken = Boolean(token && (token.accessToken || token.refreshToken));
      const status =
        acc.status === "connected" && !hasToken ? "needs_reconnect" : acc.status;
      if (status !== acc.status) {
        await db.gmailAccount
          .update({
            where: { id: acc.id },
            data: {
              status: "needs_reconnect",
              lastSyncError: "Local credentials missing. Reconnect Gmail.",
            },
          })
          .catch(() => {});
      }
      return {
        id: acc.id,
        emailAddress: acc.emailAddress,
        status,
        draftScopeGranted: acc.draftScopeGranted,
        trackingScopeGranted: acc.trackingScopeGranted,
        autoSync: acc.autoSync,
        historyId: acc.historyId,
        lastSyncedAt: acc.lastSyncedAt ? acc.lastSyncedAt.toISOString() : null,
        lastSyncError:
          status === "needs_reconnect" && !acc.lastSyncError
            ? "Local credentials missing. Reconnect Gmail."
            : acc.lastSyncError,
        syncFailureCount: acc.syncFailureCount,
        nextRetryAt: acc.nextRetryAt ? acc.nextRetryAt.toISOString() : null,
        credentialsConfigured: Boolean(clientConfig),
      };
    }),
  );

  const activeAccount =
    formatted.find((a) => a.status === "connected") ??
    formatted.find((a) => a.status === "needs_reconnect") ??
    formatted[0] ??
    null;

  return Response.json(
    {
      accounts: formatted,
      activeAccount,
      credentialsConfigured: Boolean(clientConfig),
      scopes: OAUTH_SCOPE_EXPLANATIONS,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
