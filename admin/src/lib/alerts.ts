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
let master: GainNode | null = null;

function emitAudioState() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("firoza-audio-state", {
    detail: { unlocked: !!ctx && ctx.state === "running", state: ctx?.state || "none" },
  }));
}

/** True only when the browser will actually let us make noise right now. */
export function isAudioUnlocked(): boolean {
  return !!ctx && ctx.state === "running";
}

function audioCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      // Master chain: full-volume gain -> compressor (prevents clipping
      // distortion while staying as loud as the device allows).
      master = ctx.createGain();
      master.gain.value = 1.0;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 8;
      master.connect(comp).connect(ctx.destination);
      ctx.onstatechange = emitAudioState;
    }
    // NOTE: resume() without a user gesture is rejected by Chrome/Android —
    // the context stays "suspended" and every beep is silently dropped.
    // That was King's bug: banner showed, no sound. We still try (it works
    // after any prior gesture in some browsers) and report state so the UI
    // can show a big "শব্দ চালু করুন" button while locked.
    if (ctx.state === "suspended" || (ctx.state as string) === "interrupted")
      ctx.resume().then(emitAudioState).catch(() => emitAudioState());
    return ctx;
  } catch {
    return null;
  }
}

/** Call from a user gesture (the "🔊 শব্দ চালু করুন" button) to unlock audio. */
export async function unlockAudio(): Promise<boolean> {
  const c = audioCtx();
  if (!c) return false;
  try {
    await c.resume();
  } catch {}
  if (c.state === "running") {
    // Audible confirmation blip at real volume so admin HEARS it worked.
    beep(c, 1175, 0.18, 0.9, 0);
    beep(c, 1568, 0.22, 0.9, 0.22);
    try { navigator.vibrate?.(120); } catch {}
  }
  emitAudioState();
  return c.state === "running";
}

function beep(c: AudioContext, freq: number, dur: number, gainValue: number, delay: number, type: OscillatorType = "square") {
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  // Short attack/decay envelope avoids clicks while staying loud.
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(Math.max(gainValue, 0.0002), t0 + 0.02);
  gain.gain.setValueAtTime(Math.max(gainValue, 0.0002), t0 + dur - 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(master || c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** One loud alarm burst: alternating high beeps at near-max gain. */
function orderAlarmBurst() {
  const c = audioCtx();
  if (!c) return;
  emitAudioState();
  for (let i = 0; i < 6; i++) {
    const f = i % 2 === 0 ? 1175 : 1568;
    beep(c, f, 0.42, 1.0, i * 0.46);
    beep(c, f * 2, 0.42, 0.55, i * 0.46); // octave layer = noticeably louder
  }
  try { navigator.vibrate?.([400, 120, 400, 120, 600]); } catch {}
}

/**
 * King rule: new-order alarm keeps ringing LONG/REPEATING until the admin
 * ACCEPTS/CONFIRMS the order — it stops on accept, not on dismiss.
 */
let orderAlarmTimer: ReturnType<typeof setInterval> | null = null;
let orderAlarmStartedAt = 0;
export function startOrderAlarm() {
  if (typeof window === "undefined") return;
  orderAlarmBurst();
  if (orderAlarmTimer) return; // already ringing — keep going
  orderAlarmStartedAt = Date.now();
  orderAlarmTimer = setInterval(() => { orderAlarmBurst(); }, 3000);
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

// ---- Product-add alarm (King: different alarm, voice "প্রোডাক্ট যোগ করুন") ----
export const PRODUCT_ALARM_KEY = "firoza-product-alarm-enabled";
export const PRODUCT_VOICE_KEY = "firoza-product-voice-enabled";
export function productAlarmEnabled(): boolean {
  try { return localStorage.getItem(PRODUCT_ALARM_KEY) !== "0"; } catch { return true; }
}
export function productVoiceEnabled(): boolean {
  try { return localStorage.getItem(PRODUCT_VOICE_KEY) !== "0"; } catch { return true; }
}
export function setProductAlarmEnabled(on: boolean) {
  try { localStorage.setItem(PRODUCT_ALARM_KEY, on ? "1" : "0"); } catch {}
}
export function setProductVoiceEnabled(on: boolean) {
  try { localStorage.setItem(PRODUCT_VOICE_KEY, on ? "1" : "0"); } catch {}
}

/** Speak in Bengali (bn-BD voice if the device has one). */
export function speakBengali(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "bn-BD";
    u.rate = 0.95;
    u.volume = 1;
    const voices = window.speechSynthesis.getVoices();
    const bn = voices.find(v => v.lang?.toLowerCase().startsWith("bn"));
    if (bn) u.voice = bn;
    window.speechSynthesis.speak(u);
  } catch {}
}

/**
 * Distinct product-add alarm — a rising three-tone chime (different from the
 * order alarm's alternating high beeps), then a Bengali voice:
 * "প্রোডাক্ট যোগ করুন" (+ product names when known). Settings toggles in
 * /reminders: alarm on/off, voice on/off.
 */
export function playProductAddAlarm(productNames?: string, force = false) {
  if (typeof window === "undefined" || (!force && !productAlarmEnabled())) return;
  const c = audioCtx();
  if (c) {
    // Rising chime 523 -> 659 -> 784 -> 1047, triangle wave, twice.
    const notes = [523, 659, 784, 1047];
    for (let round = 0; round < 2; round++)
      notes.forEach((f, i) => beep(c, f, 0.32, 0.9, round * 1.05 + i * 0.24, "triangle"));
  }
  try { navigator.vibrate?.([200, 100, 200, 100, 400]); } catch {}
  if (force || productVoiceEnabled()) {
    const names = (productNames || "").trim();
    // Let the chime play first, then speak twice so it is not missed.
    setTimeout(() => {
      speakBengali(names
        ? `প্রোডাক্ট যোগ করুন। ${names} — মজুদ কম বা শেষ। প্রোডাক্ট যোগ করুন।`
        : "প্রোডাক্ট যোগ করুন। মজুদ কম বা শেষ। প্রোডাক্ট যোগ করুন।");
    }, 1300);
  }
}

/**
 * Stock-OUT alarm (King): urgent descending tone, then Bengali voice
 * "প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন" naming the product.
 * Same settings toggles as the product-add alarm.
 */
export function playStockOutAlarm(productNames?: string, force = false) {
  if (typeof window === "undefined" || (!force && !productAlarmEnabled())) return;
  const c = audioCtx();
  if (c) {
    const notes = [1047, 784, 659, 523];
    for (let round = 0; round < 2; round++)
      notes.forEach((f, i) => beep(c, f, 0.34, 0.95, round * 1.15 + i * 0.26, "triangle"));
  }
  try { navigator.vibrate?.([400, 120, 400, 120, 600]); } catch {}
  if (force || productVoiceEnabled()) {
    const names = (productNames || "").trim();
    setTimeout(() => {
      speakBengali(names
        ? `${names} — প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন। প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন।`
        : "প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন। প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন।");
    }, 1400);
  }
}

/** Single short beep (test). */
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
