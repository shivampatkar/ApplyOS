import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  ArrowUpRight,
  Check,
  Download,
  FileText,
  Pencil,
  RotateCcw,
  X,
} from "lucide-react";
import { channels, submitted, type Job } from "./model";

export function Panel({
  children,
  close,
  title,
  wide = false,
  xl = false,
}: {
  children: ReactNode;
  close: () => void;
  title: string;
  wide?: boolean;
  xl?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={xl ? "wide xl" : wide ? "wide" : undefined}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="panel">
        <div className="flex items-center justify-between mb-6">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

type Props = {
  job: Job;
  change: (job: Job) => void;
  save: (job: Job) => void;
  busy: boolean;
  submitLabel?: string;
};

export function Editor({ job, change, save, busy, submitLabel }: Props) {
  function field(
    key: "role" | "company" | "deadline" | "destination" | "source",
    label: string,
    placeholder = "",
  ) {
    const type =
      key === "deadline"
        ? "date"
        : key === "source"
          ? "url"
          : key === "destination"
            ? job.channel === "Email"
              ? "email"
              : "url"
            : "text";
    return (
      <label>
        {label}
        <input
          type={type}
          value={job[key]}
          placeholder={placeholder}
          maxLength={2048}
          onChange={(e) => change({ ...job, [key]: e.target.value })}
        />
      </label>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(job);
      }}
    >
      <fieldset className="grid gap-4" disabled={busy}>
        <label>
          Hiring post
          <textarea
            rows={4}
            placeholder="Paste the LinkedIn post or job description"
            maxLength={50000}
            value={job.post}
            onChange={(e) => change({ ...job, post: e.target.value })}
          />
        </label>
        {field("source", "Original post link", "https://www.linkedin.com/…")}
        {field("role", "Role", "Software Engineer")}
        {field("company", "Company", "Company name")}
        <div className="grid grid-cols-2 gap-3">
          <label>
            Apply via
            <select
              value={job.channel}
              onChange={(e) =>
                change({ ...job, channel: e.target.value, destination: "" })
              }
            >
              {channels.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {field("deadline", "Deadline")}
        </div>
        {job.channel === "Email"
          ? field("destination", "Recruiter email", "name@company.com")
          : field(
              "destination",
              job.channel === "DM" ? "Recruiter profile" : "Application link",
              "https://…",
            )}
        <p>
          Save with just a post or link. Add the role and application
          destination to mark it ready.
        </p>
        <button className="primary" type="submit">
          {busy
            ? "Saving…"
            : (submitLabel ??
              (job.version ? "Save changes" : "Add opportunity"))}
        </button>
      </fieldset>
    </form>
  );
}

export function Details({
  job,
  save,
  busy,
  edit,
  prepare,
  onCorrectEvent,
  demo = false,
}: Omit<Props, "change"> & {
  edit: () => void;
  prepare: () => void;
  onCorrectEvent?: (eventId: string, classification: string) => Promise<void>;
  demo?: boolean;
}) {
  const revisions = job.revisions ?? [];
  const drafts = job.drafts ?? [];
  const threadEvents = job.threadEvents ?? [];
  const latestDraft = drafts[0] ?? null;
  const [selectedRevisionId, setSelectedRevisionId] = useState<string>(
    job.appliedRevisionId ?? revisions[0]?.id ?? "",
  );
  useEffect(() => {
    setSelectedRevisionId(job.appliedRevisionId ?? revisions[0]?.id ?? "");
  }, [job.id, job.appliedRevisionId, revisions.length]);

  const submittedRev = job.appliedRevisionId
    ? revisions.find((r) => r.id === job.appliedRevisionId) ?? null
    : null;
  const latestRev = revisions[0] ?? null;

  const update = (status: string) =>
    save({
      ...job,
      status,
      appliedRevisionId:
        status === "Applied" ? selectedRevisionId || null : job.appliedRevisionId,
    });
  return (
    <div className="details">
      <p>
        {job.company || "Company unspecified"} · {job.channel} · {job.status}
      </p>
      {job.deadline && <p>Deadline · {job.deadline}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={prepare}>
          <FileText />
          Prepare application
        </button>
        {job.destination && <Destination job={job} />}
        {job.source && (
          <a className="btn" target="_blank" rel="noreferrer" href={job.source}>
            Original post <ArrowUpRight />
          </a>
        )}
      </div>
      {submittedRev && (
        <div className="submittedBox">
          <div className="profileHeader">
            <strong>
              Submitted package · Resume v{submittedRev.revisionNumber}
            </strong>
            {!demo && submittedRev.pdfFileKey && (
              <a
                className="btn"
                href={`/api/revisions/${submittedRev.id}/pdf?download=1&log=1`}
              >
                <Download /> Download submitted PDF
              </a>
            )}
          </div>
          <small>
            Submitted {new Date(submittedRev.createdAt).toLocaleString("en-IN")} ·{" "}
            {submittedRev.pdfPageCount || 1} page
          </small>
          {(submittedRev.emailSubject || submittedRev.dmBody) && (
            <details className="mt-2">
              <summary>Submitted email & DM snapshot</summary>
              {submittedRev.emailSubject && (
                <div className="mt-2">
                  <small>Subject: {submittedRev.emailSubject}</small>
                  <div className="raw mt-1">{submittedRev.emailBody}</div>
                </div>
              )}
              {submittedRev.dmBody && (
                <div className="mt-2">
                  <small>DM message</small>
                  <div className="raw mt-1">{submittedRev.dmBody}</div>
                </div>
              )}
            </details>
          )}
        </div>
      )}
      {!submittedRev && latestRev && (
        <div className="submittedBox">
          <div className="profileHeader">
            <strong>
              Latest prepared · Resume v{latestRev.revisionNumber} (
              {revisions.length} revision{revisions.length === 1 ? "" : "s"})
            </strong>
            {latestRev.firstSubmittedAt && (
              <span className="pill purple">Previously submitted (locked)</span>
            )}
            {!demo && latestRev.pdfFileKey && (
              <a
                className="btn"
                href={`/api/revisions/${latestRev.id}/pdf?download=1&log=1`}
              >
                <Download /> Download PDF
              </a>
            )}
          </div>
          {!submitted(job) && (
            <label className="mt-2">
              Revision to attach on Mark applied
              <select
                value={selectedRevisionId}
                onChange={(e) => setSelectedRevisionId(e.target.value)}
              >
                {revisions.map((r) => (
                  <option key={r.id} value={r.id}>
                    v{r.revisionNumber} ·{" "}
                    {new Date(r.createdAt).toLocaleString("en-IN")}
                  </option>
                ))}
                <option value="">Manual submission (no generated PDF)</option>
              </select>
            </label>
          )}
        </div>
      )}
      {latestDraft && (
        <div className="submittedBox">
          <div className="profileHeader">
            <strong>
              Gmail draft · {latestDraft.status.replace("_", " ")}
            </strong>
            {latestDraft.gmailLink && (
              <a
                className="btn"
                target="_blank"
                rel="noreferrer"
                href={latestDraft.gmailLink}
              >
                Open in Gmail <ArrowUpRight />
              </a>
            )}
          </div>
          <small>
            To: {latestDraft.recipient} · Subject: {latestDraft.subjectSnapshot}
            {latestDraft.attachmentFilename
              ? ` · ${latestDraft.attachmentFilename}`
              : ""}
          </small>
          {latestDraft.sentUncertain && (
            <p className="warnText mt-1">
              Sent match or attachment differed from prepared draft — please
              review.
            </p>
          )}
          {latestDraft.lastError && (
            <p className="warnText mt-1">{latestDraft.lastError}</p>
          )}
        </div>
      )}
      {threadEvents.length > 0 && (
        <div className="submittedBox">
          <strong>Gmail thread activity ({threadEvents.length})</strong>
          <div className="threadEventsList mt-2">
            {threadEvents.map((ev) => {
              const cls = ev.userOverride || ev.classification;
              return (
                <div key={ev.id} className="threadEventRow">
                  <div className="profileHeader">
                    <span
                      className={
                        "pill " +
                        (cls === "human_reply" || cls === "interview"
                          ? "green"
                          : cls === "rejection"
                            ? "purple"
                            : cls === "bounce"
                              ? "yellow"
                              : "blue")
                      }
                    >
                      {cls.replace("_", " ")}
                      {ev.uncertain ? " (uncertain)" : ""}
                      {ev.attachmentChanged ? " · attachment changed" : ""}
                    </span>
                    <small>
                      {new Date(ev.internalDate).toLocaleString("en-IN")}
                    </small>
                  </div>
                  <small className="block mt-1">
                    {ev.direction === "outgoing"
                      ? `To ${ev.toAddress}`
                      : `From ${ev.fromAddress}`}{" "}
                    · {ev.subject}
                  </small>
                  {ev.snippet && <p className="mt-1">{ev.snippet}</p>}
                  {onCorrectEvent && !demo && ev.direction === "incoming" && (
                    <label className="mt-2">
                      Classification
                      <select
                        value={cls}
                        disabled={busy}
                        onChange={(e) => onCorrectEvent(ev.id, e.target.value)}
                      >
                        <option value="human_reply">Human reply</option>
                        <option value="interview">Interview</option>
                        <option value="rejection">Rejection (counts as reply)</option>
                        <option value="auto_ack">Automated acknowledgement</option>
                        <option value="ooo">Out of office</option>
                        <option value="bounce">Bounce / delivery failure</option>
                      </select>
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {job.post && <div className="raw">{job.post}</div>}
      <fieldset disabled={busy} className="flex flex-wrap gap-2">
        {!job.archived && (
          <>
            {job.status !== "Replied" && (
              <button
                className="primary"
                onClick={() => update(submitted(job) ? "Replied" : "Applied")}
              >
                <Check />
                {submitted(job) ? "Mark replied" : "Mark applied"}
              </button>
            )}
            {submitted(job) && (
              <button
                onClick={() =>
                  update(job.status === "Replied" ? "Applied" : "Ready")
                }
              >
                <RotateCcw />
                Undo {job.status === "Replied" ? "reply" : "submission"}
              </button>
            )}
            <button onClick={edit}>
              <Pencil />
              Edit
            </button>
          </>
        )}
        <button onClick={() => save({ ...job, archived: !job.archived })}>
          <Archive />
          {job.archived ? "Restore" : "Archive"}
        </button>
      </fieldset>
      <h3>Activity</h3>
      {job.events.map((event, i) => (
        <div key={i} className="event">
          {event.label}
          <span>{new Date(event.createdAt).toLocaleString("en-IN")}</span>
        </div>
      ))}
    </div>
  );
}

export function Destination({ job }: { job: Job }) {
  return (
    <a
      className="btn"
      target="_blank"
      rel="noreferrer"
      href={
        job.channel === "Email" ? "mailto:" + job.destination : job.destination
      }
    >
      {job.channel === "Email"
        ? "Write email"
        : job.channel === "DM"
          ? "Open profile"
          : job.channel === "Form"
            ? "Open form"
            : "Open link"}
      <ArrowUpRight />
    </a>
  );
}
