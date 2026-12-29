"use client";
import { useCallback, useEffect, useState } from "react";
import { AlarmClock, Trash2, Plus,
  Bell, BellOff, Check, Mic, Music, Package, Save, Siren, Square, TriangleAlert, Upload, VolumeX, Play,
} from "lucide-react";
import { Reveal } from "@/components/Shell";
import AlertControls from "@/components/AlertControls";
import NotificationCategories from "@/components/NotificationCategories";
import { api, isOperator, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { fireToast, stopReminderAlarm, playProductAddAlarm, playStockOutAlarm, unlockAudio, productAlarmEnabled, productVoiceEnabled, setProductAlarmEnabled, setProductVoiceEnabled, getAlarmSound, setAlarmSoundLocal, refreshAlarmSound, previewAlarmSound, stopCustomAlarm, type AlarmSoundSetting } from "@/lib/alerts";
import {
  fetchReminders, normalizeReminder, dueAt, loadLocalReminders, saveLocalReminders,
  STOCK_INTERVAL_KEY, stockReminderMinutes, stockReminderEnabled, setStockReminderEnabled, type Reminder,
} from "@/lib/reminders";

const changed = () => window.dispatchEvent(new Event("firoza-reminders-changed"));

export default function AdminReminders() {
  const { t } = useLang();
  const unitLabel = (u: string) => t(u === "hours" ? "reminders.hours" : "reminders.minutes");
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [serverOk, setServerOk] = useState(true);
  const [msg, setMsg] = useState("");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [value, setValue] = useState("60");
  const [clockTime, setClockTime] = useState("");
  const [unit, setUnit] = useState<"minutes" | "hours">("minutes");
  const [stockMinutes, setStockMinutes] = useState("60");
  const [stockOn, setStockOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alarmOn, setAlarmOn] = useState(true);
  const [alarmSound, setAlarmSound] = useState<AlarmSoundSetting>(() => getAlarmSound());
  const [alarmBusy, setAlarmBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);

  const load = useCallback(async () => {
    const { reminders: list, serverOk: ok } = await fetchReminders();
    setReminders(list);
    setServerOk(ok);
  }, []);

  useEffect(() => {
    load();
    setStockMinutes(String(stockReminderMinutes()));
    setStockOn(stockReminderEnabled());
    setAlarmOn(productAlarmEnabled());
    refreshAlarmSound().then(setAlarmSound).catch(() => {});
    setVoiceOn(productVoiceEnabled());
    const t = setInterval(load, 30_000); // keep "next due" fresh
    return () => clearInterval(t);
  }, [load]);

  async function create(e: any) {
    e.preventDefault();
    const intervalValue = Number(value);
    if (!title.trim()) return setMsg(t("reminders.errTitle"));
    const cap = unit === "minutes" ? 10080 : unit === "hours" ? 720 : 365;
    if (!Number.isInteger(intervalValue) || intervalValue < 1 || intervalValue > cap)
      return setMsg(t("reminders.errInterval"));
    const body = { title: title.trim(), message: message.trim(), intervalValue, intervalUnit: unit, clockTime: clockTime || undefined, isActive: true };
    setBusy(true);
    try {
      await api("/api/admin/reminders", { method: "POST", body: JSON.stringify(body) });
      setMsg(t("reminders.created", { title: body.title, value: intervalValue, unit: unitLabel(unit) }));
      setTitle(""); setMessage("");
    } catch (err: any) {
      const unreachable = /Cannot reach the server|সার্ভারে পৌঁছানো/.test(String(err?.message || ""));
      if (unreachable) {
        // Server unreachable — keep it on this device so it still fires.
        const local = normalizeReminder({
          ...body, id: "local-" + Date.now(), createdAt: new Date().toISOString(), local: true,
        });
        saveLocalReminders([...loadLocalReminders(), local]);
        setMsg(t("reminders.createdLocal", { title: body.title }));
        setTitle(""); setMessage("");
      } else {
        // Validation/permission error: show it, keep the form, no local copy
        // (a local fallback here created duplicates and hid real errors).
        setMsg((err?.message || ""));
      }
    } finally {
      setBusy(false);
      await load();
      changed();
    }
  }

  async function toggle(r: Reminder) {
    const next = !r.isActive;
    if (!next) stopReminderAlarm(); // off chaplei bajna bondho
    setReminders(prev => prev.map(x => (x.id === r.id ? { ...x, isActive: next } : x)));
    if (r.local) {
      saveLocalReminders(loadLocalReminders().map(x => (x.id === r.id ? { ...x, isActive: next } : x)));
    } else {
      try {
        await api(`/api/admin/reminders/${r.id}`, { method: "PATCH", body: JSON.stringify({ isActive: next }) });
      } catch (err: any) {
        setMsg(err.message);
        load();
      }
    }
    changed();
  }

  async function remove(r: Reminder) {
    if (!confirm(t("reminders.confirmDelete", { title: r.title }))) return;
    stopReminderAlarm();
    setReminders(prev => prev.filter(x => x.id !== r.id));
    if (r.local) {
      saveLocalReminders(loadLocalReminders().filter(x => x.id !== r.id));
    } else {
      try {
        await api(`/api/admin/reminders/${r.id}`, { method: "DELETE" });
      } catch (err: any) {
        setMsg(err.message);
        load();
      }
    }
    changed();
  }

  function saveStockInterval() {
    const v = Math.max(1, Number(stockMinutes) || 60);
    try { localStorage.setItem(STOCK_INTERVAL_KEY, String(v)); } catch {}
    setStockMinutes(String(v));
    fireToast({
      kind: "stock",
      title: t("reminders.stockSetTitle"),
      body: t("reminders.stockSetBody", { minutes: v }),
      href: "/products",
    });
    setMsg(t("reminders.stockSetMsg", { minutes: v }));
  }

  async function testProductAlarm() {
    await unlockAudio();
    try { localStorage.setItem("firoza-sound-enabled", "1"); } catch {}
    playProductAddAlarm(undefined, true);
    fireToast({ kind: "stock", title: t("reminders.productAlarmTitle"), body: t("reminders.productAlarmTestBody"), href: "/products" });
  }


  // ---- Custom alarm sound (upload own; default always fallback) ----
  async function uploadAlarmSound(file: File) {
    if (!/\.(mp3|wav|ogg|m4a|aac|webm)$/i.test(file.name) && !file.type.startsWith("audio/"))
      return setMsg(t("alarm.badType"));
    if (file.size > 5 * 1024 * 1024) return setMsg(t("alarm.tooBig"));
    setAlarmBusy(true);
    try {
      const dataUrl: string = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const res = await api("/api/admin/settings/alarm-sound", {
        method: "POST", body: JSON.stringify({ dataUrl, name: file.name, mode: "custom" }),
      });
      setAlarmSound(res.data); setAlarmSoundLocal(res.data);
      setMsg(t("alarm.savedCustom", { name: file.name }));
    } catch (err: any) { setMsg(err.message); }
    finally { setAlarmBusy(false); }
  }
  async function selectAlarmMode(mode: "default" | "custom") {
    setAlarmBusy(true);
    try {
      const res = await api("/api/admin/settings/alarm-sound", { method: "POST", body: JSON.stringify({ mode }) });
      setAlarmSound(res.data); setAlarmSoundLocal(res.data);
      setMsg(mode === "custom" ? t("alarm.savedCustom", { name: res.data.customName }) : t("alarm.savedDefault"));
    } catch (err: any) { setMsg(err.message); }
    finally { setAlarmBusy(false); }
  }
  async function removeAlarmSound() {
    setAlarmBusy(true);
    try {
      const res = await api("/api/admin/settings/alarm-sound", { method: "DELETE" });
      stopCustomAlarm();
      setAlarmSound(res.data); setAlarmSoundLocal(res.data);
      setMsg(t("alarm.removed"));
    } catch (err: any) { setMsg(err.message); }
    finally { setAlarmBusy(false); }
  }

  const input = "min-h-[44px] border rounded-xl px-3 py-2.5 outline-none focus:border-purple-500 bg-white w-full min-w-0";
  const label = "block text-xs font-bold text-slate-500 mb-1";

  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-black mb-4"><AlarmClock size={26} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px] text-purple-700" />{t("reminders.title")}</h1>
      <div className="mb-5"><AlertControls /></div>
      <NotificationCategories />
      {msg && <p role="status" className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm font-bold break-words">{msg}</p>}
      {!serverOk && (
        <p role="alert" className="bg-amber-50 text-amber-800 rounded-xl p-3 mb-3 text-sm font-bold">
          {t("reminders.serverDown")}
        </p>
      )}

      <Reveal>
        <form onSubmit={create} className="bg-white rounded-3xl shadow-sm p-4 sm:p-5 mb-5">
          <h2 className="font-black text-lg mb-4 flex items-center gap-2"><AlarmClock size={20} /> {t("reminders.new")}</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 [&>*]:min-w-0">
            <div>
              <label className={label} htmlFor="reminder-fieldTitle">{t("reminders.fieldTitle")}</label>
              <input id="reminder-fieldTitle" aria-label={t("reminders.fieldTitle")} required placeholder={t("reminders.titlePlaceholder")} value={title}
                onChange={e => setTitle(e.target.value)} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="reminder-fieldMessage">{t("reminders.fieldMessage")}</label>
              <input id="reminder-fieldMessage" aria-label={t("reminders.fieldMessage")} placeholder={t("reminders.messagePlaceholder")} value={message}
                onChange={e => setMessage(e.target.value)} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="reminder-fieldInterval">{t("reminders.fieldInterval")}</label>
              <input id="reminder-fieldInterval" aria-label={t("reminders.fieldInterval")} required type="number" min="1" value={value}
                onChange={e => setValue(e.target.value)} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="reminder-fieldUnit">{t("reminders.fieldUnit")}</label>
              <select id="reminder-fieldUnit" aria-label={t("reminders.fieldUnit")} value={unit} onChange={e => setUnit(e.target.value as "minutes" | "hours")} className={input}>
                <option value="minutes">{t("reminders.minutes")}</option>
                <option value="hours">{t("reminders.hours")}</option>
              </select>
            </div>
            <div>
              <label className={label} htmlFor="reminder-clockTime">⏰ Alarm clock time (protidin)</label>
              <input id="reminder-clockTime" aria-label="Alarm clock time" type="time" value={clockTime}
                onChange={e => setClockTime(e.target.value)} className={input} />
              <p className="text-xs text-slate-400 mt-1">Time dile protidin oi time e Royal Alert ringtone bajbe. Khali rakhle interval reminder.</p>
            </div>
          </div>
          <button disabled={busy} className="grad text-white font-black rounded-xl px-5 sm:px-6 py-3 mt-4 disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap max-w-full">
            <Plus size={18} /> {busy ? t("reminders.saving") : t("reminders.add")}
          </button>
          <p className="text-xs text-slate-400 mt-2">{t("reminders.hint")}</p>
        </form>
      </Reveal>

      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-4 sm:p-5 mb-5">
          <h2 className="font-black text-lg mb-1"><TriangleAlert size={19} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px] text-amber-600" />{t("reminders.stockTitle")}</h2>
          <p className="text-sm text-slate-500 mb-3">{t("reminders.stockHint")}</p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-36 min-w-0">
              <label className={label} htmlFor="reminder-stockInterval">{t("reminders.stockInterval")}</label>
              <input id="reminder-stockInterval" aria-label={t("reminders.stockInterval")} type="number" min="1" value={stockMinutes}
                onChange={e => setStockMinutes(e.target.value)} className={input} />
            </div>
            <button onClick={saveStockInterval}
              className="inline-flex min-h-[44px] items-center bg-purple-50 text-purple-700 font-black rounded-xl px-5 py-2.5 whitespace-nowrap shrink-0"><Save size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("reminders.save")}</button>
            <button aria-pressed={stockOn} onClick={() => { const v = !stockOn; setStockOn(v); setStockReminderEnabled(v); if (!v) stopReminderAlarm(); changed(); }}
              className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap shrink-0 ${stockOn ? "bg-green-100 text-green-700" : "bg-red-50 text-red-700"}`}>
              {stockOn ? t("reminders.on") : t("reminders.off")}
            </button>
          </div>
          <div className="border-t mt-4 pt-4">
            <h3 className="font-black"><Package size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("reminders.productAlarmTitle")}</h3>
            <p className="text-sm text-slate-500 mt-1 mb-3">{t("reminders.productAlarmHint")}</p>
            <div className="flex flex-wrap gap-2">
              <button aria-pressed={alarmOn} onClick={() => { const v = !alarmOn; setAlarmOn(v); setProductAlarmEnabled(v); }}
                className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap ${alarmOn ? "bg-green-100 text-green-700" : "bg-purple-50 text-purple-700"}`}>
                {alarmOn ? <><Bell size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("reminders.productAlarmOn")}</> : <><BellOff size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("reminders.productAlarmOff")}</>}
              </button>
              <button aria-pressed={voiceOn} onClick={() => { const v = !voiceOn; setVoiceOn(v); setProductVoiceEnabled(v); }}
                className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap ${voiceOn ? "bg-green-100 text-green-700" : "bg-purple-50 text-purple-700"}`}>
                {voiceOn ? <><Mic size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("reminders.productVoiceOn")}</> : <><VolumeX size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("reminders.productVoiceOff")}</>}
              </button>
              <button onClick={async () => { await unlockAudio(); playStockOutAlarm(undefined, true); }}
                className="bg-red-50 text-red-700 inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap">
                <Siren size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("reminders.stockOutTest")}
              </button>
              <button onClick={testProductAlarm}
                className="grad text-white inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap">
                <Play size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("reminders.productAlarmTest")}
              </button>
            </div>
          </div>
          <div className="border-t mt-4 pt-4">
            <h3 className="font-black"><Music size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("alarm.title")}</h3>
            <p className="text-sm text-slate-500 mt-1 mb-3">{t("alarm.hint")}</p>
            <div className="flex flex-wrap gap-2 items-center">
              {!isOperator() && <button aria-pressed={alarmSound.mode === "default"} disabled={alarmBusy} onClick={() => selectAlarmMode("default")}
                className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap disabled:opacity-50 ${alarmSound.mode === "default" ? "bg-green-100 text-green-700" : "bg-purple-50 text-purple-700"}`}>
                <Bell size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("alarm.default")}{alarmSound.mode === "default" ? <> <Check size={14} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-2px]" />{t("alarm.selected")}</> : ""}
              </button>}
              {!isOperator() && <button aria-pressed={alarmSound.mode === "custom"} disabled={alarmBusy || !alarmSound.hasCustom} onClick={() => selectAlarmMode("custom")}
                className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap disabled:opacity-50 ${alarmSound.mode === "custom" ? "bg-green-100 text-green-700" : "bg-purple-50 text-purple-700"}`}>
                <Music size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("alarm.custom")}{alarmSound.mode === "custom" ? <> <Check size={14} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-2px]" />{t("alarm.selected")}</> : ""}
              </button>}
              {!isOperator() && <label className={`grad text-white inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap cursor-pointer ${alarmBusy ? "opacity-50 pointer-events-none" : ""}`}>
                {alarmBusy ? t("alarm.uploading") : <><Upload size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("alarm.upload")}</>}
                <input type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a" aria-label={t("alarm.upload")} className="sr-only absolute opacity-0 pointer-events-none"
                  onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadAlarmSound(f); }} />
              </label>}
              <button onClick={async () => { await unlockAudio(); previewAlarmSound("default"); }}
                className="bg-purple-50 text-purple-700 inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap">
                <Play size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("alarm.default")} {t("alarm.preview")}
              </button>
              {alarmSound.hasCustom && (
                <button onClick={async () => { await unlockAudio(); previewAlarmSound("custom"); }}
                  className="bg-purple-50 text-purple-700 inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap">
                  <Play size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("alarm.custom")} {t("alarm.preview")}
                </button>
              )}
              <button onClick={() => stopCustomAlarm()}
                className="bg-red-50 text-red-700 inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap">
                <Square size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("alarm.stop")}
              </button>
              {alarmSound.hasCustom && !isOperator() && (
                <button disabled={alarmBusy} onClick={removeAlarmSound}
                  className="bg-red-50 text-red-700 inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap disabled:opacity-50">
                  <Trash2 size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("alarm.remove")}
                </button>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-2 break-words">
              {alarmSound.hasCustom ? <><Music size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{alarmSound.customName}</> : t("alarm.noCustom")}
            </p>
          </div>

        </div>
      </Reveal>

      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-4 sm:p-5">
          <h2 className="font-black text-lg mb-3">{t("reminders.all", { count: reminders.length })}</h2>
          {reminders.length === 0 && (
            <p className="text-center text-slate-400 py-6"><AlarmClock size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("reminders.empty")}</p>
          )}
          <div className="space-y-2">
            {reminders.map(r => (
              <div key={r.id} className={`flex flex-wrap items-center gap-3 border rounded-2xl px-4 py-3 ${r.isActive ? "" : "opacity-55"}`}>
                <span className="text-2xl shrink-0"><AlarmClock size={24} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
                <div className="min-w-0 flex-1">
                  <b className="block leading-snug break-words">{r.title}</b>
                  {r.message && <span className="block text-sm text-slate-500 break-words">{r.message}</span>}
                  <span className="block text-xs text-slate-400 mt-0.5">
                    {t("reminders.every", { value: r.intervalValue, unit: unitLabel(r.intervalUnit) })}
                    {r.isActive && <> • {t("reminders.next", { time: fmtDateTime(dueAt(r)) })}</>}
                    {r.local ? ` • ${t("reminders.onThisDevice")}` : ""}
                  </span>
                </div>
                <button aria-pressed={r.isActive} onClick={() => toggle(r)}
                  className={`font-black text-sm px-4 py-1.5 rounded-full whitespace-nowrap shrink-0 ${r.isActive ? "bg-green-100 text-green-700" : "bg-purple-50 text-purple-700"}`}>
                  {r.isActive ? <><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-green-500 align-middle" />{t("reminders.on")}</> : <><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-slate-300 align-middle" />{t("reminders.off")}</>}
                </button>
                <button onClick={() => remove(r)} aria-label={t("reminders.delete")}
                  className="text-red-600 bg-red-50 p-2 rounded-full shrink-0">
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </Reveal>
    </div>
  );
}
