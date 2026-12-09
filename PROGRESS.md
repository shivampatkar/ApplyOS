# ApplyOS progress

Update this file with each milestone. Start the next session with the handoff and check git status before editing.

## Handoff

Phase 1 complete. Next up is Phase 2. Start with a batch paste preview for multiple LinkedIn posts. Preserve the original text and separate openings before applying filters. Reuse the manual editor for corrections. Add regression cases for “please” matching EAS, 5–7 years, mixed junior/senior posts and a single recruiter hiring for several roles.

Run `npm --prefix web run dev` from the root after the setup in README. Use **Try sample data** to explore without writing to SQLite. Real records live in `web/prisma/applyos.db`. Application and reply confirmation are manual through Phase 3.

## Four phases

- [x] **1 · Daily queue** — local SQLite storage, responsive queue, manual intake, filters, editing, application history, archive and undo.
- [ ] **2 · Matching** — batch import, role and experience rules, separate openings, duplicates and routing. A skill gap never blocks an eligible role.
- [ ] **3 · Preparation** — manual profile or optional PDF, clarification prompts, verified resume versions, PDF checks and email/DM previews.
- [ ] **4 · Gmail and release** — draft creation, user sends in Gmail, sent and reply reconciliation, retry and backup checks.

## Decisions

Use a local Next.js app with TypeScript, Prisma and SQLite. Follow Jellykit’s warm palette, Inter Variable, rounded controls and pastel accents. Opening a form leaves it pending until the user confirms submission. Keep sample data separate from personal records.

## Journal

- 2026-12-09 · Phase 1 UI polish. Added Light, Dark and System settings saved per browser, updated status cards and added a Three.js folder for empty views. The folder respects reduced motion and falls back to CSS without WebGL.

- 2026-12-09 · Baseline CLI and roadmap pushed to main (`7418725`, `0b724b9`).
- 2026-12-09 · Fixed stale resume-path assertions and started this tracker (`caffd24`).
- 2026-12-09 · Built the Next.js dashboard and Prisma migration. Applied includes replied records. Awaiting reply filters for submitted records without a reply.

## Phase 1 checks

- Passed `node test_pipeline.js`, `npm --prefix web run setup` and `npm --prefix web run build`.
- Verified in Chrome at 1440 and 390 px. Checked sample counts, keyboard search, filtering, mobile add/edit, failed-save retry, form opening, reload, apply, undo, reply, archive and restore.
- Concurrent updates using the same record version returned one success and one conflict. Browser checks used temporary records and a simulated external form.
