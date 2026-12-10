import { apiError, db, isUuid } from "../../../../lib/db";
import { readPdfFile } from "../../../../lib/pdfRender";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!isUuid(id)) return apiError("Invalid revision ID");

  const revision = await db.preparationRevision.findUnique({
    where: { id },
    include: { opportunity: { select: { id: true, role: true, company: true } } },
  });
  if (!revision || !revision.pdfFileKey) {
    return apiError("Resume PDF not found for this revision", 404);
  }

  const bytes = await readPdfFile(revision.pdfFileKey);
  if (!bytes) {
    return apiError("Saved PDF file is missing on disk", 404);
  }

  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";
  const log = url.searchParams.get("log") === "1";

  if (download && log) {
    await db.event
      .create({
        data: {
          opportunityId: revision.opportunityId,
          label: `Downloaded resume v${revision.revisionNumber}`,
        },
      })
      .catch(() => {});
  }

  const safeSlug = (revision.roleSnapshot || "resume")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  const filename = `${safeSlug || "resume"}-v${revision.revisionNumber}.pdf`;

  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
