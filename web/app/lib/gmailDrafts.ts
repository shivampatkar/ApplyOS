import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "./db.ts";
import {
  getValidAccessTokenForAccount,
  type TokenRefreshFn,
  type OAuthClientConfig,
} from "./gmailAuth.ts";
import {
  createFetchGmailTransport,
  matchesRecipient,
  attachmentHash,
  extractPlainTextFromPart,
  getHeaderValue,
  GmailApiError,
  type GmailTransport,
} from "./gmailTransport.ts";
import { readPdfFile } from "./pdfRender.ts";
import { reviewImportedDestination } from "../matching.ts";
import { analyzePreparation } from "../prepare.ts";
import { emptyProfile, normalizeProfile } from "../profile.ts";
import type { Job, JobAnswerRecord, ProfileData } from "../model.ts";

export type DraftReadinessResult = {
  ready: boolean;
  status: "ready" | "already_drafted" | "blocked";
  reasons: string[];
  recipient: string;
  filename: string;
  sha256: string;
  pdfBytes?: Buffer;
  existingDraft?: {
    id: string;
    revisionId: string;
    status: string;
    gmailDraftId: string | null;
    gmailLink: string;
    subjectSnapshot: string;
    bodySnapshot: string;
    attachmentSha256: string;
  };
};

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function wrapBase64(b64: string, width = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += width) {
    lines.push(b64.slice(i, i + width));
  }
  return lines.join("\r\n");
}

export function buildPdfFilename(role: string, revisionNumber: number): string {
  const slug = (role || "resume")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${slug || "resume"}-v${revisionNumber}.pdf`;
}

export function buildGmailDraftLink(
  emailAddress: string,
  gmailDraftId: string,
  gmailMessageId: string,
): string {
  const userParam = emailAddress
    ? `?authuser=${encodeURIComponent(emailAddress)}`
    : "";
  const target = gmailMessageId || gmailDraftId;
  return `https://mail.google.com/mail/u/0/${userParam}#drafts?compose=${encodeURIComponent(target)}`;
}

export function buildMimeMessage(input: {
  to: string;
  subject: string;
  body: string;
  attachmentBytes?: Buffer;
  attachmentFilename?: string;
  rfcMessageId: string;
  draftKey: string;
}): string {
  const to = sanitizeHeader(input.to);
  const subject = sanitizeHeader(input.subject);
  const msgId = sanitizeHeader(input.rfcMessageId);
  const draftKey = sanitizeHeader(input.draftKey);
  const boundary = `applyos_boundary_${draftKey.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20)}`;

  const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`;
  const bodyBase64 = wrapBase64(Buffer.from(input.body, "utf8").toString("base64"));

  const lines: string[] = [
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    `Message-ID: <${msgId}>`,
    `X-ApplyOS-Draft-Key: ${draftKey}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    bodyBase64,
    "",
  ];

  if (input.attachmentBytes && input.attachmentBytes.length > 0) {
    const filename = sanitizeHeader(input.attachmentFilename || "resume.pdf").replace(
      /["\\]/g,
      "",
    );
    lines.push(
      `--${boundary}`,
      `Content-Type: application/pdf; name="${filename}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${filename}"`,
      "",
      wrapBase64(input.attachmentBytes.toString("base64")),
      "",
    );
  }

  lines.push(`--${boundary}--`);

  return Buffer.from(lines.join("\r\n"), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function evaluateDraftReadiness(params: {
  opportunityId: string;
  revisionId?: string;
  account: {
    id: string;
    emailAddress: string;
    status: string;
    draftScopeGranted: boolean;
  } | null;
}): Promise<DraftReadinessResult> {
  const reasons: string[] = [];

  if (!params.account) {
    return {
      ready: false,
      status: "blocked",
      reasons: ["Connect a Gmail account with draft permissions first."],
      recipient: "",
      filename: "",
      sha256: "",
    };
  }
  if (params.account.status !== "connected") {
    return {
      ready: false,
      status: "blocked",
      reasons: ["Gmail account needs reconnection before creating drafts."],
      recipient: "",
      filename: "",
      sha256: "",
    };
  }
  if (!params.account.draftScopeGranted) {
    return {
      ready: false,
      status: "blocked",
      reasons: ["Draft creation permission (gmail.compose) has not been granted."],
      recipient: "",
      filename: "",
      sha256: "",
    };
  }

  const opp = await db.opportunity.findUnique({
    where: { id: params.opportunityId },
    include: {
      events: { orderBy: { id: "desc" } },
      answers: true,
      revisions: { orderBy: { revisionNumber: "desc" } },
      drafts: {
        where: { accountId: params.account.id },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!opp) {
    return {
      ready: false,
      status: "blocked",
      reasons: ["Opportunity not found."],
      recipient: "",
      filename: "",
      sha256: "",
    };
  }

  if (opp.channel !== "Email") {
    return {
      ready: false,
      status: "blocked",
      reasons: [`Channel is ${opp.channel}; only Email openings use Gmail drafts.`],
      recipient: "",
      filename: "",
      sha256: "",
    };
  }

  if (opp.archived || ["Applied", "Replied"].includes(opp.status)) reasons.push("This opening is archived or already submitted.");

  const targetRevision = params.revisionId
    ? opp.revisions.find((r) => r.id === params.revisionId)
    : opp.revisions[0];

  if (!targetRevision) {
    return {
      ready: false,
      status: "blocked",
      reasons: ["Generate a checked PDF resume revision first."],
      recipient: "",
      filename: "",
      sha256: "",
    };
  }

  const profileRow = await db.profile.findUnique({ where: { id: "default" } });
  let profile: ProfileData = emptyProfile();
  if (profileRow) {
    try {
      profile = normalizeProfile(JSON.parse(profileRow.data));
    } catch {
      profile = emptyProfile();
    }
  }

  const jobModel: Job = reviewImportedDestination({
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
  });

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
  const recipient = analysis.resolvedRecipient.value;
  if (!recipient) {
    reasons.push(
      analysis.resolvedRecipient.warning ||
        "Confirm one valid recipient email address before creating a draft.",
    );
  }
  for (const missing of analysis.missingRequiredSteps) {
    if (!missing.toLowerCase().includes("recipient")) {
      reasons.push(`Resolve required detail: ${missing}.`);
    }
  }

  if (!targetRevision.emailSubject.trim() || !targetRevision.emailBody.trim()) {
    reasons.push("Email subject and body must not be empty.");
  }

  let pdfBytes: Buffer | undefined;
  let actualSha = "";
  const filename = buildPdfFilename(opp.role, targetRevision.revisionNumber);
  if (!targetRevision.pdfFileKey) {
    reasons.push("Selected revision has no rendered PDF attachment.");
  } else {
    const loaded = await readPdfFile(targetRevision.pdfFileKey);
    if (!loaded) {
      reasons.push("Attached PDF file is missing or unreadable on disk.");
    } else {
      actualSha = createHash("sha256").update(loaded).digest("hex");
      if (targetRevision.pdfSha256 && actualSha !== targetRevision.pdfSha256) {
        reasons.push(
          "PDF file integrity check failed (hash mismatch). Regenerate the revision.",
        );
      } else {
        pdfBytes = loaded;
      }
    }
  }

  const activeDraft = opp.drafts.find(
    (d) =>
      d.status === "drafted" ||
      d.status === "creating" ||
      d.status === "needs_review",
  );

  if (reasons.length > 0) {
    return {
      ready: false,
      status: "blocked",
      reasons,
      recipient,
      filename,
      sha256: actualSha,
      existingDraft: activeDraft
        ? {
            id: activeDraft.id,
            revisionId: activeDraft.revisionId,
            status: activeDraft.status,
            gmailDraftId: activeDraft.gmailDraftId,
            gmailLink: activeDraft.gmailLink,
            subjectSnapshot: activeDraft.subjectSnapshot,
            bodySnapshot: activeDraft.bodySnapshot,
            attachmentSha256: activeDraft.attachmentSha256,
          }
        : undefined,
    };
  }

  return {
    ready: true,
    status: activeDraft?.status === "drafted" ? "already_drafted" : "ready",
    reasons: [],
    recipient,
    filename,
    sha256: actualSha,
    pdfBytes,
    existingDraft: activeDraft
      ? {
          id: activeDraft.id,
          revisionId: activeDraft.revisionId,
          status: activeDraft.status,
          gmailDraftId: activeDraft.gmailDraftId,
          gmailLink: activeDraft.gmailLink,
          subjectSnapshot: activeDraft.subjectSnapshot,
          bodySnapshot: activeDraft.bodySnapshot,
          attachmentSha256: activeDraft.attachmentSha256,
        }
      : undefined,
  };
}

export async function reconcileUncertainDraft(params: {
  draftId: string;
  account: { id: string; emailAddress: string };
  accessToken: string;
  transport: GmailTransport;
}) {
  const row = await db.gmailDraft.findUnique({ where: { id: params.draftId } });
  if (!row || row.accountId !== params.account.id) throw new Error("Unknown draft attempt.");
  if (row.sentUncertain) return { recovered: false, draft: row };

  let pageToken: string | undefined;
  do {
    const list = await params.transport.listDrafts(params.accessToken, undefined, pageToken);
    for (const candidate of list.drafts ?? []) {
      const full = await params.transport.getDraft(params.accessToken, candidate.id);
      const headers = full.message.payload?.headers;
      const key = getHeaderValue(headers, "X-ApplyOS-Draft-Key");
      const messageId = getHeaderValue(headers, "Message-ID").replace(/[<>]/g, "");
      if (key !== row.id && (!row.rfcMessageId || messageId !== row.rfcMessageId)) continue;
      if (!matchesRecipient(full.message, row.recipient) ||
          getHeaderValue(headers, "Subject") !== row.subjectSnapshot ||
          extractPlainTextFromPart(full.message.payload).trim() !== row.bodySnapshot.trim() ||
          await attachmentHash(full.message, params.transport, params.accessToken) !== row.attachmentSha256) {
        return { recovered: false, draft: row };
      }
      const draft = await db.$transaction(async tx => {
        const updated = await tx.gmailDraft.update({
          where: { id: row.id, status: { in: ["creating", "needs_review"] }, sentUncertain: false },
          data: {
            status: "drafted", gmailDraftId: full.id, gmailMessageId: full.message.id,
            gmailThreadId: full.message.threadId,
            gmailLink: buildGmailDraftLink(params.account.emailAddress, full.id, full.message.id),
            lastError: "",
          },
        });
        await tx.event.create({ data: { opportunityId: row.opportunityId, label: "Recovered existing Gmail draft" } });
        return updated;
      });
      return { recovered: true, draft };
    }
    pageToken = list.nextPageToken;
  } while (pageToken);

  // Even a complete empty listing cannot distinguish a delayed write from
  // a draft already sent in Gmail. Never repeat the remote create here.
  return { recovered: false, draft: row };
}

function reviewRequired(draft: { id: string; lastError: string }) {
  return {
    status: "needs_review" as const,
    draft,
    error: draft.lastError || "Gmail could not verify this attempt. Check Drafts and Sent before continuing.",
  };
}

const draftLocks = new Map<string, Promise<unknown>>();

async function withDraftLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = draftLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const chained = prev.then(() => gate);
  draftLocks.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (draftLocks.get(key) === chained) {
      draftLocks.delete(key);
    }
  }
}

export async function createOrUpdateGmailDraft(params: {
  opportunityId: string;
  revisionId?: string;
  accountId: string;
  clientRequestId: string;
  confirmReplace?: "update" | "new" | false;
  transport?: GmailTransport;
  refreshFn?: TokenRefreshFn;
  clientLoader?: () => Promise<OAuthClientConfig | null>;
}) {
  return withDraftLock(`${params.opportunityId}:${params.accountId}`, () =>
    createOrUpdateGmailDraftUnlocked(params),
  );
}

async function createOrUpdateGmailDraftUnlocked(params: {
  opportunityId: string;
  revisionId?: string;
  accountId: string;
  clientRequestId: string;
  confirmReplace?: "update" | "new" | false;
  transport?: GmailTransport;
  refreshFn?: TokenRefreshFn;
  clientLoader?: () => Promise<OAuthClientConfig | null>;
}) {
  const transport = params.transport ?? createFetchGmailTransport();
  const account = await db.gmailAccount.findUnique({
    where: { id: params.accountId },
  });
  if (!account) {
    throw new GmailApiError(404, "Connected Gmail account not found.");
  }

  // Idempotency: check if this exact clientRequestId already ran
  const byRequest = await db.gmailDraft.findUnique({
    where: {
      opportunityId_clientRequestId: {
        opportunityId: params.opportunityId,
        clientRequestId: params.clientRequestId,
      },
    },
  });
  if (byRequest) {
    if (byRequest.accountId !== account.id) throw new GmailApiError(409, "Draft request belongs to another account.");
    if (byRequest.status === "sent") return reviewRequired(byRequest);
    if (byRequest.status === "creating" || byRequest.status === "needs_review") {
      const token = await getValidAccessTokenForAccount(account, {
        refreshFn: params.refreshFn,
        clientLoader: params.clientLoader,
      });
      const rec = await reconcileUncertainDraft({
        draftId: byRequest.id,
        account,
        accessToken: token,
        transport,
      });
      if (rec.recovered) return { status: "drafted" as const, draft: rec.draft, recovered: true };
      return reviewRequired(rec.draft);
    }
  }

  const readiness = await evaluateDraftReadiness({
    opportunityId: params.opportunityId,
    revisionId: params.revisionId,
    account,
  });
  if (!readiness.ready || !readiness.pdfBytes) {
    return {
      status: "blocked" as const,
      reasons: readiness.reasons,
    };
  }

  const revision = await db.preparationRevision.findFirst({
    where: {
      id: params.revisionId || undefined,
      opportunityId: params.opportunityId,
    },
    orderBy: { revisionNumber: "desc" },
  });
  if (!revision) {
    return {
      status: "blocked" as const,
      reasons: ["Revision not found for this opening."],
    };
  }

  const accessToken = await getValidAccessTokenForAccount(account, {
    refreshFn: params.refreshFn,
    clientLoader: params.clientLoader,
  });

  // Check if an existing active/uncertain draft exists for this opening
  const activeDraft = await db.gmailDraft.findFirst({
    where: {
      opportunityId: params.opportunityId,
      accountId: account.id,
      status: { in: ["creating", "needs_review", "drafted"] },
    },
    orderBy: { createdAt: "desc" },
  });

  if (activeDraft && (activeDraft.status === "creating" || activeDraft.status === "needs_review")) {
    const rec = await reconcileUncertainDraft({
      draftId: activeDraft.id,
      account,
      accessToken,
      transport,
    });
    if (rec.recovered) return { status: "drafted" as const, draft: rec.draft, recovered: true };
    return reviewRequired(rec.draft);
  }

  if (activeDraft && activeDraft.status === "drafted" && activeDraft.gmailDraftId) {
    const matchesPrepared =
      activeDraft.revisionId === revision.id &&
      activeDraft.recipient.toLowerCase() === readiness.recipient.toLowerCase() &&
      activeDraft.subjectSnapshot === revision.emailSubject &&
      activeDraft.bodySnapshot === revision.emailBody &&
      activeDraft.attachmentSha256 === readiness.sha256;

    // Inspect remote draft for Gmail-side edits or remote deletion
    let remoteEdited = false;
    let remoteDeleted = false;
    try {
      const remote = await transport.getDraft(accessToken, activeDraft.gmailDraftId);
      const remoteHeaders = remote.message.payload?.headers;
      const remoteSubject = getHeaderValue(remoteHeaders, "Subject");
      const remoteBody = extractPlainTextFromPart(remote.message.payload).trim();
      if (
        !matchesRecipient(remote.message, activeDraft.recipient) ||
        remoteSubject !== activeDraft.subjectSnapshot ||
        remoteBody !== activeDraft.bodySnapshot.trim() ||
        await attachmentHash(remote.message, transport, accessToken) !== activeDraft.attachmentSha256
      ) {
        remoteEdited = true;
      }
    } catch (err) {
      if (err instanceof GmailApiError && err.status === 404) {
        remoteDeleted = true;
      } else throw err;
    }

    if (remoteDeleted) {
      const missing = await db.gmailDraft.update({
        where: { id: activeDraft.id },
        data: {
          status: "needs_review",
          lastError: "Draft missing. Sync Gmail or check Sent before creating another draft.",
        },
      });
      return reviewRequired(missing);
    } else if (matchesPrepared && !remoteEdited) {
      return { status: "drafted" as const, draft: activeDraft, idempotent: true };
    } else if (!params.confirmReplace) {
      return {
        status: "confirm_replace" as const,
        remoteEdited,
        revisionChanged: activeDraft.revisionId !== revision.id,
        draft: activeDraft,
      };
    } else if (params.confirmReplace === "update") {
      const rawMime = buildMimeMessage({
        to: readiness.recipient,
        subject: revision.emailSubject,
        body: revision.emailBody,
        attachmentBytes: readiness.pdfBytes,
        attachmentFilename: readiness.filename,
        rfcMessageId: activeDraft.rfcMessageId,
        draftKey: activeDraft.id,
      });
      const updatedRemote = await transport.updateDraft(
        accessToken,
        activeDraft.gmailDraftId,
        rawMime,
      );
      const gmailLink = buildGmailDraftLink(
        account.emailAddress,
        updatedRemote.id,
        updatedRemote.message.id,
      );
      const updated = await db.$transaction(async (tx) => {
        const d = await tx.gmailDraft.update({
          where: { id: activeDraft.id },
          data: {
            revisionId: revision.id,
            recipient: readiness.recipient,
            subjectSnapshot: revision.emailSubject,
            bodySnapshot: revision.emailBody,
            attachmentFileKey: revision.pdfFileKey,
            attachmentSha256: readiness.sha256,
            attachmentFilename: readiness.filename,
            gmailMessageId: updatedRemote.message.id,
            gmailThreadId: updatedRemote.message.threadId,
            gmailLink,
            lastError: "",
          },
        });
        await tx.event.create({
          data: {
            opportunityId: params.opportunityId,
            label: `Updated Gmail draft (v${revision.revisionNumber})`,
          },
        });
        return d;
      });
      return { status: "drafted" as const, draft: updated };
    } else if (params.confirmReplace === "new") {
      await db.gmailDraft.update({
        where: { id: activeDraft.id },
        data: { status: "superseded" },
      });
    }
  }

  // Persist durable intent BEFORE calling Gmail API (handling concurrent same-request P2002)
  const draftId = randomUUID();
  const rfcMessageId = `${draftId}@applyos.local`;
  let intent;
  try {
    const reservation = await db.$transaction(async tx => {
      // Another server process may have reserved this opening since readiness
      // was checked. Only the transaction that creates the intent may call Gmail.
      const existing = await tx.gmailDraft.findFirst({
        where: {
          accountId: account.id, opportunityId: params.opportunityId,
          status: { in: ["creating", "needs_review", "drafted"] },
        },
      });
      if (existing) return { existing };
      const intent = await tx.gmailDraft.create({
        data: {
          id: draftId,
          opportunityId: params.opportunityId,
          revisionId: revision.id,
          accountId: account.id,
          clientRequestId: params.clientRequestId,
          status: "creating",
          recipient: readiness.recipient,
          subjectSnapshot: revision.emailSubject,
          bodySnapshot: revision.emailBody,
          attachmentFileKey: revision.pdfFileKey,
          attachmentSha256: readiness.sha256,
          attachmentFilename: readiness.filename,
          rfcMessageId,
        },
      });
      return { intent };
    });
    if (reservation.existing) return reviewRequired(reservation.existing);
    intent = reservation.intent;
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const winner = await db.gmailDraft.findUnique({
        where: {
          opportunityId_clientRequestId: {
            opportunityId: params.opportunityId,
            clientRequestId: params.clientRequestId,
          },
        },
      });
      if (winner?.status === "drafted") {
        return { status: "drafted" as const, draft: winner, idempotent: true };
      }
      if (winner) {
        const rec = await reconcileUncertainDraft({
          draftId: winner.id,
          account,
          accessToken,
          transport,
        });
        if (rec?.recovered) {
          return { status: "drafted" as const, draft: rec.draft, recovered: true };
        }
      }
    }
    throw err;
  }

  const rawMime = buildMimeMessage({
    to: readiness.recipient,
    subject: revision.emailSubject,
    body: revision.emailBody,
    attachmentBytes: readiness.pdfBytes,
    attachmentFilename: readiness.filename,
    rfcMessageId,
    draftKey: intent.id,
  });

  try {
    const createdRemote = await transport.createDraft(accessToken, rawMime);
    const gmailLink = buildGmailDraftLink(
      account.emailAddress,
      createdRemote.id,
      createdRemote.message.id,
    );
    const saved = await db.$transaction(async (tx) => {
      const d = await tx.gmailDraft.update({
        where: { id: intent.id },
        data: {
          status: "drafted",
          gmailDraftId: createdRemote.id,
          gmailMessageId: createdRemote.message.id,
          gmailThreadId: createdRemote.message.threadId,
          gmailLink,
          lastError: "",
        },
      });
      await tx.event.create({
        data: {
          opportunityId: params.opportunityId,
          label: `Created Gmail draft (v${revision.revisionNumber})`,
        },
      });
      return d;
    });
    return { status: "drafted" as const, draft: saved };
  } catch (err) {
    const isUncertain =
      !(err instanceof GmailApiError) ||
      err.status >= 500 ||
      err.status === 429 ||
      err.status === 408;

    if (isUncertain) {
      const reconciled = await reconcileUncertainDraft({
        draftId: intent.id,
        account,
        accessToken,
        transport,
      }).catch(() => null);
      if (reconciled?.recovered) {
        return {
          status: "drafted" as const,
          draft: reconciled.draft,
          recovered: true,
        };
      }
      const needsReview = await db.gmailDraft.update({
        where: { id: intent.id },
        data: {
          status: "needs_review",
          lastError:
            err instanceof Error
              ? `Uncertain Gmail response: ${err.message}. Reconcile before retrying.`
              : "Uncertain Gmail response. Reconcile before retrying.",
        },
      });
      return {
        status: "needs_review" as const,
        draft: needsReview,
        error: needsReview.lastError,
      };
    }

    const msg = err instanceof Error ? err.message : "Gmail draft creation failed.";
    const failed = await db.gmailDraft.update({
      where: { id: intent.id },
      data: {
        status: "failed",
        lastError: msg,
      },
    });
    return { status: "failed" as const, draft: failed, error: msg };
  }
}
