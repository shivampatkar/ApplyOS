import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  validUrl,
  type JobAnswerRecord,
  type PdfCheckItem,
  type PdfVerificationResult,
  type ProfileData,
  type TailoredSelection,
} from "../model.ts";
import { termPresentInText } from "../prepare.ts";
import { extractPdfText } from "./pdfExtract.ts";

export function getResumeDir(): string {
  if (process.env.APPLYOS_UPLOADS_DIR) {
    return path.resolve(process.env.APPLYOS_UPLOADS_DIR, "resumes");
  }
  return path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "uploads",
    "resumes",
  );
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^mailto:[^\s\r\n]+@[^\s\r\n]+$/i.test(trimmed)) return trimmed;
  if (/^tel:[+\d\s()-]{5,}$/i.test(trimmed)) return trimmed;
  if (validUrl(trimmed)) return trimmed;
  return "";
}

function orderedByIds<T extends { id: string }>(items: T[], ids: string[]): T[] {
  const map = new Map(items.map((item) => [item.id, item]));
  const result: T[] = [];
  for (const id of ids) {
    const found = map.get(id);
    if (found) result.push(found);
  }
  return result;
}

export function buildResumeHtml(
  profile: ProfileData,
  selection: TailoredSelection,
  _answers: JobAnswerRecord[] = [],
): { html: string; headings: string[] } {
  const headings: string[] = [];
  const headline = (selection.headline || profile.contact.headline).trim();
  const summary = (selection.summary || profile.contact.summary).trim();

  const experiences = orderedByIds(profile.experiences, selection.experienceIds);
  const projects = orderedByIds(profile.projects, selection.projectIds);
  const skillGroups = orderedByIds(profile.skillGroups, selection.skillGroupIds);
  const achievements = orderedByIds(
    profile.achievements,
    selection.achievementIds,
  );

  const contactParts: string[] = [];
  if (profile.contact.location) {
    contactParts.push(`<span>${escapeHtml(profile.contact.location)}</span>`);
  }
  if (profile.contact.phone) {
    const tel = safeHref(`tel:${profile.contact.phone}`);
    contactParts.push(
      tel
        ? `<a href="${escapeHtml(tel)}">${escapeHtml(profile.contact.phone)}</a>`
        : `<span>${escapeHtml(profile.contact.phone)}</span>`,
    );
  }
  if (profile.contact.email) {
    const mail = safeHref(`mailto:${profile.contact.email}`);
    contactParts.push(
      mail
        ? `<a href="${escapeHtml(mail)}">${escapeHtml(profile.contact.email)}</a>`
        : `<span>${escapeHtml(profile.contact.email)}</span>`,
    );
  }
  for (const link of profile.links) {
    if (!link.url) continue;
    const href = safeHref(link.url);
    const label = link.label ? `${link.label}: ${link.url.replace(/^https?:\/\//i, "")}` : link.url.replace(/^https?:\/\//i, "");
    contactParts.push(
      href
        ? `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`
        : `<span>${escapeHtml(label)}</span>`,
    );
  }

  let body = `<header class="header">
    <h1>${escapeHtml(profile.contact.fullName || "Candidate Resume")}</h1>
    ${headline ? `<div class="headline">${escapeHtml(headline)}</div>` : ""}
    ${contactParts.length ? `<div class="contact">${contactParts.join(' <span aria-hidden="true">|</span> ')}</div>` : ""}
  </header>`;

  if (summary) {
    headings.push("Summary");
    body += `<section><h2>Summary</h2><p class="summary">${escapeHtml(summary)}</p></section>`;
  }

  if (skillGroups.length) {
    headings.push("Technical Skills");
    body += `<section><h2>Technical Skills</h2>${skillGroups
      .map(
        (sg) =>
          `<div class="skill-row"><strong>${escapeHtml(sg.category || "Skills")}:</strong> ${escapeHtml(sg.items.join(", "))}</div>`,
      )
      .join("")}</section>`;
  }

  if (experiences.length) {
    headings.push("Experience");
    body += `<section><h2>Experience</h2>${experiences
      .map((exp) => {
        const order = selection.experienceBullets[exp.id];
        const bullets = Array.isArray(order)
          ? order.map((idx) => exp.bullets[idx]).filter(Boolean)
          : exp.bullets;
        const dates = [
          exp.startDate,
          exp.ongoing ? "Present" : exp.endDate,
        ]
          .filter(Boolean)
          .join(" – ");
        return `<article class="entry">
          <div class="entry-head"><strong>${escapeHtml(exp.role || exp.company)}</strong><span>${escapeHtml(dates)}</span></div>
          ${exp.company || exp.location ? `<div class="entry-sub"><span>${escapeHtml(exp.company)}</span><span>${escapeHtml(exp.location)}</span></div>` : ""}
          ${bullets.length ? `<ul>${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>` : ""}
        </article>`;
      })
      .join("")}</section>`;
  }

  if (projects.length) {
    headings.push("Projects");
    body += `<section><h2>Projects</h2>${projects
      .map((proj) => {
        const badgeHref = safeHref(proj.linkOrBadge);
        const badgeHtml = proj.linkOrBadge
          ? badgeHref
            ? `<a href="${escapeHtml(badgeHref)}">${escapeHtml(proj.linkOrBadge)}</a>`
            : `<span>${escapeHtml(proj.linkOrBadge)}</span>`
          : "";
        return `<article class="entry">
          <div class="entry-head"><strong>${escapeHtml(proj.name)}</strong>${badgeHtml}</div>
          ${proj.techStack.length ? `<div class="tech">${escapeHtml(proj.techStack.join(", "))}</div>` : ""}
          ${proj.bullets.length ? `<ul>${proj.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>` : ""}
        </article>`;
      })
      .join("")}</section>`;
  }

  if (profile.education.length) {
    headings.push("Education");
    body += `<section><h2>Education</h2>${profile.education
      .map((edu) => {
        const dates = [edu.startDate, edu.endDate].filter(Boolean).join(" – ");
        return `<article class="entry">
          <div class="entry-head"><strong>${escapeHtml(edu.institution)}</strong><span>${escapeHtml(dates)}</span></div>
          ${edu.degree || edu.grade ? `<div class="entry-sub"><span>${escapeHtml(edu.degree)}</span><span>${escapeHtml(edu.grade)}</span></div>` : ""}
        </article>`;
      })
      .join("")}</section>`;
  }

  if (achievements.length) {
    headings.push("Achievements");
    body += `<section><h2>Achievements</h2><ul>${achievements
      .map((a) => `<li>${escapeHtml(a.text)}</li>`)
      .join("")}</ul></section>`;
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @page { size: A4; margin: 9mm 11mm; }
  body {
    font-family: Arial, Helvetica, sans-serif;
    color: #161616;
    background: #fff;
    font-size: 9.5pt;
    line-height: 1.32;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .header { text-align: center; margin-bottom: 8px; }
  h1 { font-size: 18pt; font-weight: 700; letter-spacing: 0.3px; }
  .headline { font-size: 10pt; font-weight: 600; color: #2b2b2b; margin-top: 2px; }
  .contact { font-size: 8.6pt; color: #333; margin-top: 3px; line-height: 1.4; }
  .contact a, .entry-head a { color: #161616; text-decoration: none; }
  section { margin-top: 7px; }
  h2 {
    font-size: 9.6pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    border-bottom: 1px solid #222;
    padding-bottom: 2px;
    margin-bottom: 4px;
  }
  .summary { font-size: 9pt; }
  .skill-row { font-size: 8.8pt; margin-bottom: 2px; }
  .entry { margin-bottom: 5px; break-inside: avoid; }
  .entry-head { display: flex; justify-content: space-between; gap: 10px; font-size: 9.2pt; }
  .entry-sub { display: flex; justify-content: space-between; gap: 10px; font-style: italic; font-size: 8.7pt; color: #333; margin-bottom: 2px; }
  .tech { font-style: italic; font-size: 8.5pt; color: #333; margin-bottom: 2px; }
  ul { padding-left: 15px; }
  li { font-size: 8.8pt; margin-bottom: 1.5px; }
</style>
</head>
<body>${body}</body>
</html>`;

  return { html, headings };
}

export async function renderAndVerifyResumePdf(input: {
  profile: ProfileData;
  selection: TailoredSelection;
  answers: JobAnswerRecord[];
  gaps: string[];
}): Promise<{
  pdfBytes: Buffer;
  sha256: string;
  extractedText: string;
  verification: PdfVerificationResult;
}> {
  const { html, headings } = buildResumeHtml(
    input.profile,
    input.selection,
    input.answers,
  );

  let browser;
  try {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  } catch {
    browser = await chromium.launch({ headless: true });
  }

  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) => route.abort());
    await page.setContent(html, { waitUntil: "domcontentloaded" });

    const domMetrics = await page.evaluate(() => {
      const root = document.documentElement;
      const horizontalOverflow = root.scrollWidth > root.clientWidth + 1;
      let clipped = 0;
      for (const el of document.querySelectorAll("section, article, div, p, li")) {
        const style = getComputedStyle(el);
        if (el.scrollWidth > el.clientWidth + 2) clipped++;
        if (
          style.overflowY === "hidden" &&
          el.scrollHeight > el.clientHeight + 2
        ) {
          clipped++;
        }
      }
      return {
        horizontalOverflow,
        clipped,
        bodyHeight: document.body.scrollHeight,
      };
    });

    const pdfBytes = Buffer.from(
      await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "9mm", right: "11mm", bottom: "9mm", left: "11mm" },
      }),
    );

    const extracted = await extractPdfText(pdfBytes);
    const upperText = extracted.text.toUpperCase();

    let lastPos = -1;
    let orderOk = true;
    for (const h of headings) {
      const pos = upperText.indexOf(h.toUpperCase(), Math.max(0, lastPos));
      if (pos === -1 || pos < lastPos) {
        orderOk = false;
        break;
      }
      lastPos = pos;
    }

    const expectedContacts = [
      input.profile.contact.fullName,
      input.profile.contact.email,
      input.profile.contact.phone,
    ].filter(Boolean);
    const missingContacts = expectedContacts.filter(
      (c) => !extracted.text.toLowerCase().includes(c.toLowerCase()),
    );

    const leakedGaps = input.gaps.filter((gap) =>
      termPresentInText(gap, extracted.text),
    );

    const checks: PdfCheckItem[] = [
      {
        id: "extracted-text",
        label: "Selectable text",
        status: extracted.text.trim().length > 0 ? "pass" : "fail",
        detail: `${extracted.text.split(/\s+/).filter(Boolean).length} words extracted`,
      },
      {
        id: "reading-order",
        label: "Single-column reading order",
        status: orderOk ? "pass" : "warn",
        detail: orderOk
          ? `${headings.length} headings in sequential order`
          : "Verify section order in the preview",
      },
      {
        id: "contact-fields",
        label: "Confirmed contact fields",
        status:
          expectedContacts.length === 0
            ? "warn"
            : missingContacts.length === 0
              ? "pass"
              : "fail",
        detail:
          expectedContacts.length === 0
            ? "No contact details entered yet"
            : missingContacts.length === 0
              ? `${expectedContacts.length} contact fields verified`
              : `Missing in PDF: ${missingContacts.join(", ")}`,
      },
      {
        id: "unsupported-claims",
        label: "No unconfirmed skill claims",
        status: leakedGaps.length === 0 ? "pass" : "fail",
        detail:
          leakedGaps.length === 0
            ? input.gaps.length
              ? `Confirmed absent: ${input.gaps.join(", ")}`
              : "All content comes from confirmed profile facts"
            : `Unexpected gap terms appeared: ${leakedGaps.join(", ")}`,
      },
      {
        id: "wrapping-clipping",
        label: "Wrapping & clipping",
        status:
          !domMetrics.horizontalOverflow && domMetrics.clipped === 0
            ? "pass"
            : "warn",
        detail:
          !domMetrics.horizontalOverflow && domMetrics.clipped === 0
            ? "No horizontal overflow or clipped blocks"
            : "Long lines or clipped content detected — shorten long entries",
      },
      {
        id: "page-count",
        label: "One-page target",
        status: extracted.pageCount === 1 ? "pass" : "warn",
        detail:
          extracted.pageCount === 1
            ? "Fits cleanly on 1 A4 page"
            : `Rendered ${extracted.pageCount} pages — remove older bullets or a project to fit 1 page`,
      },
    ];

    const overflowHint =
      extracted.pageCount > 1
        ? `This resume spans ${extracted.pageCount} pages. Uncheck secondary bullets, shorten your summary, or omit an older project below to tighten it to 1 page.`
        : undefined;

    const sha256 = createHash("sha256").update(pdfBytes).digest("hex");
    return {
      pdfBytes,
      sha256,
      extractedText: extracted.text,
      verification: {
        passed: checks.every((c) => c.status !== "fail"),
        pageCount: extracted.pageCount,
        wordCount: extracted.text.split(/\s+/).filter(Boolean).length,
        checks,
        overflowHint,
      },
    };
  } finally {
    await browser.close();
  }
}

export function safePdfPath(fileKey: string): string | null {
  if (!/^[a-f0-9-]{36}$/.test(fileKey)) return null;
  const dir = getResumeDir();
  const resolved = path.resolve(dir, `${fileKey}.pdf`);
  if (path.dirname(resolved) !== dir) return null;
  return resolved;
}

export async function savePdfFile(pdfBytes: Buffer): Promise<string> {
  const fileKey = randomUUID();
  const target = safePdfPath(fileKey);
  if (!target) throw new Error("Invalid generated file key");
  await fs.mkdir(getResumeDir(), { recursive: true });
  await fs.writeFile(target, pdfBytes);
  return fileKey;
}

export async function deletePdfFile(fileKey: string): Promise<void> {
  const target = safePdfPath(fileKey);
  if (!target) return;
  await fs.unlink(target).catch(() => {});
}

export async function readPdfFile(fileKey: string): Promise<Buffer | null> {
  const target = safePdfPath(fileKey);
  if (!target) return null;
  try {
    return await fs.readFile(target);
  } catch {
    return null;
  }
}
