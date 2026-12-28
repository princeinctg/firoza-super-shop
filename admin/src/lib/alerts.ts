import { api } from "./api";

// Shared alert helpers: loud WebAudio alarm, browser notifications, in-app toasts.
// Toasts are rendered by Shell, which listens for the "firoza-toast" window event,
// so any page can fire one without prop drilling.

export type ToastKind = "order" | "stock" | "reminder" | "info" | "security";
export interface ToastPayload {
  title: string;
  body?: string;
  href?: string;
  kind?: ToastKind;
  /** ms before auto-dismiss; 0 = sticky */
  ttl?: number;
  orderNumber?: string;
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

// King 2026-12-24: test notification-e sound shona jay na. Sound pref
// default ON, volume default full; AlertControls theke on/off + volume.
export const ALERT_SOUND_KEY = "firoza-alert-sound-enabled";
export const ALERT_VOLUME_KEY = "firoza-alert-volume";
export function alertSoundEnabled(): boolean {
  try { return localStorage.getItem(ALERT_SOUND_KEY) !== "0"; } catch { return true; }
}
export function alertVolume(): number {
  try { const v = Number(localStorage.getItem(ALERT_VOLUME_KEY)); return v > 0 && v <= 1 ? v : 1; } catch { return 1; }
}
function applyMasterGain() { if (master) master.gain.value = alertSoundEnabled() ? alertVolume() : 0; }
export function setAlertSoundEnabled(on: boolean) {
  try { localStorage.setItem(ALERT_SOUND_KEY, on ? "1" : "0"); } catch {}
  applyMasterGain();
  if (!on) { try { vibrateNow(0); } catch {} }
}
export function setAlertVolume(v: number) {
  const vol = Math.min(1, Math.max(0.1, v));
  try { localStorage.setItem(ALERT_VOLUME_KEY, String(vol)); } catch {}
  applyMasterGain();
}
// King 2026-12-28: "Notification sound add korbo option daw" +
// "Notification ashle vibration hoie" — per-device choices in Settings.
export const ALERT_VIBRATION_KEY = "firoza-alert-vibration-enabled";
export function alertVibrationEnabled(): boolean {
  try { return localStorage.getItem(ALERT_VIBRATION_KEY) !== "0"; } catch { return true; }
}
export function setAlertVibrationEnabled(on: boolean) {
  try { localStorage.setItem(ALERT_VIBRATION_KEY, on ? "1" : "0"); } catch {}
  if (!on) { try { vibrateNow(0); } catch {} }
}
export function vibrateNow(pattern: number | number[]) {
  if (pattern !== 0 && !alertVibrationEnabled()) return;
  try { navigator.vibrate?.(pattern); } catch {}
}
export type AlertSoundChoice = "alarm" | "bell" | "siren";
export const ALERT_SOUND_CHOICE_KEY = "firoza-alert-sound-choice";
export function alertSoundChoice(): AlertSoundChoice {
  try {
    const v = localStorage.getItem(ALERT_SOUND_CHOICE_KEY);
    return v === "bell" || v === "siren" ? v : "alarm";
  } catch { return "alarm"; }
}
export function setAlertSoundChoice(c: AlertSoundChoice) {
  try { localStorage.setItem(ALERT_SOUND_CHOICE_KEY, c); } catch {}
}
/** Test tap (user gesture): unlock + LOUD alarm burst + vibration now.
 *  Returns false if sound pref off or browser still blocks audio. */
export async function playTestAlertSound(): Promise<boolean> {
  if (!alertSoundEnabled()) return false;
  const ok = await unlockAudio(true);
  if (!ok) return false;
  applyMasterGain();
  orderAlarmBurst();
  return true;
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
      master.gain.value = alertSoundEnabled() ? alertVolume() : 0;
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

/**
* Call from a user gesture to unlock audio. King refresh-sound fix:
* automatic unlock (any tap / visibility return after refresh) must be
* SILENT — the confirmation blip made every refresh + first option tap
* sound like an alarm. Only explicit sound-test buttons pass silent=false.
*/
export async function unlockAudio(silent = false): Promise<boolean> {
  const c = audioCtx();
  if (!c) return false;
  try {
    await c.resume();
  } catch {}
  if (c.state === "running" && !silent) {
    // Audible confirmation blip at real volume so admin HEARS it worked.
    beep(c, 1175, 0.18, 0.9, 0);
    beep(c, 1568, 0.22, 0.9, 0.22);
    try { vibrateNow(120); } catch {}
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

// ---- Custom alarm sound (King: upload own sound; default always fallback) --
export interface AlarmSoundSetting { mode: "default" | "custom"; customUrl: string; customName: string; hasCustom: boolean }
const ALARM_CACHE_KEY = "firoza-alarm-sound";
let alarmSetting: AlarmSoundSetting = { mode: "default", customUrl: "", customName: "", hasCustom: false };
try {
  const cached = typeof window !== "undefined" ? localStorage.getItem(ALARM_CACHE_KEY) : null;
  if (cached) alarmSetting = { ...alarmSetting, ...JSON.parse(cached) };
} catch {}
export function getAlarmSound(): AlarmSoundSetting { return alarmSetting; }
export function setAlarmSoundLocal(s: AlarmSoundSetting) {
  alarmSetting = s;
  try { localStorage.setItem(ALARM_CACHE_KEY, JSON.stringify(s)); } catch {}
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent("firoza-alarm-sound-changed", { detail: s }));
}
/** Pull the saved choice from the server (persisted across devices). */
export async function refreshAlarmSound(): Promise<AlarmSoundSetting> {
  try {
    const r = await api("/api/admin/settings/alarm-sound");
    if (r?.data) setAlarmSoundLocal(r.data);
  } catch { /* keep cached/default */ }
  return alarmSetting;
}
function customSelected(): boolean {
  return alarmSetting.mode === "custom" && !!alarmSetting.customUrl;
}
let customAudio: HTMLAudioElement | null = null;
function makeCustomAudio(loop: boolean): HTMLAudioElement | null {
  if (typeof window === "undefined" || !customSelected()) return null;
  try {
    const a = new Audio(alarmSetting.customUrl);
    a.loop = loop;
    a.volume = alertSoundEnabled() ? alertVolume() : 0;
    a.preload = "auto";
    return a;
  } catch { return null; }
}
/** Play custom sound once; resolves false if it cannot play (falls back to default). */
async function playCustomOnce(): Promise<boolean> {
  const a = makeCustomAudio(false);
  if (!a) return false;
  customAudio = a;
  try { await a.play(); return true; } catch { return false; }
}
export function stopCustomAlarm() {
  try { customAudio?.pause(); if (customAudio) customAudio.currentTime = 0; } catch {}
  customAudio = null;
}
/** Preview in settings: custom file, or the built-in default burst. */
export async function previewAlarmSound(which: "custom" | "default"): Promise<boolean> {
  stopCustomAlarm();
  if (which === "custom") return playCustomOnce();
  orderAlarmBurst();
  return true;
}

/** One loud alarm burst: alternating high beeps at near-max gain. */
function orderAlarmBurst() {
  const c = audioCtx();
  if (!c) return;
  emitAudioState();
  const choice = alertSoundChoice();
  if (choice === "bell") {
    // Built-in bell/chime: bright repeated ding-dong, still loud.
    for (let i = 0; i < 4; i++) {
      beep(c, 1568, 0.5, 1.0, i * 0.62, "triangle");
      beep(c, 1175, 0.5, 1.0, i * 0.62 + 0.31, "triangle");
    }
  } else if (choice === "siren") {
    const t0 = c.currentTime;
    const osc = c.createOscillator(); const gain = c.createGain();
    osc.type = "sawtooth"; osc.frequency.setValueAtTime(700, t0);
    for (let i = 0; i < 3; i++) {
      osc.frequency.exponentialRampToValueAtTime(1400, t0 + i * 0.9 + 0.45);
      osc.frequency.exponentialRampToValueAtTime(700, t0 + i * 0.9 + 0.9);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.95, t0 + 0.05);
    gain.gain.setValueAtTime(0.95, t0 + 2.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.75);
    osc.connect(gain).connect(master || c.destination);
    osc.start(t0); osc.stop(t0 + 2.8);
  } else {
    for (let i = 0; i < 6; i++) {
      const f = i % 2 === 0 ? 1175 : 1568;
      beep(c, f, 0.42, 1.0, i * 0.46);
      beep(c, f * 2, 0.42, 0.55, i * 0.46); // octave layer = noticeably louder
    }
  }
  vibrateNow([400, 120, 400, 120, 600]);
}

/**
* King rule: new-order alarm keeps ringing LONG/REPEATING until the admin
* ACCEPTS/CONFIRMS the order — it stops on accept, not on dismiss.
*/
let orderAlarmTimer: ReturnType<typeof setInterval> | null = null;
let orderAlarmStartedAt = 0;
export function startOrderAlarm() {
  if (typeof window === "undefined") return;
  if (orderAlarmTimer || customAudio) return; // already ringing — keep going
  orderAlarmStartedAt = Date.now();
  window.dispatchEvent(new CustomEvent("firoza-order-alarm", { detail: { ringing: true } }));
  const ringDefault = () => {
    orderAlarmBurst();
    if (!orderAlarmTimer) orderAlarmTimer = setInterval(() => { orderAlarmBurst(); }, 3000);
  };
  if (customSelected()) {
    // Custom sound loops until accept; if it fails, default alarm takes over.
    const a = makeCustomAudio(true);
    if (a) {
      customAudio = a;
      a.play().catch(() => { if (customAudio === a) customAudio = null; ringDefault(); });
      try { vibrateNow([400, 120, 400, 120, 600]); } catch {}
      return;
    }
  }
  ringDefault();
}
export function stopOrderAlarm() {
  if (orderAlarmTimer) clearInterval(orderAlarmTimer);
  orderAlarmTimer = null;
  stopCustomAlarm();
  try { vibrateNow(0); } catch {}
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent("firoza-order-alarm", { detail: { ringing: false } }));
}
export function isOrderAlarmRinging() { return !!orderAlarmTimer || !!customAudio; }

/** Back-compat: now starts the long repeating alarm. */
export function playOrderAlarm() { startOrderAlarm(); }

/** Loud-ish beep for reminders (3 beeps), or the custom alarm sound. */
export function playReminderBeep() {
  if (customSelected()) {
    playCustomOnce().then(ok => { if (!ok) playReminderBeepDefault(); });
    return;
  }
  playReminderBeepDefault();
}
function playReminderBeepDefault() {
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
  if (customSelected()) playCustomOnce().then(ok => { if (!ok) playProductAddAlarmDefault(); });
  else playProductAddAlarmDefault();
  try { vibrateNow([200, 100, 200, 100, 400]); } catch {}
  if (force || productVoiceEnabled()) {
    const names = (productNames || "").trim();
    setTimeout(() => {
      speakBengali(names
        ? `প্রোডাক্ট যোগ করুন। ${names} — মজুদ কম বা শেষ। প্রোডাক্ট যোগ করুন।`
        : "প্রোডাক্ট যোগ করুন। মজুদ কম বা শেষ। প্রোডাক্ট যোগ করুন।");
    }, 1300);
  }
}
function playProductAddAlarmDefault() {
  const c = audioCtx();
  if (!c) return;
  const notes = [523, 659, 784, 1047];
  for (let round = 0; round < 2; round++)
    notes.forEach((f, i) => beep(c, f, 0.32, 0.9, round * 1.05 + i * 0.24, "triangle"));
}

/**
* Stock-OUT alarm (King): urgent descending tone, then Bengali voice
* "প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন" naming the product.
* Same settings toggles as the product-add alarm.
*/
export function playStockOutAlarm(productNames?: string, force = false) {
  if (typeof window === "undefined" || (!force && !productAlarmEnabled())) return;
  if (customSelected()) playCustomOnce().then(ok => { if (!ok) playStockOutAlarmDefault(); });
  else playStockOutAlarmDefault();
  try { vibrateNow([400, 120, 400, 120, 600]); } catch {}
  if (force || productVoiceEnabled()) {
    const names = (productNames || "").trim();
    setTimeout(() => {
      speakBengali(names
        ? `${names} — প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন। প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন।`
        : "প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন। প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন।");
    }, 1400);
  }
}
function playStockOutAlarmDefault() {
  const c = audioCtx();
  if (!c) return;
  const notes = [1047, 784, 659, 523];
  for (let round = 0; round < 2; round++)
    notes.forEach((f, i) => beep(c, f, 0.34, 0.95, round * 1.15 + i * 0.26, "triangle"));
}

/**
* King: operator CRIME alert — a distinct police-style siren (nothing like
* the order/product alarms), then a Bengali voice twice:
* "ক্রিমিনাল পাওয়া গেছে!" Always the built-in siren, never the custom
* alarm sound, so admin instantly knows it is a crime, not an order.
*/
export function playCrimeAlarm() {
  if (typeof window === "undefined") return;
  const c = audioCtx();
  if (c) {
    emitAudioState();
    const t0 = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sawtooth";
    // Siren wail: sweep 650Hz <-> 1450Hz, three full cycles (~2.7s).
    osc.frequency.setValueAtTime(650, t0);
    for (let i = 0; i < 3; i++) {
      osc.frequency.exponentialRampToValueAtTime(1450, t0 + i * 0.9 + 0.45);
      osc.frequency.exponentialRampToValueAtTime(650, t0 + i * 0.9 + 0.9);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.95, t0 + 0.05);
    gain.gain.setValueAtTime(0.95, t0 + 2.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.75);
    osc.connect(gain).connect(master || c.destination);
    osc.start(t0);
    osc.stop(t0 + 2.8);
  }
  try { vibrateNow([500, 150, 500, 150, 500, 150, 800]); } catch {}
  setTimeout(() => {
    speakBengali("ক্রিমিনাল পাওয়া গেছে! অপারেটর গোপন তথ্য নেওয়ার চেষ্টা করেছে। ক্রিমিনাল পাওয়া গেছে!");
  }, 2900);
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
  if (typeof window === "undefined") return;
  // APK: real Android notification via native bridge (WebView has no
  // Web Push; FCM needs owner Firebase). Works while app process alive.
  try {
    const bridge = (window as any).FirozaNative;
    if (bridge?.showNotification) {
      bridge.showNotification(title, body || "", href || "/orders", "orders");
      try { vibrateNow([300, 120, 300]); } catch {}
      return;
    }
  } catch {}
  if (!("Notification" in window)) return;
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
