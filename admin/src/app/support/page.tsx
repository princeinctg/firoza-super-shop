"use client";
import { Bell, Check, LifeBuoy, Megaphone, UserCog } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, fmtDate, fmtDateTime } from "@/lib/api";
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
  const [rows, setRows] = useState<any[] | null>(null); const [msg, setMsg] = useState("");
  const [operators, setOperators] = useState<any[]>([]); const [meId, setMeId] = useState("");
  const [resolution, setResolution] = useState<Record<string, string>>({});
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [title, setTitle] = useState(""); const [body, setBody] = useState("");
  const role = typeof window !== "undefined" ? localStorage.getItem("firoza-admin-role") : "";
  const canAnnounce = role === "admin" || role === "manager";
  const load = useCallback(() => {
    api("/api/admin/support").then(d => setRows(d.data || []))
      .catch(e => { setRows([]); setMsg(e.message); });
    api("/api/notifications/preferences").then(d => setPrefs(d.data.preferences || {})).catch(() => {});
    api("/api/auth/me").then(d => setMeId(String(d.user?.id || d.user?._id || ""))).catch(() => {});
    if (role === "admin") api("/api/admin/operators").then(d => setOperators(d.data || [])).catch(() => {});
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
    <Reveal><h1 className="text-2xl sm:text-3xl font-black"><LifeBuoy size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("অভিযোগ ও সাপোর্ট", "Complaints & Support")}</h1></Reveal>
    {msg && <p role="status" className="bg-purple-50 text-purple-800 rounded-2xl px-4 py-3 font-bold text-sm break-words">{msg}</p>}
    <Reveal><section className="bg-white rounded-3xl border p-5 space-y-3">
      <h2 className="font-black"><Bell size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("নোটিফিকেশন সেটিংস", "Notification settings")}</h2>
      <div className="grid sm:grid-cols-2 gap-2">
        {CATS.map(([c, bn, en]) => <button key={c} aria-pressed={prefs[c] !== false} onClick={() => togglePref(c)}
          className="flex min-h-[52px] items-center justify-between gap-2 border rounded-2xl px-4 py-3 font-bold text-left hover:bg-purple-50">
          <span>{L(bn, en)}</span>
          <span className={prefs[c] === false ? "text-slate-400" : "text-green-600"}>
            {prefs[c] === false ? L("বন্ধ", "Off") : L("চালু", "On")}</span>
        </button>)}
      </div>
    </section></Reveal>
    {canAnnounce && <Reveal><section className="bg-white rounded-3xl border p-5 space-y-3">
      <h2 className="font-black"><Megaphone size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("অপারেটরদের ঘোষণা", "Announce to operators")}</h2>
      <input value={title} aria-label={L("শিরোনাম", "Title")} onChange={e => setTitle(e.target.value)} placeholder={L("শিরোনাম", "Title")}
        className="w-full border-2 rounded-2xl px-4 py-3" />
      <textarea value={body} aria-label={L("বার্তা", "Message")} onChange={e => setBody(e.target.value)} placeholder={L("বার্তা", "Message")}
        className="w-full border-2 rounded-2xl px-4 py-3" rows={3} />
      <button className="grad px-5 py-3 rounded-full font-black text-white"
        onClick={async () => { if (!title.trim() || !body.trim()) { setMsg(L("শিরোনাম ও বার্তা দুটোই লিখুন", "Write both title and message")); return; } try {
          await api("/api/admin/notifications/announce", { method: "POST",
            body: JSON.stringify({ title, message: body, target: "operator" }) });
          setTitle(""); setBody(""); setMsg(L("ঘোষণা পাঠানো হয়েছে", "Announcement sent"));
        } catch (e: any) { setMsg(e.message); } }}>{L("পাঠান", "Send")}</button>
    </section></Reveal>}
    {rows === null && <div className="bg-white rounded-3xl h-32 animate-pulse" />}
    {rows?.length === 0 && <p className="text-center text-slate-400 py-8">{L("কোনো অভিযোগ নেই", "No complaints")}</p>}
    {(rows || []).map(r => <Reveal key={r._id}><article className="bg-white rounded-3xl border p-5 space-y-2">
      <div className="flex flex-wrap gap-2 items-center">
        <b className="break-words">{r.subject}</b>
        <span className="text-xs font-black px-2 py-1 rounded-full bg-purple-50 text-purple-700">{{ open: L("খোলা", "Open"), "in-progress": L("চলমান", "In progress"), resolved: L("সমাধান হয়েছে", "Resolved"), closed: L("বন্ধ", "Closed") }[r.status as string] || r.status}</span>
        {r.assignedOperator && <span className="text-xs font-bold text-slate-500"><UserCog size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {String(r.assignedOperator) === meId ? L("আমার দায়িত্বে", "Assigned to me") : L("অপারেটরকে দেওয়া হয়েছে", "Assigned to operator")}</span>}
        {r.orderNumber && <span className="text-xs font-bold">{r.orderNumber}</span>}
      </div>
      <p className="text-sm text-slate-600 break-words">{r.name} {r.phone ? `• ${r.phone}` : ""}</p>
      <p className="break-words">{r.message}</p>
      <p className="text-xs text-slate-400">{fmtDateTime(r.createdAt)}</p>
      {r.resolution && <p className="text-sm bg-green-50 text-green-800 rounded-xl px-3 py-2 break-words"><Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {r.resolution}</p>}
      <div className="flex flex-wrap gap-2">
        {(["in-progress", "resolved", "closed"] as const).map(st =>
          <button key={st} onClick={() => patch(r._id, { status: st, ...(resolution[r._id]?.trim() ? { resolution: resolution[r._id].trim() } : {}) })}
            aria-pressed={r.status === st}
            className={`min-h-[44px] px-4 py-2 rounded-full border font-bold text-sm ${r.status === st ? "grad text-white border-transparent" : ""}`}>
            {{ "in-progress": L("চলমান করুন", "Start"), resolved: L("সমাধান হয়েছে", "Resolve"), closed: L("বন্ধ করুন", "Close") }[st]}</button>)}
        <select value={String(r.assignedOperator || "")} aria-label={L("অপারেটরকে দায়িত্ব দিন", "Assign to operator")}
            onChange={e => patch(r._id, { assignedOperator: e.target.value || null })}
            className="min-h-[44px] border rounded-full px-4 py-2 font-bold text-sm bg-white max-w-full">
            <option value="">{L("কাউকে দেওয়া হয়নি", "Unassigned")}</option>
            {operators.filter((op: any) => !op.isBlocked).map((op: any) => <option key={op.id} value={op.id}>{op.name}</option>)}
          </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <input aria-label={L("সমাধান", "Resolution")} value={resolution[r._id] ?? ""} onChange={e => setResolution({ ...resolution, [r._id]: e.target.value })}
          placeholder={L("সমাধান লিখুন (ঐচ্ছিক)…", "Write the resolution (optional)…")}
          className="flex-1 min-h-[44px] min-w-[180px] border-2 rounded-2xl px-4 py-2.5" />
        <button onClick={() => { if (resolution[r._id]?.trim()) patch(r._id, { resolution: resolution[r._id].trim() }); }}
          className="inline-flex min-h-[44px] items-center grad px-5 py-2.5 rounded-full font-black text-white text-sm">{L("সমাধান সেভ", "Save resolution")}</button>
      </div>
    </article></Reveal>)}
  </div>;
}
