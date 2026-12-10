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
