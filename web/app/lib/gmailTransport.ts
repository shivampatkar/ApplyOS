export class GmailApiError extends Error {
  status: number;
  code: string;
  retryAfterMs?: number;

  constructor(
    status: number,
    message: string,
    code = "",
    retryAfterMs?: number,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export type GmailHeader = {
  name: string;
  value: string;
};

export type GmailMessagePart = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: {
    attachmentId?: string;
    size?: number;
    data?: string;
  };
  parts?: GmailMessagePart[];
};

export type GmailRawMessage = {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  historyId?: string;
  internalDate?: string;
  payload?: GmailMessagePart;
};

export type GmailDraftResponse = {
  id: string;
  message: GmailRawMessage;
};

export type GmailHistoryRecord = {
  id: string;
  messagesAdded?: Array<{ message: { id: string; threadId: string; labelIds?: string[] } }>;
  labelsAdded?: Array<{ message: { id: string; threadId: string; labelIds?: string[] }; labelIds: string[] }>;
};

export type GmailTransport = {
  getProfile(accessToken: string): Promise<{ emailAddress: string; historyId: string }>;
  createDraft(accessToken: string, rawMime: string): Promise<GmailDraftResponse>;
  getDraft(accessToken: string, draftId: string): Promise<GmailDraftResponse>;
  updateDraft(accessToken: string, draftId: string, rawMime: string): Promise<GmailDraftResponse>;
  listDrafts(
    accessToken: string,
    q?: string,
  ): Promise<{ drafts?: Array<{ id: string; message: { id: string; threadId: string } }> }>;
  listHistory(
    accessToken: string,
    startHistoryId: string,
    pageToken?: string,
  ): Promise<{ history?: GmailHistoryRecord[]; historyId: string; nextPageToken?: string }>;
  listMessages(
    accessToken: string,
    q: string,
    maxResults?: number,
  ): Promise<{ messages?: Array<{ id: string; threadId: string }> }>;
  getMessage(accessToken: string, messageId: string): Promise<GmailRawMessage>;
  getAttachment(accessToken: string, messageId: string, attachmentId: string): Promise<Buffer>;
};

const GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${GMAIL_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    const retryAfter = res.headers.get("retry-after");
    const retryAfterMs = retryAfter && Number.isFinite(Number(retryAfter))
      ? Number(retryAfter) * 1000
      : undefined;
    const errBody = await res.json().catch(() => null);
    const msg =
      errBody?.error?.message || `Gmail API request failed (${res.status})`;
    const code = errBody?.error?.errors?.[0]?.reason || errBody?.error?.status || "";
    throw new GmailApiError(res.status, msg, code, retryAfterMs);
  }

  return (await res.json()) as T;
}

export function createFetchGmailTransport(): GmailTransport {
  return {
    getProfile(accessToken) {
      return gmailFetch(accessToken, "/profile");
    },
    createDraft(accessToken, rawMime) {
      return gmailFetch(accessToken, "/drafts", {
        method: "POST",
        body: JSON.stringify({ message: { raw: rawMime } }),
      });
    },
    getDraft(accessToken, draftId) {
      return gmailFetch(
        accessToken,
        `/drafts/${encodeURIComponent(draftId)}?format=full`,
      );
    },
    updateDraft(accessToken, draftId, rawMime) {
      return gmailFetch(accessToken, `/drafts/${encodeURIComponent(draftId)}`, {
        method: "PUT",
        body: JSON.stringify({ message: { raw: rawMime } }),
      });
    },
    listDrafts(accessToken, q) {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      const qs = params.toString();
      return gmailFetch(accessToken, `/drafts${qs ? `?${qs}` : ""}`);
    },
    listHistory(accessToken, startHistoryId, pageToken) {
      const params = new URLSearchParams({ startHistoryId });
      if (pageToken) params.set("pageToken", pageToken);
      return gmailFetch(accessToken, `/history?${params.toString()}`);
    },
    listMessages(accessToken, q, maxResults = 25) {
      const params = new URLSearchParams({
        q,
        maxResults: String(maxResults),
      });
      return gmailFetch(accessToken, `/messages?${params.toString()}`);
    },
    getMessage(accessToken, messageId) {
      return gmailFetch(
        accessToken,
        `/messages/${encodeURIComponent(messageId)}?format=full`,
      );
    },
    async getAttachment(accessToken, messageId, attachmentId) {
      const data = await gmailFetch<{ data?: string }>(
        accessToken,
        `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      );
      if (!data.data) return Buffer.alloc(0);
      const norm = data.data.replace(/-/g, "+").replace(/_/g, "/");
      return Buffer.from(norm, "base64");
    },
  };
}

export function decodeBase64Url(data: string): Buffer {
  if (!data) return Buffer.alloc(0);
  const norm = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(norm, "base64");
}

export function getHeaderValue(
  headers: GmailHeader[] | undefined,
  name: string,
): string {
  if (!headers) return "";
  const target = name.toLowerCase();
  return headers.find((h) => h.name.toLowerCase() === target)?.value || "";
}

export function extractPlainTextFromPart(part?: GmailMessagePart): string {
  if (!part) return "";
  if (part.mimeType === "text/plain" && part.body?.data) {
    return decodeBase64Url(part.body.data).toString("utf8");
  }
  if (part.parts?.length) {
    for (const child of part.parts) {
      const found = extractPlainTextFromPart(child);
      if (found) return found;
    }
  }
  if (part.body?.data && (!part.mimeType || part.mimeType.startsWith("text/"))) {
    return decodeBase64Url(part.body.data).toString("utf8");
  }
  return "";
}

export function collectAttachments(part?: GmailMessagePart): Array<{
  filename: string;
  mimeType: string;
  attachmentId?: string;
  data?: string;
}> {
  if (!part) return [];
  const out: Array<{
    filename: string;
    mimeType: string;
    attachmentId?: string;
    data?: string;
  }> = [];
  if (part.filename) {
    out.push({
      filename: part.filename,
      mimeType: part.mimeType || "application/octet-stream",
      attachmentId: part.body?.attachmentId,
      data: part.body?.data,
    });
  }
  if (part.parts) {
    for (const child of part.parts) {
      out.push(...collectAttachments(child));
    }
  }
  return out;
}
