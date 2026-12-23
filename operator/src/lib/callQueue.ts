// King (2026-12-22): operator accepts + delivers; in any order state
// the panel shows a call button that opens the phone SIM dialer
// (tel:) so the call works offline. Every tap must still reach admin as
// an alert, so the audit report is QUEUED in localStorage first and
// flushed with retries until the server confirms — an offline tap on the
// road is reported as soon as internet returns.
import { api } from "@/lib/api";

const QUEUE_KEY = "firoza-call-queue-v1";
const MAX_QUEUE = 50;

export interface QueuedCallAudit {
  id: string;
  orderId: string;
  at: number; // epoch ms when the call button was tapped
  attempts: number;
}

function readQueue(): QueuedCallAudit[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(x => x && x.orderId) : [];
  } catch { return []; }
}
function writeQueue(q: QueuedCallAudit[]) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-MAX_QUEUE))); } catch {}
}

let flushing = false;
let retryTimer: any = null;

export async function flushCallQueue(): Promise<void> {
  if (flushing || typeof window === "undefined") return;
  if (!localStorage.getItem("firoza-admin-token")) return; // flush after next login
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const queue = readQueue();
  if (!queue.length) return;
  flushing = true;
  try {
    const remaining: QueuedCallAudit[] = [];
    for (const item of queue) {
      try {
        // Server records the audit even if the order is already Delivered
        // by flush time (it just returns no number then) — 200 = safe drop.
        await api(`/api/admin/orders/${item.orderId}/call`, {
          method: "POST",
          body: JSON.stringify({ at: item.at, auditId: item.id, queued: item.attempts > 0 || Date.now() - item.at > 60_000 }),
          keepalive: true,
        });
      } catch {
        // Cap retries: a permanently failing item (e.g. order deleted)
        // must not retry every 30s forever. ~20 attempts over retries
        // plus the periodic flusher covers long offline periods.
        if (item.attempts < 20 && Date.now() - item.at < 7 * 24 * 3600_000)
          remaining.push({ ...item, attempts: item.attempts + 1 });
      }
    }
    writeQueue(remaining);
    if (remaining.length) scheduleRetry();
  } finally {
    flushing = false;
  }
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = null; void flushCallQueue(); }, 5_000);
}

// Called on the call-button tap, before the dialer opens. Never blocks
// the call: queue first, flush in the background.
export function enqueueCallAudit(orderId: string, at = Date.now()) {
  const queue = readQueue();
  queue.push({ id: `${at}-${Math.random().toString(36).slice(2, 8)}`, orderId, at, attempts: 0 });
  writeQueue(queue);
  void flushCallQueue();
  scheduleRetry();
}

// Call once from the Shell (any page): flush on load, on coming back
// online, on tab becoming visible, and periodically while items remain.
export function startCallQueueFlusher() {
  if (typeof window === "undefined") return () => {};
  void flushCallQueue();
  const onOnline = () => void flushCallQueue();
  const onVis = () => { if (!document.hidden) void flushCallQueue(); };
  const onFocus = () => void flushCallQueue();
  window.addEventListener("online", onOnline);
  window.addEventListener("focus", onFocus);
  window.addEventListener("pageshow", onFocus); // back from SIM dialer
  document.addEventListener("visibilitychange", onVis);
  const iv = setInterval(() => { if (readQueue().length) void flushCallQueue(); }, 15_000);
  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("pageshow", onFocus);
    document.removeEventListener("visibilitychange", onVis);
    clearInterval(iv);
  };
}
