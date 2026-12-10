"use client";

import { useState, useEffect, useRef } from "react";
import {
  Layers,
  LayoutGrid,
  Inbox,
  Send,
  Archive,
  Mail,
  MessageCircle,
  FileText,
  Plus,
  Search,
  Menu,
  X,
  Check,
  Sparkles,
  ChevronDown,
  ArrowUpRight,
  Ellipsis,
  Database,
  FolderOpen,
  PartyPopper,
  CircleCheck,
  Aperture,
  SlidersHorizontal,
  Link2,
  Sun,
  Moon,
  Monitor,
  Import,
} from "lucide-react";
import {
  channels,
  empty,
  pendingStatus,
  statuses,
  submitted,
  validate,
  type Job,
} from "./model";
import { Details, Editor, Panel, Destination } from "./Detail";
import { ImportPosts } from "./ImportPosts";

const methods = [FileText, Mail, MessageCircle, Link2];
const themes = [
  { name: "light", Icon: Sun },
  { name: "dark", Icon: Moon },
  { name: "system", Icon: Monitor },
];

function ThemePicker() {
  const [theme, setTheme] = useState("system");
  useEffect(() => {
    setTheme(document.documentElement.style.colorScheme || "system");
  }, []);

  function choose(name: string) {
    document.documentElement.style.colorScheme = name === "system" ? "" : name;
    setTheme(name);
    try {
      localStorage.setItem("applyos-theme", name);
    } catch {
      // The current tab can still change themes when storage is disabled.
    }
  }

  return (
    <div className="themes" role="group" aria-label="Appearance">
      {themes.map(({ name, Icon }) => (
        <button
          key={name}
          title={
            name === "system"
              ? "Use system theme"
              : name === "dark"
                ? "Dark mode"
                : "Light mode"
          }
          aria-pressed={theme === name}
          onClick={() => choose(name)}
        >
          <Icon />
        </button>
      ))}
    </div>
  );
}

function Folder() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = canvas.current!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let disposed = false;
    let cleanup: (() => void) | undefined;
    import("./folder")
      .then(({ mountFolder }) => {
        if (!disposed) cleanup = mountFolder(target, motion);
      })
      .catch(() => {
        // Keep the illustrated fallback if the optional 3D scene fails.
      });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);
  return (
    <div className="mascot" aria-hidden="true">
      <canvas ref={canvas} />
      <div className="art">
        <div className="paper">
          <Check />
        </div>
        <div className="pocket">
          <i />
          <i />
        </div>
        <Sparkles />
        <PartyPopper />
      </div>
    </div>
  );
}
const views = ["Overview", "Queue", "Applications", "Archive"];
const icons = [LayoutGrid, Inbox, Send, Archive];
const cards = [
  { label: "Ready to apply", Icon: FolderOpen, color: "purple" },
  { label: "Needs details", Icon: FileText, color: "yellow" },
  { label: "Applied", Icon: Send, color: "blue" },
  { label: "Replies", Icon: MessageCircle, color: "green" },
];
const cardStates = ["Ready", "Needs details", "Applied", "Replied"];
const cardFilters = ["Ready", "Needs details", "All submitted", "Replied"];
function samples(): Job[] {
  return [
    ["Orbit", "Full Stack Developer", "Form", "Ready"],
    ["Luma", "React Native Developer", "Email", "Ready"],
    ["Banyan Labs", "Software Engineer I", "DM", "Needs details"],
    ["Pebble", "Frontend Engineer", "Form", "Applied"],
    ["Slope", "Backend Developer", "Email", "Replied"],
    ["Acorn", "Product Engineer", "Form", "Ready"],
    ["Finch Studio", "Mobile Engineer", "DM", "Applied"],
  ].map(([company, role, channel, status], i) => {
    const createdAt = new Date(Date.now() - i * 86400000).toISOString();
    return {
      ...empty,
      company,
      role,
      status,
      channel,
      createdAt,
      version: 1,
      id: crypto.randomUUID(),
      destination:
        status === "Needs details"
          ? ""
          : channel === "Email"
            ? "team@example.com"
            : "https://example.com",
      archived: false,
      events: [{ label: "Sample opportunity", createdAt }],
    };
  });
}

function fresh(): Job {
  return {
    ...empty,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    version: 0,
    status: "Needs details",
    archived: false,
    events: [],
  };
}

export default function Dashboard() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [demo, setDemo] = useState<Job[] | null>(null);
  const [view, setView] = useState("Overview");
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState("");
  const [role, setRole] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [editing, setEditing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadState, setLoadState] = useState("Loading…");
  const [toast, setToast] = useState<{ text: string; undo?: Job } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  async function load() {
    setLoadState("Loading…");
    try {
      const res = await fetch("/api/jobs");
      if (!res.ok) throw new Error();
      setJobs(await res.json());
      setLoadState("");
    } catch {
      setLoadState("Could not load your workspace.");
    }
  }
  useEffect(() => {
    load();
    function keys(e: KeyboardEvent) {
      if (e.key === "Escape") setMobile(false);
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        input.current?.focus();
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  const records = demo ?? jobs;
  const active = records.filter((j) => !j.archived);
  const counts = cardFilters.map(
    (s) =>
      active.filter((j) =>
        s === "All submitted" ? submitted(j) : j.status === s,
      ).length,
  );
  const filtered = records.filter((j) => {
    if (j.archived !== (view === "Archive")) return false;
    if (view === "Queue" && submitted(j)) return false;
    if (view === "Applications" && !submitted(j)) return false;
    if (
      status === "All submitted" ? !submitted(j) : status && j.status !== status
    )
      return false;
    if ((channel && channel !== j.channel) || (role && role !== j.role))
      return false;
    return [j.role, j.company, j.post, j.destination, j.source]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  });
  const filterCount = [channel, status, role].filter(Boolean).length;
  function navigate(next: string, via = "", state = "") {
    setView(next);
    setSearch("");
    setChannel(via);
    setStatus(state);
    setRole("");
    setFilters(false);
    setMobile(false);
  }
  function open(row?: Job) {
    setToast(null);
    setError("");
    setEditing(!row);
    setJob(row ?? fresh());
  }
  async function save(row: Job, undoing = false) {
    if (busy) return;
    const problem = validate(row);
    if (problem) {
      setError(problem);
      return;
    }
    const previous = records.find((j) => j.id === row.id);
    setBusy(true);
    setError("");
    try {
      let saved: Job;
      if (demo) {
        saved = {
          ...row,
          version: row.version + 1,
          status: submitted(row) ? row.status : pendingStatus(row),
          events: [
            { label: "Sample updated", createdAt: new Date().toISOString() },
            ...row.events,
          ],
        };
      } else {
        const res = await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...row, events: undefined }),
        });
        const result = await res.json();
        if (!res.ok) {
          setError(result.message);
          return;
        }
        saved = result;
      }
      const next = previous
        ? records.map((j) => (j.id === saved.id ? saved : j))
        : [saved, ...records];
      if (demo) setDemo(next);
      else setJobs(next);
      setJob(null);
      if (!previous) navigate("Overview");
      setToast({
        text: undoing
          ? "Change undone"
          : previous
            ? saved.events[0].label
            : "Opportunity added",
        undo:
          previous && !undoing
            ? { ...previous, version: saved.version }
            : undefined,
      });
    } catch {
      setError("Save failed. Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  }
  function switchDemo() {
    setToast(null);
    setDemo(demo ? null : samples());
    navigate("Overview");
  }
  const title =
    job &&
    (job.version
      ? editing
        ? "Edit opportunity"
        : job.role || "Saved opportunity"
      : "Add opportunity");
  const nav = (
    <>
      <div className="brand">
        <span>
          <Layers />
        </span>
        ApplyOS
      </div>
      <nav aria-label="Workspace">
        {views.map((v, i) => {
          const Icon = icons[i];
          return (
            <button
              key={v}
              className={view === v && !channel ? "selected" : ""}
              onClick={() => navigate(v)}
            >
              <Icon />
              {v}
              {i === 1 && <small>{counts[0] + counts[1]}</small>}
            </button>
          );
        })}
        <h4>Apply via</h4>
        {channels.slice(0, 3).map((s, i) => {
          const Icon = methods[i];
          return (
            <button
              key={s}
              className={channel === s ? "selected" : ""}
              onClick={() => navigate("Overview", s)}
            >
              <Icon />
              {["Forms", "Email", "Direct messages"][i]}
            </button>
          );
        })}
      </nav>
      <div className="bottom">
        <button onClick={switchDemo} disabled={busy}>
          <Aperture />
          {demo ? "Exit sample data" : "Try sample data"}
        </button>
        <div className="profile">
          <b>SP</b>
          <div>
            Shivam Patkar
            <small>
              <Database />
              Local workspace
            </small>
          </div>
        </div>
      </div>
    </>
  );
  return (
    <>
      <aside>{nav}</aside>
      {mobile && (
        <Panel title="Navigation" close={() => setMobile(false)}>
          {nav}
        </Panel>
      )}
      <main>
        <header>
          <button
            className="hamb"
            aria-label="Navigation"
            onClick={() => setMobile(true)}
          >
            <Menu />
          </button>
          <div className="search">
            <Search />
            <input
              aria-label="Search opportunities"
              ref={input}
              placeholder="Search opportunities…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search ? (
              <button aria-label="Clear search" onClick={() => setSearch("")}>
                <X />
              </button>
            ) : (
              <kbd>Ctrl K</kbd>
            )}
          </div>
          <div className="local">
            <span />
            {demo ? "Sample data" : "Local workspace"}
          </div>
          <ThemePicker />
        </header>
        <section>
          {demo && (
            <div className="banner">
              Sample workspace · Changes are temporary
              <button onClick={switchDemo}>Exit sample</button>
            </div>
          )}
          <div className="pageTitle">
            <h1>{view}</h1>
            <div className="intake">
              <button
                className="btn"
                disabled={!!loadState && !demo}
                onClick={() => {
                  setToast(null);
                  setImporting(true);
                }}
              >
                <Import /> Import posts
              </button>
              <button
                className="primary"
                onClick={() => open()}
                disabled={!!loadState && !demo}
              >
                <Plus />
                Add opportunity
              </button>
            </div>
          </div>
          {view === "Overview" && (
            <div className="cards">
              {cards.map(({ label, Icon, color }, i) => (
                <button
                  key={label}
                  className={"stat " + color}
                  aria-pressed={status === cardFilters[i]}
                  onClick={() =>
                    setStatus(status === cardFilters[i] ? "" : cardFilters[i])
                  }
                >
                  <span>{label}</span>
                  <strong>{loadState && !demo ? "–" : counts[i]}</strong>
                  <div className="sticker">
                    <Icon />
                    <Sparkles />
                  </div>
                </button>
              ))}
            </div>
          )}
          <div className="toolbar">
            <h2>
              {view === "Overview"
                ? "Opportunities"
                : view === "Queue"
                  ? "To apply"
                  : view === "Archive"
                    ? "Archived"
                    : "Submitted"}{" "}
              <small>{filtered.length}</small>
            </h2>
            <button
              className="btn"
              aria-expanded={filters}
              onClick={() => setFilters(!filters)}
            >
              <SlidersHorizontal />
              Filters {filterCount || ""}
              <ChevronDown />
            </button>
          </div>
          {filters && (
            <div className="filters">
              <select
                aria-label="Status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">All statuses</option>
                {view === "Overview" && <option>All submitted</option>}
                {statuses
                  .filter((_, i) =>
                    view === "Queue"
                      ? i < 2
                      : view === "Applications"
                        ? i >= 2
                        : true,
                  )
                  .map((s) => (
                    <option key={s} value={s}>
                      {s === "Applied" ? "Awaiting reply" : s}
                    </option>
                  ))}
              </select>
              <select
                aria-label="Method"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
              >
                <option value="">All methods</option>
                {channels.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <select
                aria-label="Role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                <option value="">All roles</option>
                {[...new Set(records.map((j) => j.role).filter(Boolean))].map(
                  (s) => (
                    <option key={s}>{s}</option>
                  ),
                )}
              </select>
            </div>
          )}
          {filterCount > 0 && (
            <button className="reset" onClick={() => navigate(view)}>
              {[role, status, channel].filter(Boolean).join(" · ")} <X />
            </button>
          )}
          {error && !job && <p role="alert">{error}</p>}
          <div className="sheet">
            {loadState && !demo ? (
              <div className="blank">
                {loadState}
                {loadState !== "Loading…" && (
                  <button onClick={load}>Retry</button>
                )}
              </div>
            ) : !filtered.length ? (
              <div className="blank">
                <Folder />
                {search || filterCount ? (
                  <>
                    <h2>No matches</h2>
                    <button className="btn" onClick={() => navigate(view)}>
                      Clear filters and search
                    </button>
                  </>
                ) : view === "Overview" || view === "Queue" ? (
                  <>
                    <h2>
                      {active.length
                        ? "You’re all caught up"
                        : "Your next opportunity starts here"}
                    </h2>
                    <p>
                      Save a hiring post or application link to track it here.
                    </p>
                    <button className="btn" onClick={() => open()}>
                      <Plus />
                      Add opportunity
                    </button>
                  </>
                ) : (
                  <h2>
                    {view === "Applications"
                      ? "Your submitted applications will appear here"
                      : "Your archive is empty"}
                  </h2>
                )}
              </div>
            ) : (
              <>
                <div className="row headings">
                  <span>Role & company</span>
                  <span>Apply via</span>
                  <span>Status</span>
                  <span>Deadline</span>
                  <span>Action</span>
                </div>
                {filtered.map((j) => {
                  const Icon = methods[channels.indexOf(j.channel)];
                  const name =
                    j.company || j.role || j.post || j.source || j.destination;
                  return (
                    <div className="row" key={j.id}>
                      <button className="job" onClick={() => open(j)}>
                        <b className={cards[name.charCodeAt(0) % 4].color}>
                          {name[0].toUpperCase()}
                        </b>
                        <span>
                          <span className="roleName">
                            {j.role || j.post || "Saved link"}
                          </span>
                          <small>
                            {j.company || j.source || "Company unspecified"}
                          </small>
                        </span>
                      </button>
                      <span className="method">
                        <Icon />
                        {j.channel}
                      </span>
                      <span
                        className={
                          "pill " + cards[cardStates.indexOf(j.status)].color
                        }
                      >
                        {j.status}
                      </span>
                      <span className="date">
                        {j.deadline
                          ? new Date(j.deadline + "T12:00").toLocaleDateString(
                              "en-GB",
                              {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              },
                            )
                          : "—"}
                      </span>
                      <div className="actions">
                        {!submitted(j) &&
                        !j.archived &&
                        j.destination &&
                        !demo ? (
                          <Destination job={j} />
                        ) : (
                          <button className="btn" onClick={() => open(j)}>
                            View details
                            <ArrowUpRight />
                          </button>
                        )}
                        <button
                          aria-label={"Manage " + name}
                          onClick={() => open(j)}
                        >
                          <Ellipsis />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </section>
      </main>
      {toast && (
        <div className="toast" role="status">
          <CircleCheck />
          {toast.text}
          {toast.undo && (
            <button disabled={busy} onClick={() => save(toast.undo!, true)}>
              Undo
            </button>
          )}
        </div>
      )}
      {importing && (
        <ImportPosts
          records={records}
          demo={!!demo}
          fresh={fresh}
          onSaved={(added) => {
            if (demo) setDemo((current) => [...added, ...(current ?? [])]);
            else setJobs((current) => [...added, ...current]);
          }}
          close={(count) => {
            setImporting(false);
            if (count) {
              navigate("Overview");
              setToast({
                text:
                  count +
                  (count === 1
                    ? " opportunity imported"
                    : " opportunities imported"),
              });
            }
          }}
        />
      )}
      {job && title && (
        <Panel
          title={title}
          close={() => {
            if (!busy) {
              setJob(null);
              setError("");
            }
          }}
        >
          {editing ? (
            <Editor job={job} change={setJob} save={save} busy={busy} />
          ) : (
            <Details
              job={job}
              save={save}
              busy={busy}
              edit={() => setEditing(true)}
            />
          )}
          {error && <p role="alert">{error}</p>}
        </Panel>
      )}
    </>
  );
}
