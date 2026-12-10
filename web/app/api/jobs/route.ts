import { PrismaClient, Prisma } from "@prisma/client";
import { duplicate } from "../../matching";
import {
  empty,
  validate,
  pendingStatus,
  statuses,
  type Fields,
} from "../../model";

const cache = globalThis as typeof globalThis & { db?: PrismaClient };
const db = (cache.db ??= new PrismaClient());
const include = { events: { orderBy: { id: "desc" as const } } };
const error = (message: string, status = 400) =>
  Response.json({ message }, { status });

export async function GET() {
  const jobs = await db.opportunity.findMany({
    include,
    orderBy: { createdAt: "desc" },
  });
  return Response.json(jobs, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host"))
    return error("Invalid origin", 403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return error("Expected JSON");
  const body = await request.json().catch(() => null);
  if (
    !body ||
    typeof body.id !== "string" ||
    !/^[a-f0-9-]{36}$/.test(body.id) ||
    !Number.isSafeInteger(body.version) ||
    body.version < 0
  )
    return error("Invalid record");
  const fields = { ...empty };
  for (const key of Object.keys(fields) as (keyof Fields)[]) {
    const value = body[key];
    if (
      typeof value !== "string" ||
      value.length > (key === "post" ? 50000 : 2048)
    )
      return error("Check the length of " + key);
    fields[key] = value.trim();
  }
  const problem = validate(fields);
  if (problem) return error(problem);
  const { id, version } = body;
  try {
    if (version === 0) {
      const create = (client: Prisma.TransactionClient) =>
        client.opportunity.create({
          data: {
            id,
            ...fields,
            status: pendingStatus(fields),
            events: {
              create: {
                label:
                  body.imported === true
                    ? "Imported from hiring post"
                    : "Added to queue",
              },
            },
          },
          include,
        });
      if (body.imported === true) {
        const result = await db.$transaction(async (tx) => {
          const existing = await tx.opportunity.findMany({
            select: {
              role: true,
              company: true,
              channel: true,
              destination: true,
              source: true,
              post: true,
              deadline: true,
            },
          });
          if (existing.some((row) => duplicate(fields, row))) return null;
          return create(tx);
        });
        if (!result)
          return error("Already in your workspace. Refresh to see it.", 409);
        return Response.json(result);
      }
      const job = await create(db);
      return Response.json(job);
    }
    const previous = await db.opportunity.findUnique({ where: { id } });
    if (!previous || previous.version !== version)
      return error(
        "This record changed. Refresh to see the latest version.",
        409,
      );
    if (!statuses.includes(body.status) || typeof body.archived !== "boolean")
      return error("Invalid state");
    const status = ["Applied", "Replied"].includes(body.status)
      ? body.status
      : pendingStatus(fields);
    const archived = body.archived;
    let label = "Edited details";
    if (previous.archived !== archived)
      label = archived ? "Archived" : "Restored";
    else if (previous.status !== status)
      label = "Marked " + status.toLowerCase();
    const job = await db.opportunity.update({
      where: { id, version },
      data: {
        ...fields,
        archived,
        status,
        version: { increment: 1 },
        events: { create: { label } },
      },
      include,
    });
    return Response.json(job);
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2025", "P2002"].includes(e.code)
    )
      return error(
        "Already saved or changed in another tab. Refresh to view it.",
        409,
      );
    return error("Could not save. Please retry.", 503);
  }
}
