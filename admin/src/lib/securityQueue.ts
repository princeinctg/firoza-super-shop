// King (2026-12-22): "Ss nisi admin kache jai na" — screenshot alert must
// reach admin even if the operator phone is offline / the free server is
// asleep at that moment. Reports are therefore QUEUED in localStorage
// first and flushed with retries until the server confirms receipt.
// A failed fetch no longer loses the alert.
import { api } from "@/lib/api";

const QUEUE_KEY = "firoza-security-queue-v1";
const PENDING_KEY = "firoza-security-pending-interrupt-v1";
const MAX_QUEUE = 20;

export interface QueuedSecurityReport {
  id: string;
  event: string;
  path: string;
  at: number; // epoch ms when the attempt happened (not when delivered)
  attempts: number;
}

function readQueue(): QueuedSecurityReport[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(x => x && x.event) : [];
  } catch { return []; }
}
function writeQueue(q: QueuedSecurityReport[]) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-MAX_QUEUE))); } catch {}
}

let flushing = false;
let retryTimer: any = null;

export async function flushSecurityQueue(): Promise<void> {
  if (flushing || typeof window === "undefined") return;
  if (!localStorage.getItem("firoza-admin-token")) return; // flush after next login
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const queue = readQueue();
  if (!queue.length) return;
  flushing = true;
  try {
    const remaining: QueuedSecurityReport[] = [];
    for (const item of queue) {
      try {
        // Server 200 = received (even if its short anti-spam window merged
        // it into an alert already sent) — safe to drop from the queue.
        await api("/api/admin/security/screenshot-attempt", {
          method: "POST",
          body: JSON.stringify({ event: item.event, path: item.path, at: item.at, queued: item.attempts > 0 || Date.now() - item.at > 60_000 }),
          keepalive: true,
        });
      } catch {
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
  // Free server wake-up / coming back online: retry every 30s while queued.
  retryTimer = setTimeout(() => { retryTimer = null; void flushSecurityQueue(); }, 30_000);
}

export function enqueueSecurityReport(event: string, path: string, at = Date.now()) {
  const queue = readQueue();
  // Merge duplicates of the same event+page inside 20s (blur+hidden both
  // fire for one screenshot) so admin is not spammed with copies.
  const dup = queue.some(q => q.event === event && q.path === path && Math.abs(q.at - at) < 20_000);
  if (!dup) {
    queue.push({ id: `${at}-${Math.random().toString(36).slice(2, 8)}`, event, path, at, attempts: 0 });
    writeQueue(queue);
  }
  void flushSecurityQueue();
  scheduleRetry();
}

// A blur/hidden interrupt is persisted the moment it starts. If the app is
// killed / phone locked / internet cut during a screenshot, the pending
// interrupt survives and is converted into a queued report on next open
// (only if recent — an overnight screen-lock must not become a crime).
export function markPendingInterrupt(path: string) {
  try {
    if (!localStorage.getItem(PENDING_KEY))
      localStorage.setItem(PENDING_KEY, JSON.stringify({ path, at: Date.now() }));
  } catch {}
}
export function clearPendingInterrupt() {
  try { localStorage.removeItem(PENDING_KEY); } catch {}
}
export function recoverPendingInterrupt() {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return;
    clearPendingInterrupt();
    const p = JSON.parse(raw);
    if (p?.path && p?.at && Date.now() - p.at <= 5 * 60_000)
      enqueueSecurityReport("blur", String(p.path), Number(p.at));
  } catch {}
}

// Call once from the Shell (any page): flush on load, on coming back
// online, on tab becoming visible, and periodically while items remain.
export function startSecurityQueueFlusher() {
  if (typeof window === "undefined") return () => {};
  recoverPendingInterrupt();
  void flushSecurityQueue();
  const onOnline = () => void flushSecurityQueue();
  const onVis = () => { if (!document.hidden) void flushSecurityQueue(); };
  const onFocus = () => void flushSecurityQueue();
  window.addEventListener("online", onOnline);
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVis);
  const iv = setInterval(() => { if (readQueue().length) void flushSecurityQueue(); }, 30_000);
  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVis);
    clearInterval(iv);
  };
}
