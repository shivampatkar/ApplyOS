# ApplyOS

A personal workspace for turning LinkedIn hiring posts into applications and tracking what happens next.

**Current milestone — Phase 3 preparation workspace.** See [PROGRESS.md](PROGRESS.md) for the handoff, checks and upcoming work.

## Run the dashboard

From the repository root with Node.js 22.12+ and npm installed, run these commands in order.

```sh
npm --prefix web ci
npm --prefix web run setup
npm --prefix web run dev
```

For server-side PDF resume rendering, ApplyOS uses local Google Chrome if installed and falls back to Playwright's bundled Chromium. On a clean machine without Chrome, run once:

```sh
npx --prefix web playwright install chromium
```

Open http://127.0.0.1:3000. Choose **Try sample data** for a temporary workspace, **Profile** to manage your confirmed experience (or review an optional PDF import), or **Add opportunity** to save a real post. The local database is `web/prisma/applyos.db`, and generated resume PDFs are stored locally under `web/uploads/resumes/`. Back up `applyos.db` with the app stopped.

Choose **Import posts** to paste LinkedIn hiring posts. Put `---` on a line between posts and paste each original URL alongside its text. Use **Try sample data → Import posts → Try an example** for a temporary walkthrough.

**Matching rules** starts with seven role groups and 0–2 years. Add aliases, optional roles or your actual experience. Preview saves the rules in this browser for real imports. Check each opening, edit details with the pencil and choose **Import selected**. The parser uses local text patterns. Verify unusual formatting and links during review. Dates with a four-digit year at the end use day/month/year.

Open a role to edit, archive, mark applied or log a reply. The Applied count includes replies. Filter by Awaiting reply for unanswered applications. Email links use your default mail app.

Run the matching and Phase 3 preparation checks from the repository root with:

```sh
node --experimental-strip-types web/tests/matching.mjs
node --experimental-strip-types web/tests/phase3.mjs
```

## Build journal

| Milestone | Outcome | Status |
| --- | --- | --- |
| Baseline | Preserve the existing CLI and document its limits | Captured |
| 1 · Daily queue | Paste a post, open a form, confirm submission and see it after restart | Built |
| 2 · Matching | Split posts into openings, route each one and catch reposts | Built |
| 3 · Preparation | Edit profile facts, generate a checked resume and preview messages | Built |
| 4 · Gmail and tracking | Create drafts, reconcile manual sends and classify replies | Planned |

Keep commits focused on one change. Update this table when a milestone passes its checks and record the checks in the commit or pull request.

## Local setup for the existing CLI

1. Install Node.js and run `npm ci` in the project root.
2. Review the personal values in `config.js`, the email templates and the resume renderer. Place your own `shivam_patkar_resume.pdf` in each of `full stack roles/` and `react native roles/`.
3. For Gmail use, put your local OAuth client file at `credentials.json`. Run `npm run auth` to authorize and save `token.json` locally.

### Checks and side effects

- `node test_pipeline.js` runs offline and checks role classification, extraction, email content and baseline resume paths.
- `node test_tailor_pipeline.js` launches a browser and writes a test PDF.
- `npm run test-draft` creates a real Gmail draft. `npm start` runs the live browser and drafting workflow. Neither command is an offline test.

Review all generated content before sending. The baseline renderer can add skills from job posts without confirmation. The existing history records drafts only and can suppress unrelated openings from the same recruiter.

## Design and engineering decisions

The planned local app uses Next.js, TypeScript, SQLite and Prisma. A Node.js worker handles PDF generation and Gmail synchronization. Start with manual imports and keep the queue usable offline.

- Use Inter Variable, warm paper surfaces, pastel status labels and one clear action per row.
- Default to an editable 0–2 year experience range. Skill overlap changes priority only. Never invent qualifications.
- Keep form opens, downloads and draft creation separate from confirmed submissions. The user sends every message.
- Preserve original resumes and snapshot submitted versions. Keep OAuth secrets, PDFs, local databases and generated records out of Git.

This private baseline contains personal contact details in source templates. Review the entire Git history before sharing it or changing visibility.
