import {
  validUrl,
  type AchievementItem,
  type ContactInfo,
  type EducationItem,
  type ExperienceItem,
  type ProfileData,
  type ProfileFact,
  type ProfileLink,
  type ProjectItem,
  type SkillGroup,
} from "./model.ts";

export function emptyProfile(): ProfileData {
  return {
    contact: {
      fullName: "",
      headline: "",
      email: "",
      phone: "",
      location: "",
      summary: "",
    },
    contactSources: {},
    links: [],
    experiences: [],
    projects: [],
    education: [],
    skillGroups: [],
    achievements: [],
    facts: {},
  };
}

export function sampleProfile(): ProfileData {
  return {
    contact: {
      fullName: "Aarav Mehta",
      headline: "Full Stack & React Native Developer",
      email: "aarav.mehta@example.org",
      phone: "+91 90000 12345",
      location: "Bengaluru, India",
      summary:
        "Full stack engineer with 1+ year building React, Node.js, and React Native products in production.",
    },
    contactSources: {
      fullName: "manual",
      headline: "manual",
      email: "manual",
      phone: "manual",
      location: "manual",
      summary: "manual",
    },
    links: [
      {
        id: "link-gh",
        label: "GitHub",
        url: "https://github.com/example-aarav",
        source: "manual",
      },
      {
        id: "link-li",
        label: "LinkedIn",
        url: "https://www.linkedin.com/in/example-aarav",
        source: "manual",
      },
    ],
    experiences: [
      {
        id: "exp-1",
        role: "Full Stack Developer",
        company: "Kiteworks Labs",
        location: "Bengaluru",
        startDate: "Apr 2025",
        endDate: "",
        ongoing: true,
        source: "manual",
        bullets: [
          "Built internal operations and vendor portals with React, TypeScript, and Node.js REST APIs.",
          "Co-developed a production React Native mobile app with offline queue sync and push notifications.",
          "Reduced API lookup latency under 25ms using Redis caching and indexed SQL queries.",
        ],
      },
    ],
    projects: [
      {
        id: "proj-1",
        name: "FieldSync Portal",
        linkOrBadge: "Live Web App",
        techStack: ["React", "TypeScript", "Node.js", "PostgreSQL", "Redis"],
        source: "manual",
        bullets: [
          "Engineered role-based dashboards and automated PDF invoicing for 40+ daily operators.",
        ],
      },
      {
        id: "proj-2",
        name: "PulseChat Mobile",
        linkOrBadge: "GitHub",
        techStack: ["React Native", "Expo", "WebSockets", "Zustand"],
        source: "manual",
        bullets: [
          "Built bi-directional real-time chat with optimistic message retries and reconnect state.",
        ],
      },
    ],
    education: [
      {
        id: "edu-1",
        institution: "National Institute of Engineering",
        degree: "B.Tech in Computer Science",
        startDate: "2021",
        endDate: "2025",
        grade: "8.2 CGPA",
        source: "manual",
      },
    ],
    skillGroups: [
      {
        id: "sk-1",
        category: "Languages",
        items: ["JavaScript", "TypeScript", "SQL"],
        source: "manual",
      },
      {
        id: "sk-2",
        category: "Frontend & Mobile",
        items: ["React", "Next.js", "React Native", "Expo", "Tailwind CSS"],
        source: "manual",
      },
      {
        id: "sk-3",
        category: "Backend & Data",
        items: ["Node.js", "Express", "REST APIs", "PostgreSQL", "MongoDB", "Redis"],
        source: "manual",
      },
    ],
    achievements: [
      {
        id: "ach-1",
        text: "Awarded Performer of the Quarter for shipping two production portals ahead of schedule.",
        source: "manual",
      },
    ],
    facts: {},
  };
}

function asString(value: unknown, max = 2000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asStringArray(value: unknown, maxItems = 40, maxLen = 500): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => asString(v, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function normalizeProfile(raw: unknown): ProfileData {
  const base = emptyProfile();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  const c =
    obj.contact && typeof obj.contact === "object"
      ? (obj.contact as Record<string, unknown>)
      : {};
  base.contact = {
    fullName: asString(c.fullName, 120),
    headline: asString(c.headline, 180),
    email: asString(c.email, 200),
    phone: asString(c.phone, 60),
    location: asString(c.location, 120),
    summary: asString(c.summary, 1500),
  };
  if (obj.contactSources && typeof obj.contactSources === "object") {
    for (const k of Object.keys(base.contact) as (keyof ContactInfo)[]) {
      const src = (obj.contactSources as Record<string, unknown>)[k];
      if (src === "manual" || src === "pdf" || src === "clarification") {
        base.contactSources[k] = src;
      }
    }
  }
  const makeId = (v: unknown, prefix: string, i: number) =>
    asString(v, 80) || `${prefix}-${i + 1}`;
  if (Array.isArray(obj.links)) {
    base.links = obj.links
      .slice(0, 20)
      .map((item, i): ProfileLink | null => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        return {
          id: makeId(r.id, "link", i),
          label: asString(r.label, 80),
          url: asString(r.url, 500),
          source:
            r.source === "pdf" || r.source === "clarification"
              ? r.source
              : "manual",
        };
      })
      .filter((x): x is ProfileLink => Boolean(x && (x.label || x.url)));
  }
  if (Array.isArray(obj.experiences)) {
    base.experiences = obj.experiences
      .slice(0, 25)
      .map((item, i): ExperienceItem | null => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        return {
          id: makeId(r.id, "exp", i),
          role: asString(r.role, 160),
          company: asString(r.company, 160),
          location: asString(r.location, 120),
          startDate: asString(r.startDate, 60),
          endDate: r.ongoing ? "" : asString(r.endDate, 60),
          ongoing: Boolean(r.ongoing),
          bullets: asStringArray(r.bullets, 20, 600),
          source: r.source === "pdf" ? "pdf" : "manual",
        };
      })
      .filter((x): x is ExperienceItem =>
        Boolean(x && (x.role || x.company || x.bullets.length)),
      );
  }
  if (Array.isArray(obj.projects)) {
    base.projects = obj.projects
      .slice(0, 25)
      .map((item, i): ProjectItem | null => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        return {
          id: makeId(r.id, "proj", i),
          name: asString(r.name, 160),
          linkOrBadge: asString(r.linkOrBadge, 300),
          techStack: asStringArray(r.techStack, 30, 80),
          bullets: asStringArray(r.bullets, 15, 600),
          source: r.source === "pdf" ? "pdf" : "manual",
        };
      })
      .filter((x): x is ProjectItem =>
        Boolean(x && (x.name || x.bullets.length || x.techStack.length)),
      );
  }
  if (Array.isArray(obj.education)) {
    base.education = obj.education
      .slice(0, 15)
      .map((item, i): EducationItem | null => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        return {
          id: makeId(r.id, "edu", i),
          institution: asString(r.institution, 200),
          degree: asString(r.degree, 200),
          startDate: asString(r.startDate, 60),
          endDate: asString(r.endDate, 60),
          grade: asString(r.grade, 80),
          source: r.source === "pdf" ? "pdf" : "manual",
        };
      })
      .filter((x): x is EducationItem =>
        Boolean(x && (x.institution || x.degree)),
      );
  }
  if (Array.isArray(obj.skillGroups)) {
    base.skillGroups = obj.skillGroups
      .slice(0, 20)
      .map((item, i): SkillGroup | null => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        return {
          id: makeId(r.id, "skill", i),
          category: asString(r.category, 80),
          items: asStringArray(r.items, 50, 80),
          source: r.source === "pdf" ? "pdf" : "manual",
        };
      })
      .filter((x): x is SkillGroup =>
        Boolean(x && (x.category || x.items.length)),
      );
  }
  if (Array.isArray(obj.achievements)) {
    base.achievements = obj.achievements
      .slice(0, 25)
      .map((item, i): AchievementItem | null => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        const text = asString(r.text, 500);
        if (!text) return null;
        return {
          id: makeId(r.id, "ach", i),
          text,
          source: r.source === "pdf" ? "pdf" : "manual",
        };
      })
      .filter((x): x is AchievementItem => Boolean(x));
  }
  if (obj.facts && typeof obj.facts === "object") {
    for (const [k, v] of Object.entries(obj.facts as Record<string, unknown>)) {
      if (!v || typeof v !== "object") continue;
      const r = v as Record<string, unknown>;
      const key = asString(r.key || k, 80);
      const value = asString(r.value, 500);
      if (!key || !value) continue;
      base.facts[key] = {
        key,
        label: asString(r.label, 120) || key,
        value,
        updatedAt: asString(r.updatedAt, 60) || new Date().toISOString(),
        source:
          r.source === "pdf" || r.source === "manual"
            ? r.source
            : "clarification",
      };
    }
  }
  return base;
}

export function validateProfile(profile: ProfileData): string {
  if (
    profile.contact.email &&
    !/^[^\s@?&/#]+@[^\s@?&/#]+\.[^\s@?&/#]+$/.test(profile.contact.email)
  ) {
    return "Enter a valid email address in contact details.";
  }
  for (const link of profile.links) {
    if (link.url && !validUrl(link.url)) {
      return `Use a valid http or https link for ${link.label || "profile link"}.`;
    }
  }
  for (const exp of profile.experiences) {
    if (!exp.role && !exp.company) {
      return "Each experience entry needs a role or company name.";
    }
  }
  return "";
}

export function profileHasContent(profile: ProfileData): boolean {
  const c = profile.contact;
  return Boolean(
    c.fullName ||
      c.headline ||
      c.email ||
      c.phone ||
      c.location ||
      c.summary ||
      profile.links.length ||
      profile.experiences.length ||
      profile.projects.length ||
      profile.education.length ||
      profile.skillGroups.length ||
      profile.achievements.length ||
      Object.keys(profile.facts).length,
  );
}

const sectionHeaders: { pattern: RegExp; key: string }[] = [
  {
    key: "summary",
    pattern:
      /^(?:career objective|objective|(?:professional |career |profile )?summary|(?:professional )?profile|about(?: me)?)$/i,
  },
  {
    key: "skills",
    pattern: /^(?:(?:technical|professional|key|core|programming) skills|skills(?: (?:and|&) tools)?|core competencies|technologies|tech(?:nology)? stack)$/i,
  },
  {
    key: "experience",
    pattern:
      /^(?:(?:(?:work|professional|relevant|industry|internship) )?experiences?|employment(?: history)?|work history|internships?)$/i,
  },
  {
    key: "projects",
    pattern: /^(?:(?:selected|personal|academic|key|technical|major) )?projects?$/i,
  },
  {
    key: "education",
    pattern: /^(?:education(?:al qualifications?)?|academic (?:background|qualifications?)|academics)$/i,
  },
  {
    key: "achievements",
    pattern:
      /^(?:achievements|awards|honors|certifications|accomplishments)(?: (?:and|&) (?:achievements|awards|honors|certifications))?$/i,
  },
];

function detectSection(line: string): string | null {
  const clean = line.replace(/[─_=•·]+/g, " ").trim();
  for (const { pattern, key } of sectionHeaders) {
    if (pattern.test(clean) || pattern.test(clean.replace(/\b(?:[A-Z] ){2,}[A-Z]\b/g, word => word.replace(/ /g, "")))) return key;
  }
  return null;
}

function splitDateRange(text: string): {
  startDate: string;
  endDate: string;
  ongoing: boolean;
} {
  const m = text.match(
    /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}|\d{4})\s*(?:[-–—]|to)\s*(Present|Current|Now|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}|\d{4})/i,
  );
  if (!m) return { startDate: "", endDate: "", ongoing: false };
  const ongoing = /^(?:present|current|now)$/i.test(m[2]);
  return {
    startDate: m[1].trim(),
    endDate: ongoing ? "" : m[2].trim(),
    ongoing,
  };
}

export function parseResumeTextToProfile(rawText: string): ProfileData {
  const out = emptyProfile();
  rawText = rawText.normalize("NFKC").replace(/\u00ad/g, "");
  const lines = rawText
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  if (!lines.length) return out;

  const emailMatch = rawText.match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i);
  if (emailMatch) {
    out.contact.email = emailMatch[0].toLowerCase();
    out.contactSources.email = "pdf";
  }
  const phoneMatch = rawText.match(/(?:\+?\d[\d ()-]{8,16}\d)/);
  if (phoneMatch) {
    out.contact.phone = phoneMatch[0].replace(/\s+/g, " ").trim();
    out.contactSources.phone = "pdf";
  }

  const urlMatches = rawText.match(
    /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in\/[^\s|,;]+|github\.com\/[^\s|,;]+|[\w.-]+\.[a-z]{2,}\/[^\s|,;]*)/gi,
  );
  const seenUrls = new Set<string>();
  for (const rawUrl of urlMatches || []) {
    if (rawUrl.includes("@")) continue;
    const url = rawUrl.startsWith("http")
      ? rawUrl.replace(/[.,;)]+$/, "")
      : `https://${rawUrl.replace(/[.,;)]+$/, "")}`;
    if (!validUrl(url) || seenUrls.has(url.toLowerCase())) continue;
    seenUrls.add(url.toLowerCase());
    const label = /linkedin\.com/i.test(url)
      ? "LinkedIn"
      : /github\.com/i.test(url)
        ? "GitHub"
        : "Portfolio";
    out.links.push({
      id: `pdf-link-${out.links.length + 1}`,
      label,
      url,
      source: "pdf",
    });
  }

  const headerLines: string[] = [];
  const sections: Record<string, string[]> = {};
  let activeSection = "";
  for (const line of lines) {
    const colon = line.indexOf(":");
    const projectStack = activeSection === "projects" && colon > 0 && /^(?:tech(?:nology)? stack|technologies(?: used)?)\s*:/i.test(line);
    const sec = projectStack ? null : detectSection(colon < 0 ? line : line.slice(0, colon));
    if (sec) {
      activeSection = sec;
      sections[activeSection] ??= [];
      if (colon >= 0 && line.slice(colon + 1).trim()) sections[activeSection].push(line.slice(colon + 1).trim());
      continue;
    }
    if (!activeSection) headerLines.push(line);
    else sections[activeSection].push(line);
  }

  const firstCandidate = headerLines.find(
    (l) => !/@|https?:|\+?\d[\d\s()-]{7,}|github\.com|linkedin\.com/i.test(l),
  );
  if (firstCandidate && firstCandidate.length <= 80) {
    out.contact.fullName = firstCandidate;
    out.contactSources.fullName = "pdf";
  }
  const secondCandidate = headerLines.find(
    (l) =>
      l !== firstCandidate &&
      !/@|https?:|\+?\d[\d\s()-]{7,}|github\.com|linkedin\.com/i.test(l),
  );
  if (secondCandidate && secondCandidate.length <= 120) {
    out.contact.headline = secondCandidate;
    out.contactSources.headline = "pdf";
  }
  const locationLine = headerLines.find((l) =>
    /\b(?:India|USA|UK|Remote|Bengaluru|Bangalore|Mumbai|Delhi|Pune|Hyderabad|Chennai|Jabalpur)\b/i.test(
      l,
    ),
  );
  if (locationLine) {
    const locMatch = locationLine.match(
      /([A-Za-z .]+,\s*[A-Za-z .]+|Remote)/i,
    );
    if (locMatch) {
      out.contact.location = locMatch[1].trim();
      out.contactSources.location = "pdf";
    }
  }

  if (sections.summary?.length) {
    out.contact.summary = sections.summary.join(" ").slice(0, 1500);
    out.contactSources.summary = "pdf";
  }

  if (sections.skills?.length) {
    for (const line of sections.skills) {
      const colon = line.indexOf(":");
      if (colon > 0 && colon < 40) {
        const category = line.slice(0, colon).replace(/^[•\-*]\s*/, "").trim();
        const items = line
          .slice(colon + 1)
          .split(/[,|•]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (items.length) {
          out.skillGroups.push({
            id: `pdf-sk-${out.skillGroups.length + 1}`,
            category,
            items,
            source: "pdf",
          });
        }
      } else {
        const items = line
          .replace(/^[•\-*]\s*/, "")
          .split(/[,|•]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (items.length) {
          out.skillGroups.push({
            id: `pdf-sk-${out.skillGroups.length + 1}`,
            category: out.skillGroups.length ? "Additional" : "Skills",
            items,
            source: "pdf",
          });
        }
      }
    }
  }

  if (sections.experience?.length) {
    let current: ExperienceItem | null = null;
    for (const line of sections.experience) {
      const isBullet = /^[•\-*▪]\s*/.test(line);
      const dates = splitDateRange(line);
      if (current && !isBullet && dates.startDate && !current.startDate && !current.bullets.length &&
          !/\b(?:Developer|Engineer|Intern|Architect|Manager|Lead)\b/i.test(line)) {
        Object.assign(current, dates);
        const beforeDate = line.slice(0, line.indexOf(dates.startDate)).replace(/[|·,\s–—-]+$/, "");
        if (beforeDate && !current.company) current.company = beforeDate;
        continue;
      }
      if (!isBullet && (dates.startDate || /\b(?:Developer|Engineer|Intern|Architect|Manager|Lead)\b/i.test(line))) {
        if (!current || dates.startDate || current.bullets.length > 0) {
          const cleanTitle = line
            .replace(
              /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}|\d{4})\s*(?:[-–—]|to)\s*(?:Present|Current|Now|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}|\d{4})/i,
              "",
            )
            .trim()
            .replace(/[|·,\-–—]+$/, "")
            .trim();
          const parts = cleanTitle.split(/\s+[|@–—-]\s+|\s+at\s+/i);
          current = {
            id: `pdf-exp-${out.experiences.length + 1}`,
            role: (parts[0] || cleanTitle).trim(),
            company: (parts[1] || "").trim(),
            location: "",
            startDate: dates.startDate,
            endDate: dates.endDate,
            ongoing: dates.ongoing,
            bullets: [],
            source: "pdf",
          };
          out.experiences.push(current);
          continue;
        }
      }
      if (current && !isBullet && !current.company && line.length < 100) {
        current.company = line.replace(/[|·].*$/, "").trim();
        if (dates.startDate && !current.startDate) {
          current.startDate = dates.startDate;
          current.endDate = dates.endDate;
          current.ongoing = dates.ongoing;
        }
        continue;
      }
      const bulletText = line.replace(/^[•\-*▪]\s*/, "").trim();
      if (bulletText) {
        if (!current) {
          current = {
            id: `pdf-exp-${out.experiences.length + 1}`,
            role: "Experience",
            company: "",
            location: "",
            startDate: dates.startDate,
            endDate: dates.endDate,
            ongoing: dates.ongoing,
            bullets: [],
            source: "pdf",
          };
          out.experiences.push(current);
        }
        current.bullets.push(bulletText);
      }
    }
  }

  if (sections.projects?.length) {
    let current: ProjectItem | null = null;
    for (const line of sections.projects) {
      const isBullet = /^[•\-*▪]\s*/.test(line);
      const stack = line.match(/^(?:tech(?:nology)? stack|technologies(?: used)?|tools)\s*:\s*(.+)/i);
      if (current && stack) {
        current.techStack = stack[1].split(/[,|;]/).map(s => s.trim()).filter(Boolean);
        continue;
      }
      if (!isBullet && (!current || current.bullets.length > 0 || line.includes(":"))) {
        const clean = line.replace(/\s+(?:GitHub|Live Portal|Google Play|APK).*$/i, "").trim();
        current = {
          id: `pdf-proj-${out.projects.length + 1}`,
          name: clean,
          linkOrBadge: "",
          techStack: [],
          bullets: [],
          source: "pdf",
        };
        out.projects.push(current);
        continue;
      }
      const text = line.replace(/^[•\-*▪]\s*/, "").trim();
      if (current && !isBullet && current.techStack.length === 0 && text.includes(",")) {
        current.techStack = text
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (current && text) {
        current.bullets.push(text);
      }
    }
  }

  if (sections.education?.length) {
    const eduLines = sections.education;
    let current: EducationItem | null = null;
    for (const line of eduLines) {
      const dates = splitDateRange(line);
      if (
        !current ||
        dates.startDate ||
        /\b(?:University|Institute|College|School|Academy)\b/i.test(line)
      ) {
        current = {
          id: `pdf-edu-${out.education.length + 1}`,
          institution: line
            .replace(/\d{4}\s*(?:[-–—]|to)\s*(?:\d{4}|Present)/i, "")
            .trim(),
          degree: "",
          startDate: dates.startDate,
          endDate: dates.endDate,
          grade: "",
          source: "pdf",
        };
        out.education.push(current);
      } else if (current && !current.degree) {
        const cgpa = line.match(/(?:CGPA|GPA|Percentage)\s*[:\-]?\s*[\d.%]+/i);
        if (cgpa) current.grade = cgpa[0].trim();
        current.degree = line.replace(/\(?(?:CGPA|GPA).*$/i, "").trim();
      }
    }
  }

  if (sections.achievements?.length) {
    for (const line of sections.achievements) {
      const text = line.replace(/^[•\-*▪]\s*/, "").trim();
      if (text) {
        out.achievements.push({
          id: `pdf-ach-${out.achievements.length + 1}`,
          text,
          source: "pdf",
        });
      }
    }
  }

  return out;
}

export type ContactFieldDiff = {
  field: keyof ContactInfo;
  label: string;
  existingValue: string;
  proposedValue: string;
  conflict: boolean;
  protectedManual: boolean;
};

export type ListItemDiff<T> = {
  id: string;
  label: string;
  existing?: T;
  proposed: T;
  conflict: boolean;
  protectedManual: boolean;
};

export type ProfileImportDiff = {
  contact: ContactFieldDiff[];
  links: ListItemDiff<ProfileLink>[];
  experiences: ListItemDiff<ExperienceItem>[];
  projects: ListItemDiff<ProjectItem>[];
  education: ListItemDiff<EducationItem>[];
  skillGroups: ListItemDiff<SkillGroup>[];
  achievements: ListItemDiff<AchievementItem>[];
};

const contactLabels: Record<keyof ContactInfo, string> = {
  fullName: "Full name",
  headline: "Headline",
  email: "Email",
  phone: "Phone",
  location: "Location",
  summary: "Summary",
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function diffProfileImport(
  existing: ProfileData,
  proposed: ProfileData,
): ProfileImportDiff {
  const contact: ContactFieldDiff[] = [];
  for (const field of Object.keys(contactLabels) as (keyof ContactInfo)[]) {
    const nextVal = proposed.contact[field].trim();
    const curVal = existing.contact[field].trim();
    if (!nextVal || norm(nextVal) === norm(curVal)) continue;
    contact.push({
      field,
      label: contactLabels[field],
      existingValue: curVal,
      proposedValue: nextVal,
      conflict: Boolean(curVal),
      protectedManual:
        Boolean(curVal) && existing.contactSources[field] !== "pdf",
    });
  }

  const diffList = <T extends { id: string; source?: string }>(
    currentList: T[],
    nextList: T[],
    keyOf: (item: T) => string,
    labelOf: (item: T) => string,
    sameContent: (a: T, b: T) => boolean,
  ): ListItemDiff<T>[] => {
    const diffs: ListItemDiff<T>[] = [];
    for (const item of nextList) {
      const match = currentList.find((c) => keyOf(c) === keyOf(item));
      if (match && sameContent(match, item)) continue;
      diffs.push({
        id: item.id,
        label: labelOf(item),
        existing: match,
        proposed: item,
        conflict: Boolean(match),
        protectedManual: Boolean(match && match.source !== "pdf"),
      });
    }
    return diffs;
  };

  return {
    contact,
    links: diffList(
      existing.links,
      proposed.links,
      (x) => norm(x.url),
      (x) => `${x.label || "Link"}: ${x.url}`,
      (a, b) => norm(a.label) === norm(b.label) && norm(a.url) === norm(b.url),
    ),
    experiences: diffList(
      existing.experiences,
      proposed.experiences,
      (x) => norm(`${x.company}|${x.role}`),
      (x) => [x.role, x.company].filter(Boolean).join(" · ") || "Experience",
      (a, b) =>
        norm(a.startDate) === norm(b.startDate) &&
        norm(a.endDate) === norm(b.endDate) &&
        a.ongoing === b.ongoing &&
        a.bullets.join("|") === b.bullets.join("|"),
    ),
    projects: diffList(
      existing.projects,
      proposed.projects,
      (x) => norm(x.name),
      (x) => x.name || "Project",
      (a, b) =>
        a.techStack.join("|") === b.techStack.join("|") &&
        a.bullets.join("|") === b.bullets.join("|"),
    ),
    education: diffList(
      existing.education,
      proposed.education,
      (x) => norm(x.institution),
      (x) => [x.institution, x.degree].filter(Boolean).join(" · ") || "Education",
      (a, b) =>
        norm(a.degree) === norm(b.degree) &&
        norm(a.startDate) === norm(b.startDate) &&
        norm(a.endDate) === norm(b.endDate) &&
        norm(a.grade) === norm(b.grade),
    ),
    skillGroups: diffList(
      existing.skillGroups,
      proposed.skillGroups,
      (x) => norm(x.category),
      (x) => `${x.category || "Skills"} (${x.items.length})`,
      (a, b) =>
        a.items.map(norm).join("|") === b.items.map(norm).join("|"),
    ),
    achievements: diffList(
      existing.achievements,
      proposed.achievements,
      (x) => norm(x.text),
      (x) => x.text.slice(0, 80),
      (a, b) => norm(a.text) === norm(b.text),
    ),
  };
}
