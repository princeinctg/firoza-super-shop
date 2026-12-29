// Reminder model shared by Shell (timer) and the /reminders page.
// Server API: GET/POST /api/admin/reminders, PATCH/DELETE /api/admin/reminders/:id,
// POST /api/admin/reminders/:id/fire. If the API is not ready (404), reminders
// fall back to localStorage so the UI + timer still work on this device.
import { api } from "./api";

export interface Reminder {
  id: string;
  title: string;
  message: string;
  intervalValue: number;
  intervalUnit: "minutes" | "hours";
  isActive: boolean;
  createdAt: string;
  lastFiredAt?: string | null;
  nextFireAt?: string | null;
  local?: boolean;
  clockTime?: string;
}

const LOCAL_KEY = "firoza-reminders-local";
export const STOCK_INTERVAL_KEY = "firoza-stock-reminder-minutes";
export const STOCK_ENABLED_KEY = "firoza-stock-reminder-enabled";
// King 2026-12-29: stock reminder off korar switch chilo na — ekhon ache.
export function stockReminderEnabled(): boolean {
  try { return localStorage.getItem(STOCK_ENABLED_KEY) !== "0"; } catch { return true; }
}
export function setStockReminderEnabled(on: boolean) {
  try { localStorage.setItem(STOCK_ENABLED_KEY, on ? "1" : "0"); } catch {}
}

export function normalizeReminder(r: any): Reminder {
  const minutes =
    r.intervalMinutes ?? r.intervalInMinutes ??
    (r.intervalUnit === "hours" || r.unit === "hours"
      ? (r.intervalValue ?? r.interval ?? 1) * 60
      : undefined);
  let value = Number(r.intervalValue ?? r.interval ?? 0);
  let unit: "minutes" | "hours" = r.intervalUnit === "hours" || r.unit === "hours" ? "hours" : "minutes";
  if (!value && minutes) {
    if (minutes % 60 === 0 && minutes >= 60) { value = minutes / 60; unit = "hours"; }
    else { value = minutes; unit = "minutes"; }
  }
  if (!value) { value = 60; unit = "minutes"; }
  return {
    id: String(r._id || r.id),
    title: r.title || "Reminder",
    message: r.message || "",
    intervalValue: value,
    intervalUnit: unit,
    isActive: r.isActive !== false && r.active !== false,
    createdAt: r.createdAt || new Date().toISOString(),
    lastFiredAt: r.lastFiredAt || r.lastFired || null,
    nextFireAt: r.nextFireAt || r.nextDueAt || r.nextAt || null,
    clockTime: r.clockTime || "",
    local: !!r.local,
  };
}

export const intervalMs = (r: Reminder) =>
  Math.max(1, r.intervalValue) * (r.intervalUnit === "hours" ? 3600_000 : 60_000);

/** When this reminder is next due (epoch ms). */
export function dueAt(r: Reminder): number {
  if (r.nextFireAt) {
    const t = new Date(r.nextFireAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  const base = new Date(r.lastFiredAt || r.createdAt).getTime();
  return (Number.isNaN(base) ? Date.now() : base) + intervalMs(r);
}

export function loadLocalReminders(): Reminder[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(normalizeReminder).map(r => ({ ...r, local: true })) : [];
  } catch {
    return [];
  }
}

export function saveLocalReminders(list: Reminder[]) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list.filter(r => r.local)));
  } catch {}
}

/** Server reminders merged with any device-local fallback ones. Never throws. */
export async function fetchReminders(): Promise<{ reminders: Reminder[]; serverOk: boolean }> {
  const local = loadLocalReminders();
  try {
    const d = await api("/api/admin/reminders");
    const arr = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : d?.data?.reminders || [];
    const server = arr.map(normalizeReminder);
    const ids = new Set(server.map((r: Reminder) => r.id));
    return { reminders: [...server, ...local.filter(r => !ids.has(r.id))], serverOk: true };
  } catch {
    return { reminders: local, serverOk: false };
  }
}

export function stockReminderMinutes(): number {
  try {
    const v = Number(localStorage.getItem(STOCK_INTERVAL_KEY));
    return v > 0 ? v : 60;
  } catch {
    return 60;
  }
}
