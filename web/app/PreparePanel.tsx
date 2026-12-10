import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Mail,
  MessageCircle,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import { Destination, Panel } from "./Detail";
import {
  diffMessageText,
  generateMessages,
  type GeneratedMessages,
} from "./lib/messages";
import type {
  GmailAccountSummary,
  GmailDraftRecord,
  Job,
  JobAnswerRecord,
  PdfVerificationResult,
  PreparationRevisionRecord,
  ProfileData,
  TailoredSelection,
} from "./model";
import { analyzePreparation, type ClarificationPrompt } from "./prepare";

type Props = {
  job: Job;
  profile: ProfileData;
  gmailAccount?: GmailAccountSummary | null;
  demo: boolean;
  onClose: () => void;
  onProfileUpdated: (next: ProfileData, version?: number) => void;
  onJobUpdated: (next: Job) => void;
  onMarkApplied: (job: Job, revisionId: string | null) => Promise<void>;
};

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function PreparePanel({
  job,
  profile,
  gmailAccount = null,
  demo,
  onClose,
  onProfileUpdated,
  onJobUpdated,
  onMarkApplied,
}: Props) {
  const [answers, setAnswers] = useState<JobAnswerRecord[]>([]);
  const [revisions, setRevisions] = useState<PreparationRevisionRecord[]>(
    job.revisions ?? [],
  );
  const [drafts, setDrafts] = useState<GmailDraftRecord[]>(job.drafts ?? []);
  const [pendingReplace, setPendingReplace] = useState<{
    remoteEdited: boolean;
    revisionChanged: boolean;
  } | null>(null);
  const [draftRequestId, setDraftRequestId] = useState<string>(() =>
    crypto.randomUUID(),
  );
  const [activeRevId, setActiveRevId] = useState<string>(
    job.appliedRevisionId || job.revisions?.[0]?.id || "",
  );
  const [loading, setLoading] = useState(!demo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Demo-only ephemeral PDF base64 map (revisionId -> base64)
  const [demoPdfMap, setDemoPdfMap] = useState<Record<string, string>>({});

  // Clarification input states
  const [clarifyInputs, setClarifyInputs] = useState<Record<string, string>>({});
  const [contactPatch, setContactPatch] = useState({
    fullName: profile.contact.fullName,
    email: profile.contact.email,
  });

  const analysis = analyzePreparation(job, profile, answers);
  const [selection, setSelection] = useState<TailoredSelection>(
    analysis.defaultSelection,
  );
  const [selectionCustom, setSelectionCustom] = useState(false);

  // Sync default selection when profile/answers change unless customized
  useEffect(() => {
    if (!selectionCustom) {
      setSelection(analyzePreparation(job, profile, answers).defaultSelection);
    }
  }, [job, profile, answers, selectionCustom]);

  useEffect(() => {
    setContactPatch({
      fullName: profile.contact.fullName,
      email: profile.contact.email,
    });
  }, [profile.contact.fullName, profile.contact.email]);

  useEffect(() => {
    if (demo) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`/api/jobs/${job.id}/prepare`)
      .then(async (res) => {
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setAnswers(data.answers ?? []);
        const revs: PreparationRevisionRecord[] = data.revisions ?? [];
        const loadedDrafts: GmailDraftRecord[] =
          data.opportunity?.drafts ?? job.drafts ?? [];
        setRevisions(revs);
        setDrafts(loadedDrafts);
        setActiveRevId(
          data.opportunity?.appliedRevisionId || revs[0]?.id || "",
        );
        if (data.profile?.data) {
          onProfileUpdated(data.profile.data, data.profile.version);
        }
        onJobUpdated({
          ...job,
          appliedRevisionId: data.opportunity?.appliedRevisionId ?? null,
          revisions: revs,
          drafts: loadedDrafts,
          threadEvents: data.opportunity?.threadEvents ?? job.threadEvents,
          events: data.opportunity?.events ?? job.events,
        });
      })
      .catch(() => {
        if (!cancelled) setError("Could not load preparation details.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [job.id, demo]);

  const activeRevision =
    revisions.find((r) => r.id === activeRevId) ?? revisions[0] ?? null;

  const isLockedSubmitted = Boolean(
    activeRevision &&
      (activeRevision.firstSubmittedAt ||
        job.appliedRevisionId === activeRevision.id),
  );

  const fallbackMessages: GeneratedMessages = generateMessages(
    job,
    profile,
    analysis,
    answers,
    { hasPdfAttachment: Boolean(activeRevision?.pdfFileKey || demoPdfMap[activeRevision?.id || ""]) },
  );

  const [emailSubject, setEmailSubject] = useState(
    activeRevision?.emailSubject || fallbackMessages.emailSubject,
  );
  const [emailBody, setEmailBody] = useState(
    activeRevision?.emailBody || fallbackMessages.emailBody,
  );
  const [dmBody, setDmBody] = useState(
    activeRevision?.dmBody || fallbackMessages.dmBody,
  );
  const [pendingMessageDiff, setPendingMessageDiff] = useState<{
    revisionId: string;
    previousEmailSubject: string;
    previousEmailBody: string;
    previousDmBody: string;
    nextSubject: string;
    nextEmailBody: string;
    nextDmBody: string;
  } | null>(null);

  useEffect(() => {
    if (activeRevision) {
      setEmailSubject(activeRevision.emailSubject);
      setEmailBody(activeRevision.emailBody);
      setDmBody(activeRevision.dmBody);
    } else {
      setEmailSubject(fallbackMessages.emailSubject);
      setEmailBody(fallbackMessages.emailBody);
      setDmBody(fallbackMessages.dmBody);
    }
  }, [
    activeRevId,
    activeRevision?.id,
    fallbackMessages.emailSubject,
    fallbackMessages.emailBody,
    fallbackMessages.dmBody,
  ]);

  async function saveClarification(
    prompt: ClarificationPrompt,
    status: "answered" | "skipped",
    scope: "job" | "profile",
  ) {
    if (busy) return;
    setError("");
    setNotice("");
    const value =
      prompt.key === "candidateContact"
        ? [contactPatch.fullName, contactPatch.email].filter(Boolean).join(" / ")
        : (clarifyInputs[prompt.key] ?? prompt.currentValue ?? prompt.suggestedValue ?? "").trim();

    if (status === "answered" && !value) {
      setError(`Enter a value for "${prompt.label}" or click Skip.`);
      return;
    }

    if (demo) {
      if (scope === "profile" && status === "answered") {
        const nextProfile: ProfileData =
          prompt.key === "candidateContact"
            ? {
                ...profile,
                contact: {
                  ...profile.contact,
                  fullName: contactPatch.fullName.trim() || profile.contact.fullName,
                  email: contactPatch.email.trim() || profile.contact.email,
                },
              }
            : {
                ...profile,
                facts: {
                  ...profile.facts,
                  [prompt.key]: {
                    key: prompt.key,
                    label: prompt.label,
                    value,
                    updatedAt: new Date().toISOString(),
                    source: "clarification",
                  },
                },
              };
        onProfileUpdated(nextProfile);
      }
      setAnswers((cur) => [
        ...cur.filter((a) => a.key !== prompt.key),
        {
          id: crypto.randomUUID(),
          opportunityId: job.id,
          key: prompt.key,
          label: prompt.label,
          value,
          status,
          scope,
          updatedAt: new Date().toISOString(),
        },
      ]);
      setNotice("Saved for this sample session.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/jobs/${job.id}/prepare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: prompt.key,
          label: prompt.label,
          value,
          status,
          scope,
          contactPatch:
            prompt.key === "candidateContact" ? contactPatch : undefined,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        setError(result.message || "Could not save clarification.");
        return;
      }
      setAnswers(result.answers ?? []);
      if (result.profile?.data) {
        onProfileUpdated(result.profile.data, result.profile.version);
      }
      setNotice(
        status === "skipped"
          ? `Skipped "${prompt.label}" for this opening.`
          : scope === "profile"
            ? `Saved "${prompt.label}" to your profile.`
            : `Saved "${prompt.label}" for this job only.`,
      );
    } catch {
      setError("Could not save clarification. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  async function generateRevision(keepEditedMessages = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (demo) {
        const res = await fetch("/api/demo-preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ job, profile, answers, selection }),
        });
        const result = await res.json();
        if (!res.ok) {
          setError(result.message || "Could not render sample PDF.");
          return;
        }
        const nextNum = (revisions[0]?.revisionNumber ?? 0) + 1;
        const revId = crypto.randomUUID();
        const rev: PreparationRevisionRecord = {
          id: revId,
          opportunityId: job.id,
          revisionNumber: nextNum,
          roleSnapshot: job.role,
          channelSnapshot: job.channel,
          profileSnapshot: JSON.stringify(profile),
          answersSnapshot: JSON.stringify(answers),
          selectionSnapshot: JSON.stringify(selection),
          checksSnapshot: JSON.stringify(result.verification),
          pdfFileKey: revId,
          pdfSha256: result.sha256,
          pdfPageCount: result.verification.pageCount,
          extractedText: result.extractedText,
          emailSubject:
            keepEditedMessages && activeRevision?.emailEdited
              ? activeRevision.emailSubject
              : result.messages.emailSubject,
          emailBody:
            keepEditedMessages && activeRevision?.emailEdited
              ? activeRevision.emailBody
              : result.messages.emailBody,
          emailGeneratedSubject: result.messages.emailSubject,
          emailGeneratedBody: result.messages.emailBody,
          emailEdited: Boolean(keepEditedMessages && activeRevision?.emailEdited),
          dmBody:
            keepEditedMessages && activeRevision?.dmEdited
              ? activeRevision.dmBody
              : result.messages.dmBody,
          dmGeneratedBody: result.messages.dmBody,
          dmEdited: Boolean(keepEditedMessages && activeRevision?.dmEdited),
          createdAt: new Date().toISOString(),
        };
        setDemoPdfMap((cur) => ({ ...cur, [revId]: result.pdfBase64 }));
        const nextRevs = [rev, ...revisions];
        setRevisions(nextRevs);
        setActiveRevId(rev.id);
        onJobUpdated({ ...job, revisions: nextRevs });
        setNotice(`Generated sample resume v${nextNum}.`);
        return;
      }

      const res = await fetch(`/api/jobs/${job.id}/revisions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selection,
          keepEditedMessages:
            keepEditedMessages ||
            Boolean(activeRevision?.emailEdited || activeRevision?.dmEdited),
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        setError(result.message || "PDF render failed. Previous revision kept.");
        return;
      }
      const created = result.revision as PreparationRevisionRecord;
      const nextRevs = [created, ...revisions];
      setRevisions(nextRevs);
      setActiveRevId(created.id);
      onJobUpdated({
        ...job,
        revisions: nextRevs,
        events: [
          {
            label: `Prepared resume v${created.revisionNumber}`,
            createdAt: created.createdAt,
          },
          ...job.events,
        ],
      });
      setNotice(`Generated resume revision v${created.revisionNumber}.`);

      if (
        !keepEditedMessages &&
        activeRevision &&
        (activeRevision.emailEdited || activeRevision.dmEdited)
      ) {
        setPendingMessageDiff({
          revisionId: created.id,
          previousEmailSubject: activeRevision.emailSubject,
          previousEmailBody: activeRevision.emailBody,
          previousDmBody: activeRevision.dmBody,
          nextSubject: created.emailGeneratedSubject,
          nextEmailBody: created.emailGeneratedBody,
          nextDmBody: created.dmGeneratedBody,
        });
      }
    } catch {
      setError("Could not generate resume revision. Previous revisions preserved.");
    } finally {
      setBusy(false);
    }
  }

  async function saveMessages() {
    if (!activeRevision || busy) return;
    setError("");
    setNotice("");
    if (demo) {
      const updated = {
        ...activeRevision,
        emailSubject,
        emailBody,
        emailEdited:
          emailSubject !== activeRevision.emailGeneratedSubject ||
          emailBody !== activeRevision.emailGeneratedBody,
        dmBody,
        dmEdited: dmBody !== activeRevision.dmGeneratedBody,
      };
      const nextRevs = revisions.map((r) =>
        r.id === updated.id ? updated : r,
      );
      setRevisions(nextRevs);
      onJobUpdated({ ...job, revisions: nextRevs });
      setNotice("Saved message edits for this sample revision.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/revisions/${activeRevision.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emailSubject, emailBody, dmBody }),
      });
      const result = await res.json();
      if (!res.ok) {
        setError(result.message || "Could not save message edits.");
        return;
      }
      const nextRevs = revisions.map((r) => (r.id === result.id ? result : r));
      setRevisions(nextRevs);
      onJobUpdated({ ...job, revisions: nextRevs });
      setNotice(`Saved messages to revision v${result.revisionNumber}.`);
    } catch {
      setError("Could not save messages. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`${label} copied.`);
    } catch {
      setError(`Could not copy ${label.toLowerCase()} automatically.`);
    }
  }

  function downloadDemoPdf(rev: PreparationRevisionRecord) {
    const b64 = demoPdfMap[rev.id];
    if (!b64) return;
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const blob = new Blob([arr], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(rev.roleSnapshot || "resume").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-v${rev.revisionNumber}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  const verification = activeRevision
    ? parseJson<PdfVerificationResult | null>(activeRevision.checksSnapshot, null)
    : null;

  const pdfPreviewSrc = activeRevision
    ? demo
      ? demoPdfMap[activeRevision.id]
        ? `data:application/pdf;base64,${demoPdfMap[activeRevision.id]}#navpanes=0`
        : ""
      : `/api/revisions/${activeRevision.id}/pdf#navpanes=0`
    : "";

  const toggleId = (
    key: "experienceIds" | "projectIds" | "skillGroupIds" | "achievementIds",
    id: string,
  ) => {
    setSelectionCustom(true);
    setSelection((cur) => {
      const exists = cur[key].includes(id);
      return {
        ...cur,
        [key]: exists ? cur[key].filter((x) => x !== id) : [...cur[key], id],
      };
    });
  };

  const latestDraft =
    drafts.find(
      (d) =>
        d.status === "drafted" ||
        d.status === "needs_review" ||
        d.status === "creating" ||
        d.status === "sent",
    ) ??
    drafts[0] ??
    null;

  async function handleCreateGmailDraft(confirmReplace?: "update" | "new") {
    if (!activeRevision || busy) return;
    setError("");
    setNotice("");
    setPendingReplace(null);

    if (!fallbackMessages.recipient) {
      setError(
        analysis.resolvedRecipient.warning ||
          "Confirm one valid recipient email before creating a Gmail draft.",
      );
      return;
    }

    if (demo) {
      const simDraft: GmailDraftRecord = {
        id: crypto.randomUUID(),
        opportunityId: job.id,
        revisionId: activeRevision.id,
        accountId: gmailAccount?.id || "sample-gmail",
        clientRequestId: draftRequestId,
        status: "drafted",
        recipient: fallbackMessages.recipient,
        subjectSnapshot: emailSubject,
        bodySnapshot: emailBody,
        attachmentFileKey: activeRevision.pdfFileKey,
        attachmentSha256: activeRevision.pdfSha256,
        attachmentFilename: `${(job.role || "resume").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-v${activeRevision.revisionNumber}.pdf`,
        rfcMessageId: `${crypto.randomUUID()}@sample.local`,
        gmailDraftId: `sample-draft-${activeRevision.revisionNumber}`,
        gmailMessageId: `sample-msg-${activeRevision.revisionNumber}`,
        gmailThreadId: `sample-thread-${job.id.slice(0, 8)}`,
        gmailLink: "https://mail.google.com/",
        lastError: "",
        sentMessageId: "",
        sentAt: null,
        sentUncertain: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const nextDrafts = [
        simDraft,
        ...drafts.filter((d) => d.status !== "drafted"),
      ];
      setDrafts(nextDrafts);
      onJobUpdated({ ...job, drafts: nextDrafts });
      setNotice(
        "Simulated Gmail draft created (sample session — opportunity stays pending).",
      );
      return;
    }

    setBusy(true);
    try {
      if (
        !isLockedSubmitted &&
        (emailSubject !== activeRevision.emailSubject ||
          emailBody !== activeRevision.emailBody ||
          dmBody !== activeRevision.dmBody)
      ) {
        const patchRes = await fetch(`/api/revisions/${activeRevision.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ emailSubject, emailBody, dmBody }),
        });
        if (!patchRes.ok) {
          const pErr = await patchRes.json().catch(() => ({}));
          setError(pErr.message || "Save message edits before creating a draft.");
          return;
        }
        const savedRev = await patchRes.json();
        setRevisions((cur) =>
          cur.map((r) => (r.id === savedRev.id ? savedRev : r)),
        );
      }

      const res = await fetch("/api/gmail/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: job.id,
          revisionId: activeRevision.id,
          accountId: gmailAccount?.id,
          clientRequestId: draftRequestId,
          confirmReplace,
        }),
      });
      const result = await res.json();
      if (res.status === 409 && result.status === "confirm_replace") {
        setPendingReplace({
          remoteEdited: Boolean(result.remoteEdited),
          revisionChanged: Boolean(result.revisionChanged),
        });
        return;
      }
      if (!res.ok) {
        if (result.draft) {
          const nextDrafts = [
            result.draft,
            ...drafts.filter((d) => d.id !== result.draft.id),
          ];
          setDrafts(nextDrafts);
          onJobUpdated({ ...job, drafts: nextDrafts });
        }
        setError(result.message || "Could not create Gmail draft.");
        return;
      }

      const savedDraft = result.draft as GmailDraftRecord;
      const nextDrafts = [
        savedDraft,
        ...drafts.filter((d) => d.id !== savedDraft.id),
      ];
      setDrafts(nextDrafts);
      setDraftRequestId(crypto.randomUUID());
      onJobUpdated({
        ...job,
        drafts: nextDrafts,
        events: [
          {
            label: result.recovered
              ? "Recovered existing Gmail draft"
              : `Created Gmail draft (v${activeRevision.revisionNumber})`,
            createdAt: savedDraft.updatedAt,
          },
          ...job.events,
        ],
      });
      setNotice(
        result.recovered
          ? "Recovered existing Gmail draft without creating a duplicate."
          : result.idempotent
            ? "Gmail draft is already up to date."
            : "Gmail draft created. Review and send manually in Gmail.",
      );
    } catch {
      setError("Could not reach Gmail draft service. Reconcile or retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel wide xl title={`Prepare · ${job.role || "Opportunity"}`} close={onClose}>
      <div className="prepareMeta">
        <span>
          {job.company || "Company unspecified"} · <strong>{job.channel}</strong> ·{" "}
          {job.status}
        </span>
        <div className="flex flex-wrap gap-2">
          {job.destination && <Destination job={job} />}
          {job.status !== "Applied" && job.status !== "Replied" && (
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => onMarkApplied(job, activeRevision?.id ?? null)}
            >
              <Check /> Mark applied
              {activeRevision ? ` (v${activeRevision.revisionNumber})` : ""}
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="blank">Loading preparation workspace…</div>
      ) : (
        <div className="prepareGrid">
          {/* LEFT COLUMN: Source post, Evidence & Gaps, Clarifications */}
          <div className="prepareCol">
            <div className="prepCard">
              <h3>Requirements & confirmed evidence</h3>
              {analysis.requirements.length === 0 ? (
                <p>
                  No explicit technical keywords detected in the post. Your
                  confirmed profile entries will be included cleanly.
                </p>
              ) : (
                <>
                  <div className="evidenceBlock">
                    <strong>Matched from profile ({analysis.evidence.length})</strong>
                    {analysis.evidence.length === 0 ? (
                      <p>
                        Zero direct keyword overlap — resume generation still works
                        using your confirmed experience only.
                      </p>
                    ) : (
                      <ul className="evidenceList">
                        {analysis.evidence.map((ev) => (
                          <li key={ev.term}>
                            <span className="pill green">{ev.term}</span>
                            <small>{ev.sources.join(", ")}</small>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {analysis.gaps.length > 0 && (
                    <div className="evidenceBlock">
                      <strong>
                        Gaps / not in profile ({analysis.gaps.length})
                      </strong>
                      <p>
                        Never added to your resume automatically. Only confirmed
                        profile items appear in the PDF.
                      </p>
                      <div className="chipRow">
                        {analysis.gaps.map((g) => (
                          <span key={g} className="pill yellow">
                            {g}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {analysis.clarifications.length > 0 && (
              <div className="prepCard">
                <h3>Clarifications</h3>
                <p>
                  Only questions that affect this resume or message appear here.
                  Save to profile for reuse, keep for this job only, or skip.
                </p>
                {analysis.clarifications.map((c) => (
                  <div key={c.key} className="clarifyItem">
                    <div className="clarifyHead">
                      <strong>{c.label}</strong>
                      <span
                        className={
                          "pill " +
                          (c.status === "answered"
                            ? "green"
                            : c.required
                              ? "yellow"
                              : "purple")
                        }
                      >
                        {c.status === "answered"
                          ? c.scope === "profile"
                            ? "Saved to profile"
                            : "This job only"
                          : c.status === "skipped"
                            ? `Skipped · ${c.requiredFor}`
                            : c.required
                              ? `Required · ${c.requiredFor}`
                              : "Optional"}
                      </span>
                    </div>
                    <p>{c.reason}</p>
                    {c.candidates && c.candidates.length > 1 && (
                      <div className="chipRow">
                        {c.candidates.map((cand) => (
                          <button
                            key={cand}
                            type="button"
                            className="btn"
                            onClick={() =>
                              setClarifyInputs({
                                ...clarifyInputs,
                                [c.key]: cand,
                              })
                            }
                          >
                            Use {cand}
                          </button>
                        ))}
                      </div>
                    )}
                    {c.key === "candidateContact" ? (
                      <div className="profileGrid2">
                        <label>
                          Full name
                          <input
                            value={contactPatch.fullName}
                            onChange={(e) =>
                              setContactPatch({
                                ...contactPatch,
                                fullName: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          Email
                          <input
                            type="email"
                            value={contactPatch.email}
                            onChange={(e) =>
                              setContactPatch({
                                ...contactPatch,
                                email: e.target.value,
                              })
                            }
                          />
                        </label>
                      </div>
                    ) : (
                      <input
                        aria-label={c.label}
                        placeholder="Enter your answer…"
                        value={
                          clarifyInputs[c.key] ??
                          c.currentValue ??
                          c.suggestedValue ??
                          ""
                        }
                        onChange={(e) =>
                          setClarifyInputs({
                            ...clarifyInputs,
                            [c.key]: e.target.value,
                          })
                        }
                      />
                    )}
                    <div className="clarifyActions">
                      {c.canSaveToProfile && (
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() =>
                            saveClarification(c, "answered", "profile")
                          }
                        >
                          Save to profile
                        </button>
                      )}
                      {c.key !== "candidateContact" && (
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() =>
                            saveClarification(c, "answered", "job")
                          }
                        >
                          This job only
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={() => saveClarification(c, "skipped", "job")}
                      >
                        Skip
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="prepCard">
              <h3>Source hiring post</h3>
              {analysis.ambiguousAttribution && (
                <p className="warnText">
                  Multi-role post detected ({analysis.otherRolesInPost.join(", ")}).
                  Review requirements above to confirm what applies to {job.role}.
                </p>
              )}
              <div className="raw">{job.post || "No post text saved."}</div>
            </div>
          </div>

          {/* RIGHT COLUMN: Resume customization, PDF preview & checks, Email & DM */}
          <div className="prepareCol">
            <div className="prepCard">
              <div className="profileHeader">
                <h3>Tailored resume</h3>
                <div className="flex flex-wrap gap-2">
                  {activeRevision?.emailEdited ||
                  activeRevision?.dmEdited ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => generateRevision(true)}
                    >
                      <RefreshCw /> Keep edits & regenerate PDF
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => generateRevision(false)}
                  >
                    <FileText />
                    {busy
                      ? "Rendering PDF…"
                      : activeRevision
                        ? "Generate new revision"
                        : "Generate PDF resume"}
                  </button>
                </div>
              </div>

              <div className="changesBox">
                <strong>What changed & why</strong>
                <ul>
                  {analysis.defaultSelection.changes.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              </div>

              <details className="adjustDetails">
                <summary>Adjust included items before exporting</summary>
                <div className="adjustBody">
                  <label>
                    Resume headline
                    <input
                      value={selection.headline}
                      onChange={(e) => {
                        setSelectionCustom(true);
                        setSelection({ ...selection, headline: e.target.value });
                      }}
                    />
                  </label>
                  <label>
                    Summary
                    <textarea
                      rows={2}
                      value={selection.summary}
                      onChange={(e) => {
                        setSelectionCustom(true);
                        setSelection({ ...selection, summary: e.target.value });
                      }}
                    />
                  </label>
                  {profile.experiences.length > 0 && (
                    <div>
                      <strong>Experiences</strong>
                      {profile.experiences.map((exp) => (
                        <div key={exp.id} className="toggleGroup">
                          <label className="checkboxRow">
                            <input
                              type="checkbox"
                              checked={selection.experienceIds.includes(exp.id)}
                              onChange={() => toggleId("experienceIds", exp.id)}
                            />
                            {exp.role} {exp.company ? `· ${exp.company}` : ""}
                          </label>
                          {selection.experienceIds.includes(exp.id) &&
                            exp.bullets.map((b, bIdx) => {
                              const activeBullets =
                                selection.experienceBullets[exp.id] ?? [];
                              const checked = activeBullets.includes(bIdx);
                              return (
                                <label
                                  key={bIdx}
                                  className="checkboxRow indentBullet"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setSelectionCustom(true);
                                      setSelection((cur) => {
                                        const prev =
                                          cur.experienceBullets[exp.id] ?? [];
                                        return {
                                          ...cur,
                                          experienceBullets: {
                                            ...cur.experienceBullets,
                                            [exp.id]: checked
                                              ? prev.filter((x) => x !== bIdx)
                                              : [...prev, bIdx],
                                          },
                                        };
                                      });
                                    }}
                                  />
                                  <span>{b}</span>
                                </label>
                              );
                            })}
                        </div>
                      ))}
                    </div>
                  )}
                  {profile.projects.length > 0 && (
                    <div>
                      <strong>Projects</strong>
                      {profile.projects.map((p) => (
                        <label key={p.id} className="checkboxRow">
                          <input
                            type="checkbox"
                            checked={selection.projectIds.includes(p.id)}
                            onChange={() => toggleId("projectIds", p.id)}
                          />
                          {p.name}
                        </label>
                      ))}
                    </div>
                  )}
                  {profile.skillGroups.length > 0 && (
                    <div>
                      <strong>Skill groups</strong>
                      {profile.skillGroups.map((s) => (
                        <label key={s.id} className="checkboxRow">
                          <input
                            type="checkbox"
                            checked={selection.skillGroupIds.includes(s.id)}
                            onChange={() => toggleId("skillGroupIds", s.id)}
                          />
                          {s.category || "Skills"} ({s.items.join(", ")})
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </details>

              {activeRevision && verification && (
                <div className="pdfCheckSection">
                  <div className="profileHeader">
                    <strong>
                      Revision v{activeRevision.revisionNumber} checks (
                      {verification.pageCount} page
                      {verification.pageCount === 1 ? "" : "s"})
                    </strong>
                    {demo ? (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => downloadDemoPdf(activeRevision)}
                      >
                        <Download /> Download PDF
                      </button>
                    ) : (
                      <a
                        className="btn"
                        href={`/api/revisions/${activeRevision.id}/pdf?download=1&log=1`}
                      >
                        <Download /> Download PDF
                      </a>
                    )}
                  </div>
                  {verification.overflowHint && (
                    <div className="warnBanner" role="status">
                      <AlertTriangle />
                      <span>{verification.overflowHint}</span>
                    </div>
                  )}
                  <div className="checksGrid">
                    {verification.checks.map((chk) => (
                      <div key={chk.id} className="checkCard">
                        <span
                          className={
                            "pill " +
                            (chk.status === "pass"
                              ? "green"
                              : chk.status === "warn"
                                ? "yellow"
                                : "purple")
                          }
                        >
                          {chk.status === "pass" ? (
                            <CheckCircle2 />
                          ) : (
                            <AlertTriangle />
                          )}
                          {chk.label}
                        </span>
                        <small>{chk.detail}</small>
                      </div>
                    ))}
                  </div>
                  {pdfPreviewSrc && (
                    <iframe
                      className="pdfFrame"
                      src={pdfPreviewSrc}
                      title={`Resume preview v${activeRevision.revisionNumber}`}
                    />
                  )}
                </div>
              )}
            </div>

            <div className="prepCard">
              <div className="profileHeader">
                <h3>
                  <Mail /> Email & <MessageCircle /> DM previews
                </h3>
                {activeRevision && !isLockedSubmitted && (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={saveMessages}
                  >
                    <Save /> Save message edits
                  </button>
                )}
              </div>

              {isLockedSubmitted && (
                <p className="warnText">
                  Revision v{activeRevision?.revisionNumber} was submitted and is
                  locked read-only (even if submission is undone). Click{" "}
                  <strong>Generate new revision</strong> above to prepare an
                  updated editable version.
                </p>
              )}

              {fallbackMessages.warnings.length > 0 && (
                <div className="warnBanner">
                  <AlertTriangle />
                  <div>{fallbackMessages.warnings.join(" ")}</div>
                </div>
              )}

              {pendingMessageDiff && (
                <div className="diffBox">
                  <strong>
                    Your edited messages were preserved — compare with the newly
                    generated draft before replacing:
                  </strong>
                  <div className="diffLines">
                    {diffMessageText(
                      pendingMessageDiff.previousEmailBody,
                      pendingMessageDiff.nextEmailBody,
                    ).map((line, i) => (
                      <div key={i} className={`diffLine ${line.type}`}>
                        {line.type === "added"
                          ? "+ "
                          : line.type === "removed"
                            ? "- "
                            : "  "}
                        {line.text}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button
                      type="button"
                      className="btn"
                      onClick={async () => {
                        setEmailSubject(pendingMessageDiff.nextSubject);
                        setEmailBody(pendingMessageDiff.nextEmailBody);
                        setDmBody(pendingMessageDiff.nextDmBody);
                        if (activeRevision && !demo) {
                          const res = await fetch(
                            `/api/revisions/${pendingMessageDiff.revisionId}`,
                            {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                emailSubject: pendingMessageDiff.nextSubject,
                                emailBody: pendingMessageDiff.nextEmailBody,
                                dmBody: pendingMessageDiff.nextDmBody,
                              }),
                            },
                          );
                          if (res.ok) {
                            const updated = await res.json();
                            const nextRevs = revisions.map((r) =>
                              r.id === updated.id ? updated : r,
                            );
                            setRevisions(nextRevs);
                            onJobUpdated({ ...job, revisions: nextRevs });
                          }
                        }
                        setPendingMessageDiff(null);
                      }}
                    >
                      <Check /> Use newly generated message
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setPendingMessageDiff(null)}
                    >
                      <X /> Keep my edited message
                    </button>
                  </div>
                </div>
              )}

              <div className="msgFields">
                <p>
                  <strong>Recipient:</strong>{" "}
                  {fallbackMessages.recipient || "Unspecified"} ·{" "}
                  <strong>Attachment:</strong>{" "}
                  {activeRevision
                    ? `Resume v${activeRevision.revisionNumber} PDF`
                    : "None yet"}
                </p>
                <label>
                  Email subject{" "}
                  {fallbackMessages.hasRequiredSubject && (
                    <small>(Recruiter-specified subject applied)</small>
                  )}
                  <input
                    value={emailSubject}
                    disabled={isLockedSubmitted}
                    onChange={(e) => setEmailSubject(e.target.value)}
                  />
                </label>
                <label>
                  Email body (5-part structure, 3–5 sentences)
                  <textarea
                    rows={8}
                    value={emailBody}
                    disabled={isLockedSubmitted}
                    onChange={(e) => setEmailBody(e.target.value)}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => copyText(emailSubject, "Subject")}
                  >
                    <Copy /> Copy subject
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => copyText(emailBody, "Email body")}
                  >
                    <Copy /> Copy email
                  </button>
                  {job.channel === "Email" &&
                    (fallbackMessages.recipient ? (
                      <a
                        className="btn"
                        href={`mailto:${encodeURIComponent(fallbackMessages.recipient)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`}
                      >
                        Open mail app <ArrowUpRight />
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="btn"
                        disabled
                        title={
                          analysis.resolvedRecipient.warning ||
                          "Confirm one valid recipient email to enable Open mail app"
                        }
                      >
                        Open mail app <ArrowUpRight />
                      </button>
                    ))}
                </div>

                <label className="mt-3">
                  DM preview (shorter)
                  <textarea
                    rows={4}
                    value={dmBody}
                    disabled={isLockedSubmitted}
                    onChange={(e) => setDmBody(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="btn"
                  onClick={() => copyText(dmBody, "DM message")}
                >
                  <Copy /> Copy DM
                </button>
              </div>

              {job.channel === "Email" && (
                <div className="gmailDraftBox">
                  <div className="profileHeader">
                    <strong>Gmail draft package</strong>
                    <span
                      className={
                        "pill " +
                        (latestDraft?.status === "drafted"
                          ? "green"
                          : latestDraft?.status === "sent"
                            ? "blue"
                            : latestDraft?.status === "needs_review" ||
                                latestDraft?.status === "failed"
                              ? "yellow"
                              : "purple")
                      }
                    >
                      {latestDraft
                        ? latestDraft.status === "drafted"
                          ? "Drafted in Gmail"
                          : latestDraft.status === "sent"
                            ? "Sent in Gmail"
                            : latestDraft.status === "needs_review"
                              ? "Needs review"
                              : latestDraft.status
                        : "Not drafted"}
                    </span>
                  </div>
                  <p>
                    <strong>Account:</strong>{" "}
                    {demo
                      ? "sample@applyos.local (simulated)"
                      : gmailAccount?.status === "connected"
                        ? gmailAccount.emailAddress
                        : "Not connected"}{" "}
                    · <strong>Recipient:</strong>{" "}
                    {fallbackMessages.recipient || "Unconfirmed"} ·{" "}
                    <strong>Attachment:</strong>{" "}
                    {activeRevision
                      ? `v${activeRevision.revisionNumber} PDF`
                      : "Generate PDF first"}
                  </p>
                  {latestDraft?.lastError && (
                    <p className="warnText">{latestDraft.lastError}</p>
                  )}
                  {pendingReplace && (
                    <div className="warnBanner">
                      <AlertTriangle />
                      <div>
                        {pendingReplace.remoteEdited
                          ? "This draft was edited directly in Gmail."
                          : "Your prepared revision or message changed since the previous draft."}{" "}
                        Choose how to proceed:
                        <div className="flex flex-wrap gap-2 mt-2">
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() => handleCreateGmailDraft("update")}
                          >
                            Update existing draft
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() => handleCreateGmailDraft("new")}
                          >
                            Create new draft
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setPendingReplace(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button
                      type="button"
                      className="primary"
                      disabled={
                        busy ||
                        !activeRevision ||
                        !fallbackMessages.recipient ||
                        (!demo &&
                          (gmailAccount?.status !== "connected" ||
                            !gmailAccount?.draftScopeGranted))
                      }
                      onClick={() => handleCreateGmailDraft()}
                    >
                      <Mail />
                      {latestDraft?.status === "needs_review"
                        ? "Reconcile / Retry draft"
                        : latestDraft?.status === "drafted"
                          ? "Sync / Update Gmail draft"
                          : "Create Gmail draft"}
                    </button>
                    {latestDraft?.gmailLink && (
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
                  <small className="block mt-1">
                    Draft creation leaves this opportunity pending. Send manually
                    from Gmail.
                  </small>
                </div>
              )}
            </div>

            {revisions.length > 0 && (
              <div className="prepCard">
                <h3>Revision history ({revisions.length})</h3>
                <div className="revList">
                  {revisions.map((rev) => {
                    const isSubmitted = job.appliedRevisionId === rev.id;
                    const wasPreviouslySubmitted = Boolean(
                      rev.firstSubmittedAt && !isSubmitted,
                    );
                    const isSelected = activeRevision?.id === rev.id;
                    return (
                      <div
                        key={rev.id}
                        className={`revItem ${isSelected ? "active" : ""}`}
                      >
                        <div>
                          <strong>
                            v{rev.revisionNumber} · {rev.pdfPageCount || 1}p
                          </strong>
                          {isSubmitted && (
                            <span className="pill green ml-2">Submitted</span>
                          )}
                          {wasPreviouslySubmitted && (
                            <span className="pill purple ml-2">
                              Previously submitted (locked)
                            </span>
                          )}
                          <small className="block">
                            {new Date(rev.createdAt).toLocaleString("en-IN")}
                          </small>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setActiveRevId(rev.id)}
                          >
                            {isSelected ? "Viewing" : "Inspect"}
                          </button>
                          {demo ? (
                            <button
                              type="button"
                              className="btn"
                              onClick={() => downloadDemoPdf(rev)}
                            >
                              <Download />
                            </button>
                          ) : (
                            <a
                              className="btn"
                              aria-label={`Download resume v${rev.revisionNumber}`}
                              href={`/api/revisions/${rev.id}/pdf?download=1&log=1`}
                            >
                              <Download />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {error && <p role="alert">{error}</p>}
            {notice && (
              <p className="statusOk" role="status">
                {notice}
              </p>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}
