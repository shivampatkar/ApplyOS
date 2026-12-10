import { useEffect, useRef, type ReactNode } from "react";
import {
  Archive,
  ArrowUpRight,
  Check,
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
}: {
  children: ReactNode;
  close: () => void;
  title: string;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={wide ? "wide" : undefined}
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
}: Omit<Props, "change"> & { edit: () => void }) {
  const update = (status: string) => save({ ...job, status });
  return (
    <div className="details">
      <p>
        {job.company || "Company unspecified"} · {job.channel} · {job.status}
      </p>
      {job.deadline && <p>Deadline · {job.deadline}</p>}
      <div className="flex flex-wrap gap-2">
        {job.destination && <Destination job={job} />}
        {job.source && (
          <a className="btn" target="_blank" rel="noreferrer" href={job.source}>
            Original post <ArrowUpRight />
          </a>
        )}
      </div>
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
