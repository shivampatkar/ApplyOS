-- AlterTable
ALTER TABLE "Opportunity" ADD COLUMN "appliedRevisionId" TEXT;

-- CreateTable
CREATE TABLE "Profile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "data" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "JobAnswer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "opportunityId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JobAnswer_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PreparationRevision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "opportunityId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "roleSnapshot" TEXT NOT NULL,
    "channelSnapshot" TEXT NOT NULL,
    "profileSnapshot" TEXT NOT NULL,
    "answersSnapshot" TEXT NOT NULL,
    "selectionSnapshot" TEXT NOT NULL,
    "checksSnapshot" TEXT NOT NULL,
    "pdfFileKey" TEXT NOT NULL DEFAULT '',
    "pdfSha256" TEXT NOT NULL DEFAULT '',
    "pdfPageCount" INTEGER NOT NULL DEFAULT 0,
    "extractedText" TEXT NOT NULL DEFAULT '',
    "emailSubject" TEXT NOT NULL DEFAULT '',
    "emailBody" TEXT NOT NULL DEFAULT '',
    "emailGeneratedSubject" TEXT NOT NULL DEFAULT '',
    "emailGeneratedBody" TEXT NOT NULL DEFAULT '',
    "emailEdited" BOOLEAN NOT NULL DEFAULT false,
    "dmBody" TEXT NOT NULL DEFAULT '',
    "dmGeneratedBody" TEXT NOT NULL DEFAULT '',
    "dmEdited" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PreparationRevision_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "JobAnswer_opportunityId_idx" ON "JobAnswer"("opportunityId");

-- CreateIndex
CREATE UNIQUE INDEX "JobAnswer_opportunityId_key_key" ON "JobAnswer"("opportunityId", "key");

-- CreateIndex
CREATE INDEX "PreparationRevision_opportunityId_idx" ON "PreparationRevision"("opportunityId");
