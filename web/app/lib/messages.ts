import type { Job, JobAnswerRecord, ProfileData } from "../model";
import type { PreparationAnalysis } from "../prepare";

export type GeneratedMessages = {
  emailSubject: string;
  emailBody: string;
  dmBody: string;
  recipient: string;
  warnings: string[];
  hasRequiredSubject: boolean;
};

export type DiffLine = {
  type: "same" | "removed" | "added";
  text: string;
};

function firstSentence(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.replace(/[.!?]+$/, "");
}

function buildSignature(profile: ProfileData): string {
  const lines = ["Best regards,"];
  if (profile.contact.fullName) lines.push(profile.contact.fullName);
  if (profile.contact.headline) lines.push(profile.contact.headline);
  if (profile.contact.phone) lines.push(`Phone: ${profile.contact.phone}`);
  for (const link of profile.links.slice(0, 3)) {
    if (link.url) lines.push(`${link.label || "Link"}: ${link.url}`);
  }
  return lines.join("\n");
}

function fillSubjectPlaceholders(subject: string, profile: ProfileData): string {
  const name = profile.contact.fullName.trim();
  if (!name) return subject;
  return subject
    .replace(/\[(?:your\s+)?name\]|\<(?:your\s+)?name\>/gi, name)
    .trim();
}

function defaultSubject(role: string, profile: ProfileData): string {
  const cleanRole = (role || "Software Developer").trim();
  const name = profile.contact.fullName.trim();
  const candidate = name ? `${cleanRole} - ${name}` : cleanRole;
  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length <= 8) return candidate;
  return words.slice(0, 8).join(" ");
}

function selectOpener(
  profile: ProfileData,
  analysis: PreparationAnalysis,
): string {
  const topAchievement = analysis.rankedAchievements[0]?.item.text;
  if (topAchievement) {
    return `In my recent work, I ${firstSentence(topAchievement).replace(/^[Ii]\s+/, "")}.`;
  }
  const topExp = analysis.rankedExperiences[0]?.item;
  if (topExp?.bullets[0]) {
    const roleLabel = topExp.role || "developer";
    return `As a ${roleLabel}${topExp.company ? ` at ${topExp.company}` : ""}, I ${firstSentence(topExp.bullets[0]).replace(/^[Ii]\s+/, "")}.`;
  }
  const topProj = analysis.rankedProjects[0]?.item;
  if (topProj?.bullets[0]) {
    return `I built ${topProj.name}, where I ${firstSentence(topProj.bullets[0]).replace(/^[Ii]\s+/, "")}.`;
  }
  if (profile.contact.headline) {
    return `I'm a ${profile.contact.headline} focused on shipping reliable production software.`;
  }
  return "I build production web and mobile software with a focus on clean architecture and reliability.";
}

function selectHook(
  job: Job,
  analysis: PreparationAnalysis,
): string {
  const matched = analysis.evidence
    .slice(0, 3)
    .map((e) => e.term)
    .join(", ");
  const companyPart = job.company ? ` at ${job.company}` : "";
  const rolePart = job.role || "this role";
  const topProject = analysis.rankedProjects[0]?.item;
  const topExp = analysis.rankedExperiences[0]?.item;

  let hook = matched
    ? `Your post for ${rolePart}${companyPart} highlights ${matched}, which aligns directly with my hands-on work${topProject ? ` on ${topProject.name}` : topExp?.company ? ` at ${topExp.company}` : ""}.`
    : `I saw your opening for ${rolePart}${companyPart} and would love to bring my hands-on engineering experience to your team.`;

  const extraFacts: string[] = [];
  const seenKeys = new Set<string>();
  for (const fact of analysis.resolvedFacts) {
    if (!fact.value || seenKeys.has(fact.key)) continue;
    seenKeys.add(fact.key);
    extraFacts.push(`${fact.label}: ${fact.value}`);
  }
  if (extraFacts.length) {
    hook += ` For your reference, ${extraFacts.join("; ")}.`;
  }
  return hook;
}

export function generateMessages(
  job: Job,
  profile: ProfileData,
  analysis: PreparationAnalysis,
  _answers: JobAnswerRecord[],
  options: { hasPdfAttachment: boolean },
): GeneratedMessages {
  const warnings: string[] = [];
  const recipient = analysis.resolvedRecipient.value;
  if (analysis.resolvedRecipient.warning) {
    warnings.push(analysis.resolvedRecipient.warning);
  }
  for (const step of analysis.missingRequiredSteps) {
    if (
      !analysis.resolvedRecipient.warning ||
      !step.includes("recipient")
    ) {
      warnings.push(`Missing required detail (${step}).`);
    }
  }

  const emailSubject = analysis.requiredSubject
    ? fillSubjectPlaceholders(analysis.requiredSubject, profile)
    : defaultSubject(job.role, profile);

  const opener = selectOpener(profile, analysis);
  const hook = selectHook(job, analysis);
  const ask = options.hasPdfAttachment
    ? "I've attached my tailored resume for your review — are you open to a brief 10-minute chat this week?"
    : "Would it be okay if I shared my resume with you?";

  const paragraph = `${opener} ${hook} ${ask}`;
  const signature = buildSignature(profile);
  const emailBody = `${paragraph}\n\n${signature}`;

  const dmAsk = options.hasPdfAttachment
    ? "Happy to send over my tailored resume PDF — open to a quick 10-minute chat this week?"
    : "Would it be okay if I shared my resume with you?";
  const dmBody = `Hi${job.company ? ` ${job.company} team` : ""}, ${opener.charAt(0).toLowerCase() + opener.slice(1)} ${hook} ${dmAsk}`;

  return {
    emailSubject,
    emailBody,
    dmBody,
    recipient,
    warnings,
    hasRequiredSubject: Boolean(analysis.requiredSubject),
  };
}

export function diffMessageText(previous: string, next: string): DiffLine[] {
  const prevLines = previous.replace(/\r/g, "").split("\n");
  const nextLines = next.replace(/\r/g, "").split("\n");
  const out: DiffLine[] = [];
  const max = Math.max(prevLines.length, nextLines.length);
  for (let i = 0; i < max; i++) {
    const a = prevLines[i];
    const b = nextLines[i];
    if (a === b && a !== undefined) {
      out.push({ type: "same", text: a });
    } else {
      if (a !== undefined) out.push({ type: "removed", text: a });
      if (b !== undefined) out.push({ type: "added", text: b });
    }
  }
  return out;
}
