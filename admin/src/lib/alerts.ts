import { api } from "./api";

// Shared alert helpers: loud WebAudio alarm, browser notifications, in-app toasts.
// Toasts are rendered by Shell, which listens for the "firoza-toast" window event,
// so any page can fire one without prop drilling.

export type ToastKind = "order" | "payment" | "return" | "cancel" | "stock" | "reminder" | "info" | "security" | "bug";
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

/** Pleasant bell/marimba note: sine fundamental + soft harmonics, long
 *  natural decay — King 2026-12-28: ager square-wave "pa pu pa pu" sound
 *  like kore na, tai notun pleasant chime. */
function chimeNote(c: AudioContext, freq: number, delay: number, gainValue = 0.95, soft = false) {
  const t0 = c.currentTime + delay;
  const partials: Array<[number, number, number]> = soft
    ? [[1, 1, 2.6], [2, 0.22, 1.4]]
    : [[1, 1, 2.2], [2, 0.45, 1.2], [3, 0.18, 0.7], [4, 0.07, 0.45]];
  for (const [mult, amp, dur] of partials) {
    const osc = c.createOscillator(); const gain = c.createGain();
    osc.type = "sine"; osc.frequency.setValueAtTime(freq * mult, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(gainValue * amp, 0.0002), t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(master || c.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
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
    // King 2026-12-28 chose Order Option 4 "Royal Alert" ("Sundor"):
    // A-C#-E-A royal bell arpeggio x2 — loudest/pleasant, no harsh
    // square-wave pa-pu. Preview: firoza-order-sound-option-4-royal-alert.
    const seq = [440.0, 554.37, 659.25, 880.0];
    seq.forEach((f, i) => chimeNote(c, f, i * 0.22, 0.95));
    seq.forEach((f, i) => chimeNote(c, f, 1.05 + i * 0.22, 0.95));
  }
  vibrateCategory("order");
}

/**
* King rule: new-order alarm keeps ringing LONG/REPEATING until the admin
* ACCEPTS/CONFIRMS the order — it stops on accept, not on dismiss.
*/
let orderAlarmTimer: ReturnType<typeof setInterval> | null = null;
let orderAlarmStartedAt = 0;
export function startOrderAlarm() {
  if (typeof window === "undefined") return;
  if (!alertSoundEnabled() || !notifPref("order", "sound")) { vibrateCategory("order"); return; }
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
  stopVoice();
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


// ---- King 2026-12-28: order/cancel e 2 ta sound eksathe baje -------------
// One event = one sound. Web alarm, native tray notification ar FCM push
// age eksathe bajto. Ekhon: (a) event-key dedupe — eki order/event er
// sound 60s er moddhe ekbar-i, (b) voice ager voice/timer cancel kore
// sound er pore baje, overlap na, (c) tray notification silent (niche).
const soundedEvents = new Map<string, number>();
export function claimEventSound(eventKey: string): boolean {
  const now = Date.now();
  soundedEvents.forEach((at, k) => { if (now - at > 60_000) soundedEvents.delete(k); });
  if (soundedEvents.has(eventKey)) return false;
  soundedEvents.set(eventKey, now);
  return true;
}
let voiceTimer: ReturnType<typeof setTimeout> | null = null;
export function scheduleVoice(text: string, delayMs: number) {
  if (voiceTimer) clearTimeout(voiceTimer);
  voiceTimer = setTimeout(() => { voiceTimer = null; speakBengali(text); }, delayMs);
}
export function stopVoice() {
  if (voiceTimer) clearTimeout(voiceTimer);
  voiceTimer = null;
  try { window.speechSynthesis?.cancel(); } catch {}
}

/** King 2026-12-29: Bangla select korle Bangla, English select korle
 *  English voice. Panel language = localStorage "firoza-lang". */
export function panelLangEn(): boolean {
  try { return localStorage.getItem("firoza-lang") === "en"; } catch { return false; }
}
export function voiceText(bn: string, en: string): string { return panelLangEn() ? en : bn; }

/** Speak in panel language (Bangla bn-BD / English en-US voice). */
export function speakBengali(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    try { window.speechSynthesis.cancel(); } catch {}
    const u = new SpeechSynthesisUtterance(text);
    u.lang = panelLangEn() ? "en-US" : "bn-BD";
    u.rate = 0.95;
    u.volume = 1;
    const voices = window.speechSynthesis.getVoices();
    const want = panelLangEn() ? "en" : "bn";
    const v = voices.find(v => v.lang?.toLowerCase().startsWith(want));
    if (v) u.voice = v;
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
  if (typeof window === "undefined" || (!force && (!productAlarmEnabled() || !notifPref("stock", "sound")))) return;
  if (customSelected()) playCustomOnce().then(ok => { if (!ok) playProductAddAlarmDefault(); });
  else playProductAddAlarmDefault();
  try { vibrateCategory("stock"); } catch {}
  if (force || (productVoiceEnabled() && notifPref("stock", "voice"))) {
    const names = (productNames || "").trim();
    scheduleVoice(names
        ? voiceText(`পণ্য যুক্ত করতে হবে। ${names} — মজুদ কম বা শেষ। পণ্য যুক্ত করতে হবে।`, `Please add products. ${names} — stock is low or finished. Please add products.`)
        : voiceText("পণ্য যুক্ত করতে হবে। মজুদ কম বা শেষ। পণ্য যুক্ত করতে হবে।", "Please add products. Stock is low or finished. Please add products."), 1300);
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
  if (typeof window === "undefined" || (!force && (!productAlarmEnabled() || !notifPref("stock", "sound")))) return;
  if (customSelected()) playCustomOnce().then(ok => { if (!ok) playStockOutAlarmDefault(); });
  else playStockOutAlarmDefault();
  try { vibrateNow([400, 120, 400, 120, 600]); } catch {}
  if (force || (productVoiceEnabled() && notifPref("stock", "voice"))) {
    const names = (productNames || "").trim();
    scheduleVoice(names
        ? voiceText(`${names} — প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন। প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন।`, `${names} — product is out of stock, please bring new stock. Product is out of stock, please bring new stock.`)
        : voiceText("প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন। প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন।", "Product is out of stock, please bring new stock. Product is out of stock, please bring new stock."), 1400);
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
export function playCrimeAlarm(force = false) {
  if (typeof window === "undefined") return;
  if (!force && (!alertSoundEnabled() || !notifPref("security", "sound"))) { vibrateCategory("security"); return; }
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
  try { vibrateCategory("security"); } catch {}
  scheduleVoice(voiceText("ক্রিমিনাল পাওয়া গেছে! অপারেটর গোপন তথ্য নেওয়ার চেষ্টা করেছে। ক্রিমিনাল পাওয়া গেছে!", "Criminal detected! The operator tried to take secret information. Criminal detected!"), 2900);
}

/** Single short beep (test). */
export function playBeep() {
  const c = audioCtx();
  if (!c) return;
  beep(c, 880, 0.25, 0.5, 0);
}


// ---- King 2026-12-28: notification category alada koro -------------------
// Konta order, konta reminder, konta stock-out, konta criminal/security —
// prottek category-r alada naam, rong, sound, vibration ar voice, jate
// shunlei/dekhlei bujha jai konta ki.
export type NotifCategory = "order" | "payment" | "return" | "cancel" | "reminder" | "stock" | "security" | "bug" | "info";
export const NOTIF_CATEGORIES: NotifCategory[] = ["order", "payment", "return", "cancel", "reminder", "stock", "security", "bug", "info"];
export const NOTIF_CATEGORY_META: Record<NotifCategory, {
  bn: string; en: string; icon: string; color: string; bg: string; border: string;
  voiceBn: string; vibration: number[];
}> = {
  order:    { bn: "অর্ডার", en: "Order", icon: "🛒", color: "text-pink-700", bg: "bg-pink-100", border: "border-pink-500",
              voiceBn: "নতুন অর্ডার এসেছে", vibration: [400, 120, 400, 120, 600] },
  payment:  { bn: "পেমেন্ট", en: "Payment", icon: "💰", color: "text-emerald-700", bg: "bg-emerald-100", border: "border-emerald-500",
              voiceBn: "", vibration: [150] },
  return:   { bn: "রিটার্ন", en: "Return", icon: "↩️", color: "text-rose-700", bg: "bg-rose-100", border: "border-rose-500",
              voiceBn: "রিটার্নের অনুরোধ এসেছে", vibration: [200, 100, 300] },
  cancel:   { bn: "অর্ডার বাতিল", en: "Order cancelled", icon: "❌", color: "text-slate-700", bg: "bg-slate-200", border: "border-slate-500",
              voiceBn: "অর্ডার বাতিল হয়েছে", vibration: [200, 100, 200] },
  reminder: { bn: "রিমাইন্ডার", en: "Reminder", icon: "⏰", color: "text-blue-700", bg: "bg-blue-100", border: "border-blue-500",
              voiceBn: "পণ্য যুক্ত করতে হবে", vibration: [200, 100, 200, 100, 200] },
  stock:    { bn: "স্টক শেষ / কম", en: "Stock out / low", icon: "📦", color: "text-amber-700", bg: "bg-amber-100", border: "border-amber-500",
              voiceBn: "পণ্য যুক্ত করতে হবে", vibration: [300, 100, 300, 100, 500] },
  security: { bn: "নিরাপত্তা", en: "Security", icon: "🔐", color: "text-red-700", bg: "bg-red-100", border: "border-red-600",
              voiceBn: "ক্রিমিনাল পাওয়া গেছে", vibration: [500, 150, 500, 150, 500, 150, 800] },
  bug:      { bn: "বাগ / সিস্টেম সমস্যা", en: "Bug / System problem", icon: "🐞", color: "text-orange-800", bg: "bg-orange-100", border: "border-orange-600",
              voiceBn: "সিস্টেমে সমস্যা হয়েছে", vibration: [600, 150, 600, 150, 900] },
  info:     { bn: "অন্যান্য", en: "Other", icon: "🔔", color: "text-purple-700", bg: "bg-purple-100", border: "border-purple-500",
              voiceBn: "", vibration: [150] },
};
/** Map every server notification type/category into one King category. */
export function categoryForNotification(type?: string, category?: string): NotifCategory {
  const t = String(type || "").toLowerCase();
  const c = String(category || "").toLowerCase();
  if (c === "system" || /bug|system-error/.test(t)) return "bug";
  if (c === "security" || /security|crime|criminal|login|logout|password|face-failure|operator-call|operator-new-device|unknown-staff|download/.test(t)) return "security";
  // Audit: payment/return/cancel are their own categories — type wins
  // over legacy categories (assigned was "tasks", return was "support").
  if (t.includes("cancel") || c === "cancellations" || c === "cancel") return "cancel";
  if (t.includes("return") || c === "returns" || c === "return") return "return";
  if (t.includes("payment") || t.includes("refund") || c === "payments" || c === "payment") return "payment";
  if (c === "stock" || t.includes("stock")) return "stock";
  if (t === "new-order" || t === "order-assigned") return "order";
  if (c === "reminder" || c === "tasks" || t.includes("reminder")) return "reminder";
  if (c === "orders" || c === "delivery" || t.includes("order")) return "order";
  return "info";
}
export function notifCategoryLabel(cat: NotifCategory, bn: boolean): string {
  const m = NOTIF_CATEGORY_META[cat];
  return `${m.icon} ${bn ? m.bn : m.en}`;
}
/** King 2026-12-28: nijer successful login = Security alert, criminal na.
 *  Criminal label sudhu failed/suspicious/crime type-e. */
export function isCriminalNotification(type?: string, title?: string): boolean {
  const t = String(type || "").toLowerCase();
  // King 2026-12-29: Admin nije operator block/unblock/emergency korle
  // criminal na — sudhu 🔐 Security. Normal staff/security action allowlist age.
  if (/login-confirm|logout|google.*login|password-changed|operator-blocked|operator-unblocked|operator-emergency|operator-invite|operator-account-change|device-logout|session-revoked/.test(t)) return false;
  return /crime|criminal|screenshot|download|face-failure|operator-call|unknown-staff|blocked-(?:attempt|download)|download-blocked|theft|login-not-me|failed-login|login-failed/.test(t)
    || /ক্রিমিনাল|গোপনে|download|screenshot/i.test(String(title || ""));
}
export function notifLabelFor(type: string | undefined, title: string | undefined, cat: NotifCategory, bn: boolean): string {
  if (cat === "security" && isCriminalNotification(type, title))
    return bn ? "🚨 ক্রিমিনাল" : "🚨 Criminal";
  return notifCategoryLabel(cat, bn);
}
export type NotifPrefKind = "sound" | "voice" | "vibration";
export function notifPref(cat: NotifCategory, kind: NotifPrefKind): boolean {
  try { return localStorage.getItem(`firoza-notif-${cat}-${kind}`) !== "0"; } catch { return true; }
}
export function setNotifPref(cat: NotifCategory, kind: NotifPrefKind, on: boolean) {
  try { localStorage.setItem(`firoza-notif-${cat}-${kind}`, on ? "1" : "0"); } catch {}
}
export function vibrateCategory(cat: NotifCategory) {
  if (!notifPref(cat, "vibration")) return;
  vibrateNow(NOTIF_CATEGORY_META[cat].vibration);
}
/** King 2026-12-29: reminder = alarm clock system. Classic alarm-clock
 *  beep-beep-beep-beep, round er por round bajte thakbe (voice shoho)
 *  jotokkhon na screen e tap / key press kore bondho kora hoy.
 *  Safety: 3 minute por nijei theme jabe. */
let reminderAlarmTimer: any = null;
let reminderAlarmRounds = 0;
export function stopReminderAlarm() {
  if (reminderAlarmTimer) { clearInterval(reminderAlarmTimer); reminderAlarmTimer = null; }
  reminderAlarmRounds = 0;
  try { window.removeEventListener("pointerdown", stopReminderAlarm, true); } catch {}
  try { window.removeEventListener("keydown", stopReminderAlarm, true); } catch {}
}
export function isReminderAlarmRinging() { return !!reminderAlarmTimer; }
export function playReminderAlarm(title?: string, force = false) {
  if (typeof window === "undefined") return;
  stopReminderAlarm();
  const soundOn = force || (alertSoundEnabled() && notifPref("reminder", "sound"));
  const voiceOn = force || notifPref("reminder", "voice");
  const round = () => {
    reminderAlarmRounds++;
    if (soundOn) {
      if (customSelected()) playCustomOnce().then(ok => { if (!ok) playReminderAlarmDefault(); });
      else playReminderAlarmDefault();
    }
    vibrateCategory("reminder");
    if (voiceOn && (reminderAlarmRounds === 1 || reminderAlarmRounds % 3 === 0)) {
      scheduleVoice(title ? voiceText(`পণ্য যুক্ত করতে হবে। ${title}`, `Please add products. ${title}`) : voiceText("পণ্য যুক্ত করতে হবে", "Please add products"), 1700);
    }
    if (reminderAlarmRounds >= 45) stopReminderAlarm(); // ~3 minute safety stop
  };
  round();
  reminderAlarmTimer = setInterval(round, 4000);
  try { window.addEventListener("pointerdown", stopReminderAlarm, true); } catch {}
  try { window.addEventListener("keydown", stopReminderAlarm, true); } catch {}
}
function playReminderAlarmDefault() {
  const c = audioCtx();
  if (!c) return;
  // King 2026-12-29: reminder ringtone = kalke select kora Royal Alert
  // (Order Option 4) — A-C#-E-A royal bell arpeggio x2, round e round e.
  const seq = [440.0, 554.37, 659.25, 880.0];
  seq.forEach((f, i) => chimeNote(c, f, i * 0.22, 0.95));
  seq.forEach((f, i) => chimeNote(c, f, 1.05 + i * 0.22, 0.95));
}
/** Security (non-crime) alert: short siren + voice. Crime = playCrimeAlarm. */
export function playSecurityAlarm(force = false) {
  if (typeof window === "undefined") return;
  if (force || (alertSoundEnabled() && notifPref("security", "sound"))) {
    const c = audioCtx();
    if (c) {
      const t0 = c.currentTime;
      const osc = c.createOscillator(); const gain = c.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(650, t0);
      osc.frequency.exponentialRampToValueAtTime(1450, t0 + 0.45);
      osc.frequency.exponentialRampToValueAtTime(650, t0 + 0.9);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.9, t0 + 0.05);
      gain.gain.setValueAtTime(0.9, t0 + 0.85);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.0);
      osc.connect(gain).connect(master || c.destination);
      osc.start(t0); osc.stop(t0 + 1.05);
    }
  }
  vibrateCategory("security");
  if (force || notifPref("security", "voice"))
    scheduleVoice(voiceText("নিরাপত্তা সতর্কতা। নিরাপত্তা সতর্কতা।", "Security alert. Security alert."), 1100);
}
/** Bug/System alert: distinct descending double-buzz + Bangla voice. */
export function playBugAlarm(force = false) {
  if (typeof window === "undefined") return;
  if (force || (alertSoundEnabled() && notifPref("bug", "sound"))) {
    const c = audioCtx();
    if (c) { beep(c, 1568, 0.32, 0.9, 0, "square"); beep(c, 1047, 0.32, 0.9, 0.38, "square"); beep(c, 1568, 0.4, 0.9, 0.76, "square"); }
  }
  vibrateCategory("bug");
  if (force || notifPref("bug", "voice"))
    scheduleVoice(voiceText("সিস্টেমে সমস্যা হয়েছে। সিস্টেমে সমস্যা হয়েছে।", "There is a system problem. There is a system problem."), 1200);
}
export function playInfoBeep(cat: NotifCategory = "info") {
  if (!alertSoundEnabled() || !notifPref(cat, "sound")) { vibrateCategory(cat); return; }
  const c = audioCtx();
  if (c) { beep(c, 1047, 0.28, 0.6, 0, "triangle"); beep(c, 1319, 0.28, 0.6, 0.3, "triangle"); }
  vibrateCategory(cat);
}
/** Payment: soft info bell only — never Royal, never new-order voice. */
export function playPaymentSound() { playInfoBeep("payment"); }
/** Return: soft bell + return voice (its own toggle/test category). */
export function playReturnSound(force = false) {
  playInfoBeep("return");
  if (force || notifPref("return", "voice"))
    scheduleVoice(voiceText("রিটার্নের অনুরোধ এসেছে", "A return request has arrived"), 900);
}
/** King 2026-12-28 new Cancel sound (Option 1 "Soft Descending"):
 *  gentle E-C-A descending soft tone, ekbar-i, tarpor voice
 *  "অর্ডার বাতিল হয়েছে" — order chime theke alada shunlei bujha jai. */
export function playCancelSound(force = false) {
  if (!force && (!alertSoundEnabled() || !notifPref("cancel", "sound"))) { vibrateCategory("cancel"); return; }
  const c = audioCtx();
  if (c) {
    chimeNote(c, 659.25, 0, 0.7, true);
    chimeNote(c, 523.25, 0.38, 0.65, true);
    chimeNote(c, 440, 0.76, 0.6, true);
  }
  vibrateCategory("cancel");
  if (force || notifPref("cancel", "voice")) scheduleVoice(voiceText("অর্ডার বাতিল হয়েছে", "Order cancelled"), 1500);
}
/** Settings test button per category: sound + voice + vibration ekbare. */
export async function playCategoryTest(cat: NotifCategory): Promise<boolean> {
  const ok = await unlockAudio(true);
  if (cat === "order") {
    orderAlarmBurst();
    scheduleVoice(voiceText("নতুন অর্ডার এসেছে", "New order received"), 2900);
  } else if (cat === "payment") playPaymentSound();
  else if (cat === "return") playReturnSound(true);
  else if (cat === "cancel") playCancelSound(true);
  else if (cat === "reminder") playReminderAlarm(undefined, true);
  else if (cat === "stock") playStockOutAlarm(undefined, true);
  else if (cat === "security") playCrimeAlarm(true);
  else if (cat === "bug") playBugAlarm(true);
  else playInfoBeep();
  return ok;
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

// King 2026-12-29: notification click korle off hbe — sob bajna bondho.
export function stopAllAlarms() {
  try { stopReminderAlarm(); } catch {}
  try { stopOrderAlarm(); } catch {}
  try { stopCustomAlarm(); } catch {}
  try { stopVoice(); } catch {}
  try { navigator.vibrate?.(0); } catch {}
}

export function notifyBrowser(title: string, body?: string, href?: string, category: NotifCategory = "info") {
  if (typeof window === "undefined") return;
  // King double-sound fix: every caller already played the ONE web
  // sound for this event. The native bridge notification has its own
  // channel alarm sound, so calling it here made 2 sounds together in
  // the app. In-app toast + web alarm cover foreground; FCM covers
  // closed-app tray. So in the APK: no second native notification.
  try {
    const bridge = (window as any).FirozaNative;
    if (bridge?.showNotification) return;
  } catch {}
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    const n = new Notification(title, { body: body || "", tag: title + (body || ""), silent: true }); // web sound already played — tray must not add a 2nd
    n.onclick = () => {
      stopAllAlarms(); // click = off
      window.focus();
      if (href) window.location.href = href;
      n.close();
    };
    n.onclose = () => stopAllAlarms();
  } catch {
    // Some mobile browsers require a service worker; in-app toast still shows.
  }
}
