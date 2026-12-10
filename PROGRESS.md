# ApplyOS progress

Update this file with each milestone. Start the next session with the handoff and check git status before editing.

## Handoff

Phases 1 and 2 are built. Review the import preview with a few real posts. Next up is Phase 3, starting with editable profile facts and an optional resume import. Keep confirmed experience separate from job requirements. Ask for clarification when a fact is missing.

Run `npm --prefix web run dev` from the root after the setup in README. Use **Try sample data** to explore without writing to SQLite. Real records live in `web/prisma/applyos.db`. Application and reply confirmation are manual through Phase 3.

## Four phases

- [x] **1 · Daily queue** — local SQLite storage, responsive queue, manual intake, filters, editing, application history, archive and undo.
- [x] **2 · Matching** — batch import, role and experience rules, separate openings, duplicates and routing. A skill gap never blocks an eligible role.
- [ ] **3 · Preparation** — manual profile or optional PDF, clarification prompts, verified resume versions, PDF checks and email/DM previews.
- [ ] **4 · Gmail and release** — draft creation, user sends in Gmail, sent and reply reconciliation, retry and backup checks.

## Later · UI backlog

- [ ] Living mascot with different expressions for applications, replies and interviews.
- [ ] Subtle confetti when an offer arrives.
- [ ] GitHub-style application activity heatmap.
- [ ] Ctrl + K command palette for quick actions (currently focuses search).

## Decisions

Use a local Next.js app with TypeScript, Prisma and SQLite. Follow Jellykit’s warm palette, Inter Variable, rounded controls and pastel accents. Opening a form leaves it pending until the user confirms submission. Keep sample data separate from personal records.

## Journal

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
