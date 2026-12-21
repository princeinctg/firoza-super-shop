// Shared alert helpers: loud WebAudio alarm, browser notifications, in-app toasts.
// Toasts are rendered by Shell, which listens for the "firoza-toast" window event,
// so any page can fire one without prop drilling.

export type ToastKind = "order" | "stock" | "reminder" | "info";
export interface ToastPayload {
  title: string;
  body?: string;
  href?: string;
  kind?: ToastKind;
  /** ms before auto-dismiss; 0 = sticky */
  ttl?: number;
}

export function fireToast(t: ToastPayload) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ToastPayload>("firoza-toast", { detail: t }));
}

// ---- WebAudio -------------------------------------------------------------
let ctx: AudioContext | null = null;

function audioCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

/** Call from a user gesture (the "🔔 Sound চালু করো" button) to unlock audio. */
export async function unlockAudio(): Promise<boolean> {
  const c = audioCtx();
  if (!c) return false;
  try {
    await c.resume();
  } catch {}
  // A near-silent blip so the browser marks the context as user-activated.
  beep(c, 880, 0.05, 0.02, 0);
  return c.state === "running";
}

function beep(c: AudioContext, freq: number, dur: number, gainValue: number, delay: number) {
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "square";
  osc.frequency.setValueAtTime(freq, t0);
  // Short attack/decay envelope avoids clicks while staying loud.
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(Math.max(gainValue, 0.0002), t0 + 0.02);
  gain.gain.setValueAtTime(Math.max(gainValue, 0.0002), t0 + dur - 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** One loud alarm burst: alternating high beeps at near-max gain. */
function orderAlarmBurst() {
  const c = audioCtx();
  if (!c) return;
  for (let i = 0; i < 6; i++) {
    beep(c, i % 2 === 0 ? 1175 : 1568, 0.4, 1.0, i * 0.46);
  }
  try { navigator.vibrate?.([300, 120, 300, 120, 500]); } catch {}
}

/**
 * King rule: new-order alarm is LONG and REPEATING until admin acknowledges.
 * startOrderAlarm() loops the burst every ~3s; stopOrderAlarm() is the
 * acknowledge/stop button. Safety cap: auto-stops after 10 minutes.
 */
let orderAlarmTimer: ReturnType<typeof setInterval> | null = null;
let orderAlarmStartedAt = 0;
export function startOrderAlarm() {
  if (typeof window === "undefined") return;
  orderAlarmBurst();
  if (orderAlarmTimer) return; // already ringing — keep going
  orderAlarmStartedAt = Date.now();
  orderAlarmTimer = setInterval(() => {
    if (Date.now() - orderAlarmStartedAt > 10 * 60_000) { stopOrderAlarm(); return; }
    orderAlarmBurst();
  }, 3000);
  window.dispatchEvent(new CustomEvent("firoza-order-alarm", { detail: { ringing: true } }));
}
export function stopOrderAlarm() {
  if (orderAlarmTimer) clearInterval(orderAlarmTimer);
  orderAlarmTimer = null;
  try { navigator.vibrate?.(0); } catch {}
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent("firoza-order-alarm", { detail: { ringing: false } }));
}
export function isOrderAlarmRinging() { return !!orderAlarmTimer; }

/** Back-compat: now starts the long repeating alarm. */
export function playOrderAlarm() { startOrderAlarm(); }

/** Loud-ish beep for reminders (3 beeps). */
export function playReminderBeep() {
  const c = audioCtx();
  if (!c) return;
  for (let i = 0; i < 3; i++) beep(c, 988, 0.3, 0.7, i * 0.38);
}

/** Single short beep (stock alerts / test). */
export function playBeep() {
  const c = audioCtx();
  if (!c) return;
  beep(c, 880, 0.25, 0.5, 0);
}

// ---- Browser notifications -------------------------------------------------
export async function requestNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  try {
    if (Notification.permission === "default") return await Notification.requestPermission();
    return Notification.permission;
  } catch {
    return Notification.permission;
  }
}

export function notifyBrowser(title: string, body?: string, href?: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    const n = new Notification(title, { body: body || "", tag: title + (body || "") });
    n.onclick = () => {
      window.focus();
      if (href) window.location.href = href;
      n.close();
    };
  } catch {
    // Some mobile browsers require a service worker; in-app toast still shows.
  }
}
