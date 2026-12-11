import { useState } from "react";
import {
  AlertTriangle,
  Info,
  Mail,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from "lucide-react";
import type { DashboardMetrics, GmailAccountSummary } from "./model";

type Props = {
  account: GmailAccountSummary | null;
  credentialsConfigured: boolean;
  metrics: DashboardMetrics;
  demo: boolean;
  busy: boolean;
  autoSync: boolean;
  activeFilter: string;
  onToggleAutoSync: (next: boolean) => void;
  onConnect: (mode: "compose" | "tracking") => void;
  onDisconnect: (accountId: string) => void;
  onSync: (forceFull?: boolean) => void;
  onOpenBatch: () => void;
  onFilterMetric: (filter: string) => void;
  selectedCount: number;
};

export function GmailBar({
  account,
  credentialsConfigured,
  metrics,
  demo,
  busy,
  autoSync,
  activeFilter,
  onToggleAutoSync,
  onConnect,
  onDisconnect,
  onSync,
  onOpenBatch,
  onFilterMetric,
  selectedCount,
}: Props) {
  const [showScopes, setShowScopes] = useState(false);
  const connected = account?.status === "connected";
  const needsReconnect = account?.status === "needs_reconnect";

  return (
    <div className="sheet gmailBar">
      <div className="gmailTop">
        <div className="gmailStatus">
          <span
            className={
              "pill " +
              (connected ? "green" : needsReconnect ? "yellow" : "purple")
            }
          >
            <Mail />
            {demo
              ? "Sample Gmail (simulated)"
              : connected
                ? `Gmail: ${account.emailAddress}`
                : needsReconnect
                  ? `Reconnect required (${account.emailAddress})`
                  : "Gmail disconnected (manual mode active)"}
          </span>
          {account && connected && (
            <span className="scopeBadges">
              <span className="pill blue">
                {account.draftScopeGranted ? "Drafts enabled" : "Drafts off"}
              </span>
              <span
                className={
                  "pill " + (account.trackingScopeGranted ? "green" : "yellow")
                }
              >
                {account.trackingScopeGranted
                  ? "Tracking enabled"
                  : "Tracking off (manual)"}
              </span>
            </span>
          )}
          {account?.lastSyncedAt && (
            <small>
              Last synced:{" "}
              {new Date(account.lastSyncedAt).toLocaleString("en-IN")}
            </small>
          )}
          <button
            type="button"
            className="textAction"
            aria-expanded={showScopes}
            onClick={() => setShowScopes(!showScopes)}
          >
            <Info /> Scope details
          </button>
        </div>

        <div className="gmailActions">
          {!connected && (
            <button
              type="button"
              className="primary"
              disabled={busy || (!credentialsConfigured && !demo)}
              onClick={() => onConnect("compose")}
            >
              <Mail />
              {needsReconnect ? "Reconnect Gmail" : "Connect Gmail (Drafts)"}
            </button>
          )}
          {connected && !account.trackingScopeGranted && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => onConnect("tracking")}
            >
              <ShieldCheck /> Enable mailbox tracking
            </button>
          )}
          {connected && account.trackingScopeGranted && (
            <>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => onSync(false)}
              >
                <RefreshCw /> Sync Gmail
              </button>
              <label className="checkboxRow autoSyncToggle">
                <input
                  type="checkbox"
                  checked={autoSync}
                  disabled={busy}
                  onChange={(e) => onToggleAutoSync(e.target.checked)}
                />
                Auto-sync
              </label>
            </>
          )}
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={onOpenBatch}
          >
            Batch drafts{selectedCount > 0 ? ` (${selectedCount})` : ""}
          </button>
          {connected && (
            <>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => onConnect("compose")}
              >
                Switch account
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => onDisconnect(account.id)}
              >
                <Unplug /> Disconnect
              </button>
            </>
          )}
        </div>
      </div>

      {!credentialsConfigured && !demo && !connected && (
        <p className="warnText">
          OAuth client <code>credentials.json</code> is not configured yet.
          Manual application tracking and mail links work offline; add{" "}
          <code>credentials.json</code> to enable Gmail drafting.
        </p>
      )}

      {account?.lastSyncError && (
        <div className="warnBanner" role="status">
          <AlertTriangle />
          <span>{account.lastSyncError}</span>
          {connected && account.trackingScopeGranted && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => onSync(true)}
            >
              Full resync
            </button>
          )}
        </div>
      )}

      {showScopes && (
        <div className="scopeBox">
          <div>
            <strong>1. Drafts (gmail.compose)</strong> — Requested on Connect
            Gmail. Allows creating, inspecting, and updating drafts only; ApplyOS
            never sends emails automatically.
          </div>
          <div>
            <strong>2. Mailbox tracking (gmail.readonly)</strong> — Separate
            optional consent. Allows matching sent drafts, human replies,
            interviews, rejections, and bounces. Declining keeps full manual
            tracking available.
          </div>
        </div>
      )}

      <div className="metricsStrip" aria-label="Pipeline metrics">
        <button
          type="button"
          className={activeFilter === "Ready" ? "metricChip active" : "metricChip"}
          onClick={() => onFilterMetric("Ready")}
        >
          <span>Remaining</span>
          <strong>{metrics.readyRemaining}</strong>
        </button>
        <button
          type="button"
          className={
            activeFilter === "Needs details" ? "metricChip active" : "metricChip"
          }
          onClick={() => onFilterMetric("Needs details")}
        >
          <span>Unresolved</span>
          <strong>{metrics.needsDetails}</strong>
        </button>
        <div className="metricChip static">
          <span>Email drafts</span>
          <strong>{metrics.emailDrafts}</strong>
        </div>
        <div className="metricChip static">
          <span>Sent emails</span>
          <strong>{metrics.sentEmails}</strong>
        </div>
        <button
          type="button"
          className={
            activeFilter === "Replied" ? "metricChip active" : "metricChip"
          }
          onClick={() => onFilterMetric("Replied")}
        >
          <span>Human replies</span>
          <strong>{metrics.humanReplies}</strong>
        </button>
        <button
          type="button"
          className={
            activeFilter === "Bounces" ? "metricChip active" : "metricChip"
          }
          onClick={() => onFilterMetric("Bounces")}
        >
          <span>Bounces</span>
          <strong>{metrics.bounces}</strong>
        </button>
        <button
          type="button"
          className={
            activeFilter === "Awaiting reply" ? "metricChip active" : "metricChip"
          }
          onClick={() => onFilterMetric("Awaiting reply")}
        >
          <span>Awaiting reply</span>
          <strong>{metrics.awaitingReply}</strong>
        </button>
      </div>
    </div>
  );
}
