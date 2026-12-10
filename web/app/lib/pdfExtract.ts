import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type PdfExtractErrorCode =
  | "INVALID_FILE"
  | "ENCRYPTED_PDF"
  | "CORRUPT_PDF"
  | "EMPTY_OR_SCANNED_PDF";

export class PdfExtractError extends Error {
  code: PdfExtractErrorCode;
  constructor(code: PdfExtractErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export type PdfExtractResult = {
  text: string;
  pageCount: number;
  pages: string[];
};

export async function extractPdfText(
  bytes: Uint8Array | Buffer,
): Promise<PdfExtractResult> {
  if (!bytes || bytes.length < 8) {
    throw new PdfExtractError(
      "INVALID_FILE",
      "The file is empty or too small to be a PDF. Enter your details manually or upload a valid PDF.",
    );
  }
  const header = Buffer.from(bytes.subarray(0, 5)).toString("ascii");
  if (header !== "%PDF-") {
    throw new PdfExtractError(
      "INVALID_FILE",
      "This file is not a valid PDF (%PDF- header missing). Enter your details manually or pick a PDF file.",
    );
  }

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  try {
    const candidates = [
      path.resolve(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"),
      path.resolve(process.cwd(), "web/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"),
    ];
    const workerPath = candidates.find((p) => fs.existsSync(p));
    if (workerPath) {
      pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;
    }
  } catch {
    // Fallback if worker resolution differs in bundled environments.
  }

  let doc: Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;
  try {
    const task = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      verbosity: 0,
      useSystemFonts: true,
    });
    doc = await task.promise;
  } catch (err) {
    const name = (err as { name?: string })?.name || "";
    const msg = (err as { message?: string })?.message || "";
    if (
      name === "PasswordException" ||
      /password|encrypted/i.test(msg)
    ) {
      throw new PdfExtractError(
        "ENCRYPTED_PDF",
        "This PDF is password-protected or encrypted. Unlock it first or enter your profile details manually.",
      );
    }
    throw new PdfExtractError(
      "CORRUPT_PDF",
      "Could not read this PDF file (it may be corrupted or unsupported). Enter your details manually or try another export.",
    );
  }

  try {
    const pages: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = "";
      let lastY: number | null = null;

      for (const rawItem of content.items) {
        const item = rawItem as {
          str?: string;
          hasEOL?: boolean;
          transform?: number[];
        };
        const str = item.str ?? "";
        const y = Array.isArray(item.transform) ? item.transform[5] : null;
        if (
          lastY !== null &&
          y !== null &&
          Math.abs(y - lastY) > 3 &&
          currentLine.trim()
        ) {
          lines.push(currentLine.trim());
          currentLine = "";
        }
        currentLine += (currentLine && str && !currentLine.endsWith(" ") && !str.startsWith(" ") ? " " : "") + str;
        if (item.hasEOL && currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = "";
        }
        if (y !== null) lastY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      pages.push(lines.join("\n"));
    }

    const text = pages.join("\n\n").trim();
    if (!text) {
      throw new PdfExtractError(
        "EMPTY_OR_SCANNED_PDF",
        "No selectable text was found in this PDF (it may be scanned or image-only). Enter your details manually.",
      );
    }

    return {
      text,
      pageCount: doc.numPages,
      pages,
    };
  } finally {
    await doc.destroy();
  }
}
