import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Worker } from "tesseract.js";

export type PdfExtractErrorCode =
  | "INVALID_FILE"
  | "ENCRYPTED_PDF"
  | "CORRUPT_PDF"
  | "EMPTY_OR_SCANNED_PDF"
  | "OCR_LIMIT";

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
  ocrPages: number;
};

export async function extractPdfText(
  bytes: Uint8Array | Buffer,
  options: { recognizeScans?: boolean } = {},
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

  let worker: Worker | undefined;
  let ocrPages = 0;
  try {
    const pages: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = "";
      let lastY: number | null = null;
      let previousEnd: number | undefined;

      for (const rawItem of content.items) {
        const item = rawItem as {
          str?: string;
          hasEOL?: boolean;
          transform?: number[];
          width?: number;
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
        const x = item.transform?.[4];
        const spaceThreshold = Math.max(0.8, Math.abs(item.transform?.[0] || 10) * 0.12);
        const separated = previousEnd === undefined || x === undefined || x - previousEnd > spaceThreshold;
        if (currentLine && str && separated && !/\s$/.test(currentLine) && !/^\s/.test(str)) currentLine += " ";
        currentLine += str;
        if (x !== undefined && item.width !== undefined) previousEnd = x + item.width;
        if (item.hasEOL && currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = "";
        }
        if (y !== null) lastY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      let text = lines.join("\n");
      // A scan may still have a selectable page number or footer.
      if (options.recognizeScans && text.replace(/\s/g, "").length < 32) {
        if (ocrPages >= 10) {
          throw new PdfExtractError("OCR_LIMIT", "For scanned résumés, import up to ten scanned pages at a time.");
        }
        if (!worker) {
          const { createWorker } = await import("tesseract.js");
          const { default: { langPath } } = await import("@tesseract.js-data/eng");
          worker = await createWorker("eng", 1, { langPath, cacheMethod: "none" });
        }
        ocrPages++;
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(2.5, 2400 / Math.max(size.width, size.height)) });
        const factory = doc.canvasFactory as {
          create(width: number, height: number): { canvas: HTMLCanvasElement & { toBuffer(format: string): Buffer } };
          destroy(target: { canvas: HTMLCanvasElement }): void;
        };
        const target = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
        try {
          await page.render({ canvas: target.canvas, viewport }).promise;
          const recognized = await worker.recognize(target.canvas.toBuffer("image/png"));
          if (recognized.data.text.trim().length > text.trim().length) text = recognized.data.text.trim();
        } finally {
          factory.destroy(target);
        }
      }
      pages.push(text);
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
      ocrPages,
    };
  } finally {
    try { await worker?.terminate(); } finally { await doc.destroy(); }
  }
}
