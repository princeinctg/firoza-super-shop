"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Reveal } from "@/components/Shell";

const CATS: [string, string, string][] = [
  ["orders", "অর্ডার", "Orders"], ["payments", "পেমেন্ট", "Payments"],
  ["stock", "মজুদ", "Stock"], ["support", "অভিযোগ", "Support"],
  ["tasks", "কাজ/ঘোষণা", "Tasks/Announcements"], ["admin", "অ্যাডমিন", "Admin"],
  ["system", "সিস্টেম", "System"], ["security", "নিরাপত্তা (সবসময় চালু)", "Security (always on)"],
];
export default function SupportPage() {
  const { lang } = useLang(); const L = (b: string, e: string) => lang === "en" ? e : b;
  const [rows, setRows] = useState<any[]>([]); const [msg, setMsg] = useState("");
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [title, setTitle] = useState(""); const [body, setBody] = useState("");
  const [stockName, setStockName] = useState("");
  const role = typeof window !== "undefined" ? localStorage.getItem("firoza-admin-role") : "";
  const load = useCallback(() => {
    api("/api/admin/support").then(d => setRows(d.data || [])).catch(e => setMsg("❌ " + e.message));
    api("/api/notifications/preferences").then(d => setPrefs(d.data.preferences || {})).catch(() => {});
  }, []);
  useEffect(load, [load]);
  const patch = async (id: string, data: any) => {
    try { await api(`/api/admin/support/${id}`, { method: "PATCH", body: JSON.stringify(data) }); load(); }
    catch (e: any) { setMsg("❌ " + e.message); }
  };
  const togglePref = async (c: string) => {
    if (c === "security") return;
    const next = { ...prefs, [c]: prefs[c] === false };
    setPrefs(next);
    try { await api("/api/notifications/preferences", { method: "PATCH", body: JSON.stringify({ preferences: next }) }); }
    catch (e: any) { setMsg("❌ " + e.message); load(); }
  };
  return <div className="space-y-5 max-w-3xl mx-auto">
    <Reveal><h1 className="text-2xl font-black">🆘 {L("অভিযোগ ও সাপোর্ট", "Complaints & Support")}</h1></Reveal>
    {msg && <p className="font-bold">{msg}</p>}
    <Reveal><section className="bg-white rounded-3xl border p-5 space-y-3">
      <h2 className="font-black">🔔 {L("নোটিফিকেশন সেটিংস", "Notification settings")}</h2>
      <div className="grid sm:grid-cols-2 gap-2">
        {CATS.map(([c, bn, en]) => <button key={c} onClick={() => togglePref(c)}
          className="flex items-center justify-between gap-2 border rounded-2xl px-4 py-3 font-bold text-left">
          <span>{L(bn, en)}</span>
          <span className={prefs[c] === false ? "text-slate-400" : "text-green-600"}>
            {prefs[c] === false ? L("বন্ধ", "Off") : L("চালু", "On")}</span>
        </button>)}
      </div>
    </section></Reveal>
    {role !== "operator" && <Reveal><section className="bg-white rounded-3xl border p-5 space-y-3">
      <h2 className="font-black">📢 {L("অপারেটরদের ঘোষণা", "Announce to operators")}</h2>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder={L("শিরোনাম", "Title")}
        className="w-full border-2 rounded-2xl px-4 py-3" />
      <textarea value={body} onChange={e => setBody(e.target.value)} placeholder={L("বার্তা", "Message")}
        className="w-full border-2 rounded-2xl px-4 py-3" rows={3} />
      <button className="grad px-5 py-3 rounded-full font-black text-white"
        onClick={async () => { try {
          await api("/api/admin/notifications/announce", { method: "POST",
            body: JSON.stringify({ title, message: body, target: "operator" }) });
          setTitle(""); setBody(""); setMsg("✅ " + L("ঘোষণা পাঠানো হয়েছে", "Announcement sent"));
        } catch (e: any) { setMsg("❌ " + e.message); } }}>{L("পাঠান", "Send")}</button>
    </section></Reveal>}
    <Reveal><section className="bg-white rounded-3xl border p-5 space-y-3">
      <h2 className="font-black">📦 {L("Stock update request", "Stock update request")}</h2>
      <div className="flex flex-wrap gap-2">
        <input value={stockName} onChange={e => setStockName(e.target.value)}
          placeholder={L("প্রোডাক্টের নাম", "Product name")} className="flex-1 min-w-[180px] border-2 rounded-2xl px-4 py-3" />
        <button className="grad px-5 py-3 rounded-full font-black text-white"
          onClick={async () => { try {
            await api("/api/admin/stock-requests", { method: "POST", body: JSON.stringify({ productName: stockName }) });
            setStockName(""); setMsg("✅ " + L("Request পাঠানো হয়েছে", "Request sent"));
          } catch (e: any) { setMsg("❌ " + e.message); } }}>{L("পাঠান", "Send")}</button>
      </div>
    </section></Reveal>
    {rows.length === 0 && <p className="text-center text-slate-400 py-8">{L("কোনো অভিযোগ নেই", "No complaints")}</p>}
    {rows.map(r => <Reveal key={r._id}><article className="bg-white rounded-3xl border p-5 space-y-2">
      <div className="flex flex-wrap gap-2 items-center">
        <b className="break-words">{r.subject}</b>
        <span className="text-xs font-black px-2 py-1 rounded-full bg-purple-50 text-purple-700">{r.status}</span>
        {r.orderNumber && <span className="text-xs font-bold">{r.orderNumber}</span>}
      </div>
      <p className="text-sm text-slate-600 break-words">{r.name} {r.phone ? `• ${r.phone}` : ""}</p>
      <p className="break-words">{r.message}</p>
      <p className="text-xs text-slate-400">{new Date(r.createdAt).toLocaleString()}</p>
      <div className="flex flex-wrap gap-2">
        {["in-progress", "resolved", "closed"].map(st =>
          <button key={st} onClick={() => patch(r._id, { status: st })}
            className="px-3 py-2 rounded-full border font-bold text-sm">{st}</button>)}
      </div>
    </article></Reveal>)}
  </div>;
}
