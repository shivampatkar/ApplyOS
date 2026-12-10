import { randomUUID } from "node:crypto";
import { apiError, checkOrigin, db, isUuid } from "../../../../lib/db";
import { generateMessages } from "../../../../lib/messages";
import {
  deletePdfFile,
  renderAndVerifyResumePdf,
  savePdfFile,
} from "../../../../lib/pdfRender";
import type {
  Job,
  JobAnswerRecord,
  ProfileData,
  TailoredSelection,
} from "../../../../model";
import { analyzePreparation } from "../../../../prepare";
import { emptyProfile, normalizeProfile } from "../../../../profile";

function sanitizeSelection(
  raw: unknown,
  profile: ProfileData,
  fallback: TailoredSelection,
): TailoredSelection {
  if (!raw || typeof raw !== "object") return fallback;
  const obj = raw as Record<string, unknown>;
  const filterIds = <T extends { id: string }>(
    input: unknown,
    valid: T[],
    def: string[],
  ) => {
    if (!Array.isArray(input)) return def;
    const validSet = new Set(valid.map((v) => v.id));
    return input.filter(
      (id): id is string => typeof id === "string" && validSet.has(id),
    );
  };

  const experienceBullets: Record<string, number[]> = {};
  const rawBullets =
    obj.experienceBullets && typeof obj.experienceBullets === "object"
      ? (obj.experienceBullets as Record<string, unknown>)
      : {};
  for (const exp of profile.experiences) {
    const indices = rawBullets[exp.id];
    if (Array.isArray(indices)) {
      experienceBullets[exp.id] = indices.filter(
        (idx): idx is number =>
          Number.isInteger(idx) && idx >= 0 && idx < exp.bullets.length,
      );
    } else {
      experienceBullets[exp.id] =
        fallback.experienceBullets[exp.id] ?? exp.bullets.map((_, i) => i);
    }
  }

  return {
    headline:
      typeof obj.headline === "string"
        ? obj.headline.trim().slice(0, 180)
        : fallback.headline,
    summary:
      typeof obj.summary === "string"
        ? obj.summary.trim().slice(0, 1500)
        : fallback.summary,
    experienceIds: filterIds(
      obj.experienceIds,
      profile.experiences,
      fallback.experienceIds,
    ),
    experienceBullets,
    projectIds: filterIds(obj.projectIds, profile.projects, fallback.projectIds),
    skillGroupIds: filterIds(
      obj.skillGroupIds,
      profile.skillGroups,
      fallback.skillGroupIds,
    ),
    achievementIds: filterIds(
      obj.achievementIds,
      profile.achievements,
      fallback.achievementIds,
    ),
    changes: fallback.changes,
  };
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

  const body = await request.json().catch(() => ({}));
  const opp = await db.opportunity.findUnique({
    where: { id },
    include: {
      events: { orderBy: { id: "desc" } },
      answers: true,
      revisions: { orderBy: { revisionNumber: "desc" } },
    },
  });
  if (!opp) return apiError("Opportunity not found", 404);

  const profileRow = await db.profile.findUnique({ where: { id: "default" } });
  const profile = profileRow
    ? normalizeProfile(JSON.parse(profileRow.data))
    : emptyProfile();

  const jobModel: Job = {
    id: opp.id,
    company: opp.company,
    role: opp.role,
    channel: opp.channel,
    destination: opp.destination,
    source: opp.source,
    post: opp.post,
    deadline: opp.deadline,
    status: opp.status,
    archived: opp.archived,
    version: opp.version,
    appliedRevisionId: opp.appliedRevisionId,
    createdAt: opp.createdAt.toISOString(),
    events: opp.events.map((e) => ({
      label: e.label,
      createdAt: e.createdAt.toISOString(),
    })),
  };

  const answers: JobAnswerRecord[] = opp.answers.map((a) => ({
    id: a.id,
    opportunityId: a.opportunityId,
    key: a.key,
    label: a.label,
    value: a.value,
    status: a.status === "skipped" ? "skipped" : "answered",
    scope: a.scope === "profile" ? "profile" : "job",
    updatedAt: a.updatedAt.toISOString(),
  }));

  const analysis = analyzePreparation(jobModel, profile, answers);
  const selection = sanitizeSelection(
    body?.selection,
    profile,
    analysis.defaultSelection,
  );

  let rendered;
  try {
    rendered = await renderAndVerifyResumePdf({
      profile,
      selection,
      answers,
      gaps: analysis.gaps,
    });
  } catch {
    return apiError(
      "Could not render PDF right now. Previous revisions are preserved.",
      500,
    );
  }

  let fileKey = "";
  try {
    fileKey = await savePdfFile(rendered.pdfBytes);
    const messages = generateMessages(jobModel, profile, analysis, answers, {
      hasPdfAttachment: true,
    });

    const latest = opp.revisions[0];
    const keepEdited = body?.keepEditedMessages === true && latest;
    const emailSubject =
      keepEdited && latest.emailEdited
        ? latest.emailSubject
        : messages.emailSubject;
    const emailBody =
      keepEdited && latest.emailEdited ? latest.emailBody : messages.emailBody;
    const dmBody =
      keepEdited && latest.dmEdited ? latest.dmBody : messages.dmBody;

    const revision = await db.$transaction(async (tx) => {
      const currentMax = await tx.preparationRevision.aggregate({
        where: { opportunityId: id },
        _max: { revisionNumber: true },
      });
      const nextNum = (currentMax._max.revisionNumber ?? 0) + 1;

      const created = await tx.preparationRevision.create({
        data: {
          id: randomUUID(),
          opportunityId: id,
          revisionNumber: nextNum,
          roleSnapshot: opp.role,
          channelSnapshot: opp.channel,
          profileSnapshot: JSON.stringify(profile),
          answersSnapshot: JSON.stringify(answers),
          selectionSnapshot: JSON.stringify(selection),
          checksSnapshot: JSON.stringify(rendered.verification),
          pdfFileKey: fileKey,
          pdfSha256: rendered.sha256,
          pdfPageCount: rendered.verification.pageCount,
          extractedText: rendered.extractedText,
          emailSubject,
          emailBody,
          emailGeneratedSubject: messages.emailSubject,
          emailGeneratedBody: messages.emailBody,
          emailEdited: Boolean(keepEdited && latest?.emailEdited),
          dmBody,
          dmGeneratedBody: messages.dmBody,
          dmEdited: Boolean(keepEdited && latest?.dmEdited),
        },
      });

      await tx.event.create({
        data: {
          opportunityId: id,
          label: `Prepared resume v${nextNum}`,
        },
      });

      return created;
    });

    return Response.json({
      revision,
      verification: rendered.verification,
      messages,
    });
  } catch {
    if (fileKey) await deletePdfFile(fileKey);
    return apiError(
      "Could not save the generated revision. Previous revisions remain intact.",
      503,
    );
  }
}
