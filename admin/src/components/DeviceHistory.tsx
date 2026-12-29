"use client";
// King 2026-12-28: device login history — Admin sees all staff devices,
// Operator only own (server enforces). Logout one device / all devices.
import { useEffect, useState } from "react";
import { LogOut, MonitorSmartphone, RefreshCw, ShieldCheck } from "lucide-react";
import { api, clearStaffSession, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";

export default function DeviceHistory() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [rows, setRows] = useState<any[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const load = () => api("/api/auth/devices")
    .then(d => setRows(d.data || []))
    .catch(e => setMsg(e.message));
  useEffect(() => { load(); }, []);

  async function logoutDevice(r: any) {
    if (!window.confirm(L("এই ডিভাইস লগআউট করবেন?", "Log out this device?"))) return;
    setBusy(r.familyId); setMsg("");
    try {
      await api(`/api/auth/devices/${encodeURIComponent(r.familyId)}`, { method: "DELETE" });
      if (r.current) { clearStaffSession(); window.location.replace("/login?expired=1"); return; }
      await load();
    } catch (e: any) { setMsg(e.message); }
    setBusy("");
  }
  async function logoutAll(r?: any) {
    if (!window.confirm(L("সব ডিভাইস লগআউট করবেন? আবার লগইন করতে হবে।",
      "Log out ALL devices? You will need to login again."))) return;
    setBusy("all"); setMsg("");
    try {
      const d = await api("/api/auth/devices/logout-all", { method: "POST",
        body: JSON.stringify(r?.userId ? { userId: r.userId } : {}) });
      if (d.self) { clearStaffSession(); window.location.replace("/login?expired=1"); return; }
      await load();
    } catch (e: any) { setMsg(e.message); }
    setBusy("");
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-2xl sm:text-3xl font-black">
        <MonitorSmartphone size={26} aria-hidden="true" className="mr-2 inline-block align-[-4px]" />
        {L("ডিভাইস লগইন হিস্ট্রি", "Device Login History")}
      </h1>
      <p className="text-sm text-slate-500">
        {L("কোন ডিভাইস থেকে লগইন হয়েছে, শেষ কখন ব্যবহার হয়েছে। সন্দেহ হলে সেই ডিভাইস লগআউট করুন।",
           "Which devices are logged in and when they were last used. Log out any device you do not recognise.")}
        {" "}<button type="button" onClick={load} className="font-black text-purple-700">
          <RefreshCw size={15} aria-hidden="true" className="mr-1 inline-block align-[-2px]" />{L("আবার লোড", "Reload")}
        </button>
      </p>
      {msg && <p role="alert" className="bg-red-50 text-red-600 rounded-2xl p-3 font-bold">{msg}</p>}
      {!rows ? <div className="bg-white rounded-3xl h-40 animate-pulse" />
        : rows.length === 0
        ? <p className="bg-white rounded-3xl p-6 text-center text-slate-400">{L("কোনো ডিভাইস নেই", "No devices")}</p>
        : rows.map(r => (
          <div key={r.familyId} className="bg-white rounded-3xl shadow-sm p-5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <b className="break-words">{r.deviceName || L("অজানা ডিভাইস", "Unknown device")}</b>
              {r.current && <span className="text-xs font-black px-2.5 py-1 rounded-full bg-green-100 text-green-700">
                <ShieldCheck size={13} aria-hidden="true" className="mr-1 inline-block align-[-2px]" />
                {L("এই ডিভাইস", "This device")}</span>}
              <span className={`text-xs font-black px-2.5 py-1 rounded-full ${r.active ? "bg-purple-50 text-purple-700" : "bg-slate-100 text-slate-500"}`}>
                {r.active ? L("লগইন আছে", "Logged in") : L("লগআউট", "Logged out")}
              </span>
              <span className="ml-auto text-xs text-slate-500 break-all">
                {r.name}{r.email ? ` • ${r.email}` : ""}{r.role ? ` (${r.role})` : ""}
              </span>
            </div>
            <p className="text-sm text-slate-600 mt-2 break-words">
              {[r.browser, r.location, r.ip ? `IP ${r.ip}` : ""].filter(Boolean).join(" • ")}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {L("লগইন", "Login")}: {fmtDateTime(r.loginAt)} • {L("শেষ ব্যবহার", "Last active")}: {fmtDateTime(r.lastActiveAt)}
            </p>
            {r.active && (
              <div className="flex flex-wrap gap-2 mt-3">
                <button type="button" disabled={!!busy} onClick={() => logoutDevice(r)}
                  className="min-h-[44px] px-4 rounded-full bg-red-50 text-red-600 font-black disabled:opacity-50">
                  <LogOut size={16} aria-hidden="true" className="mr-1.5 inline-block align-[-3px]" />
                  {L("এই ডিভাইস লগআউট", "Logout this device")}
                </button>
                <button type="button" disabled={!!busy} onClick={() => logoutAll(r)}
                  className="min-h-[44px] px-4 rounded-full bg-red-600 text-white font-black disabled:opacity-50">
                  {L("সব ডিভাইস লগআউট", "Logout all devices")}
                </button>
              </div>
            )}
          </div>
        ))}
    </div>
  );
}
