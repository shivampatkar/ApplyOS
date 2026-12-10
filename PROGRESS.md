# ApplyOS progress

Update this file with each milestone. Start the next session with the handoff and check git status before editing.

## Handoff

Phases 1, 2, and 3 are built. Candidate profile editing, optional reviewed PDF import, per-opening clarifications, server-side Playwright resume rendering + verification checks, immutable preparation revisions, and 5-part Email & DM previews are complete. Next up is Phase 4 (Gmail OAuth draft creation, sent/reply reconciliation, retry and backup checks).

Run `npm --prefix web run setup` and `npm --prefix web run dev` from the root after following README setup. Use **Try sample data** to explore without writing to SQLite or `web/uploads/`. Real records live in `web/prisma/applyos.db` and generated PDFs live in `web/uploads/resumes/`. Application and reply confirmation remain manual through Phase 3.

## Four phases

- [x] **1 · Daily queue** — local SQLite storage, responsive queue, manual intake, filters, editing, application history, archive and undo.
- [x] **2 · Matching** — batch import, role and experience rules, separate openings, duplicates and routing. A skill gap never blocks an eligible role.
- [x] **3 · Preparation** — manual profile or optional reviewed PDF import, clarification prompts, verified resume versions, PDF checks, immutable revisions and email/DM previews.
- [ ] **4 · Gmail and release** — draft creation, user sends in Gmail, sent and reply reconciliation, retry and backup checks.

## Later · UI backlog

- [ ] Living mascot with different expressions for applications, replies and interviews.
- [ ] Subtle confetti when an offer arrives.
- [ ] GitHub-style application activity heatmap.
- [ ] Ctrl + K command palette for quick actions (currently focuses search).

## Decisions

Use a local Next.js app with TypeScript, Prisma and SQLite. Follow Jellykit’s warm palette, Inter Variable, rounded controls and pastel accents. Opening a form leaves it pending until the user confirms submission. Keep sample data separate from personal records.

## Journal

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
