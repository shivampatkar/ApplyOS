import { db } from "./db.ts";
import { reconcileGmailAccount } from "./gmailSync.ts";

export async function syncEnabledAccounts(sync = reconcileGmailAccount) {
  const accounts = await db.gmailAccount.findMany({
    where: { autoSync: true, status: "connected", trackingScopeGranted: true },
    select: { id: true },
  });
  for (const account of accounts) {
    await sync({ accountId: account.id, respectBackoff: true });
  }
}

export function startGmailWorker() {
  const state = globalThis as typeof globalThis & { gmailTimer?: NodeJS.Timeout };
  if (state.gmailTimer) return;
  async function tick() {
    try {
      await syncEnabledAccounts();
    } catch {
      console.error("ApplyOS could not run Gmail sync. Check the local database and migrations.");
    } finally {
      state.gmailTimer = setTimeout(tick, 60_000);
      state.gmailTimer.unref();
    }
  }
  state.gmailTimer = setTimeout(tick, 60_000);
  state.gmailTimer.unref();
}
