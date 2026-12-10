import { Prisma } from "@prisma/client";
import { apiError, checkOrigin, db } from "../../lib/db";
import {
  emptyProfile,
  normalizeProfile,
  validateProfile,
} from "../../profile";

const PROFILE_ID = "default";

export async function GET() {
  const row = await db.profile.findUnique({ where: { id: PROFILE_ID } });
  if (!row) {
    return Response.json(
      {
        id: PROFILE_ID,
        version: 0,
        data: emptyProfile(),
        updatedAt: "",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  let parsed = emptyProfile();
  try {
    parsed = normalizeProfile(JSON.parse(row.data));
  } catch {
    parsed = emptyProfile();
  }
  return Response.json(
    {
      id: row.id,
      version: row.version,
      data: parsed,
      updatedAt: row.updatedAt.toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const badOrigin = checkOrigin(request);
  if (badOrigin) return badOrigin;
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return apiError("Expected JSON");
  }
  const body = await request.json().catch(() => null);
  if (
    !body ||
    !Number.isSafeInteger(body.version) ||
    body.version < 0 ||
    !body.data ||
    typeof body.data !== "object"
  ) {
    return apiError("Invalid profile payload");
  }

  const normalized = normalizeProfile(body.data);
  const problem = validateProfile(normalized);
  if (problem) return apiError(problem);
  const serialized = JSON.stringify(normalized);

  try {
    if (body.version === 0) {
      const existing = await db.profile.findUnique({
        where: { id: PROFILE_ID },
      });
      if (existing) {
        return apiError(
          "Your profile changed in another tab. Refresh to view it.",
          409,
        );
      }
      const created = await db.profile.create({
        data: { id: PROFILE_ID, data: serialized, version: 1 },
      });
      return Response.json({
        id: created.id,
        version: created.version,
        data: normalized,
        updatedAt: created.updatedAt.toISOString(),
      });
    }

    const updated = await db.profile.update({
      where: { id: PROFILE_ID, version: body.version },
      data: { data: serialized, version: { increment: 1 } },
    });
    return Response.json({
      id: updated.id,
      version: updated.version,
      data: normalized,
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2025", "P2002"].includes(e.code)
    ) {
      return apiError(
        "Your profile changed in another tab. Refresh to view it.",
        409,
      );
    }
    return apiError("Could not save profile. Please retry.", 503);
  }
}
