import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

export async function restoreWorkspace(options = {}) {
  const sourceDir = path.resolve(options.sourceDir || "");
  if (!options.sourceDir || !fs.existsSync(sourceDir)) {
    throw new Error("Provide an existing backup directory path.");
  }

  const manifestPath = path.join(sourceDir, "manifest.json");
  const backupDbPath = path.join(sourceDir, "applyos.db");
  if (!fs.existsSync(manifestPath) || !fs.existsSync(backupDbPath)) {
    throw new Error("Backup directory is missing manifest.json or applyos.db.");
  }

  const manifest = JSON.parse(await fsp.readFile(manifestPath, "utf8"));
  const targetDbPath = path.resolve(
    options.dbPath || path.join(WEB_ROOT, "prisma", "applyos.db"),
  );
  const targetUploadsDir = path.resolve(
    options.uploadsDir || path.join(WEB_ROOT, "uploads", "resumes"),
  );

  await fsp.mkdir(path.dirname(targetDbPath), { recursive: true });
  await fsp.mkdir(targetUploadsDir, { recursive: true });

  await fsp.copyFile(backupDbPath, targetDbPath);

  const sourceResumesDir = path.join(sourceDir, "resumes");
  if (fs.existsSync(sourceResumesDir)) {
    for (const file of await fsp.readdir(sourceResumesDir)) {
      if (!file.endsWith(".pdf")) continue;
      const bytes = await fsp.readFile(path.join(sourceResumesDir, file));
      const actualSha = createHash("sha256").update(bytes).digest("hex");
      const expectedSha = manifest.pdfHashes?.[file];
      if (expectedSha && actualSha !== expectedSha) {
        throw new Error(`Backup integrity check failed for ${file}`);
      }
      await fsp.writeFile(path.join(targetUploadsDir, file), bytes);
    }
  }

  // Verify revision links and PDF hashes in the restored SQLite database
  const db = new DatabaseSync(targetDbPath);
  const issues = [];
  let checkedRevisions = 0;
  try {
    const revisions = db
      .prepare(
        `SELECT id, pdfFileKey, pdfSha256 FROM "PreparationRevision" WHERE pdfFileKey != ''`,
      )
      .all();
    for (const rev of revisions) {
      checkedRevisions++;
      const pdfPath = path.join(targetUploadsDir, `${rev.pdfFileKey}.pdf`);
      if (!fs.existsSync(pdfPath)) {
        issues.push(`Missing PDF for revision ${rev.id}: ${rev.pdfFileKey}.pdf`);
        continue;
      }
      const actual = createHash("sha256")
        .update(fs.readFileSync(pdfPath))
        .digest("hex");
      if (rev.pdfSha256 && actual !== rev.pdfSha256) {
        issues.push(`Hash mismatch for revision ${rev.id}`);
      }
    }

    const boundOrphans = db
      .prepare(
        `SELECT o.id FROM "Opportunity" o WHERE o.appliedRevisionId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "PreparationRevision" r WHERE r.id = o.appliedRevisionId)`,
      )
      .all();
    for (const row of boundOrphans) {
      issues.push(`Orphan appliedRevisionId on opportunity ${row.id}`);
    }
  } finally {
    db.close();
  }

  if (issues.length) {
    throw new Error(`Restore verification failed: ${issues.join("; ")}`);
  }

  return {
    restoredDb: targetDbPath,
    restoredUploads: targetUploadsDir,
    checkedRevisions,
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const sourceDir = process.argv[2];
  restoreWorkspace({ sourceDir })
    .then((res) => {
      console.log(
        `Restore verified: ${res.restoredDb} (${res.checkedRevisions} revision PDFs verified). Reconnect Gmail if credentials changed.`,
      );
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
