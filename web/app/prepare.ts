import {
  validUrl,
  type Job,
  type JobAnswerRecord,
  type ProfileData,
  type TailoredSelection,
} from "./model.ts";
import { openingContactText, reviewImportedDestination } from "./matching.ts";

export type EvidenceMatch = {
  term: string;
  sources: string[];
};

export type RecipientStatus =
  | "confirmed"
  | "inferred"
  | "ambiguous"
  | "missing"
  | "invalid"
  | "skipped";

export type ResolvedRecipient = {
  value: string;
  status: RecipientStatus;
  candidates: string[];
  source: "destination" | "answer" | "inferred" | "none";
  warning: string;
};

export type ResolvedFact = {
  key: string;
  label: string;
  value: string;
  scope: "job" | "profile";
};

export type ClarificationPrompt = {
  key: string;
  label: string;
  reason: string;
  requiredFor: string;
  required: boolean;
  canSaveToProfile: boolean;
  suggestedValue?: string;
  currentValue?: string;
  candidates?: string[];
  status: "unanswered" | "answered" | "skipped";
  scope?: "job" | "profile";
};

export type RankedItem<T> = {
  item: T;
  score: number;
  matchedTerms: string[];
};

export type PreparationAnalysis = {
  role: string;
  channel: string;
  scopedPost: string;
  sharedInstructions: string[];
  ambiguousAttribution: boolean;
  otherRolesInPost: string[];
  requirements: string[];
  evidence: EvidenceMatch[];
  gaps: string[];
  requiredSubject: string;
  candidateEmails: string[];
  candidateProfiles: string[];
  resolvedRecipient: ResolvedRecipient;
  resolvedFacts: ResolvedFact[];
  clarifications: ClarificationPrompt[];
  missingRequiredSteps: string[];
  rankedExperiences: RankedItem<ProfileData["experiences"][number]>[];
  rankedProjects: RankedItem<ProfileData["projects"][number]>[];
  rankedSkillGroups: RankedItem<ProfileData["skillGroups"][number]>[];
  rankedAchievements: RankedItem<ProfileData["achievements"][number]>[];
  defaultSelection: TailoredSelection;
};

type SkillSpec = {
  name: string;
  pattern: RegExp;
};

const skillCatalog: SkillSpec[] = [
  { name: "TypeScript", pattern: /\btypescript\b/i },
  { name: "JavaScript", pattern: /\bjavascript\b|\bes6\+?\b/i },
  { name: "React Native", pattern: /\breact[\s-]+native\b/i },
  { name: "React", pattern: /\breact(?:\.js|js)?\b(?![\s-]+native)/i },
  { name: "Next.js", pattern: /\bnext(?:\.js|js)?\b/i },
  { name: "Node.js", pattern: /\bnode(?:\.js|js)?\b/i },
  { name: "Express", pattern: /\bexpress(?:\.js|js)?\b/i },
  { name: "Expo", pattern: /\bexpo\b/i },
  { name: "MongoDB", pattern: /\bmongo(?:db)?\b/i },
  { name: "PostgreSQL", pattern: /\bpostgres(?:ql)?\b/i },
  { name: "MySQL", pattern: /\bmysql\b/i },
  { name: "Redis", pattern: /\bredis\b/i },
  { name: "SQL", pattern: /\bsql\b/i },
  { name: "GraphQL", pattern: /\bgraphql\b/i },
  { name: "REST APIs", pattern: /\brest(?:ful)?\s*apis?\b/i },
  { name: "WebSockets", pattern: /\bwebsockets?\b|\bsocket\.io\b/i },
  { name: "Tailwind CSS", pattern: /\btailwind(?:\s*css)?\b/i },
  { name: "Redux", pattern: /\bredux(?:\s+toolkit)?\b/i },
  { name: "Zustand", pattern: /\bzustand\b/i },
  { name: "Prisma", pattern: /\bprisma\b/i },
  { name: "Docker", pattern: /\bdocker\b/i },
  { name: "Kubernetes", pattern: /\bkubernetes\b|\bk8s\b/i },
  { name: "AWS", pattern: /\baws\b|\bamazon\s+web\s+services\b/i },
  { name: "GCP", pattern: /\bgcp\b|\bgoogle\s+cloud\b/i },
  { name: "Azure", pattern: /\bazure\b/i },
  { name: "Go", pattern: /\bGo\b|\bgolang\b/ },
  { name: "Python", pattern: /\bpython\b/i },
  { name: "Java", pattern: /\bjava\b(?!script)/i },
  { name: "Rust", pattern: /\brust\b/i },
  { name: "C++", pattern: /\bc\+\+\b/i },
  { name: "Flutter", pattern: /\bflutter\b/i },
  { name: "Swift", pattern: /\bswift\b/i },
  { name: "Kotlin", pattern: /\bkotlin\b/i },
  { name: "Firebase", pattern: /\bfirebase\b/i },
  { name: "WebRTC", pattern: /\bwebrtc\b/i },
  { name: "CI/CD", pattern: /\bci\/?cd\b|\bgithub\s+actions\b/i },
  { name: "Git", pattern: /\bgit\b(?!hub)/i },
  { name: "GitHub", pattern: /\bgithub\b/i },
  { name: "Playwright", pattern: /\bplaywright\b/i },
  { name: "Jest", pattern: /\bjest\b/i },
  { name: "Microservices", pattern: /\bmicroservices?\b/i },
];

export function termPresentInText(term: string, text: string): boolean {
  const spec = skillCatalog.find(
    (s) => s.name.toLowerCase() === term.toLowerCase(),
  );
  if (spec) return spec.pattern.test(text);
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

export function extractRequirements(text: string): string[] {
  const found: string[] = [];
  for (const spec of skillCatalog) {
    if (spec.pattern.test(text)) found.push(spec.name);
  }
  return found;
}

export function extractRequiredSubject(post: string): string {
  const patterns = [
    /(?:use|keep|set|mention|put|add|write)\s+(?:the\s+)?subject(?:\s+line)?(?:\s+as|\s+to)?\s*[:\-]?\s*["“]([^"”\n]{2,120})["”]/i,
    /subject(?:\s+line)?\s*(?:must\s+be|should\s+be|required)\s*[:\-]?\s*["“]?([^"”\n]{2,120})["”]?/i,
    /^\s*subject\s*[:\-]\s*["“]?([^"”\n]{2,120})["”]?$/im,
  ];
  for (const p of patterns) {
    const m = post.match(p);
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return "";
}

function splitRoleBlocks(post: string, selectedRole: string) {
  const lines = post
    .replace(/\r/g, "")
    .split(/\n|(?:\s*\|\s*|\s*;\s*)/)
    .map((l) => l.trim())
    .filter(Boolean);
  const roleLinePattern =
    /^(?:[-•*]|\d+[.)])?\s*(?:(?:junior|jr\.?|senior|sr\.?|lead|associate|intern|sde|swe|full[ -]?stack|react[ -]?native|front[ -]?end|back[ -]?end|mobile|software|python|java|go|golang|devops|qa|product)\b[^:\n]{0,60}(?:developer|engineer|intern|analyst|sde|swe|i|ii|iii)?)\s*(?:[:\-–—|·(\[]|$)/i;

  const detectedRoleHeadings: { lineIndex: number; text: string }[] = [];
  lines.forEach((line, idx) => {
    if (
      roleLinePattern.test(line) &&
      !/^(?:skills?|requirements?|tech stack|company|subject|deadline|experience)\s*[:\-]/i.test(
        line,
      )
    ) {
      detectedRoleHeadings.push({ lineIndex: idx, text: line });
    }
  });

  if (detectedRoleHeadings.length <= 1 || !selectedRole.trim()) {
    return {
      scopedPost: post,
      sharedInstructions: lines.filter((l) =>
        /\b(apply|email|dm|form|subject|notice|salary|ctc|deadline|location|remote|onsite)\b/i.test(
          l,
        ),
      ),
      ambiguousAttribution: false,
      otherRolesInPost: [] as string[],
    };
  }

  const normRole = selectedRole.toLowerCase().trim();
  const matchedIdx = detectedRoleHeadings.findIndex((h) =>
    h.text.toLowerCase().includes(normRole),
  );
  const otherRolesInPost = detectedRoleHeadings
    .filter((_, i) => i !== matchedIdx)
    .map((h) => h.text);

  if (matchedIdx === -1) {
    return {
      scopedPost: post,
      sharedInstructions: lines.filter((l) =>
        /\b(apply|email|dm|form|subject|notice|salary|ctc|deadline|location|remote|onsite)\b/i.test(
          l,
        ),
      ),
      ambiguousAttribution: true,
      otherRolesInPost: detectedRoleHeadings.map((h) => h.text),
    };
  }

  const start = detectedRoleHeadings[matchedIdx].lineIndex;
  const end =
    matchedIdx + 1 < detectedRoleHeadings.length
      ? detectedRoleHeadings[matchedIdx + 1].lineIndex
      : lines.length;

  const headerLines = lines.slice(0, detectedRoleHeadings[0].lineIndex);
  const roleLines = lines.slice(start, end);
  const hasContactLine = (arr: string[]) =>
    arr.some(
      (l) =>
        /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i.test(l) ||
        /linkedin\.com\/in\//i.test(l),
    );
  const roleHasOwnContact = hasContactLine(roleLines);
  const lastRoleHeadingLine = lines[detectedRoleHeadings.at(-1)!.lineIndex];
  const lastRoleInlineContact = hasContactLine([lastRoleHeadingLine]);

  const sharedReqPattern =
    /^(?:requirements?|must\s+have|apply|how\s+to\s+apply|subject|deadline|location|note|company)\b|\b(?:notice\s+period|expected\s+ctc|salary|compensation|availability|work\s+authori[sz]ation|must\s+(?:mention|include|specify))\b/i;
  const sharedContactPattern =
    /^(?:apply|how\s+to\s+apply|send|email|dm|contact)\b|https?:\/\/|@/i;

  const trailingAfterLast = lines.slice(detectedRoleHeadings.at(-1)!.lineIndex + 1);
  const trailingSharedAll = trailingAfterLast.filter((l) => {
    if (sharedReqPattern.test(l)) return true;
    if (
      !roleHasOwnContact &&
      !lastRoleInlineContact &&
      sharedContactPattern.test(l)
    ) {
      return true;
    }
    return false;
  });
  const trailingShared =
    matchedIdx < detectedRoleHeadings.length - 1 ? trailingSharedAll : [];

  const betweenBlocks = lines
    .slice(end, detectedRoleHeadings.at(-1)!.lineIndex + 1)
    .filter((l) => sharedReqPattern.test(l));

  const combinedShared = [...headerLines, ...betweenBlocks, ...trailingSharedAll];
  const hasSharedRequirements = combinedShared.some((l) =>
    /\b(must|requirements?|skills?|mandatory|years?|experience|notice\s+period|ctc|salary|compensation)\b/i.test(
      l,
    ),
  );

  return {
    scopedPost: [...headerLines, ...roleLines, ...betweenBlocks, ...trailingShared].join("\n"),
    sharedInstructions: combinedShared,
    ambiguousAttribution: hasSharedRequirements,
    otherRolesInPost,
  };
}

const VALID_EMAIL_RE = /^[^\s@?&/#]+@[^\s@?&/#]+\.[^\s@?&/#]+$/;

function isValidEmailAddress(value: string): boolean {
  return VALID_EMAIL_RE.test(value.trim());
}

function extractContactsFromText(text: string) {
  const normalized = text
    .replace(/\s*(?:\[at\]|\(at\))\s*/gi, "@")
    .replace(/\s*(?:\[dot\]|\(dot\))\s*/gi, ".");
  const emails = [
    ...new Set(
      (normalized.toLowerCase().match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/g) || []).filter(
        isValidEmailAddress,
      ),
    ),
  ];
  const profileMap = new Map<string, string>();
  for (const raw of text.match(
    /https?:\/\/(?:[\w-]+\.)?linkedin\.com\/in\/[^\s<>"')]+/gi,
  ) || []) {
    const clean = raw.replace(/[.,;!?)\]]+$/, "");
    if (validUrl(clean) && !profileMap.has(clean.toLowerCase())) {
      profileMap.set(clean.toLowerCase(), clean);
    }
  }
  return { emails, profiles: [...profileMap.values()] };
}

function resolveRecipientDecision(
  job: Job,
  candidates: string[],
  answer: JobAnswerRecord | undefined,
): ResolvedRecipient {
  const isEmail = job.channel === "Email";
  const isValid = isEmail ? isValidEmailAddress : validUrl;
  const noun = isEmail ? "email address" : "LinkedIn profile link";
  const explicit = job.destination.trim();

  if (explicit) {
    if (isValid(explicit)) {
      return {
        value: explicit,
        status: "confirmed",
        candidates,
        source: "destination",
        warning: "",
      };
    }
    return {
      value: "",
      status: "invalid",
      candidates,
      source: "none",
      warning: `Destination ${noun} is invalid. Confirm a valid ${noun}.`,
    };
  }

  if (answer?.status === "skipped") {
    return {
      value: "",
      status: "skipped",
      candidates,
      source: "none",
      warning:
        candidates.length > 1
          ? `Multiple ${isEmail ? "emails" : "LinkedIn profiles"} found (${candidates.join(", ")}) and recipient confirmation was skipped. Choose one to enable sending.`
          : `Recipient confirmation was skipped. Add a valid ${noun}.`,
    };
  }

  if (answer?.status === "answered") {
    const chosen = answer.value.trim();
    if (isValid(chosen)) {
      return {
        value: chosen,
        status: "confirmed",
        candidates,
        source: "answer",
        warning: "",
      };
    }
    return {
      value: "",
      status: "invalid",
      candidates,
      source: "none",
      warning: `Invalid ${noun} "${chosen}". Enter one valid ${noun}.`,
    };
  }

  if (candidates.length === 1) {
    return {
      value: candidates[0],
      status: "inferred",
      candidates,
      source: "inferred",
      warning: "",
    };
  }

  if (candidates.length > 1) {
    return {
      value: "",
      status: "ambiguous",
      candidates,
      source: "none",
      warning: `Multiple ${isEmail ? "emails" : "LinkedIn profiles"} found (${candidates.join(", ")}). Confirm one recipient before sending.`,
    };
  }

  return {
    value: "",
    status: "missing",
    candidates,
    source: "none",
    warning: isEmail
      ? "Missing recipient email address."
      : "Missing recruiter LinkedIn profile link.",
  };
}

export function analyzePreparation(
  job: Job,
  profile: ProfileData,
  answers: JobAnswerRecord[],
): PreparationAnalysis {
  const answerMap = new Map(answers.map((a) => [a.key, a]));
  const split = splitRoleBlocks(job.post, job.role);
  const customAttribution = answerMap.get("roleAttribution");
  const effectiveScopedPost =
    customAttribution?.status === "answered" && customAttribution.value
      ? `${split.scopedPost}\n${customAttribution.value}`
      : split.scopedPost;

  const requirements = extractRequirements(
    `${job.role}\n${effectiveScopedPost}`,
  );

  const profileSources: { label: string; text: string }[] = [];
  if (profile.contact.headline || profile.contact.summary) {
    profileSources.push({
      label: "Summary & Headline",
      text: `${profile.contact.headline} ${profile.contact.summary}`,
    });
  }
  for (const sg of profile.skillGroups) {
    profileSources.push({
      label: `Skills (${sg.category || "General"})`,
      text: `${sg.category} ${sg.items.join(", ")}`,
    });
  }
  for (const exp of profile.experiences) {
    profileSources.push({
      label: `Experience (${[exp.role, exp.company].filter(Boolean).join(" at ")})`,
      text: `${exp.role} ${exp.company} ${exp.bullets.join(" ")}`,
    });
  }
  for (const proj of profile.projects) {
    profileSources.push({
      label: `Project (${proj.name})`,
      text: `${proj.name} ${proj.techStack.join(", ")} ${proj.bullets.join(" ")}`,
    });
  }
  for (const ach of profile.achievements) {
    profileSources.push({
      label: "Achievement",
      text: ach.text,
    });
  }

  const evidence: EvidenceMatch[] = [];
  const gaps: string[] = [];
  for (const term of requirements) {
    const matches = profileSources
      .filter((s) => termPresentInText(term, s.text))
      .map((s) => s.label);
    if (matches.length) evidence.push({ term, sources: matches });
    else gaps.push(term);
  }

  const scoreText = (text: string) => {
    const matchedTerms = requirements.filter((t) => termPresentInText(t, text));
    return { score: matchedTerms.length, matchedTerms };
  };

  const rankedExperiences = profile.experiences
    .map((item) => ({
      item,
      ...scoreText(`${item.role} ${item.company} ${item.bullets.join(" ")}`),
    }))
    .sort((a, b) => b.score - a.score);

  const rankedProjects = profile.projects
    .map((item) => ({
      item,
      ...scoreText(
        `${item.name} ${item.techStack.join(" ")} ${item.bullets.join(" ")}`,
      ),
    }))
    .sort((a, b) => b.score - a.score);

  const rankedSkillGroups = profile.skillGroups
    .map((item) => ({
      item,
      ...scoreText(`${item.category} ${item.items.join(" ")}`),
    }))
    .sort((a, b) => b.score - a.score);

  const rankedAchievements = profile.achievements
    .map((item) => ({
      item,
      ...scoreText(item.text),
    }))
    .sort((a, b) => b.score - a.score);

  const experienceBullets: Record<string, number[]> = {};
  for (const { item } of rankedExperiences) {
    const indexed = item.bullets.map((b, idx) => ({
      idx,
      score: scoreText(b).score,
    }));
    indexed.sort((a, b) => b.score - a.score || a.idx - b.idx);
    experienceBullets[item.id] = indexed.map((x) => x.idx);
  }

  const changes: string[] = [];
  if (evidence.length) {
    changes.push(
      `Matched ${evidence.length} requirement${evidence.length === 1 ? "" : "s"} from confirmed profile evidence (${evidence.map((e) => e.term).join(", ")}).`,
    );
  } else if (requirements.length) {
    changes.push(
      `Zero direct skill overlap (${requirements.join(", ")}) — generated strictly from confirmed profile facts without adding missing skills.`,
    );
  } else {
    changes.push("Built from confirmed profile entries in default order.");
  }
  if (rankedProjects.length > 1 && rankedProjects[0].score > 0) {
    changes.push(
      `Prioritized project "${rankedProjects[0].item.name}" for matching ${rankedProjects[0].matchedTerms.join(", ")}.`,
    );
  }
  if (gaps.length) {
    changes.push(
      `Excluded unverified post requirements (${gaps.join(", ")}) from the resume.`,
    );
  }

  const defaultSelection: TailoredSelection = {
    headline: profile.contact.headline || job.role || "",
    summary: profile.contact.summary || "",
    experienceIds: rankedExperiences.map((x) => x.item.id),
    experienceBullets,
    projectIds: rankedProjects.map((x) => x.item.id),
    skillGroupIds: rankedSkillGroups.map((x) => x.item.id),
    achievementIds: rankedAchievements.map((x) => x.item.id),
    changes,
  };

  const requiredSubject = extractRequiredSubject(effectiveScopedPost);
  const contactText = openingContactText(
    job.post,
    job.role,
    split.otherRolesInPost.length && split.scopedPost === job.post ? "" : split.scopedPost,
  );
  const { emails: candidateEmails, profiles: candidateProfiles } =
    extractContactsFromText(contactText);
  const reviewedJob = reviewImportedDestination(job);

  const recipientKey =
    job.channel === "DM" ? "recipientProfile" : "recipientEmail";
  const resolvedRecipient =
    job.channel === "Email" || job.channel === "DM"
      ? resolveRecipientDecision(
          reviewedJob,
          job.channel === "Email" ? candidateEmails : candidateProfiles,
          answerMap.get(recipientKey),
        )
      : {
          value: job.destination.trim(),
          status: (job.destination.trim() ? "confirmed" : "missing") as RecipientStatus,
          candidates: [],
          source: (job.destination.trim() ? "destination" : "none") as "destination" | "none",
          warning: "",
        };

  const clarifications: ClarificationPrompt[] = [];
  const resolvedFacts: ResolvedFact[] = [];

  const addPrompt = (
    key: string,
    label: string,
    reason: string,
    requiredFor: string,
    required: boolean,
    canSaveToProfile: boolean,
    suggestedValue = "",
    candidates?: string[],
    collectFact = false,
  ) => {
    const existingAnswer = answerMap.get(key);
    const profileFact = profile.facts[key];
    if (existingAnswer?.status === "skipped") {
      if (required) {
        clarifications.push({
          key,
          label,
          reason,
          requiredFor,
          required,
          canSaveToProfile,
          suggestedValue,
          candidates,
          status: "skipped",
        });
      }
      return;
    }
    if (existingAnswer?.status === "answered" && existingAnswer.value) {
      if (collectFact) {
        resolvedFacts.push({
          key,
          label,
          value: existingAnswer.value,
          scope: existingAnswer.scope,
        });
      }
      clarifications.push({
        key,
        label,
        reason,
        requiredFor,
        required,
        canSaveToProfile,
        currentValue: existingAnswer.value,
        candidates,
        status: "answered",
        scope: existingAnswer.scope,
      });
      return;
    }
    if (canSaveToProfile && profileFact?.value) {
      if (collectFact) {
        resolvedFacts.push({
          key,
          label,
          value: profileFact.value,
          scope: "profile",
        });
      }
      clarifications.push({
        key,
        label,
        reason,
        requiredFor,
        required,
        canSaveToProfile,
        currentValue: profileFact.value,
        candidates,
        status: "answered",
        scope: "profile",
      });
      return;
    }
    clarifications.push({
      key,
      label,
      reason,
      requiredFor,
      required,
      canSaveToProfile,
      suggestedValue,
      candidates,
      status: "unanswered",
    });
  };

  if (!profile.contact.fullName || !profile.contact.email) {
    const missing = [
      !profile.contact.fullName ? "full name" : "",
      !profile.contact.email ? "email" : "",
    ]
      .filter(Boolean)
      .join(" and ");
    addPrompt(
      "candidateContact",
      `Confirm your ${missing}`,
      `Your profile is missing ${missing}, which is needed for your resume header and outreach signature.`,
      "Resume PDF & Email preview",
      true,
      true,
    );
  }

  if (split.ambiguousAttribution) {
    addPrompt(
      "roleAttribution",
      `Confirm requirements for ${job.role || "this role"}`,
      `This post mentions multiple roles (${split.otherRolesInPost.join(", ")}). Clarify which shared requirements apply to ${job.role || "the selected opening"}.`,
      "Tailored ranking & messages",
      false,
      false,
    );
  }

  const askPatterns: {
    key: string;
    label: string;
    pattern: RegExp;
    reason: string;
    requiredFor: string;
    required: boolean;
  }[] = [
    {
      key: "noticePeriod",
      label: "Notice period",
      pattern:
        /\b(notice\s+period|immediate\s+joiner|how\s+soon\s+can\s+you\s+join|earliest\s+joining)\b/i,
      reason: "The post asks about availability or notice period.",
      requiredFor: "Email & DM preview",
      required: /\b(mention|include|state|specify|share)\b[^.\n]*\bnotice\s+period\b/i.test(
        effectiveScopedPost,
      ),
    },
    {
      key: "salaryExpectation",
      label: "Expected compensation",
      pattern:
        /\b(expected\s+ctc|current\s+ctc|salary\s+expectation|expected\s+salary|compensation)\b/i,
      reason: "The post asks for compensation expectations.",
      requiredFor: "Email & DM preview",
      required: /\b(mention|include|state|specify|share)\b[^.\n]*(?:ctc|salary|compensation)\b/i.test(
        effectiveScopedPost,
      ),
    },
    {
      key: "locationAvailability",
      label: "Location & availability",
      pattern:
        /\b(on-?site\s+only|relocat(?:e|ion)|must\s+be\s+based|current\s+location|work\s+from\s+office|availability|available\s+from|start\s+date)\b/i,
      reason: "The post mentions location or availability requirements.",
      requiredFor: "Email & DM preview",
      required: /\b(mention|include|state|specify|share)\b[^.\n]*(?:availability|start\s+date|location)\b/i.test(
        effectiveScopedPost,
      ),
    },
    {
      key: "workAuthorization",
      label: "Work authorization",
      pattern: /\b(work\s+authori[sz]ation|visa\s+status|sponsorship)\b/i,
      reason: "The post asks about work authorization.",
      requiredFor: "Email & DM preview",
      required: /\b(mention|include|state|specify|share)\b[^.\n]*(?:work\s+authori[sz]ation|visa|sponsorship)\b/i.test(
        effectiveScopedPost,
      ),
    },
  ];

  for (const ask of askPatterns) {
    if (ask.pattern.test(effectiveScopedPost)) {
      addPrompt(
        ask.key,
        ask.label,
        ask.reason,
        ask.requiredFor,
        ask.required,
        true,
        "",
        undefined,
        true,
      );
    }
  }

  if (
    (job.channel === "Email" || job.channel === "DM") &&
    !reviewedJob.destination.trim() &&
    resolvedRecipient.status !== "inferred"
  ) {
    const candidates =
      job.channel === "Email" ? candidateEmails : candidateProfiles;
    const isEmail = job.channel === "Email";
    const promptStatus: "unanswered" | "answered" | "skipped" =
      resolvedRecipient.status === "confirmed"
        ? "answered"
        : resolvedRecipient.status === "skipped"
          ? "skipped"
          : "unanswered";
    clarifications.push({
      key: recipientKey,
      label: isEmail
        ? "Confirm recipient email address"
        : "Confirm recruiter LinkedIn profile",
      reason:
        resolvedRecipient.status === "invalid"
          ? resolvedRecipient.warning
          : candidates.length > 1
            ? `Found multiple ${isEmail ? "email addresses" : "LinkedIn profiles"} (${candidates.join(", ")}). Choose the exact recipient.`
            : isEmail
              ? "No recipient email address is set for this Email opening."
              : "No recruiter LinkedIn profile link is set for this DM opening.",
      requiredFor: isEmail ? "Email preview" : "DM preview",
      required: true,
      canSaveToProfile: false,
      suggestedValue: "",
      currentValue:
        resolvedRecipient.status === "confirmed"
          ? resolvedRecipient.value
          : undefined,
      candidates: candidates.length > 1 ? candidates : undefined,
      status: promptStatus,
      scope: promptStatus === "answered" ? "job" : undefined,
    });
  }

  const missingRequiredSteps = clarifications
    .filter((c) => c.required && c.status !== "answered")
    .map((c) => `${c.requiredFor}: ${c.label}`);

  return {
    role: job.role || "Unspecified role",
    channel: job.channel,
    scopedPost: effectiveScopedPost,
    sharedInstructions: split.sharedInstructions,
    ambiguousAttribution: split.ambiguousAttribution,
    otherRolesInPost: split.otherRolesInPost,
    requirements,
    evidence,
    gaps,
    requiredSubject,
    candidateEmails,
    candidateProfiles,
    resolvedRecipient,
    resolvedFacts,
    clarifications,
    missingRequiredSteps,
    rankedExperiences,
    rankedProjects,
    rankedSkillGroups,
    rankedAchievements,
    defaultSelection,
  };
}
