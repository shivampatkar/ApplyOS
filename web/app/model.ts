export const channels = ["Form", "Email", "DM", "Other"];
export const statuses = ["Needs details", "Ready", "Applied", "Replied"];
export const empty = {
  role: "",
  company: "",
  channel: "Form",
  destination: "",
  source: "",
  post: "",
  deadline: "",
};
export type Fields = typeof empty;

export type ProvenanceSource = "manual" | "pdf" | "clarification";

export type ProfileLink = {
  id: string;
  label: string;
  url: string;
  source?: ProvenanceSource;
};

export type ExperienceItem = {
  id: string;
  role: string;
  company: string;
  location: string;
  startDate: string;
  endDate: string;
  ongoing: boolean;
  bullets: string[];
  source?: ProvenanceSource;
};

export type ProjectItem = {
  id: string;
  name: string;
  linkOrBadge: string;
  techStack: string[];
  bullets: string[];
  source?: ProvenanceSource;
};

export type EducationItem = {
  id: string;
  institution: string;
  degree: string;
  startDate: string;
  endDate: string;
  grade: string;
  source?: ProvenanceSource;
};

export type SkillGroup = {
  id: string;
  category: string;
  items: string[];
  source?: ProvenanceSource;
};

export type AchievementItem = {
  id: string;
  text: string;
  source?: ProvenanceSource;
};

export type ProfileFact = {
  key: string;
  label: string;
  value: string;
  updatedAt: string;
  source: ProvenanceSource;
};

export type ContactInfo = {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  summary: string;
};

export type ProfileData = {
  contact: ContactInfo;
  contactSources: Partial<Record<keyof ContactInfo, ProvenanceSource>>;
  links: ProfileLink[];
  experiences: ExperienceItem[];
  projects: ProjectItem[];
  education: EducationItem[];
  skillGroups: SkillGroup[];
  achievements: AchievementItem[];
  facts: Record<string, ProfileFact>;
};

export type ProfileRecord = {
  id: string;
  version: number;
  data: ProfileData;
  updatedAt: string;
};

export type JobAnswerRecord = {
  id: string;
  opportunityId: string;
  key: string;
  label: string;
  value: string;
  status: "answered" | "skipped";
  scope: "job" | "profile";
  updatedAt: string;
};

export type PdfCheckItem = {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
};

export type PdfVerificationResult = {
  passed: boolean;
  pageCount: number;
  wordCount: number;
  checks: PdfCheckItem[];
  overflowHint?: string;
};

export type TailoredSelection = {
  headline: string;
  summary: string;
  experienceIds: string[];
  experienceBullets: Record<string, number[]>;
  projectIds: string[];
  skillGroupIds: string[];
  achievementIds: string[];
  changes: string[];
};

export type PreparationRevisionRecord = {
  id: string;
  opportunityId: string;
  revisionNumber: number;
  roleSnapshot: string;
  channelSnapshot: string;
  profileSnapshot: string;
  answersSnapshot: string;
  selectionSnapshot: string;
  checksSnapshot: string;
  pdfFileKey: string;
  pdfSha256: string;
  pdfPageCount: number;
  extractedText: string;
  emailSubject: string;
  emailBody: string;
  emailGeneratedSubject: string;
  emailGeneratedBody: string;
  emailEdited: boolean;
  dmBody: string;
  dmGeneratedBody: string;
  dmEdited: boolean;
  firstSubmittedAt?: string | null;
  createdAt: string;
};

export type Job = Fields & {
  id: string;
  version: number;
  createdAt: string;
  status: string;
  archived: boolean;
  appliedRevisionId?: string | null;
  events: { label: string; createdAt: string }[];
  revisions?: PreparationRevisionRecord[];
};

export function validUrl(s: string) {
  try {
    const url = new URL(s);
    return (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function validate(job: Fields) {
  if (!channels.includes(job.channel)) return "Choose an application method.";
  if (!job.role && !job.post && !job.source && !job.destination)
    return "Add a role, post, source or destination.";
  if (job.source && !validUrl(job.source))
    return "Use a full http or https source link.";
  if (job.destination) {
    if (job.channel === "Email") {
      if (!/^[^\s@?&/#]+@[^\s@?&/#]+\.[^\s@?&/#]+$/.test(job.destination))
        return "Enter one valid email address.";
    } else if (!validUrl(job.destination))
      return "Use a full http or https destination link.";
  }
  if (
    job.deadline &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(job.deadline) ||
      !Number.isFinite(Date.parse(job.deadline)) ||
      new Date(job.deadline).toISOString().slice(0, 10) !== job.deadline)
  )
    return "Check the deadline.";
  return "";
}

export function pendingStatus(job: Fields) {
  return job.role && job.destination ? "Ready" : "Needs details";
}

export function submitted(job: Job) {
  return job.status === "Applied" || job.status === "Replied";
}
