import { randomUUID } from "node:crypto";
import { apiError, checkOrigin, db, isUuid } from "../../../../lib/db";
import { validUrl } from "../../../../model";
import { emptyProfile, normalizeProfile, validateProfile } from "../../../../profile";

async function loadProfile() {
  const row = await db.profile.findUnique({ where: { id: "default" } });
  if (!row) return { version: 0, data: emptyProfile(), exists: false };
  try {
    return {
      version: row.version,
      data: normalizeProfile(JSON.parse(row.data)),
      exists: true,
    };
  } catch {
    return { version: row.version, data: emptyProfile(), exists: true };
  }
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!isUuid(id)) return apiError("Invalid opportunity ID");

  const opportunity = await db.opportunity.findUnique({
    where: { id },
    include: {
      events: { orderBy: { id: "desc" } },
      answers: { orderBy: { updatedAt: "desc" } },
      revisions: { orderBy: { revisionNumber: "desc" } },
      drafts: { orderBy: { createdAt: "desc" } },
      threadEvents: { orderBy: { internalDate: "desc" } },
    },
  });
  if (!opportunity) return apiError("Opportunity not found", 404);

  const profileState = await loadProfile();
  return Response.json(
    {
      opportunity,
      answers: opportunity.answers,
      revisions: opportunity.revisions,
      profile: {
        id: "default",
        version: profileState.version,
        data: profileState.data,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;
  const { id } = await params;
  if (!isUuid(id)) return apiError("Invalid opportunity ID");
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return apiError("Expected JSON");
  }

  const body = await request.json().catch(() => null);
  if (
    !body ||
    typeof body.key !== "string" ||
    !body.key.trim() ||
    body.key.length > 80 ||
    !["answered", "skipped"].includes(body.status) ||
    !["job", "profile"].includes(body.scope)
  ) {
    return apiError("Invalid clarification payload");
  }

  const key = body.key.trim();
  const label =
    typeof body.label === "string" && body.label.trim()
      ? body.label.trim().slice(0, 120)
      : key;
  const value = typeof body.value === "string" ? body.value.trim().slice(0, 500) : "";
  const status = body.status as "answered" | "skipped";
  const scope = body.scope as "job" | "profile";

  if (status === "answered" && !value && !body.contactPatch) {
    return apiError("Enter an answer or choose Skip.");
  }
  if (
    status === "answered" &&
    key === "recipientEmail" &&
    !/^[^\s@?&/#]+@[^\s@?&/#]+\.[^\s@?&/#]+$/.test(value)
  ) {
    return apiError("Enter one valid email address.");
  }
  if (status === "answered" && key === "recipientProfile" && !validUrl(value)) {
    return apiError("Enter a valid http or https profile link.");
  }

  const opp = await db.opportunity.findUnique({ where: { id } });
  if (!opp) return apiError("Opportunity not found", 404);

  try {
    const result = await db.$transaction(async (tx) => {
      const answer = await tx.jobAnswer.upsert({
        where: { opportunityId_key: { opportunityId: id, key } },
        create: {
          id: randomUUID(),
          opportunityId: id,
          key,
          label,
          value,
          status,
          scope,
        },
        update: {
          label,
          value,
          status,
          scope,
        },
      });

      let updatedProfile = null;
      if (scope === "profile" && status === "answered") {
        const existingRow = await tx.profile.findUnique({
          where: { id: "default" },
        });
        const profile = existingRow
          ? normalizeProfile(JSON.parse(existingRow.data))
          : emptyProfile();

        if (key === "candidateContact" && body.contactPatch && typeof body.contactPatch === "object") {
          const patch = body.contactPatch as Record<string, unknown>;
          for (const field of ["fullName", "email", "phone", "location"] as const) {
            if (typeof patch[field] === "string" && patch[field].trim()) {
              profile.contact[field] = patch[field].trim().slice(0, 200);
              profile.contactSources[field] = "clarification";
            }
          }
          const problem = validateProfile(profile);
          if (problem) throw new Error(problem);
        } else if (value) {
          profile.facts[key] = {
            key,
            label,
            value,
            updatedAt: new Date().toISOString(),
            source: "clarification",
          };
        }

        const serialized = JSON.stringify(profile);
        if (existingRow) {
          const saved = await tx.profile.update({
            where: { id: "default" },
            data: { data: serialized, version: { increment: 1 } },
          });
          updatedProfile = {
            id: saved.id,
            version: saved.version,
            data: profile,
          };
        } else {
          const saved = await tx.profile.create({
            data: { id: "default", data: serialized, version: 1 },
          });
          updatedProfile = {
            id: saved.id,
            version: saved.version,
            data: profile,
          };
        }
      }

      const answers = await tx.jobAnswer.findMany({
        where: { opportunityId: id },
        orderBy: { updatedAt: "desc" },
      });
      return { answer, answers, profile: updatedProfile };
    });

    return Response.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not save answer.";
    return apiError(msg, 400);
  }
}
