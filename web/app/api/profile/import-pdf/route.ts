import { apiError, checkOrigin, db } from "../../../lib/db";
import { extractPdfText, PdfExtractError } from "../../../lib/pdfExtract";
import {
  diffProfileImport,
  emptyProfile,
  normalizeProfile,
  parseResumeTextToProfile,
} from "../../../profile";

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return apiError("Choose a PDF file to import.");
  }
  if (file.size === 0) {
    return apiError("The selected file is empty. Enter your details manually or pick another PDF.", 422);
  }
  if (file.size > MAX_BYTES) {
    return apiError("PDF file is too large (5 MB limit).", 413);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  try {
    const extracted = await extractPdfText(buffer, { recognizeScans: true });
    const proposed = parseResumeTextToProfile(extracted.text);

    const existingRow = await db.profile.findUnique({ where: { id: "default" } });
    let existing = emptyProfile();
    if (existingRow) {
      try {
        existing = normalizeProfile(JSON.parse(existingRow.data));
      } catch {
        existing = emptyProfile();
      }
    }

    const existingJson = form?.get("existingProfile");
    if (typeof existingJson === "string" && existingJson.trim()) {
      try {
        existing = normalizeProfile(JSON.parse(existingJson));
      } catch {
        // Ignore malformed optional client override and use DB state.
      }
    }

    const diff = diffProfileImport(existing, proposed);
    return Response.json({
      extractedText: extracted.text,
      pageCount: extracted.pageCount,
      ocrPages: extracted.ocrPages,
      proposed,
      diff,
    });
  } catch (err) {
    if (err instanceof PdfExtractError) {
      return Response.json(
        { code: err.code, message: err.message },
        { status: 422 },
      );
    }
    return apiError(
      "Could not parse this PDF locally. You can still enter your profile manually.",
      422,
    );
  }
}
