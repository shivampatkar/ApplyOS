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

  const revision = await db.preparationRevision.findUnique({
    where: { id },
    include: { opportunity: { select: { id: true, appliedRevisionId: true } } },
  });
  if (!revision) return apiError("Revision not found", 404);

  if (revision.opportunity.appliedRevisionId === revision.id) {
    return apiError(
      "This revision is bound to a submitted application and cannot be modified. Generate a new revision instead.",
      409,
    );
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

  const updated = await db.preparationRevision.update({
    where: { id },
    data: {
      emailSubject,
      emailBody,
      emailEdited,
      dmBody,
      dmEdited,
    },
  });

  return Response.json(updated);
}
