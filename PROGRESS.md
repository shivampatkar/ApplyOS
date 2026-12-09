# ApplyOS progress

Update this file with each milestone. Start the next session with the handoff and check git status before editing.

## Handoff

Phase 1 in progress. Build and verify the daily queue in web/. Keep the root CLI available.

## Four phases

- [ ] **1 · Daily queue** — local SQLite storage, responsive queue, manual intake, filters, editing, application history, archive and undo.
- [ ] **2 · Matching** — batch import, role and experience rules, separate openings, duplicates and routing. A skill gap never blocks an eligible role.
- [ ] **3 · Preparation** — manual profile or optional PDF, clarification prompts, verified resume versions, PDF checks and email/DM previews.
- [ ] **4 · Gmail and release** — draft creation, user sends in Gmail, sent and reply reconciliation, retry and backup checks.

## Decisions

Use a local Next.js app with TypeScript, Prisma and SQLite. Follow Jellykit’s warm palette, Inter Variable, rounded controls and pastel accents. Opening a form leaves it pending until the user confirms submission. Keep sample data separate from personal records.

## Journal

- 2026-12-09 · Baseline CLI and roadmap pushed to main (`7418725`, `0b724b9`).
