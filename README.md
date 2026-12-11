<div align="center">
  <img src="web/app/applyos-navbar.png" alt="ApplyOS" width="280">
  <p><strong>A personal application tracker for the hiring posts you find on LinkedIn.</strong></p>
  <p><a href="#quick-start">Quick start</a> · <a href="#from-post-to-reply">Application workflow</a> · <a href="#connect-gmail">Gmail setup</a> · <a href="PROGRESS.md">Build journal</a></p>
</div>

---

A recruiter shares three openings in one post. One has an application form, another asks for a résumé by email. ApplyOS gives each opening its own row, brings up the relevant experience from your profile, and keeps the submission and replies together. You review the résumé, submit the form or send the email yourself.

## Quick start

Install Node.js 22.12+ and npm, then run these commands from the repository root.

```sh
npm --prefix web ci
npm --prefix web run setup
npm --prefix web run dev
```

Open the [local dashboard](http://127.0.0.1:3000). For a first walkthrough, choose **Try sample data → Import posts → Try an example**. The sample workspace simulates Gmail and works without an account.

## From post to reply

| Step | What you do in ApplyOS |
| --- | --- |
| **Capture** | Paste a hiring post and its original link. Preview the openings, check their destinations and import the ones you want. Separate multiple posts with a line containing `---`. |
| **Match** | Set your target roles, aliases and experience range. The default range is 0–2 years. You can keep an opening even when some skills are missing. |
| **Prepare** | Add experience, projects and skills to **Profile**, or import a résumé PDF. Review the extracted text, correct misread lines and choose which changes to accept. English OCR runs locally for scanned pages. |
| **Apply** | Download the tailored résumé for a form, or create a Gmail draft with the PDF attached. Review and submit it, then mark the form applied or sync the sent email. |
| **Follow up** | Filter the dashboard to see what remains, what was submitted and which applications are awaiting a reply. Record outcomes manually or enable Gmail tracking. |

PDF generation uses local Chrome or Playwright Chromium. If Chrome is unavailable, install Chromium once with `npx --prefix web playwright install chromium`.

## Connect Gmail

1. Place your Google OAuth client file at `credentials.json` in the repository root or in `web/`. Alternatively, set `APPLYOS_GMAIL_CREDENTIALS_PATH`, or set both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
2. For a web OAuth client, register the callback for the dashboard address you use, such as `http://127.0.0.1:3000/api/gmail/callback` or `http://localhost:3000/api/gmail/callback`.
3. Choose **Connect Gmail (Drafts)** to prepare drafts. **Enable mailbox tracking** requests separate read access for matching sent messages and replies. **Auto-sync** checks every minute while the local server is running.

After a draft request times out, ApplyOS checks Gmail for the existing draft on retry. If the recipient or attachment changed in Gmail, the dashboard asks for review. An uncertain send stays pending.

## Local storage and backups

The dashboard uses **Next.js, React and TypeScript**, with **SQLite through Prisma**. Profile data and application history live in `web/prisma/applyos.db`, generated PDFs in `web/uploads/resumes/`, and Gmail tokens in `web/prisma/token-applyos.json`. These local files are excluded from Git.

Stop the app before backing up or restoring. Use the backup directory printed by the backup command for the restore path.

```sh
npm --prefix web run backup
npm --prefix web run restore -- backups/applyos-<timestamp>
```

Restore checks the database and PDF hashes before replacing the workspace. Reconnect Gmail when moving to a new machine.

<details>
<summary><strong>Developer checks</strong></summary>

Run from the repository root. The Gmail regression suite uses a mock mailbox.

```sh
node --experimental-strip-types web/tests/matching.mjs
node --experimental-strip-types web/tests/phase3.mjs
node --experimental-strip-types web/tests/phase4.mjs
npm --prefix web run build
```

The [build journal](PROGRESS.md) records the four development phases, verification and open items.

</details>

<details>
<summary><strong>Original CLI</strong></summary>

The repository also includes the earlier browser-based workflow. Run `npm ci` at the root and review `config.js`, the templates and the résumé paths before using it. The CLI uses personal defaults in its source. Review the repository history before changing its visibility.

`node test_pipeline.js` runs the offline baseline check. `npm run auth` authorizes Gmail, `npm run test-draft` creates a real draft, and `npm start` runs the live CLI workflow.

</details>
