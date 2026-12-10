-- CreateTable
CREATE TABLE "GmailAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "emailAddress" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "draftScopeGranted" BOOLEAN NOT NULL DEFAULT false,
    "trackingScopeGranted" BOOLEAN NOT NULL DEFAULT false,
    "historyId" TEXT NOT NULL DEFAULT '',
    "lastSyncedAt" DATETIME,
    "lastSyncError" TEXT NOT NULL DEFAULT '',
    "syncFailureCount" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "GmailDraft" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "opportunityId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "clientRequestId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "subjectSnapshot" TEXT NOT NULL,
    "bodySnapshot" TEXT NOT NULL,
    "attachmentFileKey" TEXT NOT NULL DEFAULT '',
    "attachmentSha256" TEXT NOT NULL DEFAULT '',
    "attachmentFilename" TEXT NOT NULL DEFAULT '',
    "rfcMessageId" TEXT NOT NULL,
    "gmailDraftId" TEXT,
    "gmailMessageId" TEXT NOT NULL DEFAULT '',
    "gmailThreadId" TEXT NOT NULL DEFAULT '',
    "gmailLink" TEXT NOT NULL DEFAULT '',
    "lastError" TEXT NOT NULL DEFAULT '',
    "gmailModifiedAt" DATETIME,
    "sentMessageId" TEXT NOT NULL DEFAULT '',
    "sentAt" DATETIME,
    "sentUncertain" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GmailDraft_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "GmailDraft_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "PreparationRevision" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "GmailDraft_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "GmailAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GmailThreadEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "opportunityId" TEXT,
    "draftId" TEXT,
    "gmailMessageId" TEXT NOT NULL,
    "gmailThreadId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "fromAddress" TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "userOverride" TEXT NOT NULL DEFAULT '',
    "uncertain" BOOLEAN NOT NULL DEFAULT false,
    "attachmentSha256" TEXT NOT NULL DEFAULT '',
    "attachmentChanged" BOOLEAN NOT NULL DEFAULT false,
    "internalDate" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GmailThreadEvent_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "GmailAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "GmailThreadEvent_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "GmailThreadEvent_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "GmailDraft" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "GmailAccount_emailAddress_key" ON "GmailAccount"("emailAddress");

-- CreateIndex
CREATE INDEX "GmailDraft_opportunityId_idx" ON "GmailDraft"("opportunityId");

-- CreateIndex
CREATE INDEX "GmailDraft_accountId_gmailThreadId_idx" ON "GmailDraft"("accountId", "gmailThreadId");

-- CreateIndex
CREATE UNIQUE INDEX "GmailDraft_opportunityId_clientRequestId_key" ON "GmailDraft"("opportunityId", "clientRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "GmailDraft_accountId_gmailDraftId_key" ON "GmailDraft"("accountId", "gmailDraftId");

-- CreateIndex
CREATE INDEX "GmailThreadEvent_opportunityId_idx" ON "GmailThreadEvent"("opportunityId");

-- CreateIndex
CREATE INDEX "GmailThreadEvent_accountId_gmailThreadId_idx" ON "GmailThreadEvent"("accountId", "gmailThreadId");

-- CreateIndex
CREATE UNIQUE INDEX "GmailThreadEvent_accountId_gmailMessageId_key" ON "GmailThreadEvent"("accountId", "gmailMessageId");
