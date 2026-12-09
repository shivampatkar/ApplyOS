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
export type Job = Fields & {
  id: string;
  version: number;
  createdAt: string;
  status: string;
  archived: boolean;
  events: { label: string; createdAt: string }[];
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
