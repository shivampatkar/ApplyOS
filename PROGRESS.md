# ApplyOS progress

Update this file with each milestone. Start the next session with the handoff and check git status before editing.

## Handoff

Phases 1, 2, 3, and 4 are built. Candidate profile editing, optional reviewed PDF import, per-opening clarifications, server-side Playwright resume rendering + verification checks, immutable preparation revisions, 5-part Email & DM previews, server-side Gmail OAuth 2.0 (PKCE + CSRF state, incremental `gmail.compose` and optional `gmail.readonly`), durable MIME draft creation/batching/recovery, manual + resumable `history.list` sync, reply/interview/rejection/auto-ack/OOO/bounce classification + manual override, dashboard pipeline metrics, and SHA-256-verified SQLite + PDF backup/restore scripts are complete.

Run `npm --prefix web run setup` and `npm --prefix web run dev` from the root after following README setup. Use **Try sample data** to explore without writing to SQLite or `web/uploads/`. Real records live in `web/prisma/applyos.db`, generated PDFs live in `web/uploads/resumes/`, and backups live under `backups/`. **Unverified limitation:** Live Google OAuth and real Gmail self-addressed draft creation were not exercised (no live Google consent or test credentials were supplied); all Gmail API tests ran against `MockGmailTransport`. Back up before running live Gmail sync or restore, and confirm manual consent before sending anything in Gmail.

## Four phases

- [x] **1 · Daily queue** — local SQLite storage, responsive queue, manual intake, filters, editing, application history, archive and undo.
- [x] **2 · Matching** — batch import, role and experience rules, separate openings, duplicates and routing. A skill gap never blocks an eligible role.
- [x] **3 · Preparation** — manual profile or optional reviewed PDF import, clarification prompts, verified resume versions, PDF checks, immutable revisions and email/DM previews.
- [x] **4 · Gmail and release** — OAuth PKCE connect/disconnect, idempotent MIME draft creation & batching, user sends in Gmail, manual + incremental history sync, reply/bounce classification & overrides, pipeline metrics, and SHA-256 backup/restore checks (mocked Gmail verified; live Gmail unverified).

## Later · UI backlog

- [ ] Living mascot with different expressions for applications, replies and interviews.
- [ ] Subtle confetti when an offer arrives.
- [ ] GitHub-style application activity heatmap.
- [ ] Ctrl + K command palette for quick actions (currently focuses search).

## Decisions

Use a local Next.js app with TypeScript, Prisma and SQLite. Follow Jellykit’s warm palette, Inter Variable, rounded controls and pastel accents. Opening a form leaves it pending until the user confirms submission. Keep sample data separate from personal records.

## Journal

- 2026-12-10 · Built Phase 4 Gmail integration, dashboard reconciliation, and backup/restore tooling: added `GmailAccount`, `GmailDraft`, and `GmailThreadEvent` models (`20261210140256_phase4_gmail`), server-side OAuth 2.0 PKCE + CSRF state (`gmail.compose` first, separate `gmail.readonly` consent), durable pre-persisted idempotent MIME drafts (`X-ApplyOS-Draft-Key`, `Message-ID`, `(opportunityId, clientRequestId)` & `(accountId, gmailDraftId)` constraints), remote-edit & revision-regeneration conflict prompts, batch drafting modal with per-row retries, incremental `history.list` sync with `404` cursor recovery and backoff, sent-draft + changed-attachment reconciliation, thread event classification + manual override, `computeDashboardMetrics`, and SHA-256-verified `backup`/`restore` scripts excluding credentials.

- 2026-12-10 · Fixed cross-role contact leakage in import and preparation. A role without its own contact now needs review when only another role lists a destination. Shared application instructions remain usable. Older pending imports with a detected mismatch are flagged on read.

- 2026-12-10 · Fixed three pre-Phase-4 preparation bugs: shared one recipient resolution decision across prompts/messages/UI (blocking ambiguous or skipped recipients and isolating per-role contacts), included resolved reusable profile facts once in generated Email & DM previews with job-override and skip precedence, and added `PreparationRevision.firstSubmittedAt` with atomic server-side locking so undone submissions stay permanently read-only while allowing new editable revisions (`v2`). Older undone submissions made before migration `20261210060902_revision_submission_lock` whose `appliedRevisionId` was already cleared to `NULL` cannot be retroactively identified.

- 2026-12-10 · Built Phase 3 preparation workspace: added Profile editor with optional reviewed PDF import (`pdfjs-dist`), per-opening requirement evidence/gap analysis, output-changing clarifications (`Save to profile` / `This job only` / `Skip`), Playwright HTML-to-PDF rendering with remote-request blocking and 6 post-render verification checks, immutable `PreparationRevision` snapshots bound on submission, and 5-part Email & DM previews with user-edit diff protection.

- 2026-12-10 · Added the Phase 2 import preview, editable rules and duplicate checks. The dashboard reads pasted text locally. It checks URL format only. Unusual layouts or ambiguous instructions may require manual corrections. Rules are stored per browser, and the sample workspace keeps changes temporary.

- 2026-12-09 · Phase 1 UI polish. Added Light, Dark and System settings saved per browser, updated status cards and added a Three.js folder for empty views. The folder respects reduced motion and falls back to CSS without WebGL.

- 2026-12-09 · Baseline CLI and roadmap pushed to main (`7418725`, `0b724b9`).
- 2026-12-09 · Fixed stale resume-path assertions and started this tracker (`caffd24`).
- 2026-12-09 · Built the Next.js dashboard and Prisma migration. Applied includes replied records. Awaiting reply filters for submitted records without a reply.

## Phase 1 checks

- Passed `node test_pipeline.js`, `npm --prefix web run setup` and `npm --prefix web run build`.
- Verified in Chrome at 1440 and 390 px. Checked sample counts, keyboard search, filtering, mobile add/edit, failed-save retry, form opening, reload, apply, undo, reply, archive and restore.
- Concurrent updates using the same record version returned one success and one conflict. Browser checks used temporary records and a simulated external form.

## Phase 2 checks

- Passed the production build, the existing pipeline tests and six matching tests covering mixed roles, experience ranges, shared contacts, skill gaps, aliases, routing and warnings.
- Checked the preview in Chrome at desktop and mobile widths. Tested sample edits, saved aliases, duplicate rows within a batch, a simulated partial failure, retry, SQLite persistence after reload and a repeated API request.

## Phase 3 checks

- Passed `node test_pipeline.js`, `node --experimental-strip-types web/tests/matching.mjs` (7/7), `node --experimental-strip-types web/tests/phase3.mjs` (11/11), and `npm --prefix web run build`.
- Verified additive migrations against pre-Phase-3 and pre-fix SQLite copies, zero-overlap Go/AWS PDF generation, special-character escaping, multi-page overflow detection, broken/empty/encrypted PDF error handling, 5-part Email & DM rules, ambiguous/skipped/confirmed/role-scoped recipient handling, and reusable profile fact precedence/skipping.
- Verified live production server in headless Chrome across Light and Dark themes (desktop 1440 px and mobile 390 px) and API concurrency checks: sample workspace isolation, manual profile persistence, conflicting PDF import review, PDF download without status mutation, revision binding + `firstSubmittedAt` lock surviving `Undo submission` (`409` on `PATCH`, including racing stale `PATCH` vs submit), `v2` creation/editing/submission, reply undo, archive/restore, and manual submissions without a revision.

## Phase 4 checks

- Résumé import now reads sparse or image-only pages using bundled local English OCR. Profile review shows the source text and lets the user correct it before accepting changes. Verified with synthetic selectable-text and image-only résumés. Verification against the reported personal résumé is pending receipt of the file.

- Final verification on 2026-12-11 passed the baseline pipeline, 7 matching tests, 11 preparation tests, 10 Gmail tests and the production build. Headless Chrome loaded the supplied logo in desktop and mobile navigation. The served favicon, app icon and Apple touch icon matched the supplied files.

- 2026-12-11 · Fixed recipient and attachment verification, uncertain send handling, duplicate recovery after timeouts, paginated resync, unrelated-mail retention and restore validation. Added opt-in server-side sync plus the supplied dashboard, README and browser icons. The expanded mock suite covers these cases with disposable SQLite workspaces.

- Passed `node test_pipeline.js`, `node --experimental-strip-types web/tests/matching.mjs` (7/7), `node --experimental-strip-types web/tests/phase3.mjs` (11/11), `node --experimental-strip-types web/tests/phase4.mjs` (6/6), `tsc --noEmit`, and `npm --prefix web run build`.
- Mocked Gmail integration & migration tests (`web/tests/phase4.mjs`) verified: shared-recruiter single drafts with concurrent worker idempotency and blocked-row isolation; strict per-role contact isolation (shared explicit contact vs job-specific override vs ambiguous block); lost-response draft recovery, OAuth token refresh, revocation (`needs_reconnect`), remote deletion recovery, Gmail-side edit protection (`needs_replace_confirm`), worker crash + double sync, `404` expired history cursor recovery, account switching, and read-access refusal with offline manual mode; 20-opening pipeline metrics (12 submitted, 3 human replies including rejection/interview, 1 bounce, 8 remaining, 8 awaiting reply) invariant across auto-acknowledgements/OOO/repeated syncs and user classification override; disposable workspace backup + restore with SHA-256 manifest verification and credential exclusion; and Phase 3 → Phase 4 SQLite migration preserving existing opportunities, revisions, and PDF links.
- Verified live production Next.js server in headless Chrome (`e2e_phase4_verify.mjs`) across desktop (1440 px, Light theme) and mobile (390 px, Dark theme): sample workspace isolation (`Sample Gmail (simulated)` + local-only `Batch drafts`), OAuth `access_denied` error handling, Gmail account connect, batch drafting (`Ready` vs `Blocked`) with per-row creation, Gmail `Sync` thread activity rendering, `Classification` override transitioning to `Replied`, `Disconnect`, and offline manual Form `Mark applied`.
- **Unverified:** Live Google OAuth consent screen and live self-addressed draft creation were not tested (kept on `MockGmailTransport` awaiting explicit user consent and test OAuth credentials).
