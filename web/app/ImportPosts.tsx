import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Pencil,
  SlidersHorizontal,
} from "lucide-react";
import { Editor, Panel } from "./Detail";
import {
  defaults,
  duplicate,
  groups,
  preview,
  type Rules,
  type Opening,
} from "./matching";
import { pendingStatus, validate, type Job } from "./model";

const example = `Company: Orbit
Junior Frontend Developer · 0–2 years
Senior Backend Developer · 5–7 years
Apply via form only: https://example.org/jobs
---
Company: Finch
SDE I · 1–3 years
Email your resume to team@example.org
---
Company: Pebble
React Native Developer
DM me on LinkedIn`;
const storageKey = "applyos-matching-v1";
function loadRules() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (Array.isArray(value?.roles) && typeof value.aliases === "string")
      return { ...defaults, ...value };
  } catch {}
  return defaults;
}

type Row = Omit<Opening, "fields"> & {
  job: Job;
  selected: boolean;
  error?: string;
  edited?: boolean;
};
type Props = {
  records: Job[];
  demo: boolean;
  fresh: () => Job;
  onSaved: (added: Job[]) => void;
  close: (count: number) => void;
};

export function ImportPosts({ records, demo, fresh, onSaved, close }: Props) {
  const [raw, setRaw] = useState("");
  const [rules, setRules] = useState<Rules>(loadRules);
  const [rows, setRows] = useState<Row[]>([]);
  const [edit, setEdit] = useState<Job | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(0);
  const [showRules, setShowRules] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const reviewing = rows.length > 0;
  const duplicates = rows.map(
    ({ job }, i) =>
      records.some((existing) => duplicate(job, existing)) ||
      rows.some((other, j) => j < i && duplicate(job, other.job)),
  );
  const selected = rows.filter((row, i) => row.selected && !duplicates[i]);
  const count = duplicates.filter(Boolean).length;

  function analyze() {
    let result: Opening[];
    try {
      result = preview(raw, rules);
    } catch (error) {
      return setProblem(
        error instanceof RangeError
          ? error.message
          : "Check the posts and aliases and try again.",
      );
    }
    if (!result.length) return setProblem("Paste at least one hiring post.");
    if (result.length > 100)
      return setProblem("Use smaller batches of up to 100 openings.");
    if (!demo) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(rules));
      } catch {
        setStorageWarning(true);
      }
    }
    setProblem("");
    setRows(
      result.map(({ fields, ...opening }) => ({
        ...opening,
        job: { ...fresh(), ...fields },
        selected: opening.decision === "Match",
      })),
    );
  }

  function update(job: Job) {
    const message = validate(job);
    if (message) return setProblem(message);
    setRows(
      rows.map((row) =>
        row.job.id === job.id
          ? { ...row, job, edited: true, selected: true, error: "" }
          : row,
      ),
    );
    setEdit(null);
    setProblem("");
  }

  async function save() {
    if (busy || !selected.length) return;
    setBusy(true);
    const added: Job[] = [];
    const failures = new Map<string, string>();
    for (const { job, edited } of selected) {
      try {
        const issue = validate(job);
        if (issue) {
          failures.set(job.id, issue);
          continue;
        }
        if (demo) {
          added.push({
            ...job,
            version: 1,
            status: pendingStatus(job),
            events: [{ label: "Sample imported", createdAt: job.createdAt }],
          });
          continue;
        }
        const response = await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...job, imported: true, reviewedDestination: edited }),
        });
        const result = await response.json();
        if (response.ok) added.push(result);
        else failures.set(job.id, result.message || "Could not save. Retry.");
      } catch {
        failures.set(
          job.id,
          "Connection interrupted. Retry or refresh to check the queue.",
        );
      }
    }
    onSaved(added);
    setBusy(false);
    if (!failures.size) return close(saved + added.length);
    setSaved(saved + added.length);
    setRows(
      rows
        .filter((row) => !added.some((j) => j.id === row.job.id))
        .map((row) => ({ ...row, error: failures.get(row.job.id) })),
    );
    setProblem(
      failures.size + " failed. Edit the highlighted openings or retry.",
    );
  }

  return (
    <Panel
      wide
      title={reviewing ? "Review openings" : "Import posts"}
      close={() => {
        if (!busy) close(saved);
      }}
    >
      {demo && (
        <div className="banner">
          Sample workspace · Imports and rule changes are temporary
        </div>
      )}
      {!reviewing ? (
        <form
          className="importForm"
          onInvalid={() => setShowRules(true)}
          onSubmit={(e) => {
            e.preventDefault();
            analyze();
          }}
        >
          <div className="importLine">
            <label htmlFor="posts">LinkedIn hiring posts</label>
            {!raw && (
              <button
                type="button"
                className="textAction"
                onClick={() => setRaw(example)}
              >
                Try an example
              </button>
            )}
          </div>
          <textarea
            id="posts"
            rows={10}
            maxLength={50000}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={
              "Paste a post and its original link here…\n\n---\n\nPaste another post here…"
            }
          />
          <p>
            Separate posts with <b>---</b> on its own line. Include each
            original LinkedIn URL with its post.
          </p>
          <details
            open={showRules}
            onToggle={(e) => setShowRules(e.currentTarget.open)}
          >
            <summary>
              <SlidersHorizontal /> Matching rules{" "}
              <span>
                {rules.roles.length} groups · {rules.min}–{rules.max} years
              </span>
            </summary>
            <div className="ruleBody">
              <h3>Target roles</h3>
              <div className="roleChips">
                {groups.map((group) => {
                  const enabled = rules.roles.includes(group);
                  return (
                    <button
                      type="button"
                      key={group}
                      aria-pressed={enabled}
                      onClick={() =>
                        setRules({
                          ...rules,
                          roles: enabled
                            ? rules.roles.filter((r) => r !== group)
                            : [...rules.roles, group],
                        })
                      }
                    >
                      {enabled && <Check />}
                      {group}
                    </button>
                  );
                })}
              </div>
              <label>
                Extra titles or aliases, separated by commas
                <input
                  value={rules.aliases}
                  maxLength={500}
                  placeholder="Product Engineer, QA Analyst"
                  onChange={(e) =>
                    setRules({ ...rules, aliases: e.target.value })
                  }
                />
              </label>
              <div className="years">
                {(["min", "max", "actual"] as const).map((key, i) => (
                  <label key={key}>
                    {["Min years", "Max years", "Your years"][i]}
                    <input
                      type="number"
                      placeholder="Optional"
                      min={key === "max" ? rules.min : 0}
                      max={60}
                      step="any"
                      required={key !== "actual"}
                      value={rules[key]}
                      onChange={(e) =>
                        setRules({
                          ...rules,
                          [key]:
                            e.target.value === "" ? "" : Number(e.target.value),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              <p>
                Overlapping ranges qualify. Missing experience and unclear
                instructions go to review. Skills never exclude an opening.
              </p>
              <button
                className="textAction"
                type="button"
                onClick={() => setRules(defaults)}
              >
                Reset rules
              </button>
            </div>
          </details>
          {problem && <p role="alert">{problem}</p>}
          <div className="importFooter">
            <p>
              {demo ? "Temporary rules" : "Preview saves rules in this browser"}
            </p>
            <button className="primary" disabled={!raw.trim()}>
              Preview openings <ArrowRight />
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="importLine">
            <button
              disabled={busy}
              onClick={() => {
                setRows([]);
                setProblem("");
              }}
            >
              <ArrowLeft /> Posts & rules
            </button>
            <p>
              {rows.length} openings · {count} duplicates
            </p>
          </div>
          <p>Matches are preselected. Check any other opening to include it.</p>
          {storageWarning && (
            <p role="alert">
              Browser storage is unavailable. Rules apply to this batch.
            </p>
          )}
          <div className="reviewList">
            {rows.map(
              (
                { job, decision, reasons, experience, selected, edited, error },
                i,
              ) => {
                const blocked = duplicates[i];
                const label = blocked
                  ? "Duplicate"
                  : edited
                    ? "Edited"
                    : decision;
                return (
                  <article key={job.id}>
                    <div className="opening">
                      <input
                        aria-label={
                          "Include " + (job.role || "opening " + (i + 1))
                        }
                        type="checkbox"
                        disabled={blocked || busy}
                        checked={!blocked && selected}
                        onChange={() =>
                          setRows(
                            rows.map((row) =>
                              row.job.id === job.id
                                ? { ...row, selected: !selected }
                                : row,
                            ),
                          )
                        }
                      />
                      <div>
                        <h3>{job.role || "Unspecified role"}</h3>
                        <p>
                          {[
                            job.company,
                            experience,
                            job.channel,
                            job.destination,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <span
                        className={
                          "pill " +
                          (blocked
                            ? "purple"
                            : label === "Match"
                              ? "green"
                              : edited
                                ? "blue"
                                : "yellow")
                        }
                      >
                        {label}
                      </span>
                      <button
                        className="btn"
                        disabled={busy}
                        aria-label={"Edit opening " + (i + 1)}
                        onClick={() => {
                          setProblem("");
                          setEdit(job);
                        }}
                      >
                        <Pencil />
                      </button>
                    </div>
                    {blocked ? (
                      <p>Already in this batch or workspace.</p>
                    ) : (
                      reasons.length > 0 && (
                        <p>
                          {edited ? "Original checks · " : ""}
                          {reasons.join(" · ")}
                        </p>
                      )
                    )}
                    {error && <p role="alert">{error}</p>}
                    <details>
                      <summary>Original post</summary>
                      <div className="raw">{job.post}</div>
                    </details>
                  </article>
                );
              },
            )}
          </div>
          {!edit && problem && <p role="alert">{problem}</p>}
          <div className="importFooter">
            <p aria-live="polite">
              {saved > 0 ? saved + " saved · " : ""}
              {selected.length} selected
            </p>
            <button
              className="primary"
              disabled={busy || !selected.length}
              onClick={save}
            >
              {busy ? "Importing…" : "Import selected"} <ArrowRight />
            </button>
          </div>
        </>
      )}
      {edit && (
        <Panel
          title="Edit opening"
          close={() => {
            setEdit(null);
            setProblem("");
          }}
        >
          <Editor
            job={edit}
            change={setEdit}
            save={update}
            busy={busy}
            submitLabel="Update preview"
          />
          {problem && <p role="alert">{problem}</p>}
        </Panel>
      )}
    </Panel>
  );
}
