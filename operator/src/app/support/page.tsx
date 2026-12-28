"use client";
import { useCallback, useEffect, useState } from "react";
import { api, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Reveal } from "@/components/Shell";
import AppIcon from "@/components/AppIcon";

const CATS: [string, string, string][] = [
  ["orders", "অর্ডার", "Orders"], ["payments", "পেমেন্ট", "Payments"],
  ["stock", "মজুদ", "Stock"], ["support", "অভিযোগ", "Support"],
  ["tasks", "কাজ/ঘোষণা", "Tasks/Announcements"], ["admin", "অ্যাডমিন", "Admin"],
  ["system", "সিস্টেম", "System"], ["security", "নিরাপত্তা (সবসময় চালু)", "Security (always on)"],
];
export default function SupportPage() {
  const { lang } = useLang(); const L = (b: string, e: string) => lang === "en" ? e : b;
  const [rows, setRows] = useState<any[] | null>(null); const [msg, setMsg] = useState("");
  const [operators, setOperators] = useState<any[]>([]); const [meId, setMeId] = useState("");
  const [resolution, setResolution] = useState<Record<string, string>>({});
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [title, setTitle] = useState(""); const [body, setBody] = useState("");
  const [stockName, setStockName] = useState("");
  const role = "operator"; // operator panel: announce is admin-only, never shown here
  const load = useCallback(() => {
    api("/api/admin/support").then(d => setRows(d.data || []))
      .catch(e => { setRows([]); setMsg(e.message); });
    api("/api/notifications/preferences").then(d => setPrefs(d.data.preferences || {})).catch(() => {});
    api("/api/auth/me").then(d => setMeId(String(d.user?.id || d.user?._id || ""))).catch(() => {});
    
    /* eslint-disable-next-line */
  }, []);
  useEffect(load, [load]);
  const patch = async (id: string, data: any) => {
    try { await api(`/api/admin/support/${id}`, { method: "PATCH", body: JSON.stringify(data) }); load(); }
    catch (e: any) { setMsg(e.message); }
  };
  const togglePref = async (c: string) => {
    if (c === "security") return;
    const next = { ...prefs, [c]: prefs[c] === false };
    setPrefs(next);
    try { await api("/api/notifications/preferences", { method: "PATCH", body: JSON.stringify({ preferences: next }) }); }
    catch (e: any) { setMsg(e.message); load(); }
  };
  return <div className="space-y-5 max-w-3xl mx-auto">
    <Reveal><h1 className="flex items-center gap-2 text-2xl font-black"><AppIcon kind="support" size={25} className="text-purple-600" />{L("অভিযোগ ও সাপোর্ট", "Complaints & Support")}</h1></Reveal>
    {msg && <p className="font-bold">{msg}</p>}
    <Reveal><section className="bg-white rounded-3xl border p-5 space-y-3">
      <h2 className="flex items-center gap-2 font-black"><AppIcon kind="bell" size={18} className="text-purple-600" />{L("নোটিফিকেশন সেটিংস", "Notification settings")}</h2>
      <div className="grid sm:grid-cols-2 gap-2">
        {CATS.map(([c, bn, en]) => <button key={c} onClick={() => togglePref(c)}
          className="flex items-center justify-between gap-2 border rounded-2xl px-4 py-3 font-bold text-left">
          <span>{L(bn, en)}</span>
          <span className={`inline-flex items-center gap-1 ${prefs[c] === false ? "text-slate-400" : "text-green-600"}`}>
            <AppIcon kind={prefs[c] === false ? "bellOff" : "bellRing"} size={15} />{prefs[c] === false ? L("বন্ধ", "Off") : L("চালু", "On")}</span>
        </button>)}
      </div>
    </section></Reveal>
    {role !== "operator" && <Reveal><section className="bg-white rounded-3xl border p-5 space-y-3">
      <h2 className="flex items-center gap-2 font-black"><AppIcon kind="megaphone" size={18} className="text-purple-600" />{L("অপারেটরদের ঘোষণা", "Announce to operators")}</h2>
      <input aria-label={L("শিরোনাম", "Title")} value={title} onChange={e => setTitle(e.target.value)} placeholder={L("শিরোনাম", "Title")}
        className="w-full border-2 rounded-2xl px-4 py-3" />
      <textarea aria-label={L("বার্তা", "Message")} value={body} onChange={e => setBody(e.target.value)} placeholder={L("বার্তা", "Message")}
        className="w-full border-2 rounded-2xl px-4 py-3" rows={3} />
      <button className="grad inline-flex items-center gap-1.5 px-5 py-3 rounded-full font-black text-white"
        onClick={async () => { if (!title.trim() || !body.trim()) { setMsg(L("শিরোনাম ও বার্তা দুটোই লিখুন", "Write both title and message")); return; } try {
          await api("/api/admin/notifications/announce", { method: "POST",
            body: JSON.stringify({ title, message: body, target: "operator" }) });
          setTitle(""); setBody(""); setMsg(L("ঘোষণা পাঠানো হয়েছে", "Announcement sent"));
        } catch (e: any) { setMsg(e.message); } }}><AppIcon kind="send" size={15} />{L("পাঠান", "Send")}</button>
    </section></Reveal>}
    <Reveal><section className="bg-white rounded-3xl border p-5 space-y-3">
      <h2 className="flex items-center gap-2 font-black"><AppIcon kind="package" size={18} className="text-purple-600" />{L("Stock update request", "Stock update request")}</h2>
      <div className="flex flex-wrap gap-2">
        <input aria-label={L("প্রোডাক্টের নাম", "Product name")} value={stockName} onChange={e => setStockName(e.target.value)}
          placeholder={L("প্রোডাক্টের নাম", "Product name")} className="flex-1 min-w-[180px] border-2 rounded-2xl px-4 py-3" />
        <button className="grad inline-flex items-center gap-1.5 px-5 py-3 rounded-full font-black text-white"
          onClick={async () => { if (!stockName.trim()) { setMsg(L("প্রোডাক্টের নাম লিখুন", "Write the product name")); return; } try {
            await api("/api/admin/stock-requests", { method: "POST", body: JSON.stringify({ productName: stockName.trim() }) });
            setStockName(""); setMsg(L("Request পাঠানো হয়েছে", "Request sent"));
          } catch (e: any) { setMsg(e.message); } }}><AppIcon kind="send" size={15} />{L("পাঠান", "Send")}</button>
      </div>
    </section></Reveal>
    {rows === null && <div className="bg-white rounded-3xl h-32 animate-pulse" />}
    {rows?.length === 0 && <p className="text-center text-slate-400 py-8">{L("কোনো অভিযোগ নেই", "No complaints")}</p>}
    {(rows || []).map(r => <Reveal key={r._id}><article className="bg-white rounded-3xl border p-5 space-y-2">
      <div className="flex flex-wrap gap-2 items-center">
        <b className="break-words">{r.subject}</b>
        <span className="text-xs font-black px-2 py-1 rounded-full bg-purple-50 text-purple-700">{{ open: L("খোলা", "Open"), "in-progress": L("চলমান", "In progress"), resolved: L("সমাধান হয়েছে", "Resolved"), closed: L("বন্ধ", "Closed") }[r.status as string] || r.status}</span>
        {r.assignedOperator && <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500"><AppIcon kind="briefcase" size={13} /> {String(r.assignedOperator) === meId ? L("আমার দায়িত্বে", "Assigned to me") : L("অপারেটরকে দেওয়া হয়েছে", "Assigned to operator")}</span>}
        {r.orderNumber && <span className="text-xs font-bold">{r.orderNumber}</span>}
      </div>
      <p className="text-sm text-slate-600 break-words">{r.name} {r.phone ? `• ${r.phone}` : ""}</p>
      <p className="break-words">{r.message}</p>
      <p className="text-xs text-slate-400">{fmtDateTime(r.createdAt)}</p>
      {r.resolution && <p className="flex items-start gap-1.5 text-sm bg-green-50 text-green-800 rounded-xl px-3 py-2 break-words"><AppIcon kind="checkCircle" size={15} className="mt-0.5" /> {r.resolution}</p>}
      <div className="flex flex-wrap gap-2">
        {(["in-progress", "resolved", "closed"] as const).map(st =>
          <button key={st} onClick={() => patch(r._id, { status: st, ...(resolution[r._id]?.trim() ? { resolution: resolution[r._id].trim() } : {}) })}
            aria-pressed={r.status === st}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full border font-bold text-sm ${r.status === st ? "grad text-white border-transparent" : ""}`}>
            <AppIcon kind={st === "in-progress" ? "play" : st === "resolved" ? "checkCircle" : "xCircle"} size={14} />
            {{ "in-progress": L("চলমান করুন", "Start"), resolved: L("সমাধান হয়েছে", "Resolve"), closed: L("বন্ধ করুন", "Close") }[st]}</button>)}
        {meId && String(r.assignedOperator || "") !== meId && (
            <button onClick={() => patch(r._id, { assignedOperator: meId })}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-purple-50 text-purple-700 font-bold text-sm"><AppIcon kind="briefcase" size={14} /> {L("আমি নিচ্ছি", "Assign to me")}</button>
          )}
      </div>
      <div className="flex flex-wrap gap-2">
        <input aria-label={L("সমাধান লিখুন (ঐচ্ছিক)", "Write the resolution (optional)")} value={resolution[r._id] ?? ""} onChange={e => setResolution({ ...resolution, [r._id]: e.target.value })}
          placeholder={L("সমাধান লিখুন (ঐচ্ছিক)…", "Write the resolution (optional)…")}
          className="flex-1 min-w-[180px] border-2 rounded-2xl px-4 py-2.5" />
        <button onClick={() => { if (resolution[r._id]?.trim()) patch(r._id, { resolution: resolution[r._id].trim() }); }}
          className="grad inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full font-black text-white text-sm"><AppIcon kind="save" size={15} />{L("সমাধান সেভ", "Save resolution")}</button>
      </div>
    </article></Reveal>)}
  </div>;
}
