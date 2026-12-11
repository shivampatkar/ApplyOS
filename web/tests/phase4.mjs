import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// Point isolated disposable DB, uploads, and token store BEFORE importing app modules
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "applyos-phase4-"));
const TMP_DB = path.join(TMP_ROOT, "phase4.db");
const TMP_UPLOADS = path.join(TMP_ROOT, "uploads");
const TMP_TOKENS = path.join(TMP_ROOT, "token-test.json");
fs.mkdirSync(path.join(TMP_UPLOADS, "resumes"), { recursive: true });

process.env.APPLYOS_DATABASE_URL = `file:${TMP_DB}`;
process.env.APPLYOS_UPLOADS_DIR = TMP_UPLOADS;
process.env.APPLYOS_GMAIL_TOKEN_PATH = TMP_TOKENS;

// Initialize disposable SQLite schema from all migrations
{
  const sqlDb = new DatabaseSync(TMP_DB);
  const migDirs = [
    "20261209175529_daily_queue",
    "20261210051323_phase3_preparation",
    "20261210060902_revision_submission_lock",
    "20261210140256_phase4_gmail",
    "20261210180000_gmail_sync_safety",
  ];
  for (const dir of migDirs) {
    sqlDb.exec(
      fs.readFileSync(
        path.resolve("web/prisma/migrations", dir, "migration.sql"),
        "utf8",
      ),
    );
  }
  sqlDb.close();
}

const { db } = await import("../app/lib/db.ts");
const { GmailApiError } = await import("../app/lib/gmailTransport.ts");
const {
  saveAccountToken,
  getValidAccessTokenForAccount,
  deleteAccountToken,
} = await import("../app/lib/gmailAuth.ts");
const {
  createOrUpdateGmailDraft,
  evaluateDraftReadiness,
} = await import("../app/lib/gmailDrafts.ts");
const {
  classifyIncomingMessage,
  reconcileGmailAccount,
  recomputeOpportunityFromEvents,
} = await import("../app/lib/gmailSync.ts");
const { computeDashboardMetrics } = await import("../app/model.ts");
const { sampleProfile } = await import("../app/profile.ts");
const { preview, defaults } = await import("../app/matching.ts");
const { backupWorkspace } = await import("../scripts/backup.mjs");
const { restoreWorkspace } = await import("../scripts/restore.mjs");
const { syncEnabledAccounts } = await import("../app/lib/gmailWorker.ts");

test.after(async () => {
  await db.$disconnect();
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
});

function createMockGmail(emailAddress = "me@applyos.test") {
  let seq = 1;
  let historySeq = 100;
  const drafts = new Map();
  const messages = new Map();
  const attachments = new Map();
  const history = [];
  let failNextCreateWithTimeoutAfterRemoteWrite = false;
  let expireNextHistory = false;

  function parseRawMime(rawBase64Url) {
    const raw = Buffer.from(
      rawBase64Url.replace(/-/g, "+").replace(/_/g, "/"),
      "base64",
    ).toString("utf8");
    const to = raw.match(/^To:\s*(.+)$/m)?.[1]?.trim() || "";
    const subjB64 = raw.match(/^Subject:\s*=\?UTF-8\?B\?([^?]+)\?=/m)?.[1];
    const subject = subjB64 ? Buffer.from(subjB64, "base64").toString("utf8") : "";
    const msgId = raw.match(/^Message-ID:\s*(.+)$/m)?.[1]?.trim() || "";
    const draftKey = raw.match(/^X-ApplyOS-Draft-Key:\s*(.+)$/m)?.[1]?.trim() || "";
    const boundary = raw.match(/boundary="([^"]+)"/)?.[1] || "";
    let bodyText = "";
    if (boundary) {
      const parts = raw.split(`--${boundary}`);
      const textPart = parts.find((p) => p.includes('text/plain'));
      if (textPart) {
        const b64Body = textPart.split(/\r?\n\r?\n/).slice(1).join("\n").trim();
        bodyText = Buffer.from(b64Body.replace(/\s+/g, ""), "base64").toString("utf8");
      }
    }
    const pdfPart = raw.split(`--${boundary}`).find(p=>p.includes("application/pdf"));
    const pdfData = pdfPart?.split(/\r?\n\r?\n/)[1]?.replace(/\s/g,"");
    const parts = pdfData ? [{ filename: "resume.pdf", mimeType: "application/pdf", body: {data: pdfData} }] : [];
    return { to, subject, msgId, draftKey, bodyText, parts };
  }

  const transport = {
    async getProfile() {
      return { emailAddress, historyId: String(historySeq) };
    },
    async createDraft(_token, rawMime) {
      const parsed = parseRawMime(rawMime);
      const draftId = `gd_${seq++}`;
      const msgId = `gm_${seq++}`;
      const threadId = `gt_${seq++}`;
      const entry = {
        id: draftId,
        message: {
          id: msgId,
          threadId,
          labelIds: ["DRAFT"],
          payload: {
            headers: [
              { name: "To", value: parsed.to },
              { name: "Subject", value: parsed.subject },
              { name: "Message-ID", value: parsed.msgId },
              { name: "X-ApplyOS-Draft-Key", value: parsed.draftKey },
            ],
            mimeType: "text/plain",
            parts: parsed.parts,
            body: { data: Buffer.from(parsed.bodyText, "utf8").toString("base64url") },
          },
        },
      };
      drafts.set(draftId, entry);
      if (failNextCreateWithTimeoutAfterRemoteWrite) {
        failNextCreateWithTimeoutAfterRemoteWrite = false;
        throw new GmailApiError(504, "Gateway timeout after write");
      }
      return entry;
    },
    async getDraft(_token, draftId) {
      const found = drafts.get(draftId);
      if (!found) throw new GmailApiError(404, "Draft not found");
      return found;
    },
    async updateDraft(_token, draftId, rawMime) {
      const existing = drafts.get(draftId);
      if (!existing) throw new GmailApiError(404, "Draft not found");
      const parsed = parseRawMime(rawMime);
      existing.message.payload.headers = [
        { name: "To", value: parsed.to },
        { name: "Subject", value: parsed.subject },
        { name: "Message-ID", value: parsed.msgId },
        { name: "X-ApplyOS-Draft-Key", value: parsed.draftKey },
      ];
      existing.message.payload.parts = parsed.parts;
      existing.message.payload.body = {
        data: Buffer.from(parsed.bodyText, "utf8").toString("base64url"),
      };
      return existing;
    },
    async listDrafts() {
      return {
        drafts: [...drafts.values()].map((d) => ({
          id: d.id,
          message: { id: d.message.id, threadId: d.message.threadId },
        })),
      };
    },
    async listHistory(_token, startHistoryId) {
      if (expireNextHistory) {
        expireNextHistory = false;
        throw new GmailApiError(404, "History ID expired");
      }
      const start = Number(startHistoryId || 0);
      const records = history.filter((h) => Number(h.id) > start);
      return { history: records, historyId: String(historySeq) };
    },
    async listMessages(_token, q) {
      const list = [...messages.values()].filter((m) => {
        if (q.startsWith("rfc822msgid:")) {
          const needle = q.slice("rfc822msgid:".length);
          return m.payload.headers.some(
            (h) => h.name === "Message-ID" && h.value.includes(needle),
          );
        }
        if (q === "in:sent") return m.labelIds.includes("SENT");
        return true;
      });
      return {
        messages: list.map((m) => ({ id: m.id, threadId: m.threadId })),
      };
    },
    async getThread(_token, threadId) {
      return { messages: [...messages.values()].filter(msg => msg.threadId === threadId) };
    },
    async getMessage(_token, id) {
      const m = messages.get(id);
      if (!m) throw new GmailApiError(404, "Message not found");
      return m;
    },
    async getAttachment(_token, messageId, attachmentId) {
      return attachments.get(`${messageId}:${attachmentId}`) || Buffer.alloc(0);
    },
  };

  return {
    transport,
    drafts,
    messages,
    attachments,
    setTimeoutNextCreate() {
      failNextCreateWithTimeoutAfterRemoteWrite = true;
    },
    setExpireNextHistory() {
      expireNextHistory = true;
    },
    sendDraft(draftId, override = {}) {
      const d = drafts.get(draftId);
      assert.ok(d, `Draft ${draftId} must exist to send`);
      drafts.delete(draftId);
      const sentId = `sent_${seq++}`;
      const attId = `att_${seq++}`;
      const attBytes = override.attachmentBytes ?? null;
      if (attBytes) attachments.set(`${sentId}:${attId}`, attBytes);
      const msg = {
        id: sentId,
        threadId: d.message.threadId,
        labelIds: ["SENT"],
        internalDate: String(Date.now()),
        snippet: override.snippet || "Sent application",
        payload: {
          headers: [
            { name: "From", value: emailAddress },
            {
              name: "To",
              value:
                override.to ||
                d.message.payload.headers.find((h) => h.name === "To").value,
            },
            {
              name: "Subject",
              value:
                override.subject ||
                d.message.payload.headers.find((h) => h.name === "Subject").value,
            },
            {
              name: "Message-ID",
              value: d.message.payload.headers.find((h) => h.name === "Message-ID")
                .value,
            },
            {
              name: "X-ApplyOS-Draft-Key",
              value: d.message.payload.headers.find(
                (h) => h.name === "X-ApplyOS-Draft-Key",
              ).value,
            },
          ],
          parts: [
            {
              mimeType: "text/plain",
              body: d.message.payload.body,
            },
            ...(attBytes
              ? [
                  {
                    filename: "resume.pdf",
                    mimeType: "application/pdf",
                    body: { attachmentId: attId },
                  },
                ]
              : []),
          ],
        },
      };
      messages.set(sentId, msg);
      historySeq++;
      history.push({
        id: String(historySeq),
        messagesAdded: [{ message: { id: sentId, threadId: msg.threadId, labelIds: ["SENT"] } }],
      });
      return msg;
    },
    addIncoming({ threadId, from, subject, body, headers = [] }) {
      const id = `in_${seq++}`;
      const msg = {
        id,
        threadId: threadId || `gt_${seq++}`,
        labelIds: ["INBOX"],
        internalDate: String(Date.now()),
        snippet: body.slice(0, 120),
        payload: {
          headers: [
            { name: "From", value: from },
            { name: "To", value: emailAddress },
            { name: "Subject", value: subject },
            ...headers,
          ],
          mimeType: "text/plain",
          body: { data: Buffer.from(body, "utf8").toString("base64url") },
        },
      };
      messages.set(id, msg);
      historySeq++;
      history.push({
        id: String(historySeq),
        messagesAdded: [{ message: { id, threadId: msg.threadId, labelIds: ["INBOX"] } }],
      });
      return msg;
    },
  };
}

async function seedProfileAndPdf(pdfContent = "%PDF-1.4\n%synthetic-resume\n%%EOF") {
  const profile = sampleProfile();
  await db.profile.upsert({
    where: { id: "default" },
    create: { id: "default", data: JSON.stringify(profile), version: 1 },
    update: { data: JSON.stringify(profile), version: 1 },
  });
  const fileKey = randomUUID();
  const pdfBytes = Buffer.from(pdfContent);
  fs.writeFileSync(path.join(TMP_UPLOADS, "resumes", `${fileKey}.pdf`), pdfBytes);
  const sha256 = createHash("sha256").update(pdfBytes).digest("hex");
  return { fileKey, sha256, pdfBytes };
}

async function seedOpeningWithRevision({
  role,
  company = "Acme",
  channel = "Email",
  destination = "hr@acme.test",
  post = "Hiring developer",
  pdf = null,
}) {
  const oppId = randomUUID();
  const revId = randomUUID();
  await db.opportunity.create({
    data: {
      id: oppId,
      company,
      role,
      channel,
      destination,
      source: "",
      post,
      deadline: "",
      status: destination ? "Ready" : "Needs details",
    },
  });
  await db.preparationRevision.create({
    data: {
      id: revId,
      opportunityId: oppId,
      revisionNumber: 1,
      roleSnapshot: role,
      channelSnapshot: channel,
      profileSnapshot: "{}",
      answersSnapshot: "[]",
      selectionSnapshot: "{}",
      checksSnapshot: "{}",
      pdfFileKey: pdf?.fileKey || "",
      pdfSha256: pdf?.sha256 || "",
      pdfPageCount: 1,
      extractedText: "Aarav Mehta",
      emailSubject: `${role} - Aarav Mehta`,
      emailBody: `Applied for ${role}.`,
      emailGeneratedSubject: `${role} - Aarav Mehta`,
      emailGeneratedBody: `Applied for ${role}.`,
    },
  });
  return { oppId, revId };
}

async function seedAccount(email = "me@applyos.test", opts = {}) {
  const accId = randomUUID();
  await saveAccountToken({
    emailAddress: email,
    accessToken: "mock-access-token",
    refreshToken: "mock-refresh-token",
    expiryDate: Date.now() + 3600_000,
    scope:
      "https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.readonly",
    updatedAt: new Date().toISOString(),
  });
  const account = await db.gmailAccount.create({
    data: {
      id: accId,
      emailAddress: email,
      status: "connected",
      draftScopeGranted: true,
      trackingScopeGranted: opts.trackingScopeGranted ?? true,
      historyId: "100",
    },
  });
  return account;
}

test("shared recruiter creates separate drafts, concurrent workers produce one draft, and blocked rows stay isolated", async () => {
  const pdf = await seedProfileAndPdf();
  const account = await seedAccount("worker@applyos.test");
  const mock = createMockGmail("worker@applyos.test");

  const open1 = await seedOpeningWithRevision({
    role: "Full Stack Developer",
    destination: "hr@shared.test",
    post: "Hiring Full Stack Developer. Email hr@shared.test",
    pdf,
  });
  const open2 = await seedOpeningWithRevision({
    role: "React Native Developer",
    destination: "hr@shared.test",
    post: "Hiring React Native Developer. Email hr@shared.test",
    pdf,
  });
  const blockedAmbig = await seedOpeningWithRevision({
    role: "Backend Engineer",
    destination: "",
    post: "Backend Engineer. Email a@ambig.test or b@ambig.test",
    pdf,
  });
  const blockedNoPdf = await seedOpeningWithRevision({
    role: "Frontend Engineer",
    destination: "fe@acme.test",
    post: "Frontend Engineer. Email fe@acme.test",
    pdf: null,
  });

  const reqKey1 = randomUUID();
  const [c1, c2, res2] = await Promise.all([
    createOrUpdateGmailDraft({
      opportunityId: open1.oppId,
      revisionId: open1.revId,
      accountId: account.id,
      clientRequestId: reqKey1,
      transport: mock.transport,
    }),
    createOrUpdateGmailDraft({
      opportunityId: open1.oppId,
      revisionId: open1.revId,
      accountId: account.id,
      clientRequestId: reqKey1,
      transport: mock.transport,
    }),
    createOrUpdateGmailDraft({
      opportunityId: open2.oppId,
      revisionId: open2.revId,
      accountId: account.id,
      clientRequestId: randomUUID(),
      transport: mock.transport,
    }),
  ]);

  assert.equal(c1.status, "drafted");
  assert.equal(c2.status, "drafted");
  assert.equal(c1.draft.gmailDraftId, c2.draft.gmailDraftId);
  assert.equal(res2.status, "drafted");
  assert.notEqual(c1.draft.gmailDraftId, res2.draft.gmailDraftId);
  assert.equal(mock.drafts.size, 2);

  // Repeat click with new clientRequestId is still idempotent when unchanged
  const repeat = await createOrUpdateGmailDraft({
    opportunityId: open1.oppId,
    revisionId: open1.revId,
    accountId: account.id,
    clientRequestId: randomUUID(),
    transport: mock.transport,
  });
  assert.equal(repeat.status, "drafted");
  assert.equal(repeat.idempotent, true);
  assert.equal(mock.drafts.size, 2);

  // Blocked openings do not affect valid ones
  const rAmbig = await evaluateDraftReadiness({
    opportunityId: blockedAmbig.oppId,
    account,
  });
  const rNoPdf = await evaluateDraftReadiness({
    opportunityId: blockedNoPdf.oppId,
    account,
  });
  assert.equal(rAmbig.status, "blocked");
  assert.equal(rNoPdf.status, "blocked");
});

test("multi-role post isolates Backend address, requires Frontend confirmation, and supports shared contact and job override", async () => {
  const pdf = await seedProfileAndPdf();
  const account = await seedAccount("roles@applyos.test");

  const splitPost =
    "Frontend Developer — 0–2 years\nBackend Developer — 0–2 years — backend@acme.test";
  const rows = preview(splitPost, defaults, "2026-12-10");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].fields.destination, "");
  assert.equal(rows[1].fields.destination, "backend@acme.test");

  const fe = await seedOpeningWithRevision({
    role: rows[0].fields.role,
    channel: "Email",
    destination: rows[0].fields.destination,
    post: splitPost,
    pdf,
  });
  const be = await seedOpeningWithRevision({
    role: rows[1].fields.role,
    channel: "Email",
    destination: rows[1].fields.destination,
    post: splitPost,
    pdf,
  });

  const feReadyBefore = await evaluateDraftReadiness({
    opportunityId: fe.oppId,
    account,
  });
  const beReady = await evaluateDraftReadiness({
    opportunityId: be.oppId,
    account,
  });
  assert.equal(feReadyBefore.status, "blocked");
  assert.equal(beReady.status, "ready");
  assert.equal(beReady.recipient, "backend@acme.test");

  // Job-specific override on Frontend
  await db.jobAnswer.create({
    data: {
      id: randomUUID(),
      opportunityId: fe.oppId,
      key: "recipientEmail",
      label: "Confirm recipient email address",
      value: "fe-override@acme.test",
      status: "answered",
      scope: "job",
    },
  });
  const feReadyAfter = await evaluateDraftReadiness({
    opportunityId: fe.oppId,
    account,
  });
  assert.equal(feReadyAfter.status, "ready");
  assert.equal(feReadyAfter.recipient, "fe-override@acme.test");

  // Explicitly shared contact applies to both openings
  const sharedPost =
    "Frontend Developer — 0–2 years\nBackend Developer — 0–2 years\nSend applications to careers@sharedco.test";
  const sharedRows = preview(sharedPost, defaults, "2026-12-10");
  assert.equal(sharedRows[0].fields.destination, "careers@sharedco.test");
  assert.equal(sharedRows[1].fields.destination, "careers@sharedco.test");
});

test("lost response recovery, token refresh/revocation, remote deletion, Gmail edits, expired history cursor, and crash-safe sync", async () => {
  const pdf = await seedProfileAndPdf();
  const email = "recover@applyos.test";
  const account = await seedAccount(email);
  const mock = createMockGmail(email);

  const opening = await seedOpeningWithRevision({
    role: "Full Stack Developer",
    destination: "recruiter@recover.test",
    post: "Full Stack Developer. Email recruiter@recover.test",
    pdf,
  });

  // 1. Remote create succeeds then network response times out -> recovers without creating duplicate!
  mock.setTimeoutNextCreate();
  const recoveredRes = await createOrUpdateGmailDraft({
    opportunityId: opening.oppId,
    revisionId: opening.revId,
    accountId: account.id,
    clientRequestId: randomUUID(),
    transport: mock.transport,
  });
  assert.equal(recoveredRes.status, "drafted");
  assert.equal(recoveredRes.recovered, true);
  assert.equal(mock.drafts.size, 1);

  // 2. Gmail-side edit triggers confirm_replace before overwriting
  const remoteDraft = mock.drafts.get(recoveredRes.draft.gmailDraftId);
  const subjHdr = remoteDraft.message.payload.headers.find(
    (h) => h.name === "Subject",
  );
  subjHdr.value = "Edited directly in Gmail";
  const editPrompt = await createOrUpdateGmailDraft({
    opportunityId: opening.oppId,
    revisionId: opening.revId,
    accountId: account.id,
    clientRequestId: randomUUID(),
    transport: mock.transport,
  });
  assert.equal(editPrompt.status, "confirm_replace");
  assert.equal(editPrompt.remoteEdited, true);

  // 3. Token expiry refreshes cleanly; invalid_grant marks needs_reconnect
  await saveAccountToken({
    emailAddress: email,
    accessToken: "stale",
    refreshToken: "valid-refresh",
    expiryDate: Date.now() - 5000,
    scope: "https://www.googleapis.com/auth/gmail.compose",
    updatedAt: new Date().toISOString(),
  });
  const refreshedToken = await getValidAccessTokenForAccount(account, {
    refreshFn: async () => ({
      accessToken: "fresh-token",
      expiryDate: Date.now() + 3600_000,
      scope: "https://www.googleapis.com/auth/gmail.compose",
    }),
    clientLoader: async () => ({
      clientId: "cid",
      clientSecret: "csec",
      redirectUris: [],
      clientType: "installed",
    }),
  });
  assert.equal(refreshedToken, "fresh-token");

  await saveAccountToken({
    emailAddress: email,
    accessToken: "stale",
    refreshToken: "revoked-refresh",
    expiryDate: Date.now() - 5000,
    scope: "https://www.googleapis.com/auth/gmail.compose",
    updatedAt: new Date().toISOString(),
  });
  await assert.rejects(() =>
    getValidAccessTokenForAccount(account, {
      refreshFn: async () => {
        throw new GmailApiError(400, "Token revoked", "invalid_grant");
      },
      clientLoader: async () => ({
        clientId: "cid",
        clientSecret: "csec",
        redirectUris: [],
        clientType: "installed",
      }),
    }),
  );
  const accAfterRevoke = await db.gmailAccount.findUnique({
    where: { id: account.id },
  });
  assert.equal(accAfterRevoke.status, "needs_reconnect");

  // Restore connected state & valid token for sync tests
  await db.gmailAccount.update({
    where: { id: account.id },
    data: { status: "connected" },
  });
  await saveAccountToken({
    emailAddress: email,
    accessToken: "fresh-token",
    refreshToken: "valid-refresh",
    expiryDate: Date.now() + 3600_000,
    scope:
      "https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.readonly",
    updatedAt: new Date().toISOString(),
  });

  // 4. Deleted draft in Gmail marks deleted_remote and keeps opportunity pending
  mock.drafts.delete(recoveredRes.draft.gmailDraftId);
  const syncAfterDelete = await reconcileGmailAccount({
    accountId: account.id,
    transport: mock.transport,
  });
  assert.equal(syncAfterDelete.synced, true);
  const deletedRow = await db.gmailDraft.findUnique({
    where: { id: recoveredRes.draft.id },
  });
  const oppAfterDelete = await db.opportunity.findUnique({
    where: { id: opening.oppId },
  });
  assert.equal(deletedRow.status, "deleted_remote");
  assert.equal(oppAfterDelete.status, "Ready");

  // 5. Recreate draft, send with matching PDF, expire historyId (404), sync twice -> idempotent!
  const recreated = await createOrUpdateGmailDraft({
    opportunityId: opening.oppId,
    revisionId: opening.revId,
    accountId: account.id,
    clientRequestId: randomUUID(),
    transport: mock.transport,
  });
  assert.equal(recreated.status, "drafted");
  mock.sendDraft(recreated.draft.gmailDraftId, { attachmentBytes: pdf.pdfBytes });
  mock.setExpireNextHistory();

  const sync1 = await reconcileGmailAccount({
    accountId: account.id,
    transport: mock.transport,
  });
  assert.equal(sync1.synced, true);
  assert.equal(sync1.sentConfirmed, 1);

  const sync2 = await reconcileGmailAccount({
    accountId: account.id,
    transport: mock.transport,
  });
  assert.equal(sync2.synced, true);
  assert.equal(sync2.sentConfirmed, 0);

  const oppBound = await db.opportunity.findUnique({
    where: { id: opening.oppId },
  });
  const revLocked = await db.preparationRevision.findUnique({
    where: { id: opening.revId },
  });
  assert.equal(oppBound.status, "Applied");
  assert.equal(oppBound.appliedRevisionId, opening.revId);
  assert.ok(revLocked.firstSubmittedAt);

  // Disconnect cleanly removes local token
  await deleteAccountToken(email);
});

test("dashboard metrics count 20 eligible, 12 submitted, 3 human replies (with rejection), 1 bounce -> 8 remaining & 8 awaiting reply", async () => {
  const email = "metrics@applyos.test";
  const account = await seedAccount(email);
  const mock = createMockGmail(email);

  // Test classifier rules directly
  const rej = classifyIncomingMessage(
    {
      id: "m1",
      threadId: "t1",
      labelIds: ["INBOX"],
      payload: {
        headers: [
          { name: "From", value: "recruiter@co.test" },
          { name: "Subject", value: "Re: Application" },
        ],
        mimeType: "text/plain",
        body: {
          data: Buffer.from(
            "Unfortunately we are not moving forward with your application.",
          ).toString("base64url"),
        },
      },
    },
    email,
  );
  assert.equal(rej.classification, "rejection");

  const bounce = classifyIncomingMessage(
    {
      id: "m2",
      threadId: "t2",
      labelIds: ["INBOX"],
      payload: {
        headers: [
          { name: "From", value: "mailer-daemon@googlemail.com" },
          { name: "Subject", value: "Delivery Status Notification (Failure)" },
        ],
        mimeType: "text/plain",
        body: {
          data: Buffer.from("550 5.1.1 Address not found").toString("base64url"),
        },
      },
    },
    email,
  );
  assert.equal(bounce.classification, "bounce");

  // Build 20 openings in memory to verify computeDashboardMetrics
  const jobs = [];
  for (let i = 0; i < 8; i++) {
    jobs.push({
      id: `rem-${i}`,
      role: "Dev",
      company: "Co",
      channel: "Email",
      destination: "a@b.test",
      source: "",
      post: "",
      deadline: "",
      status: "Ready",
      archived: false,
      version: 1,
      createdAt: "",
      events: [],
    });
  }
  for (let i = 0; i < 8; i++) {
    jobs.push({
      id: `await-${i}`,
      role: "Dev",
      company: "Co",
      channel: i % 2 === 0 ? "Email" : "Form",
      destination: "a@b.test",
      source: "",
      post: "",
      deadline: "",
      status: "Applied",
      archived: false,
      version: 1,
      createdAt: "",
      events: [],
      threadEvents:
        i === 0
          ? [
              {
                id: "ev-auto",
                accountId: account.id,
                opportunityId: `await-${i}`,
                draftId: null,
                gmailMessageId: "gm-auto",
                gmailThreadId: "gt-auto",
                direction: "incoming",
                fromAddress: "noreply@co.test",
                toAddress: email,
                subject: "Thanks",
                snippet: "Thank you for applying",
                classification: "auto_ack",
                userOverride: "",
                uncertain: false,
                attachmentSha256: "",
                attachmentChanged: false,
                internalDate: "",
                createdAt: "",
              },
            ]
          : [],
    });
  }
  for (const cls of ["human_reply", "interview", "rejection"]) {
    jobs.push({
      id: `rep-${cls}`,
      role: "Dev",
      company: "Co",
      channel: "Email",
      destination: "a@b.test",
      source: "",
      post: "",
      deadline: "",
      status: "Replied",
      archived: false,
      version: 1,
      createdAt: "",
      events: [],
      threadEvents: [
        {
          id: `ev-${cls}`,
          accountId: account.id,
          opportunityId: `rep-${cls}`,
          draftId: null,
          gmailMessageId: `gm-${cls}`,
          gmailThreadId: `gt-${cls}`,
          direction: "incoming",
          fromAddress: "hr@co.test",
          toAddress: email,
          subject: "Re",
          snippet: "",
          classification: cls,
          userOverride: "",
          uncertain: false,
          attachmentSha256: "",
          attachmentChanged: false,
          internalDate: "",
          createdAt: "",
        },
      ],
    });
  }
  jobs.push({
    id: "bounced-1",
    role: "Dev",
    company: "Co",
    channel: "Email",
    destination: "bad@b.test",
    source: "",
    post: "",
    deadline: "",
    status: "Applied",
    archived: false,
    version: 1,
    createdAt: "",
    events: [],
    threadEvents: [
      {
        id: "ev-bounce",
        accountId: account.id,
        opportunityId: "bounced-1",
        draftId: null,
        gmailMessageId: "gm-bounce",
        gmailThreadId: "gt-bounce",
        direction: "incoming",
        fromAddress: "mailer-daemon@googlemail.com",
        toAddress: email,
        subject: "Delivery Status Notification",
        snippet: "",
        classification: "bounce",
        userOverride: "",
        uncertain: false,
        attachmentSha256: "",
        attachmentChanged: false,
        internalDate: "",
        createdAt: "",
      },
    ],
  });

  const metrics = computeDashboardMetrics(jobs);
  assert.equal(metrics.readyRemaining, 8);
  assert.equal(metrics.submitted, 12);
  assert.equal(metrics.humanReplies, 3);
  assert.equal(metrics.bounces, 1);
  assert.equal(metrics.awaitingReply, 8);

  // User override on a live DB event recomputes Opportunity status cleanly
  const pdf = await seedProfileAndPdf();
  const oOverride = await seedOpeningWithRevision({
    role: "Override Role",
    destination: "hr@override.test",
    post: "Hiring Override Role",
    pdf,
  });
  const dOverride = await createOrUpdateGmailDraft({
    opportunityId: oOverride.oppId,
    revisionId: oOverride.revId,
    accountId: account.id,
    clientRequestId: randomUUID(),
    transport: mock.transport,
  });
  mock.sendDraft(dOverride.draft.gmailDraftId, { attachmentBytes: pdf.pdfBytes });
  const incomingAck = mock.addIncoming({
    threadId: dOverride.draft.gmailThreadId,
    from: "noreply@override.test",
    subject: "Re: Override Role",
    body: "Thank you for applying. We received your application.",
    headers: [{ name: "Auto-Submitted", value: "auto-replied" }],
  });
  await reconcileGmailAccount({
    accountId: account.id,
    transport: mock.transport,
  });
  const beforeOverride = await db.opportunity.findUnique({
    where: { id: oOverride.oppId },
  });
  assert.equal(beforeOverride.status, "Applied");

  const evRow = await db.gmailThreadEvent.findFirst({
    where: { accountId: account.id, gmailMessageId: incomingAck.id },
  });
  await db.$transaction(async (tx) => {
    await tx.gmailThreadEvent.update({
      where: { id: evRow.id },
      data: { userOverride: "human_reply", uncertain: false },
    });
    await recomputeOpportunityFromEvents(tx, oOverride.oppId);
  });
  const afterOverride = await db.opportunity.findUnique({
    where: { id: oOverride.oppId },
  });
  assert.equal(afterOverride.status, "Replied");
});

test("backup and restore verify SQLite, revision links, PDF SHA-256 hashes, and credential exclusion", async () => {
  const backupDir = path.join(TMP_ROOT, "backup-bundle");
  const { manifest } = await backupWorkspace({
    dbPath: TMP_DB,
    uploadsDir: path.join(TMP_UPLOADS, "resumes"),
    targetDir: backupDir,
  });
  assert.equal(manifest.credentialsExcluded, true);
  assert.ok(manifest.pdfCount >= 1);
  assert.equal(
    fs.existsSync(path.join(backupDir, "token-test.json")),
    false,
  );

  const restoreTargetDir = path.join(TMP_ROOT, "restored-env");
  const restored = await restoreWorkspace({
    sourceDir: backupDir,
    dbPath: path.join(restoreTargetDir, "applyos.db"),
    uploadsDir: path.join(restoreTargetDir, "resumes"),
  });
  assert.ok(restored.checkedRevisions >= 1);
  const original = fs.readFileSync(restored.restoredDb);
  const damaged = Object.keys(manifest.pdfHashes).at(-1);
  fs.writeFileSync(path.join(backupDir, "resumes", damaged), "damaged");
  const scratch = path.join(restoreTargetDir, "scratch.db");
  fs.writeFileSync(scratch, "existing workspace");
  await assert.rejects(restoreWorkspace({
    sourceDir: backupDir, dbPath: scratch, uploadsDir: restored.restoredUploads,
  }), /integrity check failed/);
  assert.equal(fs.readFileSync(scratch,"utf8"), "existing workspace");
  assert.deepEqual(fs.readFileSync(restored.restoredDb), original);
});

test("Phase 4 additive migration preserves existing Phase 3 profile, jobs, events, and revisions", () => {
  const migDir = fs.mkdtempSync(path.join(os.tmpdir(), "applyos-p4-mig-"));
  const migDbPath = path.join(migDir, "pre_p4.db");
  const sqlDb = new DatabaseSync(migDbPath);

  for (const dir of [
    "20261209175529_daily_queue",
    "20261210051323_phase3_preparation",
    "20261210060902_revision_submission_lock",
  ]) {
    sqlDb.exec(
      fs.readFileSync(
        path.resolve("web/prisma/migrations", dir, "migration.sql"),
        "utf8",
      ),
    );
  }

  sqlDb
    .prepare(
      `INSERT INTO "Profile" ("id", "data", "updatedAt") VALUES ('default', '{"contact":{"fullName":"Test"}}', CURRENT_TIMESTAMP)`,
    )
    .run();
  sqlDb
    .prepare(
      `INSERT INTO "Opportunity" ("id", "company", "role", "channel", "destination", "source", "post", "deadline", "status")
       VALUES ('44444444-4444-4444-8444-444444444444', 'LegacyCo', 'Full Stack Developer', 'Email', 'hr@legacy.test', '', 'Post', '', 'Ready')`,
    )
    .run();

  sqlDb.exec(
    fs.readFileSync(
      path.resolve(
        "web/prisma/migrations/20261210140256_phase4_gmail/migration.sql",
      ),
      "utf8",
    ),
  );

  const opp = sqlDb
    .prepare(`SELECT company, status FROM "Opportunity" WHERE id = ?`)
    .get("44444444-4444-4444-8444-444444444444");
  const prof = sqlDb.prepare(`SELECT id FROM "Profile" WHERE id = 'default'`).get();
  assert.equal(opp.company, "LegacyCo");
  assert.equal(prof.id, "default");

  sqlDb.close();
  fs.rmSync(migDir, { recursive: true, force: true });
});

async function reviewFixture() {
  const pdf = await seedProfileAndPdf();
  const email = randomUUID() + "@applyos.test";
  const account = await seedAccount(email);
  const mock = createMockGmail(email);
  const opening = await seedOpeningWithRevision({role:"Frontend Developer",pdf});
  const create = (clientRequestId = randomUUID()) => createOrUpdateGmailDraft({
    accountId:account.id, opportunityId:opening.oppId, revisionId:opening.revId,
    transport: mock.transport, clientRequestId,
  });
  const sync = (forceFullResync = false) => reconcileGmailAccount({
    accountId:account.id,transport:mock.transport,forceFullResync,
  });
  return {pdf, account, mock, opening, create, sync};
}

test("uncertain sends never mark applied, lock a revision or count as sent", async () => {
  for (const problem of ["recipient", "extra recipient", "PDF", "unreadable", "weak match"]) {
    const {pdf, mock, opening, create, sync} = await reviewFixture();
    const { draft } = await create();
    const msg = mock.sendDraft(draft.gmailDraftId, {
      to: problem === "recipient" ? "other@acme.test" :
          problem === "extra recipient" ? "hr@acme.test, other@acme.test" : draft.recipient,
      attachmentBytes: problem === "PDF" ? Buffer.from("different") : pdf.pdfBytes,
    });
    if (problem === "unreadable") mock.attachments.clear();
    if (problem === "weak match") {
      msg.threadId = "unknown";
      msg.payload.headers = msg.payload.headers.filter(h=>!["X-ApplyOS-Draft-Key","Message-ID"].includes(h.name));
    }
    const result = await sync();
    assert.equal(result.synced, true);
    assert.equal(result.sentConfirmed,0,problem);
    const job = await db.opportunity.findUnique({
      where:{id:opening.oppId}, include:{revisions:true,drafts:true,threadEvents:true},
    });
    assert.equal(job.status,"Ready");
    assert.equal(job.appliedRevisionId,null);
    assert.equal(job.revisions[0].firstSubmittedAt,null);
    assert.equal(job.drafts[0].status,"needs_review");
    assert.equal(job.threadEvents[0].classification,"sent_uncertain");
    assert.equal((await create()).status,"needs_review");
    assert.equal(mock.drafts.size,0);
  }
});

test("lost response and incomplete listings cannot duplicate a draft, and later pages recover it", async () => {
  const {mock,create} = await reviewFixture();
  const list = mock.transport.listDrafts;
  mock.transport.listDrafts = async()=>({drafts:[]});
  mock.setTimeoutNextCreate();
  const request = randomUUID();
  assert.equal((await create(request)).status,"needs_review");
  assert.equal((await create(request)).status,"needs_review");
  assert.equal((await create()).status,"needs_review");
  assert.equal(mock.drafts.size,1);
  mock.transport.listDrafts = async (_token,_q,page)=>page ? list() : {drafts:[],nextPageToken:"page2"};
  assert.equal((await create()).recovered,true);
  assert.equal(mock.drafts.size,1);
});

test("Gmail-side recipient and attachment edits require replacement confirmation", async () => {
  const {mock, create} = await reviewFixture();
  const {draft} = await create();
  const payload = mock.drafts.get(draft.gmailDraftId).message.payload;
  const to = payload.headers.find(h=>h.name==="To");
  to.value = "changed@acme.test";
  assert.equal((await create()).status,"confirm_replace");
  to.value = draft.recipient;
  payload.parts[0].body.data = Buffer.from("changed").toString("base64url");
  assert.equal((await create()).status,"confirm_replace");
  payload.parts = [];
  assert.equal((await create()).status,"confirm_replace");
});

test("opted-in server sync recovers later pages, skips unrelated mail and respects disconnect", async () => {
  const {account, pdf, mock, create, opening, sync} = await reviewFixture();
  const {draft} = await create();
  const sent = mock.sendDraft(draft.gmailDraftId,{attachmentBytes:pdf.pdfBytes});
  const unrelated = mock.addIncoming({threadId:"other",from:"friend@private.test",subject:"Personal",body:"Unrelated"});
  const reply = mock.addIncoming({threadId:sent.threadId,from:draft.recipient,subject:"Re: Position",body:"Can you chat tomorrow?"});
  reply.internalDate = String(Number(sent.internalDate)+1000);
  mock.transport.getThread = async()=>({messages:[]});
  mock.transport.listMessages = async (_t,_q,_limit,page)=>page ?
    {messages:[sent,reply]} : {messages:[unrelated],nextPageToken:"page2"};
  mock.setExpireNextHistory();
  const calls = [];
  const tick = () => syncEnabledAccounts(async options=>{
    calls.push(options.accountId);
    return sync();
  });
  await tick();
  assert.deepEqual(calls,[]);
  await db.gmailAccount.update({where:{id:account.id},data:{autoSync:true}});
  await tick();
  const job = await db.opportunity.findUnique({where:{id:opening.oppId}});
  assert.equal(job.status,"Replied");
  assert.equal(await db.gmailThreadEvent.count({where:{accountId:account.id}}),2);
  await db.gmailAccount.update({where:{id:account.id},data:{status:"disconnected"}});
  await tick();
  assert.deepEqual(calls,[account.id]);
});
