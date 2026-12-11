import { useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  FileUp,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import type {
  ContactInfo,
  ProfileData,
} from "./model";
import {
  type ContactFieldDiff,
  type ListItemDiff,
  type ProfileImportDiff,
  emptyProfile,
  diffProfileImport,
  parseResumeTextToProfile,
  validateProfile,
} from "./profile";

type Props = {
  profile: ProfileData;
  version: number;
  demo: boolean;
  busy: boolean;
  onSave: (next: ProfileData) => Promise<boolean>;
};

function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(index, 1);
  copy.splice(target, 0, item);
  return copy;
}

function summarizeDiffItem(section: string, raw: unknown): string {
  if (!raw || typeof raw !== "object") return "";
  const item = raw as Record<string, unknown>;
  if (section === "links") return `${item.label || "Link"} — ${item.url || ""}`;
  if (section === "skillGroups") {
    const items = Array.isArray(item.items) ? item.items.join(", ") : "";
    return `${item.category || "Skills"}: ${items}`;
  }
  if (section === "experiences") {
    const dates = [item.startDate, item.ongoing ? "Present" : item.endDate]
      .filter(Boolean)
      .join(" – ");
    const bullets = Array.isArray(item.bullets) ? item.bullets.join(" • ") : "";
    return [
      [item.role, item.company].filter(Boolean).join(" @ "),
      dates,
      bullets,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (section === "projects") {
    const stack = Array.isArray(item.techStack) ? item.techStack.join(", ") : "";
    return [item.name, stack].filter(Boolean).join(" · ");
  }
  if (section === "education") {
    return [
      item.institution,
      item.degree,
      [item.startDate, item.endDate].filter(Boolean).join("–"),
      item.grade,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (section === "achievements") return String(item.text || "");
  return "";
}

export function ProfileView({ profile, version, demo, busy, onSave }: Props) {
  const [draft, setDraft] = useState<ProfileData>(profile);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [filename, setFilename] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [readSummary, setReadSummary] = useState("");
  const [sourceOpen, setSourceOpen] = useState(false);
  const [initialCount, setInitialCount] = useState(0);
  const [diff, setDiff] = useState<ProfileImportDiff | null>(null);
  const [contactEdits, setContactEdits] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  // Sync draft when server reloads profile from a newer version
  const [syncedVersion, setSyncedVersion] = useState(version);
  if (version !== syncedVersion) {
    setSyncedVersion(version);
    setDraft(profile);
  }

  function updateContact(field: keyof ContactInfo, value: string) {
    setDraft((cur) => ({
      ...cur,
      contact: { ...cur.contact, [field]: value },
      contactSources: { ...cur.contactSources, [field]: "manual" },
    }));
  }

  async function handleSave(e?: React.FormEvent) {
    e?.preventDefault();
    setError("");
    setStatusMsg("");
    const problem = validateProfile(draft);
    if (problem) {
      setError(problem);
      return;
    }
    const ok = await onSave(draft);
    if (ok) setStatusMsg("Profile saved.");
  }

  async function handlePdfUpload(file: File | undefined) {
    if (!file) return;
    setFilename(file.name);
    setSourceText("");
    setSourceOpen(false);
    setReadSummary("");
    setDiff(null);
    setImportError("");
    setStatusMsg("");
    setImporting(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("existingProfile", JSON.stringify(draft));
      const res = await fetch("/api/profile/import-pdf", {
        method: "POST",
        body: form,
      });
      const result = await res.json();
      if (!res.ok) {
        setImportError(
          result.message ||
            "Could not extract text from this PDF. Enter your profile details manually.",
        );
        return;
      }
      setSourceText(result.extractedText);
      setReadSummary(`${result.pageCount} page${result.pageCount === 1 ? "" : "s"} read${result.ocrPages ? ` · English OCR on ${result.ocrPages} page(s)` : ""}`);
      reviewImport(result.diff);
    } catch {
      setImportError(
        "Could not read the uploaded PDF. Check the file or enter details manually.",
      );
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function reviewImport(next: ProfileImportDiff) {
    setDiff(next);
    setInitialCount(Object.values(next).reduce((total, rows) => total + rows.length, 0));
    setContactEdits(Object.fromEntries(next.contact.map(item => [item.field, item.proposedValue])));
    setImportError("");
  }

  function acceptContact(item: ContactFieldDiff) {
    const val = (contactEdits[item.field] ?? item.proposedValue).trim();
    if (!val) return;
    setDraft((cur) => ({
      ...cur,
      contact: { ...cur.contact, [item.field]: val },
      contactSources: {
        ...cur.contactSources,
        [item.field]: val === item.proposedValue ? "pdf" : "manual",
      },
    }));
    setDiff((cur) =>
      cur
        ? { ...cur, contact: cur.contact.filter((c) => c.field !== item.field) }
        : null,
    );
  }

  function skipContact(field: keyof ContactInfo) {
    setDiff((cur) =>
      cur ? { ...cur, contact: cur.contact.filter((c) => c.field !== field) } : null,
    );
  }

  function acceptListItem<
    K extends
      | "links"
      | "experiences"
      | "projects"
      | "education"
      | "skillGroups"
      | "achievements",
  >(section: K, item: ListItemDiff<ProfileData[K][number]>) {
    setDraft((cur) => {
      const list = [...cur[section]] as ProfileData[K][number][];
      if (item.existing) {
        const idx = list.findIndex((x) => x.id === item.existing!.id);
        if (idx >= 0) list[idx] = { ...item.proposed, id: item.existing.id };
        else list.push(item.proposed);
      } else {
        list.push(list.some(existing => existing.id === item.proposed.id)
          ? { ...item.proposed, id: crypto.randomUUID() }
          : item.proposed);
      }
      return { ...cur, [section]: list };
    });
    setDiff((cur) =>
      cur
        ? {
            ...cur,
            [section]: (cur[section] as ListItemDiff<ProfileData[K][number]>[]).filter(
              (x) => x.id !== item.id,
            ),
          }
        : null,
    );
  }

  function skipListItem(
    section:
      | "links"
      | "experiences"
      | "projects"
      | "education"
      | "skillGroups"
      | "achievements",
    id: string,
  ) {
    setDiff((cur) =>
      cur
        ? {
            ...cur,
            [section]: (cur[section] as { id: string }[]).filter(
              (x) => x.id !== id,
            ),
          }
        : null,
    );
  }

  function acceptAllNonConflicting() {
    if (!diff) return;
    for (const c of diff.contact.filter((x) => !x.conflict)) {
      acceptContact(c);
    }
    for (const key of [
      "links",
      "experiences",
      "projects",
      "education",
      "skillGroups",
      "achievements",
    ] as const) {
      for (const item of diff[key].filter((x) => !x.conflict)) {
        acceptListItem(key, item as never);
      }
    }
  }

  const pendingDiffCount = diff
    ? diff.contact.length +
      diff.links.length +
      diff.experiences.length +
      diff.projects.length +
      diff.education.length +
      diff.skillGroups.length +
      diff.achievements.length
    : 0;

  return (
    <div className="profileWorkspace">
      <div className="sheet profileCard">
        <div className="profileHeader">
          <div>
            <h2>Optional PDF import</h2>
            <p>
              Extract text from an existing resume PDF locally. Proposed facts
              stay unconfirmed until you accept them, and your manual edits are
              protected on reimport.
            </p>
          </div>
          <div className="profileHeaderActions">
            <input
              ref={fileRef}
              type="file"
              disabled={importing || busy}
              accept="application/pdf,.pdf"
              className="sr-only"
              id="profile-pdf-input"
              onChange={(e) => handlePdfUpload(e.target.files?.[0])}
            />
            <button
              type="button"
              className="btn"
              disabled={importing || busy}
              onClick={() => fileRef.current?.click()}
            >
              <FileUp />
              {importing ? "Reading PDF…" : "Import from PDF"}
            </button>
          </div>
        </div>
        <div role="status" aria-live="polite" className="resumeReadStatus">
          {importing && <><strong>Reading {filename}…</strong><progress aria-label="Reading résumé" /><small>Extracting text locally. Scanned pages use English text recognition.</small></>}
          {readSummary && <><strong>{filename}</strong><small>{readSummary} · {pendingDiffCount} proposed changes to review</small></>}
        </div>
        {!importing && (filename || sourceOpen) && <div className="resumeSource">
          <button type="button" className="textAction" aria-expanded={sourceOpen} onClick={() => setSourceOpen(!sourceOpen)}>
            {sourceOpen ? "Hide source text" : sourceText ? "View or correct extracted text" : "Paste résumé text"}
          </button>
          {sourceOpen && <div>
            <label>Résumé text<textarea rows={9} value={sourceText} onChange={e => setSourceText(e.target.value)} /></label>
            <button type="button" className="btn" disabled={!sourceText.trim()} onClick={() => {
              reviewImport(diffProfileImport(draft, parseResumeTextToProfile(sourceText)));
              setReadSummary("Reviewed from edited text");
            }}>Review this text</button>
          </div>}
        </div>}
        {importError && (
          <div className="errorBox" role="alert">
            <p>{importError}</p>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setImportError("");
                nameRef.current?.focus();
              }}
            >
              Enter details manually
            </button>
          </div>
        )}
        {diff && pendingDiffCount > 0 && (
          <div className="diffReview">
            <div className="diffToolbar">
              <div>
                <h3>Review proposed PDF changes ({pendingDiffCount})</h3>
                <p>
                  Compare extracted PDF values against your current profile.
                  Conflicts keep your manual values unless you choose Accept.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn"
                  onClick={acceptAllNonConflicting}
                >
                  <Check /> Accept non-conflicting
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setDiff(null)}
                >
                  <X /> Dismiss all
                </button>
              </div>
            </div>

            {diff.contact.map((item) => (
              <div
                key={item.field}
                className={`diffItem ${item.conflict ? "conflict" : ""}`}
              >
                <div className="diffMeta">
                  <strong>{item.label}</strong>
                  {item.protectedManual && (
                    <span className="pill yellow">Manual edit protected</span>
                  )}
                </div>
                <div className="diffCols">
                  <div>
                    <small>Existing value</small>
                    <p>{item.existingValue || "Empty"}</p>
                  </div>
                  <label>
                    Proposed from PDF (editable)
                    <input
                      aria-label={`Edit proposed ${item.label}`}
                      value={contactEdits[item.field] ?? item.proposedValue}
                      onChange={(e) =>
                        setContactEdits({
                          ...contactEdits,
                          [item.field]: e.target.value,
                        })
                      }
                    />
                  </label>
                </div>
                <div className="diffActions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => acceptContact(item)}
                  >
                    <Check /> Accept
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => skipContact(item.field)}
                  >
                    Skip
                  </button>
                </div>
              </div>
            ))}

            {(
              [
                ["links", "Links"],
                ["skillGroups", "Skill groups"],
                ["experiences", "Experience"],
                ["projects", "Projects"],
                ["education", "Education"],
                ["achievements", "Achievements"],
              ] as const
            ).map(([section, title]) =>
              diff[section].map((item) => (
                <div
                  key={`${section}-${item.id}`}
                  className={`diffItem ${item.conflict ? "conflict" : ""}`}
                >
                  <div className="diffMeta">
                    <strong>
                      {title}: {item.label}
                    </strong>
                    {item.protectedManual && (
                      <span className="pill yellow">Manual edit protected</span>
                    )}
                  </div>
                  <div className="diffCols">
                    <div>
                      <small>Existing</small>
                      <p className="diffPreview">
                        {item.existing
                          ? summarizeDiffItem(section, item.existing)
                          : "New entry"}
                      </p>
                    </div>
                    <div>
                      <small>Proposed from PDF</small>
                      <p className="diffPreview">
                        {summarizeDiffItem(section, item.proposed)}
                      </p>
                    </div>
                  </div>
                  <div className="diffActions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => acceptListItem(section, item as never)}
                    >
                      <Check /> Accept
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => skipListItem(section, item.id)}
                    >
                      Skip
                    </button>
                  </div>
                </div>
              )),
            )}
          </div>
        )}
        {diff && pendingDiffCount === 0 && (
          <p className="mt-3">
            {initialCount ? "Review complete. Save your profile below to keep accepted changes." : "No new profile fields detected. Check the extracted text for missing details or fields that already match your profile."}
          </p>
        )}
      </div>

      <form className="profileForm" onSubmit={handleSave}>
        <div className="sheet profileCard">
          <div className="profileHeader">
            <h2>Contact & summary</h2>
            <small>{demo ? "Sample session only" : "Saved locally"}</small>
          </div>
          <div className="profileGrid2">
            <label>
              Full name
              <input
                ref={nameRef}
                value={draft.contact.fullName}
                placeholder="Your full name"
                onChange={(e) => updateContact("fullName", e.target.value)}
              />
            </label>
            <label>
              Headline / Title
              <input
                value={draft.contact.headline}
                placeholder="e.g. Full Stack Developer"
                onChange={(e) => updateContact("headline", e.target.value)}
              />
            </label>
            <label>
              Email
              <input
                type="email"
                value={draft.contact.email}
                placeholder="you@example.com"
                onChange={(e) => updateContact("email", e.target.value)}
              />
            </label>
            <label>
              Phone (optional)
              <input
                value={draft.contact.phone}
                placeholder="+91 …"
                onChange={(e) => updateContact("phone", e.target.value)}
              />
            </label>
            <label>
              Location (optional)
              <input
                value={draft.contact.location}
                placeholder="City, Country"
                onChange={(e) => updateContact("location", e.target.value)}
              />
            </label>
          </div>
          <label className="mt-4">
            Summary / Objective (optional)
            <textarea
              rows={3}
              value={draft.contact.summary}
              placeholder="Concise summary grounded in your actual experience"
              onChange={(e) => updateContact("summary", e.target.value)}
            />
          </label>
        </div>

        <div className="sheet profileCard">
          <div className="profileHeader">
            <h2>Links</h2>
            <button
              type="button"
              className="btn"
              onClick={() =>
                setDraft((cur) => ({
                  ...cur,
                  links: [
                    ...cur.links,
                    {
                      id: crypto.randomUUID(),
                      label: "",
                      url: "",
                      source: "manual",
                    },
                  ],
                }))
              }
            >
              <Plus /> Add link
            </button>
          </div>
          {draft.links.map((link, i) => (
            <div key={link.id} className="profileSubCard">
              <div className="profileGrid2">
                <label>
                  Label
                  <input
                    value={link.label}
                    placeholder="GitHub / LinkedIn / Portfolio"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        links: cur.links.map((x, idx) =>
                          idx === i
                            ? { ...x, label: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  URL
                  <input
                    type="url"
                    value={link.url}
                    placeholder="https://…"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        links: cur.links.map((x, idx) =>
                          idx === i
                            ? { ...x, url: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
              </div>
              <div className="reorderBar">
                <button
                  type="button"
                  className="btn"
                  aria-label="Move link up"
                  disabled={i === 0}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      links: moveItem(cur.links, i, -1),
                    }))
                  }
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Move link down"
                  disabled={i === draft.links.length - 1}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      links: moveItem(cur.links, i, 1),
                    }))
                  }
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Remove link"
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      links: cur.links.filter((_, idx) => idx !== i),
                    }))
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="sheet profileCard">
          <div className="profileHeader">
            <h2>Experience</h2>
            <button
              type="button"
              className="btn"
              onClick={() =>
                setDraft((cur) => ({
                  ...cur,
                  experiences: [
                    ...cur.experiences,
                    {
                      id: crypto.randomUUID(),
                      role: "",
                      company: "",
                      location: "",
                      startDate: "",
                      endDate: "",
                      ongoing: false,
                      bullets: [""],
                      source: "manual",
                    },
                  ],
                }))
              }
            >
              <Plus /> Add experience
            </button>
          </div>
          {draft.experiences.map((exp, i) => (
            <div key={exp.id} className="profileSubCard">
              <div className="profileGrid2">
                <label>
                  Role
                  <input
                    value={exp.role}
                    placeholder="Full Stack Developer"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        experiences: cur.experiences.map((x, idx) =>
                          idx === i
                            ? { ...x, role: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  Company
                  <input
                    value={exp.company}
                    placeholder="Company name"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        experiences: cur.experiences.map((x, idx) =>
                          idx === i
                            ? { ...x, company: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  Location (optional)
                  <input
                    value={exp.location}
                    placeholder="Remote / City"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        experiences: cur.experiences.map((x, idx) =>
                          idx === i
                            ? { ...x, location: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  Start date
                  <input
                    value={exp.startDate}
                    placeholder="Apr 2025"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        experiences: cur.experiences.map((x, idx) =>
                          idx === i
                            ? {
                                ...x,
                                startDate: e.target.value,
                                source: "manual",
                              }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  End date
                  <input
                    value={exp.ongoing ? "Present" : exp.endDate}
                    disabled={exp.ongoing}
                    placeholder="Dec 2025"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        experiences: cur.experiences.map((x, idx) =>
                          idx === i
                            ? { ...x, endDate: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label className="checkboxRow">
                  <input
                    type="checkbox"
                    checked={exp.ongoing}
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        experiences: cur.experiences.map((x, idx) =>
                          idx === i
                            ? {
                                ...x,
                                ongoing: e.target.checked,
                                endDate: e.target.checked ? "" : x.endDate,
                                source: "manual",
                              }
                            : x,
                        ),
                      }))
                    }
                  />
                  Ongoing / Current job
                </label>
              </div>
              <label className="mt-3">
                Accomplishments (one bullet per line)
                <textarea
                  rows={3}
                  value={exp.bullets.join("\n")}
                  placeholder="Built and shipped…"
                  onChange={(e) =>
                    setDraft((cur) => ({
                      ...cur,
                      experiences: cur.experiences.map((x, idx) =>
                        idx === i
                          ? {
                              ...x,
                              bullets: e.target.value.split("\n"),
                              source: "manual",
                            }
                          : x,
                      ),
                    }))
                  }
                />
              </label>
              <div className="reorderBar">
                <button
                  type="button"
                  className="btn"
                  aria-label="Move experience up"
                  disabled={i === 0}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      experiences: moveItem(cur.experiences, i, -1),
                    }))
                  }
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Move experience down"
                  disabled={i === draft.experiences.length - 1}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      experiences: moveItem(cur.experiences, i, 1),
                    }))
                  }
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Remove experience"
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      experiences: cur.experiences.filter((_, idx) => idx !== i),
                    }))
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="sheet profileCard">
          <div className="profileHeader">
            <h2>Skills</h2>
            <button
              type="button"
              className="btn"
              onClick={() =>
                setDraft((cur) => ({
                  ...cur,
                  skillGroups: [
                    ...cur.skillGroups,
                    {
                      id: crypto.randomUUID(),
                      category: "",
                      items: [],
                      source: "manual",
                    },
                  ],
                }))
              }
            >
              <Plus /> Add skill group
            </button>
          </div>
          {draft.skillGroups.map((sg, i) => (
            <div key={sg.id} className="profileSubCard">
              <div className="profileGrid2">
                <label>
                  Category
                  <input
                    value={sg.category}
                    placeholder="Frontend & Mobile"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        skillGroups: cur.skillGroups.map((x, idx) =>
                          idx === i
                            ? { ...x, category: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  Skills (comma separated)
                  <input
                    value={sg.items.join(", ")}
                    placeholder="React, TypeScript, Node.js"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        skillGroups: cur.skillGroups.map((x, idx) =>
                          idx === i
                            ? {
                                ...x,
                                items: e.target.value
                                  .split(",")
                                  .map((s) => s.trim()),
                                source: "manual",
                              }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
              </div>
              <div className="reorderBar">
                <button
                  type="button"
                  className="btn"
                  aria-label="Move skill group up"
                  disabled={i === 0}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      skillGroups: moveItem(cur.skillGroups, i, -1),
                    }))
                  }
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Move skill group down"
                  disabled={i === draft.skillGroups.length - 1}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      skillGroups: moveItem(cur.skillGroups, i, 1),
                    }))
                  }
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Remove skill group"
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      skillGroups: cur.skillGroups.filter((_, idx) => idx !== i),
                    }))
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="sheet profileCard">
          <div className="profileHeader">
            <h2>Projects</h2>
            <button
              type="button"
              className="btn"
              onClick={() =>
                setDraft((cur) => ({
                  ...cur,
                  projects: [
                    ...cur.projects,
                    {
                      id: crypto.randomUUID(),
                      name: "",
                      linkOrBadge: "",
                      techStack: [],
                      bullets: [""],
                      source: "manual",
                    },
                  ],
                }))
              }
            >
              <Plus /> Add project
            </button>
          </div>
          {draft.projects.map((proj, i) => (
            <div key={proj.id} className="profileSubCard">
              <div className="profileGrid2">
                <label>
                  Project name
                  <input
                    value={proj.name}
                    placeholder="Project title"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        projects: cur.projects.map((x, idx) =>
                          idx === i
                            ? { ...x, name: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  Link or label (optional)
                  <input
                    value={proj.linkOrBadge}
                    placeholder="https://github.com/… or Live Portal"
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        projects: cur.projects.map((x, idx) =>
                          idx === i
                            ? {
                                ...x,
                                linkOrBadge: e.target.value,
                                source: "manual",
                              }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
              </div>
              <label className="mt-3">
                Tech stack (comma separated)
                <input
                  value={proj.techStack.join(", ")}
                  placeholder="React, Node.js, PostgreSQL"
                  onChange={(e) =>
                    setDraft((cur) => ({
                      ...cur,
                      projects: cur.projects.map((x, idx) =>
                        idx === i
                          ? {
                              ...x,
                              techStack: e.target.value
                                .split(",")
                                .map((s) => s.trim()),
                              source: "manual",
                            }
                          : x,
                      ),
                    }))
                  }
                />
              </label>
              <label className="mt-3">
                Details (one bullet per line)
                <textarea
                  rows={2}
                  value={proj.bullets.join("\n")}
                  onChange={(e) =>
                    setDraft((cur) => ({
                      ...cur,
                      projects: cur.projects.map((x, idx) =>
                        idx === i
                          ? {
                              ...x,
                              bullets: e.target.value.split("\n"),
                              source: "manual",
                            }
                          : x,
                      ),
                    }))
                  }
                />
              </label>
              <div className="reorderBar">
                <button
                  type="button"
                  className="btn"
                  aria-label="Move project up"
                  disabled={i === 0}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      projects: moveItem(cur.projects, i, -1),
                    }))
                  }
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Move project down"
                  disabled={i === draft.projects.length - 1}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      projects: moveItem(cur.projects, i, 1),
                    }))
                  }
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Remove project"
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      projects: cur.projects.filter((_, idx) => idx !== i),
                    }))
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="sheet profileCard">
          <div className="profileHeader">
            <h2>Education & achievements</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn"
                onClick={() =>
                  setDraft((cur) => ({
                    ...cur,
                    education: [
                      ...cur.education,
                      {
                        id: crypto.randomUUID(),
                        institution: "",
                        degree: "",
                        startDate: "",
                        endDate: "",
                        grade: "",
                        source: "manual",
                      },
                    ],
                  }))
                }
              >
                <Plus /> Add education
              </button>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  setDraft((cur) => ({
                    ...cur,
                    achievements: [
                      ...cur.achievements,
                      { id: crypto.randomUUID(), text: "", source: "manual" },
                    ],
                  }))
                }
              >
                <Plus /> Add achievement
              </button>
            </div>
          </div>
          {draft.education.map((edu, i) => (
            <div key={edu.id} className="profileSubCard">
              <div className="profileGrid2">
                <label>
                  Institution
                  <input
                    value={edu.institution}
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        education: cur.education.map((x, idx) =>
                          idx === i
                            ? {
                                ...x,
                                institution: e.target.value,
                                source: "manual",
                              }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  Degree / Program
                  <input
                    value={edu.degree}
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        education: cur.education.map((x, idx) =>
                          idx === i
                            ? { ...x, degree: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  Start year
                  <input
                    value={edu.startDate}
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        education: cur.education.map((x, idx) =>
                          idx === i
                            ? {
                                ...x,
                                startDate: e.target.value,
                                source: "manual",
                              }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  End year
                  <input
                    value={edu.endDate}
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        education: cur.education.map((x, idx) =>
                          idx === i
                            ? { ...x, endDate: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  Grade / CGPA (optional)
                  <input
                    value={edu.grade}
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        education: cur.education.map((x, idx) =>
                          idx === i
                            ? { ...x, grade: e.target.value, source: "manual" }
                            : x,
                        ),
                      }))
                    }
                  />
                </label>
              </div>
              <div className="reorderBar">
                <button
                  type="button"
                  className="btn"
                  aria-label="Move education up"
                  disabled={i === 0}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      education: moveItem(cur.education, i, -1),
                    }))
                  }
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Move education down"
                  disabled={i === draft.education.length - 1}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      education: moveItem(cur.education, i, 1),
                    }))
                  }
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Remove education"
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      education: cur.education.filter((_, idx) => idx !== i),
                    }))
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
          {draft.achievements.map((ach, i) => (
            <div key={ach.id} className="profileSubCard">
              <label>
                Achievement / Accomplishment
                <input
                  value={ach.text}
                  placeholder="Concrete result or award"
                  onChange={(e) =>
                    setDraft((cur) => ({
                      ...cur,
                      achievements: cur.achievements.map((x, idx) =>
                        idx === i
                          ? { ...x, text: e.target.value, source: "manual" }
                          : x,
                      ),
                    }))
                  }
                />
              </label>
              <div className="reorderBar">
                <button
                  type="button"
                  className="btn"
                  aria-label="Move achievement up"
                  disabled={i === 0}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      achievements: moveItem(cur.achievements, i, -1),
                    }))
                  }
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Move achievement down"
                  disabled={i === draft.achievements.length - 1}
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      achievements: moveItem(cur.achievements, i, 1),
                    }))
                  }
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label="Remove achievement"
                  onClick={() =>
                    setDraft((cur) => ({
                      ...cur,
                      achievements: cur.achievements.filter(
                        (_, idx) => idx !== i,
                      ),
                    }))
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </div>

        {Object.keys(draft.facts).length > 0 && (
          <div className="sheet profileCard">
            <h2>Saved application facts</h2>
            <div className="factsGrid">
              {Object.values(draft.facts).map((fact) => (
                <div key={fact.key} className="profileSubCard">
                  <div className="profileHeader">
                    <strong>{fact.label}</strong>
                    <button
                      type="button"
                      className="btn"
                      aria-label={`Remove ${fact.label}`}
                      onClick={() =>
                        setDraft((cur) => {
                          const next = { ...cur.facts };
                          delete next[fact.key];
                          return { ...cur, facts: next };
                        })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                  <input
                    value={fact.value}
                    onChange={(e) =>
                      setDraft((cur) => ({
                        ...cur,
                        facts: {
                          ...cur.facts,
                          [fact.key]: {
                            ...fact,
                            value: e.target.value,
                            source: "manual",
                            updatedAt: new Date().toISOString(),
                          },
                        },
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {error && <p role="alert">{error}</p>}
        {statusMsg && (
          <p className="statusOk" role="status">
            {statusMsg}
          </p>
        )}
        <div className="profileFooter">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              setDraft(emptyProfile());
              setStatusMsg("");
              setError("");
            }}
          >
            Clear form
          </button>
          <button type="submit" className="primary" disabled={busy}>
            <Save />
            {busy ? "Saving…" : "Save profile"}
          </button>
        </div>
      </form>
    </div>
  );
}
