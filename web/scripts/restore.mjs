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

  if (!manifest.pdfHashes || manifest.pdfCount !== Object.keys(manifest.pdfHashes).length)
    throw new Error("Invalid backup manifest.");
  const parent = path.dirname(targetDbPath);
  await fsp.mkdir(parent, { recursive: true });
  const stage = await fsp.mkdtemp(path.join(parent, ".applyos-restore-"));
  const stagedDb = path.join(stage, "applyos.db");
  const stagedPdfs = path.join(stage, "resumes");
  const added = [];
  try {
    await fsp.copyFile(backupDbPath, stagedDb);
    if (manifest.databaseSha256 && await hashFile(stagedDb) !== manifest.databaseSha256)
      throw new Error("Backup database hash mismatch.");
    await fsp.mkdir(stagedPdfs);
    for (const [file, digest] of Object.entries(manifest.pdfHashes)) {
      if (!/^[a-zA-Z0-9_-]+\.pdf$/.test(file)) throw new Error("Invalid backup filename.");
      const staged = path.join(stagedPdfs, file);
      await fsp.copyFile(path.join(sourceDir, "resumes", file), staged);
      if (await hashFile(staged) !== digest) throw new Error("Backup integrity check failed for " + file);
    }
    const checkedRevisions = verifySnapshot(stagedDb, stagedPdfs);
    if (["-wal","-shm","-journal"].some(suffix => fs.existsSync(targetDbPath + suffix)))
      throw new Error("Stop ApplyOS and close the SQLite database before restoring.");

    // PDFs are immutable. Only install missing files, then atomically swap
    // the database on its own filesystem as the final commit point.
    await fsp.mkdir(targetUploadsDir, { recursive: true });
    for (const [file, digest] of Object.entries(manifest.pdfHashes)) {
      const target = path.join(targetUploadsDir, file);
      if (fs.existsSync(target)) {
        if (await hashFile(target) !== digest) throw new Error("Existing PDF conflicts with backup: " + file);
        continue;
      }
      await fsp.copyFile(path.join(stagedPdfs,file), target, fs.constants.COPYFILE_EXCL);
      added.push(target);
    }
    await fsp.rename(stagedDb, targetDbPath);
    return { restoredDb: targetDbPath, restoredUploads: targetUploadsDir, checkedRevisions };
  } catch (error) {
    await Promise.allSettled(added.map(file => fsp.unlink(file)));
    throw error;
  } finally {
    await fsp.rm(stage, {recursive:true, force:true});
  }
}

async function hashFile(file) {
  return createHash("sha256").update(await fsp.readFile(file)).digest("hex");
}

function verifySnapshot(stagedDb, stagedPdfs) {
  // Verify revision links and PDF hashes in the restored SQLite database
  const db = new DatabaseSync(stagedDb, { readOnly: true });
  const issues = [];
  let checkedRevisions = 0;
  try {
    if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
        db.prepare("PRAGMA foreign_key_check").get()) throw new Error("Backup database failed integrity checks.");
    const revisions = db
      .prepare(
        `SELECT id, pdfFileKey, pdfSha256 FROM "PreparationRevision" WHERE pdfFileKey != ''`,
      )
      .all();
    for (const rev of revisions) {
      checkedRevisions++;
      if (!/^[a-zA-Z0-9_-]+$/.test(rev.pdfFileKey)) throw new Error("Invalid PDF key.");
      const pdfPath = path.join(stagedPdfs, `${rev.pdfFileKey}.pdf`);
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
        `SELECT o.id FROM "Opportunity" o WHERE o.appliedRevisionId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "PreparationRevision" r WHERE r.id = o.appliedRevisionId AND r.opportunityId = o.id)`,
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

  return checkedRevisions;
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
