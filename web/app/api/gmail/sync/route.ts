import { apiError, checkOrigin, db, isUuid } from "../../../lib/db";
import { reconcileGmailAccount } from "../../../lib/gmailSync";

export async function POST(request: Request) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;

  const body = await request.json().catch(() => ({}));
  const forceFullResync = body?.forceFullResync === true;
  const respectBackoff = body?.respectBackoff === true;

  const accounts = body?.accountId && isUuid(body.accountId)
    ? await db.gmailAccount.findMany({ where: { id: body.accountId } })
    : await db.gmailAccount.findMany({
        where: { status: "connected", trackingScopeGranted: true },
      });

  if (!accounts.length) {
    return apiError(
      "No connected Gmail account with mailbox tracking enabled.",
      400,
    );
  }

  const results = [];
  for (const acc of accounts) {
    const res = await reconcileGmailAccount({
      accountId: acc.id,
      forceFullResync,
      respectBackoff,
    });
    results.push({ accountId: acc.id, emailAddress: acc.emailAddress, ...res });
  }

  return Response.json(
    { results },
    { headers: { "Cache-Control": "no-store" } },
  );
}
