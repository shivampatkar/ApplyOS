import { apiError, checkOrigin, db, isUuid } from "../../../lib/db";
import {
  deleteAccountToken,
  revokeTokenBestEffort,
} from "../../../lib/gmailAuth";

export async function POST(request: Request) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;

  const body = await request.json().catch(() => ({}));
  const accountId = body?.accountId;
  if (!isUuid(accountId)) {
    return apiError("Invalid Gmail account ID.");
  }

  const account = await db.gmailAccount.findUnique({ where: { id: accountId } });
  if (!account) return apiError("Gmail account not found.", 404);

  const removed = await deleteAccountToken(account.emailAddress);
  if (removed?.refreshToken || removed?.accessToken) {
    await revokeTokenBestEffort(removed.refreshToken || removed.accessToken);
  }

  const updated = await db.gmailAccount.update({
    where: { id: account.id },
    data: {
      status: "disconnected",
      autoSync: false,
      lastSyncError: "",
      nextRetryAt: null,
    },
  });

  return Response.json(updated, { headers: { "Cache-Control": "no-store" } });
}
