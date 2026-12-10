import type { Fields } from "./model";

const presets = {
  "Full stack": "full[ -]?stack",
  MERN: "mern(?: stack)?",
  Frontend:
    "front[ -]?end|react(?:\\.?js)?(?= (?:developer|engineer))|web developer",
  Backend: "back[ -]?end|node\\.?js",
  "React Native": "react[ -]native|rn developer",
  Mobile: "(?:native )?mobile(?: app(?:lication)?)?",
  Software: "software (?:development )?(?:engineers?|developers?)|sde|swe",
  Android: "android",
  iOS: "ios",
  Flutter: "flutter",
  Java: "java",
  Python: "python",
};
export const groups = Object.keys(presets);
export const defaults = {
  roles: groups.slice(0, 7),
  aliases: "",
  min: 0,
  max: 2,
  actual: "",
};
export type Rules = typeof defaults;
export type Opening = {
  fields: Fields;
  reasons: string[];
  decision: "Match" | "Review" | "Outside rules";
  experience: string;
};

function titlePattern(rules: Rules) {
  const aliases = rules.aliases
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&"));
  const titles = [...aliases, ...Object.values(presets)].join("|");
  return new RegExp(
    "(?<![\\w@.])(?:(?:senior|sr\\.?|junior|jr\\.?|associate|lead|principal|staff|entry[ -]level)\\s+)?(?:" +
      titles +
      ")(?: (?:app |software )?(?:developers?|engineers?|devs?))?(?:[ -]+(?:iii|ii|i)|[ -]*[123](?!\\s*(?:[-–+]|years?|yrs?|yoe)))?(?![\\w@])",
    "gi",
  );
}

function openings(post: string, rules: Rules) {
  const pattern = titlePattern(rules);
  const parts: { role: string; text: string }[] = [];
  let header = "";
  for (const line of post.split(/\r?\n|;/)) {
    const clean = line.replace(/https?:\/\/\S+|\S+@\S+/gi, (s) =>
      " ".repeat(s.length),
    );
    const matches = [...clean.matchAll(pattern)].filter((m) => {
      if (
        /^\s*(company|skills?|requirements?|tech stack|stack|must have|experience|knowledge)\s*[:\-]/i.test(
          clean,
        )
      )
        return false;
      const prefix = clean.slice(0, m.index);
      if (
        /\b(?:experience in|proficient in|knowledge of|using|with|skills?:)\s*$/i.test(
          prefix,
        )
      )
        return false;
      return (
        /developer|engineer|\bdevs?\b|\bs[dw]e/i.test(m[0]) ||
        rules.aliases
          .split(",")
          .some((alias) => alias.trim().toLowerCase() === m[0].toLowerCase()) ||
        !/\w/.test(
          prefix.replace(
            /(?:hiring|openings?|roles?|for|and|or|we are|position|\d+)/gi,
            "",
          ),
        ) ||
        (!parts.length && !/\w/.test(prefix.split(/\bhiring\b/i).at(-1)!))
      );
    });
    if (parts.length + matches.length > 100)
      throw new RangeError("Use smaller batches of up to 100 openings.");
    if (!matches.length) {
      if (parts.length) parts[parts.length - 1].text += "\n" + line;
      else header += "\n" + line;
      continue;
    }
    const separate =
      matches.length > 1 &&
      /\d\s*(?:yrs?|years?|yoe)|@|https?:|\|/i.test(
        line.slice(0, matches.at(-1)!.index),
      );
    for (const [i, match] of matches.entries()) {
      parts.push({
        role: match[0],
        text: separate ? line.slice(match.index, matches[i + 1]?.index) : line,
      });
    }
  }
  if (!parts.length)
    return [
      {
        role:
          post.match(/^(?:role|position|title)\s*:\s*(.+)$/im)?.[1]?.trim() ||
          "",
        text: post,
      },
    ];
  // A standalone call to apply after a list can serve all openings. A
  // contact on a role heading belongs only to that role.
  const last = parts.at(-1)!;
  const [heading, ...footer] = last.text.split("\n");
  const shared = hasDestination(heading)
    ? []
    : footer.filter((line) =>
        /^\s*(?:please\s+)?(?:apply|how to apply|send|email|e-mail|dm|contact|submit|for (?:all|both) roles)\b/i.test(line),
      );
  return parts.map((part) => {
    const text = header + "\n" + part.text;
    if (part === last || hasDestination(text)) return { role: part.role, text };
    return { role: part.role, text: [text, ...shared].join("\n") };
  });
}

function unique(values: string[]) {
  return [...new Set(values)];
}
function contacts(text: string) {
  const emails = unique(
    text
      .replace(/\s*(?:\[at\]|\(at\))\s*/gi, "@")
      .replace(/\s*(?:\[dot\]|\(dot\))\s*/gi, ".")
      .toLowerCase()
      .match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/g) || [],
  );
  const links = unique(
    (text.match(/https?:\/\/[^\s<>"']+/gi) || []).map((s) =>
      s.replace(/[.,;!?)\]]+$/, ""),
    ),
  );
  const sources = links.filter((s) =>
    /^https?:\/\/(?:[\w-]+\.)?linkedin\.com\/(?:posts\/|feed\/update\/)/i.test(
      s,
    ),
  );
  const profiles = links.filter((s) =>
    /^https?:\/\/(?:[\w-]+\.)?linkedin\.com\/in\//i.test(s),
  );
  return {
    emails,
    source: sources[0] || "",
    profiles,
    forms: links.filter((s) => !sources.includes(s) && !profiles.includes(s)),
  };
}

function hasDestination(text: string) {
  const { emails, profiles, forms } = contacts(text);
  return Boolean(emails.length || profiles.length || forms.length);
}

export function openingContactText(post: string, role: string, fallback: string) {
  let parts: ReturnType<typeof openings>;
  try {
    parts = openings(post, defaults);
  } catch (error) {
    if (error instanceof RangeError) return "";
    throw error;
  }
  if (parts.length < 2) return fallback;
  const selected = parts.filter(
    (part) => normalize(part.role) === normalize(role),
  );
  return selected.length === 1 ? selected[0].text : "";
}

// Older imports could copy a sibling's destination. Keep historical data
// intact and require review before using that address on a pending opening.
export function reviewImportedDestination<T extends Fields & {
  events: { label: string }[];
  status: string;
}>(job: T): T {
  if (
    !job.destination ||
    !["Ready", "Needs details"].includes(job.status) ||
    !job.events.some((e) => e.label === "Imported from hiring post") ||
    job.events.some((e) => e.label === "Edited details")
  ) return job;
  const scoped = openingContactText(job.post, job.role, job.post);
  if (scoped === job.post) return job;
  function containsDestination(text: string) {
    const { emails, profiles, forms } = contacts(text);
    return [...emails, ...profiles, ...forms].some(value =>
      value.toLowerCase() === job.destination.toLowerCase());
  }
  if (containsDestination(job.post) && !containsDestination(scoped))
    return { ...job, destination: "", status: "Needs details" };
  return job;
}

function route(text: string, post: string, reasons: string[]) {
  const all = contacts(post);
  const { forms, emails, profiles } = contacts(text);
  const instructions = text;
  const formOnly =
    /\b(?:form|link|portal)\s+only|only (?:via|through|using|on) (?:the |this )?(?:form|link|portal)/i.test(
      instructions,
    );
  const emailOnly = /\be-?mail only|only (?:via|by) e-?mail\b/i.test(
    instructions,
  );
  const dm = /\b(?:dm|direct message|message me|inbox me)\b/i.test(
    instructions,
  );
  const options: [string, string][] = [];
  if (formOnly || (!emailOnly && forms.length))
    options.push(["Form", forms.length === 1 ? forms[0] : ""]);
  if (
    emailOnly ||
    (!formOnly && emails.length && !/\bno e-?mails?\b/i.test(instructions))
  )
    options.push(["Email", emails.length === 1 ? emails[0] : ""]);
  if (dm && !formOnly && !emailOnly && !/\bno dms?\b/i.test(instructions))
    options.push(["DM", profiles.length === 1 ? profiles[0] : ""]);
  if (options.length > 1) reasons.push("Choose one application method");
  if (emails.length > 1 && !formOnly) reasons.push("Choose one recipient");
  if (forms.length > 1 && !emailOnly)
    reasons.push("Choose one application link");
  if (
    forms.length &&
    !emailOnly &&
    !formOnly &&
    !/\b(?:apply|application|form|submit|register|careers?|jobs?|lnkd\.in)\b/i.test(
      instructions,
    )
  )
    reasons.push("Confirm the application link");
  if (
    !options.length &&
    all.emails.length &&
    !all.forms.length &&
    !all.profiles.length &&
    !/\bno e-?mails?\b/i.test(text)
  ) {
    options.push(["Email", ""]);
    reasons.push("Confirm the recipient for this role");
  }
  const [channel, destination] = options.length === 1 ? options[0] : ["Other", ""];
  if (!destination && options.length <= 1 && reasons.length === 0)
    reasons.push("Add application details");
  if (
    /https?:\/\/(?:\s|$)|\bwww\.|\bhttps?:\/(?!\/)/i.test(
      text.replace(/https?:\/\/www\./gi, "https://"),
    )
  )
    reasons.push("Check the link");
  if (destination && channel !== "Email") {
    try {
      const url = new URL(destination);
      if (!url.hostname.includes(".") || url.username || url.password)
        throw new Error();
    } catch {
      reasons.push("Invalid link");
      return { source: all.source, channel, destination: "" };
    }
  }
  return { source: all.source, channel, destination };
}

function evaluate(
  post: string,
  role: string,
  text: string,
  rules: Rules,
  today: string,
): Opening {
  const reasons: string[] = [];
  const routing = route(text, post, reasons);
  const company =
    post
      .match(
        /^\s*(?:company|organisation|organization|employer)\s*[:\-]\s*([^\n|]+)/im,
      )?.[1]
      ?.trim() ||
    post.match(/^([\w &.]{2,50})\s+is hiring\b/im)?.[1]?.trim() ||
    "";
  const date = post.match(
    /(?:deadline|apply by|last date)[:\s-]*(\d{4}-\d\d-\d\d|\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2} [A-Za-z]+ \d{4})/i,
  )?.[1];
  let deadline = "";
  if (date) {
    const numeric = date.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    const value = numeric
      ? [
          numeric[3],
          numeric[2].padStart(2, "0"),
          numeric[1].padStart(2, "0"),
        ].join("-")
      : date;
    const parsed = Date.parse(value.includes(" ") ? value + " UTC" : value);
    if (Number.isFinite(parsed))
      deadline = new Date(parsed).toISOString().slice(0, 10);
    if (!deadline || (!value.includes(" ") && value !== deadline)) {
      deadline = "";
      reasons.push("Check the deadline");
    }
  } else if (/\b(?:deadline|apply by|last date)\b/i.test(post))
    reasons.push("Check the deadline");
  if (
    (deadline && deadline < today) ||
    /\b(?:applications? closed|position filled|hiring closed|expired)\b/i.test(
      post,
    )
  )
    reasons.push("May be closed");
  if (
    /\b(?:registration fee|processing fee|security deposit|pay to apply|training fee)\b/i.test(
      post,
    )
  )
    reasons.push("Check payment request");
  if (
    /\b(?:immediate joiners? only|on[ -]?site only|mandatory|must be based|notice period|work authori[sz]ation|bond)\b/i.test(
      text,
    )
  )
    reasons.push("Check mandatory conditions");
  const years =
    /(\d{1,2}(?:\.\d+)?)\s*(?:[-–—]|to)\s*(\d{1,2}(?:\.\d+)?)\s*(?:years?|yrs?|yoe)\b|(\d{1,2}(?:\.\d+)?)\s*(\+)?\s*(?:years?|yrs?|yoe)\b|\bfreshers?\b/gi;
  const found = [...text.matchAll(years)];
  if (!found.length && text !== post) {
    const shared = [...post.matchAll(years)];
    if (shared.length === 1 && /^(?:experience|exp|yoe)\s*:/im.test(post))
      found.push(shared[0]);
  }
  let outside = false;
  if (!role) reasons.push("Confirm the role");
  else if (
    !rules.roles.some(
      (group) =>
        Object.hasOwn(presets, group) &&
        new RegExp(
          "\\b(?:" + presets[group as keyof typeof presets] + ")\\b",
          "i",
        ).test(role.replace(/\b(sde|swe)([123])\b/i, "$1 $2")),
    ) &&
    !rules.aliases
      .split(",")
      .some(
        (alias) =>
          alias.trim() &&
          role.toLowerCase().includes(alias.trim().toLowerCase()),
      )
  ) {
    outside = true;
    reasons.push("Outside selected roles");
  }
  if (
    /\b(?:senior|sr|lead|principal|staff|architect|ii|iii)\b|(?:sde|swe)[ -]?[23]\b/i.test(
      role,
    )
  )
    reasons.push("Check seniority");
  if (!found.length) reasons.push("Years unspecified");
  else if (unique(found.map((m) => m[0])).length > 1)
    reasons.push("Check multiple experience requirements");
  else {
    const m = found[0];
    const low = Number(m[1] || m[3] || 0);
    const high = m[4] ? Infinity : Number(m[2] || low);
    if (low > high) reasons.push("Check experience range");
    else if (low > rules.max || high < rules.min) {
      outside = true;
      reasons.push("Outside experience range");
    } else if (rules.actual !== "" && low > Number(rules.actual))
      reasons.push("Minimum above your experience");
  }
  return {
    fields: { post, role, company, deadline, ...routing },
    experience: unique(found.map((m) => m[0])).join(", "),
    reasons,
    decision: outside ? "Outside rules" : reasons.length ? "Review" : "Match",
  };
}

export function preview(
  raw: string,
  rules: Rules,
  today = new Date().toLocaleDateString("sv-SE"),
) {
  return raw
    .split(/^[ \t]*-{3,}[ \t]*\r?$/m)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((post) =>
      openings(post, rules).map(({ role, text }) =>
        evaluate(post, role, text, rules, today),
      ),
    );
}

function canonical(value: string) {
  try {
    const url = new URL(value);
    for (const key of [...url.searchParams.keys()])
      if (/^(utm_|trk$|trackingId$)/i.test(key)) url.searchParams.delete(key);
    url.hash = "";
    return url.href.replace(/\/$/, "");
  } catch {
    return value.trim().toLowerCase();
  }
}
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\s-]+/g, " ")
    .trim();
export function duplicate(a: Fields, b: Fields) {
  if (normalize(a.role) !== normalize(b.role)) return false;
  if (a.source && canonical(a.source) === canonical(b.source)) return true;
  if (a.post && normalize(a.post) === normalize(b.post)) return true;
  if (a.company && b.company && normalize(a.company) !== normalize(b.company))
    return false;
  if (a.destination && canonical(a.destination) === canonical(b.destination)) {
    return a.channel === "Form" || Boolean(a.company && b.company);
  }
  return false;
}
