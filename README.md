# ApplyOS

A personal workspace for turning LinkedIn hiring posts into applications and tracking what happens next.

**Current milestone — CLI baseline.** The original Node.js tool searches posts through Playwright, extracts email addresses, selects or renders a resume and creates Gmail drafts for manual review. The dashboard is planned.

## Build journal

| Milestone | Outcome | Status |
| --- | --- | --- |
| Baseline | Preserve the existing CLI and document its limits | Captured |
| 1 · Daily queue | Paste a post, open a form, confirm submission and see it after restart | Next |
| 2 · Matching | Split posts into openings, route each one and catch reposts | Planned |
| 3 · Preparation | Edit profile facts, generate a checked resume and preview messages | Planned |
| 4 · Gmail and tracking | Create drafts, reconcile manual sends and classify replies | Planned |

Keep commits focused on one change. Update this table when a milestone passes its checks and record the checks in the commit or pull request.

## Local setup for the existing CLI

1. Install Node.js and run `npm ci` in the project root.
2. Review the personal values in `config.js`, the email templates and the resume renderer. Place your own `shivam_patkar_resume.pdf` in each of `full stack roles/` and `react native roles/`.
3. For Gmail use, put your local OAuth client file at `credentials.json`. Run `npm run auth` to authorize and save `token.json` locally.

### Checks and side effects

- `node test_pipeline.js` runs offline. The baseline test expects `resumePath` while the generator returns `defaultResumePath`. Fix this in phase 1.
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
