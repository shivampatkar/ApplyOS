import { randomUUID } from "node:crypto";
import { apiError, checkOrigin, db, isUuid } from "../../../../lib/db";
import {
  createOrUpdateGmailDraft,
  evaluateDraftReadiness,
} from "../../../../lib/gmailDrafts";

export async function POST(request: Request) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;

  const body = await request.json().catch(() => null);
  if (
    !body ||
    !Array.isArray(body.opportunityIds) ||
    body.opportunityIds.length === 0 ||
    body.opportunityIds.length > 50
  ) {
    return apiError("Select between 1 and 50 opportunities.");
  }

  const opportunityIds = body.opportunityIds.filter((id: unknown) => isUuid(id));
  if (opportunityIds.length !== body.opportunityIds.length) {
    return apiError("One or more opportunity IDs are invalid.");
  }

  const account = body.accountId && isUuid(body.accountId)
    ? await db.gmailAccount.findUnique({ where: { id: body.accountId } })
    : await db.gmailAccount.findFirst({
        where: { status: "connected" },
        orderBy: { updatedAt: "desc" },
      });

  const previewOnly = body.previewOnly === true;
  const rows = [];

  for (const opportunityId of opportunityIds) {
    const opp = await db.opportunity.findUnique({
      where: { id: opportunityId },
      select: { id: true, role: true, company: true },
    });
    const readiness = await evaluateDraftReadiness({
      opportunityId,
      account,
    });

    if (previewOnly || !readiness.ready || !account) {
      rows.push({
        opportunityId,
        role: opp?.role || "Opportunity",
        company: opp?.company || "",
        status: readiness.status,
        reasons: readiness.reasons,
        recipient: readiness.recipient,
        filename: readiness.filename,
        existingDraft: readiness.existingDraft ?? null,
      });
      continue;
    }

    if (readiness.status === "already_drafted" && readiness.existingDraft) {
      rows.push({
        opportunityId,
        role: opp?.role || "Opportunity",
        company: opp?.company || "",
        status: "already_drafted",
        reasons: ["Active Gmail draft already exists."],
        recipient: readiness.recipient,
        filename: readiness.filename,
        draft: readiness.existingDraft,
      });
      continue;
    }

    const requestKey =
      typeof body.requestKeys?.[opportunityId] === "string"
        ? body.requestKeys[opportunityId].slice(0, 80)
        : randomUUID();
    try {
      const created = await createOrUpdateGmailDraft({
        opportunityId,
        accountId: account.id,
        clientRequestId: requestKey,
      });
      rows.push({
        opportunityId,
        role: opp?.role || "Opportunity",
        company: opp?.company || "",
        status: created.status,
        reasons:
          created.status === "blocked"
            ? created.reasons
            : created.status === "failed" || created.status === "needs_review"
              ? [created.error || "Draft creation failed."]
              : [],
        recipient: readiness.recipient,
        filename: readiness.filename,
        draft: "draft" in created ? created.draft : null,
      });
    } catch (err) {
      rows.push({
        opportunityId,
        role: opp?.role || "Opportunity",
        company: opp?.company || "",
        status: "failed",
        reasons: [err instanceof Error ? err.message : "Draft creation failed."],
        recipient: readiness.recipient,
        filename: readiness.filename,
        draft: null,
      });
    }
  }

  return Response.json(
    { account, rows },
    { headers: { "Cache-Control": "no-store" } },
  );
}
