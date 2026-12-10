import { apiError, checkOrigin, db, isUuid } from "../../../lib/db";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;
  const { id } = await params;
  if (!isUuid(id)) return apiError("Invalid revision ID");
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return apiError("Expected JSON");
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return apiError("Invalid message update payload");
  }

  const outcome = await db.$transaction(async (tx) => {
    const revision = await tx.preparationRevision.findUnique({
      where: { id },
      include: {
        opportunity: { select: { id: true, appliedRevisionId: true } },
      },
    });
    if (!revision) {
      return { error: apiError("Revision not found", 404) };
    }

    if (
      revision.firstSubmittedAt !== null ||
      revision.opportunity.appliedRevisionId === revision.id
    ) {
      return {
        error: apiError(
          "This revision was submitted and is locked. Generate a new revision to edit messages.",
          409,
        ),
      };
    }

    const emailSubject =
      typeof body.emailSubject === "string"
        ? body.emailSubject.trim().slice(0, 300)
        : revision.emailSubject;
    const emailBody =
      typeof body.emailBody === "string"
        ? body.emailBody.trim().slice(0, 10000)
        : revision.emailBody;
    const dmBody =
      typeof body.dmBody === "string"
        ? body.dmBody.trim().slice(0, 4000)
        : revision.dmBody;

    const emailEdited =
      emailSubject !== revision.emailGeneratedSubject ||
      emailBody !== revision.emailGeneratedBody;
    const dmEdited = dmBody !== revision.dmGeneratedBody;

    const guarded = await tx.preparationRevision.updateMany({
      where: {
        id,
        firstSubmittedAt: null,
        opportunity: {
          OR: [
            { appliedRevisionId: null },
            { appliedRevisionId: { not: id } },
          ],
        },
      },
      data: {
        emailSubject,
        emailBody,
        emailEdited,
        dmBody,
        dmEdited,
      },
    });
    if (guarded.count === 0) {
      return {
        error: apiError(
          "This revision was submitted and is locked. Generate a new revision to edit messages.",
          409,
        ),
      };
    }

    const updated = await tx.preparationRevision.findUnique({ where: { id } });
    return { updated };
  });

  if ("error" in outcome) return outcome.error;
  return Response.json(outcome.updated);
}
