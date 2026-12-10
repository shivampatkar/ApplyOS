import { apiError, checkOrigin } from "../../lib/db";
import { generateMessages } from "../../lib/messages";
import { renderAndVerifyResumePdf } from "../../lib/pdfRender";
import type { Job, JobAnswerRecord } from "../../model";
import { analyzePreparation } from "../../prepare";
import { normalizeProfile } from "../../profile";

export async function POST(request: Request) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return apiError("Expected JSON");
  }

  const body = await request.json().catch(() => null);
  if (!body || !body.job || !body.profile) {
    return apiError("Invalid sample preview request");
  }

  const job = body.job as Job;
  const profile = normalizeProfile(body.profile);
  const answers = Array.isArray(body.answers)
    ? (body.answers as JobAnswerRecord[])
    : [];
  const analysis = analyzePreparation(job, profile, answers);
  const selection = body.selection ?? analysis.defaultSelection;

  try {
    const rendered = await renderAndVerifyResumePdf({
      profile,
      selection,
      answers,
      gaps: analysis.gaps,
    });
    const messages = generateMessages(job, profile, analysis, answers, {
      hasPdfAttachment: true,
    });
    return Response.json({
      pdfBase64: rendered.pdfBytes.toString("base64"),
      sha256: rendered.sha256,
      extractedText: rendered.extractedText,
      verification: rendered.verification,
      messages,
      selection,
    });
  } catch {
    return apiError("Could not render sample PDF preview.", 500);
  }
}
