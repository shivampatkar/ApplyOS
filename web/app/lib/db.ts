import { PrismaClient } from "@prisma/client";

const cache = globalThis as typeof globalThis & { db?: PrismaClient };
export const db = (cache.db ??= new PrismaClient(
  process.env.APPLYOS_DATABASE_URL
    ? { datasources: { db: { url: process.env.APPLYOS_DATABASE_URL } } }
    : undefined,
));

export function apiError(message: string, status = 400) {
  return Response.json({ message }, { status });
}

export function checkOrigin(request: Request): Response | null {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return apiError("Invalid origin", 403);
  }
  return null;
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
}
