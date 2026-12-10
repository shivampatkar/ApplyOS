import { useEffect, useState } from "react";
import { ArrowUpRight, CheckCircle2, Mail, RefreshCw } from "lucide-react";
import { Panel } from "./Detail";
import type { GmailAccountSummary, GmailDraftRecord, Job } from "./model";

type BatchRow = {
  opportunityId: string;
  role: string;
  company: string;
  status:
    | "ready"
    | "already_drafted"
    | "blocked"
    | "drafted"
    | "failed"
    | "needs_review"
    | "confirm_replace";
  reasons: string[];
  recipient: string;
  filename: string;
  draft?: GmailDraftRecord | null;
};

type Props = {
  jobs: Job[];
  account: GmailAccountSummary | null;
  demo: boolean;
  onClose: () => void;
  onDraftsCreated: (created: GmailDraftRecord[]) => void;
};

export function BatchDraftModal({
  jobs,
  account,
  demo,
  onClose,
  onDraftsCreated,
}: Props) {
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestKeys, setRequestKeys] = useState<Record<string, string>>({});

  async function evaluate() {
    setLoading(true);
    setError("");
    if (demo) {
      setRows(
        jobs.map((j) => {
          const rev = j.revisions?.[0];
          const existing = j.drafts?.find((d) => d.status === "drafted");
          if (j.channel !== "Email") {
            return {
              opportunityId: j.id,
              role: j.role || "Opportunity",
              company: j.company,
              status: "blocked",
              reasons: [`Channel is ${j.channel}; Email required.`],
              recipient: j.destination,
              filename: "",
            };
          }
          if (!j.destination) {
            return {
              opportunityId: j.id,
              role: j.role || "Opportunity",
              company: j.company,
              status: "blocked",
              reasons: ["Recipient email is missing or unconfirmed."],
              recipient: "",
              filename: "",
            };
          }
          if (!rev) {
            return {
              opportunityId: j.id,
              role: j.role || "Opportunity",
              company: j.company,
              status: "blocked",
              reasons: ["Generate a PDF resume revision in Prepare first."],
              recipient: j.destination,
              filename: "",
            };
          }
          return {
            opportunityId: j.id,
            role: j.role || "Opportunity",
            company: j.company,
            status: existing ? "already_drafted" : "ready",
            reasons: existing ? ["Sample draft already exists."] : [],
            recipient: j.destination,
            filename: `resume-v${rev.revisionNumber}.pdf`,
            draft: existing ?? null,
          };
        }),
      );
      setLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/gmail/drafts/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityIds: jobs.map((j) => j.id),
          accountId: account?.id,
          previewOnly: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Could not evaluate batch.");
        return;
      }
      setRows(data.rows ?? []);
      const keys: Record<string, string> = {};
      for (const r of data.rows ?? []) {
        keys[r.opportunityId] = crypto.randomUUID();
      }
      setRequestKeys(keys);
    } catch {
      setError("Could not evaluate selected rows.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    evaluate();
  }, []);

  async function runDrafts(targetIds: string[]) {
    if (busy || !targetIds.length) return;
    setBusy(true);
    setError("");
    if (demo) {
      const created: GmailDraftRecord[] = [];
      setRows((cur) =>
        cur.map((r) => {
          if (!targetIds.includes(r.opportunityId) || r.status !== "ready") {
            return r;
          }
          const job = jobs.find((j) => j.id === r.opportunityId)!;
          const rev = job.revisions![0];
          const draft: GmailDraftRecord = {
            id: crypto.randomUUID(),
            opportunityId: job.id,
            revisionId: rev.id,
            accountId: account?.id || "demo-account",
            clientRequestId: crypto.randomUUID(),
            status: "drafted",
            recipient: r.recipient,
            subjectSnapshot: rev.emailSubject,
            bodySnapshot: rev.emailBody,
            attachmentFileKey: rev.pdfFileKey,
            attachmentSha256: rev.pdfSha256,
            attachmentFilename: r.filename,
            rfcMessageId: `${crypto.randomUUID()}@sample.local`,
            gmailDraftId: `sample-draft-${job.id.slice(0, 8)}`,
            gmailMessageId: `sample-msg-${job.id.slice(0, 8)}`,
            gmailThreadId: `sample-thread-${job.id.slice(0, 8)}`,
            gmailLink: "https://mail.google.com/",
            lastError: "",
            sentMessageId: "",
            sentAt: null,
            sentUncertain: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          created.push(draft);
          return { ...r, status: "drafted", draft };
        }),
      );
      if (created.length) onDraftsCreated(created);
      setBusy(false);
      return;
    }

    try {
      const res = await fetch("/api/gmail/drafts/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityIds: targetIds,
          accountId: account?.id,
          previewOnly: false,
          requestKeys,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Batch draft request failed.");
        return;
      }
      const updatedMap = new Map<string, BatchRow>(
        (data.rows ?? []).map((r: BatchRow) => [r.opportunityId, r]),
      );
      setRows((cur) => cur.map((r) => updatedMap.get(r.opportunityId) ?? r));
      const drafted = (data.rows ?? [])
        .map((r: BatchRow) => r.draft)
        .filter((d: GmailDraftRecord | null | undefined): d is GmailDraftRecord =>
          Boolean(d && d.status === "drafted"),
        );
      if (drafted.length) onDraftsCreated(drafted);
    } catch {
      setError("Network error while creating drafts. Retry failed rows below.");
    } finally {
      setBusy(false);
    }
  }

  const readyIds = rows
    .filter((r) => r.status === "ready")
    .map((r) => r.opportunityId);

  return (
    <Panel wide title="Batch Gmail drafts" close={onClose}>
      <p>
        Drafts are created in{" "}
        <strong>{account?.emailAddress || "your connected Gmail"}</strong> and
        never sent automatically. Blocked rows never stop ready rows.
      </p>

      {loading ? (
        <div className="blank">Checking readiness for {jobs.length} openings…</div>
      ) : (
        <div className="reviewList">
          {rows.map((row) => (
            <article key={row.opportunityId} className="batchRow">
              <div className="profileHeader">
                <div>
                  <strong>{row.role}</strong>
                  <small className="block">
                    {row.company || "Company unspecified"}
                    {row.recipient ? ` · ${row.recipient}` : ""}
                    {row.filename ? ` · ${row.filename}` : ""}
                  </small>
                </div>
                <span
                  className={
                    "pill " +
                    (row.status === "drafted" || row.status === "already_drafted"
                      ? "green"
                      : row.status === "ready"
                        ? "blue"
                        : row.status === "blocked"
                          ? "yellow"
                          : "purple")
                  }
                >
                  {row.status === "already_drafted"
                    ? "Already drafted"
                    : row.status === "needs_review"
                      ? "Needs review"
                      : row.status.charAt(0).toUpperCase() + row.status.slice(1)}
                </span>
              </div>
              {row.reasons.length > 0 && (
                <p className="warnText">{row.reasons.join(" ")}</p>
              )}
              <div className="flex flex-wrap gap-2 mt-2">
                {row.draft?.gmailLink && (
                  <a
                    className="btn"
                    target="_blank"
                    rel="noreferrer"
                    href={row.draft.gmailLink}
                  >
                    Open in Gmail <ArrowUpRight />
                  </a>
                )}
                {(row.status === "failed" || row.status === "needs_review") && (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => runDrafts([row.opportunityId])}
                  >
                    <RefreshCw /> Retry row
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {error && <p role="alert">{error}</p>}

      <div className="importFooter">
        <p>
          {readyIds.length} ready ·{" "}
          {rows.filter((r) => r.status === "already_drafted" || r.status === "drafted").length}{" "}
          drafted · {rows.filter((r) => r.status === "blocked").length} blocked
        </p>
        <button
          type="button"
          className="primary"
          disabled={busy || loading || readyIds.length === 0}
          onClick={() => runDrafts(readyIds)}
        >
          {busy ? (
            "Creating drafts…"
          ) : readyIds.length > 0 ? (
            <>
              <Mail /> Create {readyIds.length} Gmail draft
              {readyIds.length === 1 ? "" : "s"}
            </>
          ) : (
            <>
              <CheckCircle2 /> No ready rows to draft
            </>
          )}
        </button>
      </div>
    </Panel>
  );
}
