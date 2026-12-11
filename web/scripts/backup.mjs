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

export async function backupWorkspace(options = {}) {
  const dbPath = path.resolve(
    options.dbPath || path.join(WEB_ROOT, "prisma", "applyos.db"),
  );
  const uploadsDir = path.resolve(
    options.uploadsDir || path.join(WEB_ROOT, "uploads", "resumes"),
  );
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const targetDir = path.resolve(
    options.targetDir || path.join(WEB_ROOT, "..", "backups", `applyos-${stamp}`),
  );

  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database not found at ${dbPath}`);
  }

  await fsp.mkdir(targetDir, { recursive: true });
  const backupDbPath = path.join(targetDir, "applyos.db");

  // Consistent SQLite snapshot using VACUUM INTO (excludes OAuth token*.json & credentials*.json)
  const db = new DatabaseSync(dbPath);
  try {
    const escaped = backupDbPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
  } finally {
    db.close();
  }

  const backupResumesDir = path.join(targetDir, "resumes");
  await fsp.mkdir(backupResumesDir, { recursive: true });
  const pdfHashes = {};

  if (fs.existsSync(uploadsDir)) {
    for (const file of await fsp.readdir(uploadsDir)) {
      if (!file.endsWith(".pdf")) continue;
      const src = path.join(uploadsDir, file);
      const dst = path.join(backupResumesDir, file);
      const bytes = await fsp.readFile(src);
      await fsp.writeFile(dst, bytes);
      pdfHashes[file] = createHash("sha256").update(bytes).digest("hex");
    }
  }

  const manifest = {
    createdAt: new Date().toISOString(),
    database: "applyos.db",
    databaseSha256: createHash("sha256").update(await fsp.readFile(backupDbPath)).digest("hex"),
    pdfCount: Object.keys(pdfHashes).length,
    pdfHashes,
    credentialsExcluded: true,
    note: "OAuth credentials and token*.json are intentionally excluded from backups. Reconnect Gmail after restoring onto a new environment.",
  };
  await fsp.writeFile(
    path.join(targetDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
  );

  return { targetDir, manifest };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const customTarget = process.argv[2];
  backupWorkspace(customTarget ? { targetDir: customTarget } : {})
    .then(({ targetDir, manifest }) => {
      console.log(
        `Backup complete: ${targetDir} (${manifest.pdfCount} PDFs, credentials excluded)`,
      );
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
