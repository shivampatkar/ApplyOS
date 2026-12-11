import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { chromium } from "playwright";
import {
  emptyProfile,
  sampleProfile,
  parseResumeTextToProfile,
  diffProfileImport,
} from "../app/profile.ts";
import { analyzePreparation, termPresentInText } from "../app/prepare.ts";
import { generateMessages, diffMessageText } from "../app/lib/messages.ts";
import { extractPdfText, PdfExtractError } from "../app/lib/pdfExtract.ts";
import {
  buildResumeHtml,
  renderAndVerifyResumePdf,
} from "../app/lib/pdfRender.ts";

function makeJob(overrides = {}) {
  return {
    id: crypto.randomUUID(),
    company: "Northstar Labs",
    role: "Full Stack Developer",
    channel: "Form",
    destination: "https://jobs.example.test/apply",
    source: "https://www.linkedin.com/posts/123",
    post: "Company: Northstar Labs\nHiring Full Stack Developer (React, Node.js, PostgreSQL).",
    deadline: "",
    status: "Ready",
    archived: false,
    version: 1,
    createdAt: new Date().toISOString(),
    events: [],
    ...overrides,
  };
}

test("résumé aliases, inline skills, and separately dated positions stay grouped", () => {
  const profile = parseResumeTextToProfile([
    "Asha Rao", "Professional Summary: Mobile developer",
    "Technical Skills: React, TypeScript", "Internships", "Software Engineer",
    "Bright Labs | Jan 2024 - Dec 2024", "- Built a mobile app.",
    "Personal Projects", "Field Notes", "Tech Stack: React, SQLite", "- Saved offline notes.",
  ].join("\n"));
  assert.equal(profile.contact.summary, "Mobile developer");
  assert.deepEqual(profile.skillGroups[0].items, ["React", "TypeScript"]);
  assert.equal(profile.experiences.length, 1);
  assert.equal(profile.experiences[0].company, "Bright Labs");
  assert.equal(profile.experiences[0].startDate, "Jan 2024");
  assert.deepEqual(profile.projects[0].techStack, ["React", "SQLite"]);
});

test("profile manual edits survive conflicting PDF import diff", () => {
  const manual = emptyProfile();
  manual.contact.fullName = "Riya Sharma";
  manual.contact.email = "riya@example.test";
  manual.contactSources.fullName = "manual";
  manual.contactSources.email = "manual";
  manual.experiences.push({
    id: "exp-1",
    role: "Backend Engineer",
    company: "Verve Systems",
    location: "Remote",
    startDate: "Jan 2025",
    endDate: "",
    ongoing: true,
    bullets: ["Built Go-free Node.js APIs serving 10k req/min."],
    source: "manual",
  });

  const pdfText = [
    "Riya Sharma",
    "riya.old@example.test",
    "Experience",
    "Backend Engineer | Verve Systems | Mar 2024 - Dec 2024",
    "- Built REST APIs",
    "Skills",
    "Backend: Node.js, PostgreSQL",
  ].join("\n");

  const proposed = parseResumeTextToProfile(pdfText);
  const diff = diffProfileImport(manual, proposed);

  const emailDiff = diff.contact.find((c) => c.field === "email");
  assert.ok(emailDiff, "Conflicting email should be flagged");
  assert.equal(emailDiff.conflict, true);
  assert.equal(emailDiff.protectedManual, true);

  const expDiff = diff.experiences.find((e) =>
    e.proposed.company.includes("Verve Systems"),
  );
  assert.ok(expDiff, "Conflicting experience dates should be flagged");
  assert.equal(expDiff.conflict, true);
  assert.equal(expDiff.protectedManual, true);
  assert.equal(manual.experiences[0].startDate, "Jan 2025");
});

test("multi-role post isolates job-only answers, shares profile facts, and omits skipped prompts", () => {
  const post = [
    "Company: Horizon",
    "1. Full Stack Developer - React, Node.js",
    "2. Mobile Developer - React Native",
    "Requirements: Must mention your notice period and expected CTC.",
    "Apply via email: jobs@horizon.test",
  ].join("\n");

  const profile = sampleProfile();
  profile.facts.noticePeriod = {
    key: "noticePeriod",
    label: "Notice period / joining timeline",
    value: "Immediate",
    updatedAt: new Date().toISOString(),
    source: "clarification",
  };

  const job1 = makeJob({ role: "Full Stack Developer", channel: "Email", destination: "jobs@horizon.test", post });
  const job2 = makeJob({ role: "Mobile Developer", channel: "Email", destination: "jobs@horizon.test", post });

  const job1Answers = [
    {
      id: "a1",
      opportunityId: job1.id,
      key: "salaryExpectation",
      label: "Expected compensation / CTC",
      value: "12 LPA",
      status: "answered",
      scope: "job",
      updatedAt: new Date().toISOString(),
    },
    {
      id: "a2",
      opportunityId: job1.id,
      key: "roleAttribution",
      label: "Confirm requirements",
      value: "",
      status: "skipped",
      scope: "job",
      updatedAt: new Date().toISOString(),
    },
  ];

  const a1 = analyzePreparation(job1, profile, job1Answers);
  const a2 = analyzePreparation(job2, profile, []);

  assert.equal(
    a1.clarifications.some((c) => c.key === "roleAttribution"),
    false,
    "Skipped optional clarification should be omitted",
  );
  assert.equal(
    a1.clarifications.find((c) => c.key === "salaryExpectation")?.currentValue,
    "12 LPA",
  );
  assert.equal(
    a2.clarifications.find((c) => c.key === "salaryExpectation")?.status,
    "unanswered",
    "Job-only answer must not leak to second opening",
  );
  assert.equal(
    a2.clarifications.find((c) => c.key === "noticePeriod")?.currentValue,
    "Immediate",
    "Profile-saved fact must be reusable across openings",
  );
});

test("zero-overlap Go/AWS opening never injects Go or AWS into generated resume PDF", async () => {
  const profile = sampleProfile();
  const job = makeJob({
    role: "Go / AWS Backend Engineer",
    post: "Looking for a Go (Golang) and AWS Kubernetes developer to build cloud microservices.",
  });

  const analysis = analyzePreparation(job, profile, []);
  assert.equal(analysis.evidence.length, 0);
  assert.ok(analysis.gaps.includes("Go"));
  assert.ok(analysis.gaps.includes("AWS"));

  const rendered = await renderAndVerifyResumePdf({
    profile,
    selection: analysis.defaultSelection,
    answers: [],
    gaps: analysis.gaps,
  });

  assert.equal(rendered.verification.passed, true);
  assert.equal(rendered.verification.pageCount, 1);
  assert.equal(termPresentInText("Go", rendered.extractedText), false);
  assert.equal(termPresentInText("AWS", rendered.extractedText), false);
  assert.ok(rendered.extractedText.includes("Aarav Mehta"));
});

test("HTML escaping, special characters, and multi-page overflow detection", async () => {
  const profile = sampleProfile();
  profile.contact.fullName = 'Aarav <script>alert("x")</script> & Co';
  const { html } = buildResumeHtml(
    profile,
    analyzePreparation(makeJob(), profile, []).defaultSelection,
  );
  assert.equal(html.includes("<script>"), false);
  assert.ok(html.includes("&lt;script&gt;"));

  // Force multi-page overflow with many long experiences
  const longProfile = sampleProfile();
  longProfile.experiences = Array.from({ length: 12 }, (_, i) => ({
    id: `exp-long-${i}`,
    role: `Senior Systems Engineer ${i + 1}`,
    company: `Enterprise Corp ${i + 1}`,
    location: "Remote",
    startDate: "Jan 2020",
    endDate: "Dec 2024",
    ongoing: false,
    bullets: [
      "Architected distributed microservices pipelines handling millions of daily events with comprehensive observability and alerting.",
      "Led database sharding, query optimization, and zero-downtime schema migrations across multiple production clusters.",
      "Mentored engineering teams on automated testing, CI/CD release gates, and incident response playbooks.",
    ],
  }));

  const analysis = analyzePreparation(makeJob(), longProfile, []);
  const overflowResult = await renderAndVerifyResumePdf({
    profile: longProfile,
    selection: analysis.defaultSelection,
    answers: [],
    gaps: [],
  });
  assert.ok(
    overflowResult.verification.pageCount > 1,
    `Expected >1 pages for long resume, got ${overflowResult.verification.pageCount}`,
  );
  assert.ok(overflowResult.verification.overflowHint);
});

test("PDF extraction errors handle invalid, empty/scanned, and encrypted PDFs", async () => {
  await assert.rejects(
    () => extractPdfText(Buffer.from("not-a-pdf")),
    (err) => err instanceof PdfExtractError && err.code === "INVALID_FILE",
  );
  await assert.rejects(
    () => extractPdfText(Buffer.from("%PDF-1.4\n%corrupt-bytes")),
    (err) => err instanceof PdfExtractError && err.code === "CORRUPT_PDF",
  );

  // Blank PDF rendered with Chromium to test EMPTY_OR_SCANNED_PDF
  let browser;
  try {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  } catch {
    browser = await chromium.launch({ headless: true });
  }
  const page = await browser.newPage();
  await page.setContent("<html><body></body></html>");
  const blankPdf = Buffer.from(await page.pdf({ format: "A4" }));
  await browser.close();

  await assert.rejects(
    () => extractPdfText(blankPdf),
    (err) =>
      err instanceof PdfExtractError && err.code === "EMPTY_OR_SCANNED_PDF",
  );

  // Minimal synthetic encrypted PDF header/trailer to verify ENCRYPTED_PDF classification
  const encryptedPdf = Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 0 /Kids [] >>\nendobj\n3 0 obj\n<< /Filter /Standard /V 2 /R 3 /Length 128 /P -4 /O <00> /U <00> >>\nendobj\ntrailer\n<< /Size 4 /Root 1 0 R /Encrypt 3 0 R >>\nstartxref\n100\n%%EOF",
  );
  await assert.rejects(
    () => extractPdfText(encryptedPdf),
    (err) => err instanceof PdfExtractError && err.code === "ENCRYPTED_PDF",
  );
});

test("email and DM generator follows 5-part structure, exact subject, attachment rule, and diffing", () => {
  const profile = sampleProfile();
  const post =
    'Subject: "React Native Builder - Candidate"\nHiring React Native Developer with Expo and TypeScript.\nSend to hr@orbit.test or jobs@orbit.test';
  const job = makeJob({
    role: "React Native Developer",
    channel: "Email",
    destination: "",
    post,
  });

  const analysis = analyzePreparation(job, profile, []);
  const withPdf = generateMessages(job, profile, analysis, [], {
    hasPdfAttachment: true,
  });
  const withoutPdf = generateMessages(job, profile, analysis, [], {
    hasPdfAttachment: false,
  });

  assert.equal(withPdf.emailSubject, "React Native Builder - Candidate");
  assert.ok(
    withPdf.warnings.some((w) => w.includes("Multiple emails")),
    "Should warn on ambiguous recipients",
  );
  assert.equal(
    /okay if i shared my resume/i.test(withPdf.emailBody),
    false,
    "Must not ask permission to share an already-attached resume",
  );
  assert.ok(/attached/i.test(withPdf.emailBody));
  assert.ok(/okay if i shared my resume/i.test(withoutPdf.emailBody));
  assert.equal(
    /hope this (?:email|message) finds you well|my name is/i.test(
      withPdf.emailBody,
    ),
    false,
  );
  const bodyParagraph = withPdf.emailBody.split("\n\n")[0];
  const sentences = bodyParagraph
    .split(/(?<=[.?!])\s+/)
    .filter((s) => s.trim().length > 0);
  assert.ok(
    sentences.length >= 3 && sentences.length <= 5,
    `Expected 3-5 sentences, got ${sentences.length}`,
  );

  const diff = diffMessageText("Line 1\nMy custom edit", "Line 1\nGenerated line");
  assert.ok(diff.some((d) => d.type === "removed" && d.text === "My custom edit"));
  assert.ok(diff.some((d) => d.type === "added" && d.text === "Generated line"));
});

test("Phase 3 additive migration preserves pre-Phase-3 SQLite Opportunity and Event rows", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "applyos-mig-"));
  const tmpDbPath = path.join(tmpDir, "test.db");

  // Use Node's built-in node:sqlite (Node 22.5+ / 25) to apply Phase 1 + Phase 3 migrations
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(tmpDbPath);

  const phase1Sql = fs.readFileSync(
    path.resolve("web/prisma/migrations/20261209175529_daily_queue/migration.sql"),
    "utf8",
  );
  const phase3Sql = fs.readFileSync(
    path.resolve("web/prisma/migrations/20261210051323_phase3_preparation/migration.sql"),
    "utf8",
  );

  db.exec(phase1Sql);
  db.prepare(
    `INSERT INTO "Opportunity" ("id", "company", "role", "channel", "destination", "source", "post", "deadline", "status")
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    "11111111-1111-4111-8111-111111111111",
    "PrePhase3Co",
    "Full Stack Developer",
    "Form",
    "https://example.org/apply",
    "",
    "Legacy post",
    "",
    "Applied",
  );
  db.prepare(
    `INSERT INTO "Event" ("opportunityId", "label") VALUES (?, ?)`,
  ).run("11111111-1111-4111-8111-111111111111", "Marked applied");

  // Apply additive Phase 3 migration
  db.exec(phase3Sql);

  const row = db
    .prepare(`SELECT id, company, status, appliedRevisionId FROM "Opportunity" WHERE id = ?`)
    .get("11111111-1111-4111-8111-111111111111");
  assert.equal(row.company, "PrePhase3Co");
  assert.equal(row.status, "Applied");
  assert.equal(row.appliedRevisionId, null);

  const eventCount = db
    .prepare(`SELECT COUNT(*) AS cnt FROM "Event"`)
    .get();
  assert.equal(eventCount.cnt, 1);

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("Fix 1: recipient resolution handles ambiguous, skipped, confirmed, single, duplicate, invalid, and role-scoped contacts", () => {
  const profile = sampleProfile();

  // Two distinct addresses -> blank recipient and ambiguity warning
  const twoEmailJob = makeJob({
    channel: "Email",
    destination: "",
    post: "Frontend Developer. Email first@acme.test or second@acme.test",
  });
  const ambigAnalysis = analyzePreparation(twoEmailJob, profile, []);
  const ambigMsg = generateMessages(twoEmailJob, profile, ambigAnalysis, [], {
    hasPdfAttachment: true,
  });
  assert.equal(ambigAnalysis.resolvedRecipient.status, "ambiguous");
  assert.equal(ambigMsg.recipient, "");
  assert.ok(ambigMsg.warnings.some((w) => /multiple emails/i.test(w)));

  // Skipped recipient -> remains blank, no fallback to first@acme.test
  const skippedAnalysis = analyzePreparation(twoEmailJob, profile, [
    {
      id: "r-skip",
      opportunityId: twoEmailJob.id,
      key: "recipientEmail",
      label: "Confirm recipient email address",
      value: "",
      status: "skipped",
      scope: "job",
      updatedAt: new Date().toISOString(),
    },
  ]);
  const skippedMsg = generateMessages(twoEmailJob, profile, skippedAnalysis, [], {
    hasPdfAttachment: true,
  });
  assert.equal(skippedMsg.recipient, "");
  assert.equal(skippedAnalysis.resolvedRecipient.status, "skipped");

  // Confirmed second address -> clears ambiguity warning
  const confirmedAnalysis = analyzePreparation(twoEmailJob, profile, [
    {
      id: "r-ok",
      opportunityId: twoEmailJob.id,
      key: "recipientEmail",
      label: "Confirm recipient email address",
      value: "second@acme.test",
      status: "answered",
      scope: "job",
      updatedAt: new Date().toISOString(),
    },
  ]);
  const confirmedMsg = generateMessages(twoEmailJob, profile, confirmedAnalysis, [], {
    hasPdfAttachment: true,
  });
  assert.equal(confirmedMsg.recipient, "second@acme.test");
  assert.equal(confirmedAnalysis.resolvedRecipient.status, "confirmed");
  assert.equal(
    confirmedMsg.warnings.some((w) => /multiple emails/i.test(w)),
    false,
  );

  // Invalid answer -> rejected, recipient stays blank
  const invalidAnalysis = analyzePreparation(twoEmailJob, profile, [
    {
      id: "r-bad",
      opportunityId: twoEmailJob.id,
      key: "recipientEmail",
      label: "Confirm recipient email address",
      value: "not-an-email",
      status: "answered",
      scope: "job",
      updatedAt: new Date().toISOString(),
    },
  ]);
  assert.equal(invalidAnalysis.resolvedRecipient.status, "invalid");
  assert.equal(invalidAnalysis.resolvedRecipient.value, "");

  // Repeated copies of one address -> single distinct candidate inferred
  const dupAddressJob = makeJob({
    channel: "Email",
    destination: "",
    post: "Frontend Developer. Send to jobs@acme.test (or JOBS@ACME.TEST).",
  });
  const dupAnalysis = analyzePreparation(dupAddressJob, profile, []);
  assert.equal(dupAnalysis.resolvedRecipient.status, "inferred");
  assert.equal(dupAnalysis.resolvedRecipient.value, "jobs@acme.test");

  // Separate contacts for two roles in one post
  const splitPost = [
    "Frontend Developer - React - one@acme.test",
    "Backend Developer - Node.js - two@acme.test",
  ].join("\n");
  const role1 = makeJob({
    role: "Frontend Developer",
    channel: "Email",
    destination: "",
    post: splitPost,
  });
  const role2 = makeJob({
    role: "Backend Developer",
    channel: "Email",
    destination: "",
    post: splitPost,
  });
  assert.equal(
    analyzePreparation(role1, profile, []).resolvedRecipient.value,
    "one@acme.test",
  );
  assert.equal(
    analyzePreparation(role2, profile, []).resolvedRecipient.value,
    "two@acme.test",
  );
});

test("a missing role contact requires confirmation even on previously imported openings", () => {
  const profile = sampleProfile();
  const front = "Frontend Developer — 0-2 years";
  const back = "Backend Developer — 0-2 years — backend@acme.test";
  for (const post of [front + "\n" + back, back + "\n" + front, front + " | " + back]) {
    for (const destination of ["", "backend@acme.test"]) {
      const job = makeJob({ role:"Frontend Developer", channel:"Email", post, destination,
        events:[{label:"Imported from hiring post"}] });
      const analysis = analyzePreparation(job,profile,[]);
      assert.deepEqual(analysis.candidateEmails, []);
      assert.equal(analysis.resolvedRecipient.value, "");
      assert.ok(analysis.missingRequiredSteps.some(step=>step.includes("recipient")));
      const answers = [{key:"recipientEmail", status:"answered",value:"front@acme.test",scope:"job"}];
      assert.equal(analyzePreparation(job,profile,answers).resolvedRecipient.value, "front@acme.test");
    }
  }
  const shared = makeJob({ role:"Frontend Developer",channel:"Email", destination:"",
    post:front+"\nBackend Developer — 0-2 years\nPlease email jobs@acme.test" });
  assert.equal(analyzePreparation(shared,profile,[]).resolvedRecipient.value,"jobs@acme.test");
});

test("Fix 2: reusable profile facts appear once when requested, yield to job overrides, and honor skips", () => {
  const profile = sampleProfile();
  profile.facts.noticePeriod = {
    key: "noticePeriod",
    label: "Notice period",
    value: "17 days",
    updatedAt: new Date().toISOString(),
    source: "clarification",
  };
  profile.facts.salaryExpectation = {
    key: "salaryExpectation",
    label: "Expected compensation",
    value: "15 LPA",
    updatedAt: new Date().toISOString(),
    source: "clarification",
  };

  const askNoticeJob = makeJob({
    role: "Full Stack Developer",
    channel: "Email",
    destination: "hr@acme.test",
    post: "Hiring Full Stack Developer with React and Node.js. Include notice period.",
  });

  // Profile fact appears once in Email and DM; unrequested compensation is omitted
  const aProfile = analyzePreparation(askNoticeJob, profile, []);
  const mProfile = generateMessages(askNoticeJob, profile, aProfile, [], {
    hasPdfAttachment: true,
  });
  assert.equal(mProfile.emailBody.match(/17 days/g)?.length, 1);
  assert.equal(mProfile.dmBody.match(/17 days/g)?.length, 1);
  assert.equal(mProfile.emailBody.includes("15 LPA"), false);

  // Job override takes precedence over profile fact
  const aOverride = analyzePreparation(askNoticeJob, profile, [
    {
      id: "np-override",
      opportunityId: askNoticeJob.id,
      key: "noticePeriod",
      label: "Notice period",
      value: "30 days",
      status: "answered",
      scope: "job",
      updatedAt: new Date().toISOString(),
    },
  ]);
  const mOverride = generateMessages(askNoticeJob, profile, aOverride, [], {
    hasPdfAttachment: true,
  });
  assert.equal(mOverride.emailBody.match(/30 days/g)?.length, 1);
  assert.equal(mOverride.emailBody.includes("17 days"), false);

  // Explicit skip suppresses profile fallback and keeps required prompt visible as unresolved
  const aSkipped = analyzePreparation(askNoticeJob, profile, [
    {
      id: "np-skip",
      opportunityId: askNoticeJob.id,
      key: "noticePeriod",
      label: "Notice period",
      value: "",
      status: "skipped",
      scope: "job",
      updatedAt: new Date().toISOString(),
    },
  ]);
  const mSkipped = generateMessages(askNoticeJob, profile, aSkipped, [], {
    hasPdfAttachment: true,
  });
  assert.equal(mSkipped.emailBody.includes("17 days"), false);
  const skippedPrompt = aSkipped.clarifications.find(
    (c) => c.key === "noticePeriod",
  );
  assert.equal(skippedPrompt?.status, "skipped");
  assert.equal(skippedPrompt?.required, true);
  assert.ok(aSkipped.missingRequiredSteps.some((s) => s.includes("Notice period")));

  // Post that asks none of those facts includes none of them
  const plainJob = makeJob({
    role: "Full Stack Developer",
    channel: "Email",
    destination: "hr@acme.test",
    post: "Hiring Full Stack Developer with React and Node.js.",
  });
  const aPlain = analyzePreparation(plainJob, profile, []);
  const mPlain = generateMessages(plainJob, profile, aPlain, [], {
    hasPdfAttachment: true,
  });
  assert.equal(mPlain.emailBody.includes("17 days"), false);
  assert.equal(mPlain.emailBody.includes("15 LPA"), false);
});

test("Fix 3: revision_submission_lock migration backfills currently bound revisions", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "applyos-lock-mig-"));
  const tmpDbPath = path.join(tmpDir, "test.db");
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(tmpDbPath);

  const m1 = fs.readFileSync(
    path.resolve("web/prisma/migrations/20261209175529_daily_queue/migration.sql"),
    "utf8",
  );
  const m2 = fs.readFileSync(
    path.resolve("web/prisma/migrations/20261210051323_phase3_preparation/migration.sql"),
    "utf8",
  );
  const m3 = fs.readFileSync(
    path.resolve("web/prisma/migrations/20261210060902_revision_submission_lock/migration.sql"),
    "utf8",
  );

  db.exec(m1);
  db.exec(m2);
  db.prepare(
    `INSERT INTO "Opportunity" ("id", "company", "role", "channel", "destination", "source", "post", "deadline", "status", "appliedRevisionId")
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    "22222222-2222-4222-8222-222222222222",
    "LockCo",
    "Full Stack Developer",
    "Form",
    "https://example.org",
    "",
    "Post",
    "",
    "Applied",
    "33333333-3333-4333-8333-333333333333",
  );
  db.prepare(
    `INSERT INTO "PreparationRevision" ("id", "opportunityId", "revisionNumber", "roleSnapshot", "channelSnapshot", "profileSnapshot", "answersSnapshot", "selectionSnapshot", "checksSnapshot", "createdAt")
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    "33333333-3333-4333-8333-333333333333",
    "22222222-2222-4222-8222-222222222222",
    1,
    "Full Stack Developer",
    "Form",
    "{}",
    "[]",
    "{}",
    "{}",
    "2026-12-10 05:00:00",
  );
  db.prepare(
    `INSERT INTO "Event" ("opportunityId", "label", "createdAt") VALUES (?, ?, ?)`,
  ).run(
    "22222222-2222-4222-8222-222222222222",
    "Marked applied",
    "2026-12-10 05:10:00",
  );

  db.exec(m3);

  const rev = db
    .prepare(`SELECT "firstSubmittedAt" FROM "PreparationRevision" WHERE "id" = ?`)
    .get("33333333-3333-4333-8333-333333333333");
  assert.equal(rev.firstSubmittedAt, "2026-12-10 05:10:00");

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
