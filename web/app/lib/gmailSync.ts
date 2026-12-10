import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "./db.ts";
import {
  getValidAccessTokenForAccount,
  type OAuthClientConfig,
  type TokenRefreshFn,
} from "./gmailAuth.ts";
import {
  collectAttachments,
  createFetchGmailTransport,
  decodeBase64Url,
  extractPlainTextFromPart,
  getHeaderValue,
  GmailApiError,
  type GmailRawMessage,
  type GmailTransport,
} from "./gmailTransport.ts";
import {
  effectiveEventClass,
  isHumanReplyClass,
  type GmailThreadEventClassification,
} from "../model.ts";

function parseEmailAddress(header: string): string {
  const match = header.match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i);
  return match ? match[0].toLowerCase() : header.trim().toLowerCase();
}

function normalizeSubject(subject: string): string {
  return subject
    .replace(/^(?:re|fwd?)\s*:\s*/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function classifyIncomingMessage(
  msg: GmailRawMessage,
  accountEmail: string,
): {
  classification: GmailThreadEventClassification;
  direction: "outgoing" | "incoming";
  uncertain: boolean;
  fromAddress: string;
  toAddress: string;
  subject: string;
  bodyText: string;
} {
  const headers = msg.payload?.headers;
  const fromRaw = getHeaderValue(headers, "From");
  const toRaw = getHeaderValue(headers, "To");
  const subject = getHeaderValue(headers, "Subject");
  const autoSubmitted = getHeaderValue(headers, "Auto-Submitted").toLowerCase();
  const precedence = getHeaderValue(headers, "Precedence").toLowerCase();
  const fromAddress = parseEmailAddress(fromRaw);
  const toAddress = parseEmailAddress(toRaw);
  const bodyText = extractPlainTextFromPart(msg.payload) || msg.snippet || "";
  const combined = `${subject}\n${bodyText}`;

  const isSentLabel = msg.labelIds?.includes("SENT") ?? false;
  if (
    isSentLabel ||
    (fromAddress && fromAddress === accountEmail.toLowerCase())
  ) {
    return {
      classification: "self_outgoing",
      direction: "outgoing",
      uncertain: false,
      fromAddress,
      toAddress,
      subject,
      bodyText,
    };
  }

  // 1. Bounce / delivery failure
  if (
    /^(?:mailer-daemon|postmaster)@/i.test(fromAddress) ||
    /delivery\s+status\s+notification|address\s+not\s+found|undelivered\s+mail|message\s+blocked|550[\s-]5\.1\.1|recipient\s+address\s+rejected/i.test(
      combined,
    )
  ) {
    return {
      classification: "bounce",
      direction: "incoming",
      uncertain: false,
      fromAddress,
      toAddress,
      subject,
      bodyText,
    };
  }

  // 2. Out of office (OOO)
  const hasAutoHeader =
    (autoSubmitted && autoSubmitted !== "no") ||
    /auto_reply|bulk|list/i.test(precedence);
  if (
    /\b(?:out\s+of\s+(?:the\s+)?office|automatic\s+reply|on\s+vacation|away\s+from\s+(?:my\s+)?email|oof)\b/i.test(
      combined,
    ) &&
    (hasAutoHeader || /^(?:automatic\s+reply|out\s+of\s+office)\b/i.test(subject))
  ) {
    return {
      classification: "ooo",
      direction: "incoming",
      uncertain: false,
      fromAddress,
      toAddress,
      subject,
      bodyText,
    };
  }

  // 3. Automated acknowledgement
  const isNoReply = /^(?:no-?reply|donotreply|do-not-reply|notifications?)@/i.test(
    fromAddress,
  );
  if (
    (hasAutoHeader || isNoReply) &&
    /\b(?:thank\s+you\s+for\s+applying|we\s+(?:have\s+)?received\s+your\s+application|application\s+(?:has\s+been\s+)?received|confirmation\s+of\s+your\s+application|submitted\s+successfully)\b/i.test(
      combined,
    )
  ) {
    return {
      classification: "auto_ack",
      direction: "incoming",
      uncertain: false,
      fromAddress,
      toAddress,
      subject,
      bodyText,
    };
  }
  if (
    hasAutoHeader &&
    !/\b(interview|schedule|call|unfortunately|move\s+forward)\b/i.test(combined)
  ) {
    return {
      classification: "auto_ack",
      direction: "incoming",
      uncertain: true,
      fromAddress,
      toAddress,
      subject,
      bodyText,
    };
  }

  // 4. Interview invitation
  if (
    /\b(?:interview|schedule\s+a\s+(?:call|chat|meeting)|book\s+a\s+(?:slot|time)|calendly|google\s+meet|zoom\s+link|technical\s+round|assessment|shortlisted)\b/i.test(
      combined,
    )
  ) {
    return {
      classification: "interview",
      direction: "incoming",
      uncertain: isNoReply,
      fromAddress,
      toAddress,
      subject,
      bodyText,
    };
  }

  // 5. Human rejection (counts as a reply!)
  if (
    /\b(?:unfortunately|not\s+moving\s+forward|other\s+candidates|position\s+has\s+been\s+filled|regret\s+to\s+inform|not\s+a\s+(?:good\s+)?fit|decided\s+not\s+to\s+proceed)\b/i.test(
      combined,
    )
  ) {
    return {
      classification: "rejection",
      direction: "incoming",
      uncertain: isNoReply,
      fromAddress,
      toAddress,
      subject,
      bodyText,
    };
  }

  // 6. General human reply
  return {
    classification: "human_reply",
    direction: "incoming",
    uncertain: isNoReply || bodyText.trim().length < 8,
    fromAddress,
    toAddress,
    subject,
    bodyText,
  };
}

export async function recomputeOpportunityFromEvents(
  tx: Prisma.TransactionClient,
  opportunityId: string,
) {
  const opp = await tx.opportunity.findUnique({
    where: { id: opportunityId },
    include: {
      events: true,
      threadEvents: { orderBy: { internalDate: "asc" } },
      drafts: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!opp) return;

  const hasHumanReply = opp.threadEvents.some((e) =>
    isHumanReplyClass(effectiveEventClass(e as never)),
  );
  const sentDraft = opp.drafts.find((d) => d.status === "sent");

  if (hasHumanReply && opp.status !== "Replied") {
    await tx.opportunity.update({
      where: { id: opp.id },
      data: {
        status: "Replied",
        appliedRevisionId: opp.appliedRevisionId || sentDraft?.revisionId || null,
        version: { increment: 1 },
        events: { create: { label: "Human reply detected in Gmail" } },
      },
    });
  } else if (
    !hasHumanReply &&
    opp.status === "Replied" &&
    opp.threadEvents.some((e) => e.userOverride !== "")
  ) {
    // Only revert Replied -> Applied if the user explicitly overrode a reply classification
    await tx.opportunity.update({
      where: { id: opp.id },
      data: {
        status: "Applied",
        version: { increment: 1 },
        events: { create: { label: "Updated reply classification" } },
      },
    });
  }
}

export async function reconcileGmailAccount(params: {
  accountId: string;
  forceFullResync?: boolean;
  respectBackoff?: boolean;
  transport?: GmailTransport;
  refreshFn?: TokenRefreshFn;
  clientLoader?: () => Promise<OAuthClientConfig | null>;
}) {
  const transport = params.transport ?? createFetchGmailTransport();
  const account = await db.gmailAccount.findUnique({
    where: { id: params.accountId },
  });
  if (!account) {
    throw new GmailApiError(404, "Gmail account not found.");
  }
  if (account.status !== "connected") {
    return {
      synced: false,
      skippedReason: "Account is not connected.",
      processedMessages: 0,
      sentConfirmed: 0,
      repliesDetected: 0,
      bouncesDetected: 0,
    };
  }
  if (!account.trackingScopeGranted) {
    return {
      synced: false,
      skippedReason: "Mailbox tracking permission was not granted.",
      processedMessages: 0,
      sentConfirmed: 0,
      repliesDetected: 0,
      bouncesDetected: 0,
    };
  }
  if (
    params.respectBackoff &&
    account.nextRetryAt &&
    account.nextRetryAt.getTime() > Date.now()
  ) {
    return {
      synced: false,
      skippedReason: "Waiting for retry backoff window.",
      processedMessages: 0,
      sentConfirmed: 0,
      repliesDetected: 0,
      bouncesDetected: 0,
    };
  }

  let accessToken: string;
  try {
    accessToken = await getValidAccessTokenForAccount(account, {
      refreshFn: params.refreshFn,
      clientLoader: params.clientLoader,
    });
  } catch (err) {
    return {
      synced: false,
      skippedReason: err instanceof Error ? err.message : "Authentication required.",
      processedMessages: 0,
      sentConfirmed: 0,
      repliesDetected: 0,
      bouncesDetected: 0,
    };
  }

  try {
    const profile = await transport.getProfile(accessToken);
    const messageIds = new Set<string>();
    let usedFullResync = Boolean(params.forceFullResync || !account.historyId);

    if (!usedFullResync && account.historyId) {
      try {
        let pageToken: string | undefined;
        do {
          const hist = await transport.listHistory(
            accessToken,
            account.historyId,
            pageToken,
          );
          for (const rec of hist.history || []) {
            for (const m of rec.messagesAdded || []) messageIds.add(m.message.id);
            for (const l of rec.labelsAdded || []) messageIds.add(l.message.id);
          }
          pageToken = hist.nextPageToken;
        } while (pageToken);
      } catch (err) {
        if (err instanceof GmailApiError && err.status === 404) {
          usedFullResync = true;
        } else {
          throw err;
        }
      }
    }

    if (usedFullResync) {
      const drafts = await db.gmailDraft.findMany({
        where: { accountId: account.id },
        select: { recipient: true, gmailThreadId: true, rfcMessageId: true },
      });
      const sentList = await transport.listMessages(accessToken, "in:sent", 30);
      for (const m of sentList.messages || []) messageIds.add(m.id);

      const inboxList = await transport.listMessages(
        accessToken,
        "in:inbox OR from:mailer-daemon OR from:postmaster",
        30,
      );
      for (const m of inboxList.messages || []) messageIds.add(m.id);

      const recipients = [...new Set(drafts.map((d) => d.recipient).filter(Boolean))].slice(0, 15);
      for (const recipient of recipients) {
        const rel = await transport.listMessages(
          accessToken,
          `to:${recipient} OR from:${recipient}`,
          10,
        );
        for (const m of rel.messages || []) messageIds.add(m.id);
      }
    }

    const rawMessages: GmailRawMessage[] = [];
    for (const id of messageIds) {
      try {
        const msg = await transport.getMessage(accessToken, id);
        if (!msg.labelIds?.includes("DRAFT")) {
          rawMessages.push(msg);
        }
      } catch (err) {
        if (err instanceof GmailApiError && err.status === 404) continue;
        throw err;
      }
    }

    rawMessages.sort(
      (a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0),
    );

    let processedMessages = 0;
    let sentConfirmed = 0;
    let repliesDetected = 0;
    let bouncesDetected = 0;

    for (const msg of rawMessages) {
      const existingEvent = await db.gmailThreadEvent.findUnique({
        where: {
          accountId_gmailMessageId: {
            accountId: account.id,
            gmailMessageId: msg.id,
          },
        },
      });
      if (existingEvent) continue;

      const parsed = classifyIncomingMessage(msg, account.emailAddress);
      const internalDate = new Date(
        Number(msg.internalDate || Date.now()),
      );
      const headers = msg.payload?.headers;
      const keyHeader = getHeaderValue(headers, "X-ApplyOS-Draft-Key");
      const msgIdHeader = getHeaderValue(headers, "Message-ID");
      const inReplyToHeader = getHeaderValue(headers, "In-Reply-To");

      if (parsed.direction === "outgoing") {
        const candidateDrafts = await db.gmailDraft.findMany({
          where: {
            accountId: account.id,
            status: { in: ["drafted", "creating", "needs_review", "deleted_remote"] },
          },
          orderBy: { createdAt: "desc" },
        });

        let matchedDraft = candidateDrafts.find(
          (d) =>
            (keyHeader && d.id === keyHeader) ||
            (msgIdHeader && msgIdHeader.includes(d.rfcMessageId)),
        );
        let uncertain = false;

        if (!matchedDraft) {
          matchedDraft = candidateDrafts.find(
            (d) =>
              d.gmailThreadId &&
              msg.threadId === d.gmailThreadId &&
              parsed.toAddress.includes(d.recipient.toLowerCase()),
          );
        }
        if (!matchedDraft) {
          const normSubj = normalizeSubject(parsed.subject);
          const heuristicMatches = candidateDrafts.filter(
            (d) =>
              parsed.toAddress.includes(d.recipient.toLowerCase()) &&
              normalizeSubject(d.subjectSnapshot) === normSubj &&
              internalDate.getTime() >= d.createdAt.getTime() - 60_000,
          );
          if (heuristicMatches.length === 1) {
            matchedDraft = heuristicMatches[0];
            uncertain = true;
          } else if (heuristicMatches.length > 1) {
            matchedDraft = heuristicMatches[0];
            uncertain = true;
          }
        }

        if (!matchedDraft) {
          // Record unrelated outgoing mail idempotently so we don't rescan it
          await db.gmailThreadEvent
            .create({
              data: {
                id: randomUUID(),
                accountId: account.id,
                gmailMessageId: msg.id,
                gmailThreadId: msg.threadId,
                direction: "outgoing",
                fromAddress: parsed.fromAddress,
                toAddress: parsed.toAddress,
                subject: parsed.subject.slice(0, 300),
                snippet: (msg.snippet || "").slice(0, 400),
                classification: "self_outgoing",
                internalDate,
              },
            })
            .catch(() => {});
          continue;
        }

        let attachmentSha256 = "";
        let attachmentChanged = false;
        const pdfAtts = collectAttachments(msg.payload).filter((a) =>
          a.mimeType.includes("pdf") || a.filename.toLowerCase().endsWith(".pdf"),
        );
        if (matchedDraft.attachmentSha256) {
          if (pdfAtts.length === 0) {
            attachmentChanged = true;
            uncertain = true;
          } else {
            const firstPdf = pdfAtts[0];
            let attBytes: Buffer | null = null;
            if (firstPdf.data) {
              attBytes = decodeBase64Url(firstPdf.data);
            } else if (firstPdf.attachmentId) {
              attBytes = await transport
                .getAttachment(accessToken, msg.id, firstPdf.attachmentId)
                .catch(() => null);
            }
            if (attBytes && attBytes.length > 0) {
              attachmentSha256 = createHash("sha256").update(attBytes).digest("hex");
              if (attachmentSha256 !== matchedDraft.attachmentSha256) {
                attachmentChanged = true;
                uncertain = true;
              }
            }
          }
        }
        if (
          normalizeSubject(parsed.subject) !==
          normalizeSubject(matchedDraft.subjectSnapshot)
        ) {
          uncertain = true;
        }

        await db.$transaction(async (tx) => {
          await tx.gmailThreadEvent.create({
            data: {
              id: randomUUID(),
              accountId: account.id,
              opportunityId: matchedDraft!.opportunityId,
              draftId: matchedDraft!.id,
              gmailMessageId: msg.id,
              gmailThreadId: msg.threadId,
              direction: "outgoing",
              fromAddress: parsed.fromAddress,
              toAddress: parsed.toAddress,
              subject: parsed.subject.slice(0, 300),
              snippet: (msg.snippet || "").slice(0, 400),
              classification: uncertain ? "sent_uncertain" : "sent_confirmed",
              uncertain,
              attachmentSha256,
              attachmentChanged,
              internalDate,
            },
          });

          await tx.gmailDraft.update({
            where: { id: matchedDraft!.id },
            data: {
              status: "sent",
              sentMessageId: msg.id,
              gmailThreadId: msg.threadId,
              sentAt: internalDate,
              sentUncertain: uncertain,
            },
          });

          const opp = await tx.opportunity.findUnique({
            where: { id: matchedDraft!.opportunityId },
          });
          if (opp && !["Applied", "Replied"].includes(opp.status)) {
            const rev = await tx.preparationRevision.findUnique({
              where: { id: matchedDraft!.revisionId },
              select: { id: true, firstSubmittedAt: true },
            });
            if (rev && !rev.firstSubmittedAt) {
              await tx.preparationRevision.update({
                where: { id: rev.id },
                data: { firstSubmittedAt: internalDate },
              });
            }
            await tx.opportunity.update({
              where: { id: opp.id },
              data: {
                status: "Applied",
                appliedRevisionId: matchedDraft!.revisionId,
                version: { increment: 1 },
                events: {
                  create: {
                    label: uncertain
                      ? "Confirmed sent in Gmail (needs review)"
                      : "Confirmed sent in Gmail",
                  },
                },
              },
            });
          }
        });
        processedMessages++;
        sentConfirmed++;
        continue;
      }

      // Incoming message: match to an Opportunity via threadId, In-Reply-To, or recipient/sender
      let linkedDraft = await db.gmailDraft.findFirst({
        where: {
          accountId: account.id,
          gmailThreadId: msg.threadId,
        },
        orderBy: { createdAt: "desc" },
      });
      if (!linkedDraft && inReplyToHeader) {
        linkedDraft = await db.gmailDraft.findFirst({
          where: {
            accountId: account.id,
            rfcMessageId: inReplyToHeader.replace(/[<>]/g, ""),
          },
        });
      }

      let opportunityId = linkedDraft?.opportunityId ?? null;
      if (!opportunityId && parsed.classification === "bounce") {
        // Bounces often start a new thread from mailer-daemon referencing recipient email in body
        const allSentDrafts = await db.gmailDraft.findMany({
          where: { accountId: account.id, status: { in: ["sent", "drafted"] } },
          orderBy: { createdAt: "desc" },
        });
        const bounceMatch = allSentDrafts.find((d) =>
          parsed.bodyText.toLowerCase().includes(d.recipient.toLowerCase()),
        );
        if (bounceMatch) {
          linkedDraft = bounceMatch;
          opportunityId = bounceMatch.opportunityId;
        }
      }

      if (!opportunityId) {
        await db.gmailThreadEvent
          .create({
            data: {
              id: randomUUID(),
              accountId: account.id,
              gmailMessageId: msg.id,
              gmailThreadId: msg.threadId,
              direction: "incoming",
              fromAddress: parsed.fromAddress,
              toAddress: parsed.toAddress,
              subject: parsed.subject.slice(0, 300),
              snippet: (msg.snippet || "").slice(0, 400),
              classification: "unmatched",
              internalDate,
            },
          })
          .catch(() => {});
        continue;
      }

      await db.$transaction(async (tx) => {
        await tx.gmailThreadEvent.create({
          data: {
            id: randomUUID(),
            accountId: account.id,
            opportunityId,
            draftId: linkedDraft?.id ?? null,
            gmailMessageId: msg.id,
            gmailThreadId: msg.threadId,
            direction: "incoming",
            fromAddress: parsed.fromAddress,
            toAddress: parsed.toAddress,
            subject: parsed.subject.slice(0, 300),
            snippet: (msg.snippet || "").slice(0, 400),
            classification: parsed.classification,
            uncertain: parsed.uncertain,
            internalDate,
          },
        });

        if (parsed.classification === "bounce") {
          await tx.event.create({
            data: {
              opportunityId: opportunityId!,
              label: "Delivery bounce detected",
            },
          });
        } else if (parsed.classification === "auto_ack") {
          await tx.event.create({
            data: {
              opportunityId: opportunityId!,
              label: "Automated acknowledgement received",
            },
          });
        } else if (parsed.classification === "ooo") {
          await tx.event.create({
            data: {
              opportunityId: opportunityId!,
              label: "Out-of-office reply received",
            },
          });
        } else if (isHumanReplyClass(parsed.classification)) {
          await recomputeOpportunityFromEvents(tx, opportunityId!);
        }
      });

      processedMessages++;
      if (parsed.classification === "bounce") bouncesDetected++;
      if (isHumanReplyClass(parsed.classification)) repliesDetected++;
    }

    // Check remaining drafted items to detect remote deletions cleanly (never assuming sent)
    const remainingDrafts = await db.gmailDraft.findMany({
      where: {
        accountId: account.id,
        status: "drafted",
        gmailDraftId: { not: null },
      },
    });
    for (const d of remainingDrafts) {
      if (!d.gmailDraftId) continue;
      try {
        await transport.getDraft(accessToken, d.gmailDraftId);
      } catch (err) {
        if (err instanceof GmailApiError && err.status === 404) {
          await db.$transaction(async (tx) => {
            await tx.gmailDraft.update({
              where: { id: d.id },
              data: {
                status: "deleted_remote",
                lastError:
                  "Draft no longer exists in Gmail and no sent message matched.",
              },
            });
            await tx.event.create({
              data: {
                opportunityId: d.opportunityId,
                label: "Gmail draft removed (kept pending)",
              },
            });
          });
        }
      }
    }

    await db.gmailAccount.update({
      where: { id: account.id },
      data: {
        historyId: profile.historyId || account.historyId,
        lastSyncedAt: new Date(),
        lastSyncError: "",
        syncFailureCount: 0,
        nextRetryAt: null,
      },
    });

    return {
      synced: true,
      processedMessages,
      sentConfirmed,
      repliesDetected,
      bouncesDetected,
      historyId: profile.historyId || account.historyId,
    };
  } catch (err) {
    const isAuthError =
      err instanceof GmailApiError && (err.status === 401 || err.status === 403);
    const nextFailures = account.syncFailureCount + 1;
    const backoffMs =
      err instanceof GmailApiError && err.retryAfterMs
        ? Math.min(err.retryAfterMs, 60 * 60_000)
        : Math.min(60 * 60_000, 30_000 * 2 ** Math.min(nextFailures - 1, 6));
    const msg =
      err instanceof Error ? err.message : "Gmail sync failed. Check network and retry.";

    await db.gmailAccount.update({
      where: { id: account.id },
      data: {
        status: isAuthError && err.status === 401 ? "needs_reconnect" : account.status,
        trackingScopeGranted:
          isAuthError && err.status === 403 ? false : account.trackingScopeGranted,
        syncFailureCount: nextFailures,
        lastSyncError: msg,
        nextRetryAt: isAuthError ? null : new Date(Date.now() + backoffMs),
      },
    });

    return {
      synced: false,
      skippedReason: msg,
      processedMessages: 0,
      sentConfirmed: 0,
      repliesDetected: 0,
      bouncesDetected: 0,
    };
  }
}
