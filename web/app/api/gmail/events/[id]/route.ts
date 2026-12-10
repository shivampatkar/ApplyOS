import { apiError, checkOrigin, db, isUuid } from "../../../../lib/db";
import { recomputeOpportunityFromEvents } from "../../../../lib/gmailSync";

const VALID_OVERRIDES = new Set([
  "human_reply",
  "interview",
  "rejection",
  "auto_ack",
  "ooo",
  "bounce",
  "unmatched",
]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;
  const { id } = await params;
  if (!isUuid(id)) return apiError("Invalid event ID.");

  const body = await request.json().catch(() => null);
  if (
    !body ||
    typeof body.classification !== "string" ||
    !VALID_OVERRIDES.has(body.classification)
  ) {
    return apiError("Invalid classification.");
  }

  const existing = await db.gmailThreadEvent.findUnique({ where: { id } });
  if (!existing) return apiError("Thread event not found.", 404);

  let opportunityId = existing.opportunityId;
  if (body.opportunityId !== undefined) {
    if (body.opportunityId === null || body.opportunityId === "") {
      opportunityId = null;
    } else if (isUuid(body.opportunityId)) {
      const opp = await db.opportunity.findUnique({
        where: { id: body.opportunityId },
        select: { id: true },
      });
      if (!opp) return apiError("Linked opportunity not found.", 404);
      opportunityId = opp.id;
    } else {
      return apiError("Invalid opportunity ID.");
    }
  }

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.gmailThreadEvent.update({
      where: { id },
      data: {
        userOverride: body.classification,
        uncertain: false,
        opportunityId,
      },
    });
    if (opportunityId) {
      await recomputeOpportunityFromEvents(tx, opportunityId);
    }
    return row;
  });

  return Response.json(updated, { headers: { "Cache-Control": "no-store" } });
}
