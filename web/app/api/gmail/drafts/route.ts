import { randomUUID } from "node:crypto";
import { apiError, checkOrigin, db, isUuid } from "../../../lib/db";
import { createOrUpdateGmailDraft } from "../../../lib/gmailDrafts";
import { GmailApiError } from "../../../lib/gmailTransport";

export async function POST(request: Request) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;

  const body = await request.json().catch(() => null);
  if (!body || !isUuid(body.opportunityId)) {
    return apiError("Invalid opportunity ID.");
  }
  if (body.revisionId && !isUuid(body.revisionId)) {
    return apiError("Invalid revision ID.");
  }

  let accountId = typeof body.accountId === "string" ? body.accountId : "";
  if (!accountId) {
    const active = await db.gmailAccount.findFirst({
      where: { status: "connected" },
      orderBy: { updatedAt: "desc" },
    });
    if (!active) {
      return apiError(
        "Connect a Gmail account before creating drafts.",
        400,
      );
    }
    accountId = active.id;
  } else if (!isUuid(accountId)) {
    return apiError("Invalid Gmail account ID.");
  }

  const clientRequestId =
    typeof body.clientRequestId === "string" && body.clientRequestId.trim()
      ? body.clientRequestId.trim().slice(0, 80)
      : randomUUID();
  const confirmReplace =
    body.confirmReplace === "update" || body.confirmReplace === "new"
      ? body.confirmReplace
      : false;

  try {
    const result = await createOrUpdateGmailDraft({
      opportunityId: body.opportunityId,
      revisionId: body.revisionId,
      accountId,
      clientRequestId,
      confirmReplace,
    });

    if (result.status === "blocked") {
      return Response.json(
        {
          message: result.reasons.join(" "),
          ...result,
        },
        { status: 422 },
      );
    }
    if (result.status === "confirm_replace") {
      return Response.json(
        {
          message: result.remoteEdited
            ? "This draft was modified in Gmail. Choose how to proceed."
            : "A newer revision or edited message is ready. Confirm updating or replacing the draft.",
          ...result,
        },
        { status: 409 },
      );
    }
    if (result.status === "failed" || result.status === "needs_review") {
      return Response.json(
        {
          message: result.error || "Draft creation failed.",
          ...result,
        },
        { status: 502 },
      );
    }
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof GmailApiError) {
      return apiError(err.message, err.status >= 400 && err.status < 600 ? err.status : 500);
    }
    return apiError("Could not create Gmail draft. Please retry.", 500);
  }
}
