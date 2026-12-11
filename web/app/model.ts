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

export type GmailAccountSummary = {
  autoSync?: boolean;
  id: string;
  emailAddress: string;
  status: "connected" | "needs_reconnect" | "disconnected";
  draftScopeGranted: boolean;
  trackingScopeGranted: boolean;
  historyId: string;
  lastSyncedAt: string | null;
  lastSyncError: string;
  syncFailureCount: number;
  nextRetryAt: string | null;
  credentialsConfigured?: boolean;
};

export type GmailDraftRecord = {
  id: string;
  opportunityId: string;
  revisionId: string;
  accountId: string;
  clientRequestId: string;
  status:
    | "creating"
    | "drafted"
    | "needs_review"
    | "failed"
    | "deleted_remote"
    | "sent"
    | "superseded";
  recipient: string;
  subjectSnapshot: string;
  bodySnapshot: string;
  attachmentFileKey: string;
  attachmentSha256: string;
  attachmentFilename: string;
  rfcMessageId: string;
  gmailDraftId: string | null;
  gmailMessageId: string;
  gmailThreadId: string;
  gmailLink: string;
  lastError: string;
  sentMessageId: string;
  sentAt: string | null;
  sentUncertain: boolean;
  createdAt: string;
  updatedAt: string;
};

export type GmailThreadEventClassification =
  | "sent_confirmed"
  | "sent_uncertain"
  | "human_reply"
  | "interview"
  | "rejection"
  | "auto_ack"
  | "ooo"
  | "bounce"
  | "self_outgoing"
  | "unmatched";

export type GmailThreadEventRecord = {
  id: string;
  accountId: string;
  opportunityId: string | null;
  draftId: string | null;
  gmailMessageId: string;
  gmailThreadId: string;
  direction: "outgoing" | "incoming";
  fromAddress: string;
  toAddress: string;
  subject: string;
  snippet: string;
  classification: GmailThreadEventClassification;
  userOverride: string;
  uncertain: boolean;
  attachmentSha256: string;
  attachmentChanged: boolean;
  internalDate: string;
  createdAt: string;
};

export type DashboardMetrics = {
  readyRemaining: number;
  needsDetails: number;
  submitted: number;
  humanReplies: number;
  bounces: number;
  awaitingReply: number;
  emailDrafts: number;
  sentEmails: number;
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
  drafts?: GmailDraftRecord[];
  threadEvents?: GmailThreadEventRecord[];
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

export function effectiveEventClass(event: GmailThreadEventRecord): string {
  return event.userOverride || event.classification;
}

export function isHumanReplyClass(cls: string): boolean {
  return cls === "human_reply" || cls === "interview" || cls === "rejection";
}

export function hasBounce(job: Job): boolean {
  if (!job.threadEvents?.length) return false;
  const hasHumanReply = job.threadEvents.some((e) =>
    isHumanReplyClass(effectiveEventClass(e)),
  );
  if (hasHumanReply || job.status === "Replied") return false;
  return job.threadEvents.some((e) => effectiveEventClass(e) === "bounce");
}

export function computeDashboardMetrics(jobs: Job[]): DashboardMetrics {
  let readyRemaining = 0;
  let needsDetails = 0;
  let submittedCount = 0;
  let humanReplies = 0;
  let bounces = 0;
  let awaitingReply = 0;
  let emailDrafts = 0;
  let sentEmails = 0;

  for (const job of jobs) {
    if (job.archived) continue;
    const isSub = submitted(job);
    if (!isSub) {
      if (job.status === "Ready") readyRemaining++;
      else if (job.status === "Needs details") needsDetails++;
      if (job.drafts?.some((d) => d.status === "drafted")) {
        emailDrafts++;
      }
    } else {
      submittedCount++;
      if (job.status === "Replied") {
        humanReplies++;
      } else if (hasBounce(job)) {
        bounces++;
      } else {
        awaitingReply++;
      }
      if (
        job.channel === "Email" ||
        job.drafts?.some((d) => d.status === "sent")
      ) {
        sentEmails++;
      }
    }
  }

  return {
    readyRemaining,
    needsDetails,
    submitted: submittedCount,
    humanReplies,
    bounces,
    awaitingReply,
    emailDrafts,
    sentEmails,
  };
}
