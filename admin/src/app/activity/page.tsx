"use client";
import { ReceiptText, RefreshCw } from "lucide-react";
// Admin activity/audit log (server: /api/admin/activity-logs, admin/manager).
import { useEffect, useState } from "react";
import { api, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Reveal } from "@/components/Shell";

export default function AdminActivity() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [rows, setRows] = useState<any[] | null>(null);
  const [msg, setMsg] = useState("");
  const [role, setRole] = useState("");
  const load = (r = role) => {
    setRows(null);
    api("/api/admin/activity-logs" + (r ? `?role=${encodeURIComponent(r)}` : ""))
      .then(d => setRows(d.data || []))
      .catch(e => { setRows([]); setMsg(e.message); });
  };
  useEffect(() => { load(""); /* eslint-disable-next-line */ }, []);
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl sm:text-3xl font-black mb-1"><ReceiptText size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("কার্যকলাপ লগ", "Activity Log")}</h1>
      <p className="text-sm text-slate-500 mb-4">{L("কে কখন কী করেছে — সর্বশেষ ২০০টি রেকর্ড (অপারেটরের কাজসহ)।", "Who did what and when — latest 200 records, including operator actions.")}</p>
      {msg && <p role="status" className="mb-3 rounded-2xl bg-red-50 p-3 text-sm font-bold text-red-600">{msg}</p>}
      <div className="flex flex-wrap gap-2 mb-4">
        {[["", L("সবাই", "Everyone")], ["admin", L("অ্যাডমিন", "Admin")], ["manager", L("ম্যানেজার", "Manager")], ["operator", L("অপারেটর", "Operator")]].map(([v, label]) => (
          <button key={v || "all"} type="button" aria-pressed={role === v}
            onClick={() => { setRole(v); load(v); }}
            className={`min-h-[44px] px-4 py-2 rounded-full text-sm font-black ${role === v ? "grad text-white shadow" : "bg-white text-purple-700 border-2 border-purple-200"}`}>{label}</button>
        ))}
        <button type="button" onClick={() => load()} className="ml-auto inline-flex min-h-[44px] items-center bg-purple-50 text-purple-700 font-black px-4 py-2 rounded-full text-sm"><RefreshCw size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("আবার লোড", "Reload")}</button>
      </div>
      {rows === null && <div className="bg-white rounded-3xl h-40 animate-pulse" />}
      {rows?.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কোনো রেকর্ড নেই", "No records")}</p>}
      <div className="space-y-2">
        {(rows || []).map(r => (
          <Reveal key={r._id}><div className="bg-white rounded-2xl shadow-sm p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-black px-2.5 py-1 rounded-full bg-purple-50 text-purple-700">{r.action}</span>
              <b className="break-words">{r.actorName || r.actorEmail || "—"}</b>
              {r.role && <span className="text-xs font-bold text-slate-500">({r.role})</span>}
              <span className="ml-auto text-xs text-slate-400">{r.createdAt ? fmtDateTime(r.createdAt) : ""}</span>
            </div>
            {r.detail && <p className="text-sm text-slate-600 mt-1 break-words">{r.detail}</p>}
            {(r.actorEmail || r.ip) && <p className="text-xs text-slate-400 mt-1 break-all">{[r.actorEmail, r.ip].filter(Boolean).join(" • ")}</p>}
          </div></Reveal>
        ))}
      </div>
    </div>
  );
}
