-- AlterTable
ALTER TABLE "PreparationRevision" ADD COLUMN "firstSubmittedAt" DATETIME;

-- Backfill revisions currently bound to submitted opportunities using the earliest matching submission event
UPDATE "PreparationRevision"
SET "firstSubmittedAt" = COALESCE(
  (
    SELECT MIN("Event"."createdAt")
    FROM "Event"
    WHERE "Event"."opportunityId" = "PreparationRevision"."opportunityId"
      AND "Event"."label" = 'Marked applied'
      AND "Event"."createdAt" >= "PreparationRevision"."createdAt"
  ),
  CURRENT_TIMESTAMP
)
WHERE "id" IN (
  SELECT "appliedRevisionId"
  FROM "Opportunity"
  WHERE "appliedRevisionId" IS NOT NULL
);
