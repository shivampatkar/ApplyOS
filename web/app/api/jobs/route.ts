import { Prisma } from "@prisma/client";
import { db, apiError, checkOrigin, isUuid } from "../../lib/db";
import { duplicate, reviewImportedDestination } from "../../matching";
import {
  empty,
  validate,
  pendingStatus,
  statuses,
  type Fields,
} from "../../model";

const include = {
  events: { orderBy: { id: "desc" as const } },
  revisions: { orderBy: { revisionNumber: "desc" as const } },
  drafts: { orderBy: { createdAt: "desc" as const } },
  threadEvents: { orderBy: { internalDate: "desc" as const } },
};
const error = apiError;

export async function GET() {
  const jobs = await db.opportunity.findMany({
    include,
    orderBy: { createdAt: "desc" },
  });
  return Response.json(jobs.map(reviewImportedDestination), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return error("Expected JSON");
  const body = await request.json().catch(() => null);
  if (
    !body ||
    !isUuid(body.id) ||
    !Number.isSafeInteger(body.version) ||
    body.version < 0
  )
    return error("Invalid record");
  const fields = { ...empty };
  for (const key of Object.keys(fields) as (keyof Fields)[]) {
    const value = body[key];
    if (
      typeof value !== "string" ||
      value.length > (key === "post" ? 50000 : 2048)
    )
      return error("Check the length of " + key);
    fields[key] = value.trim();
  }
  const problem = validate(fields);
  if (problem) return error(problem);
  const { id, version } = body;
  try {
    if (version === 0) {
      const create = (client: Prisma.TransactionClient) =>
        client.opportunity.create({
          data: {
            id,
            ...fields,
            status: pendingStatus(fields),
            events: {
              create: {
                label:
                  body.imported === true && body.reviewedDestination === true
                    ? "Imported with reviewed destination"
                    : body.imported === true
                    ? "Imported from hiring post"
                    : "Added to queue",
              },
            },
          },
          include,
        });
      if (body.imported === true) {
        const result = await db.$transaction(async (tx) => {
          const existing = await tx.opportunity.findMany({
            select: {
              role: true,
              company: true,
              channel: true,
              destination: true,
              source: true,
              post: true,
              deadline: true,
            },
          });
          if (existing.some((row) => duplicate(fields, row))) return null;
          return create(tx);
        });
        if (!result)
          return error("Already in your workspace. Refresh to see it.", 409);
        return Response.json(result);
      }
      const job = await create(db);
      return Response.json(job);
    }
    const outcome = await db.$transaction(async (tx) => {
      const previous = await tx.opportunity.findUnique({ where: { id } });
      if (!previous || previous.version !== version) {
        return {
          error: error(
            "This record changed. Refresh to see the latest version.",
            409,
          ),
        };
      }
      if (!statuses.includes(body.status) || typeof body.archived !== "boolean") {
        return { error: error("Invalid state") };
      }
      const status = ["Applied", "Replied"].includes(body.status)
        ? body.status
        : pendingStatus(fields);
      const archived = body.archived;

      let appliedRevisionId: string | null | undefined =
        previous.appliedRevisionId;
      if (status === "Applied" && previous.status !== "Applied") {
        if (
          body.appliedRevisionId === null ||
          body.appliedRevisionId === undefined ||
          body.appliedRevisionId === ""
        ) {
          appliedRevisionId = null;
        } else if (isUuid(body.appliedRevisionId)) {
          const rev = await tx.preparationRevision.findFirst({
            where: { id: body.appliedRevisionId, opportunityId: id },
            select: { id: true, firstSubmittedAt: true },
          });
          if (!rev) {
            return {
              error: error(
                "Selected resume revision was not found for this opening.",
                400,
              ),
            };
          }
          appliedRevisionId = rev.id;
          if (!rev.firstSubmittedAt) {
            await tx.preparationRevision.update({
              where: { id: rev.id },
              data: { firstSubmittedAt: new Date() },
            });
          }
        } else {
          return { error: error("Invalid revision selection.") };
        }
      } else if (!["Applied", "Replied"].includes(status)) {
        appliedRevisionId = null;
      }

      let label = "Edited details";
      if (previous.archived !== archived)
        label = archived ? "Archived" : "Restored";
      else if (previous.status !== status)
        label = "Marked " + status.toLowerCase();
      const job = await tx.opportunity.update({
        where: { id, version },
        data: {
          ...fields,
          archived,
          status,
          appliedRevisionId,
          version: { increment: 1 },
          events: { create: { label } },
        },
        include,
      });
      return { job };
    });
    if ("error" in outcome) return outcome.error;
    return Response.json(reviewImportedDestination(outcome.job));
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2025", "P2002"].includes(e.code)
    )
      return error(
        "Already saved or changed in another tab. Refresh to view it.",
        409,
      );
    return error("Could not save. Please retry.", 503);
  }
}
