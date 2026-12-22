"use client";
// King: dedicated Operator Control portion for admin — create operators,
// see pic/name/email/numbers, edit name/email/password/numbers,
// Block/Unblock, Delete. Operator cannot change own name/email/password.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { CopyNumber } from "@/components/CopyNumber";

export default function OperatorControl() {
  const { lang } = useLang();
  const bn = lang === "bn";
  const L = (b: string, e: string) => (bn ? b : e);
  const [operators, setOperators] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState(""); const [email, setEmail] = useState("");
  const [pass, setPass] = useState(""); const [phones, setPhones] = useState("");
  const [msg, setMsg] = useState("");
  const [edits, setEdits] = useState<Record<string, any>>({});

  const load = () => api("/api/admin/operators")
    .then(d => { setOperators(d.data); setLoaded(true); })
    .catch((e: any) => { setLoaded(true); setMsg("❌ " + e.message); });
  useEffect(() => { load(); }, []);

  async function addOperator() {
    setMsg("");
    try {
      await api("/api/admin/operators", { method: "POST",
        body: JSON.stringify({ name, email, password: pass, phones }) });
      setName(""); setEmail(""); setPass(""); setPhones(""); load();
      setMsg("✅ " + L("অপারেটর তৈরি হয়েছে — এই ইমেইল+পাসওয়ার্ড দিয়ে অপারেটর প্যানেলে লগইন করবে",
        "Operator created — they log in to the Operator Panel with this email + password"));
    } catch (e: any) { setMsg("❌ " + e.message); }
  }
  async function toggleBlock(o: any) {
    try {
      await api(`/api/admin/operators/${o.id}/block`, { method: "PATCH",
        body: JSON.stringify({ blocked: !o.isBlocked }) });
      load();
      setMsg(o.isBlocked
        ? "✅ " + L(`${o.name} চালু করা হয়েছে`, `${o.name} unblocked`)
        : "🚫 " + L(`${o.name} বন্ধ করা হয়েছে — সাথে সাথে লগআউট হয়ে গেছে`, `${o.name} blocked — logged out immediately`));
    } catch (e: any) { setMsg("❌ " + e.message); }
  }
  async function saveEdit(o: any) {
    const e = edits[o.id] || {};
    try {
      await api(`/api/admin/operators/${o.id}`, { method: "PATCH", body: JSON.stringify({
        name: e.name ?? o.name, email: e.email ?? o.email,
        phones: e.phones ?? (o.phones || []).join(", "),
        ...(e.password ? { password: e.password } : {}),
      }) });
      setEdits({ ...edits, [o.id]: {} }); load();
      setMsg("✅ " + L("অপারেটরের তথ্য আপডেট হয়েছে", "Operator info updated"));
    } catch (err: any) { setMsg("❌ " + err.message); }
  }
  async function deleteOperator(o: any) {
    if (!confirm(L(`${o.name} (${o.email}) একদম মুছে ফেলবেন?`, `Permanently remove ${o.name} (${o.email})?`))) return;
    try {
      await api(`/api/admin/operators/${o.id}`, { method: "DELETE" }); load();
      setMsg("🗑️ " + L("অপারেটর মুছে ফেলা হয়েছে", "Operator removed"));
    } catch (e: any) { setMsg("❌ " + e.message); }
  }

  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white min-w-0";
  const small = "border rounded-xl px-3 py-2 text-sm flex-1 min-w-0 outline-none focus:border-purple-500 bg-white";
  const active = operators.filter(o => !o.isBlocked).length;
  const blocked = operators.length - active;

  return (
    <div className="bg-white rounded-3xl shadow-sm p-5 space-y-4">
      <div>
        <h2 className="font-black text-lg">🧑‍💼 {L("অপারেটর কন্ট্রোল", "Operator Control")}</h2>
        <p className="text-sm text-slate-500 mt-1">{L(
          "অপারেটর নিজের ইমেইল দিয়ে আলাদা অপারেটর প্যানেলে লগইন করবে। ড্যাশবোর্ড, স্টেটমেন্ট, সেটিংস, কুপন ও এই অপারেটর কন্ট্রোল ছাড়া সব কাজ করতে পারবে — প্রোডাক্ট, অর্ডার, কাস্টমার, হিসাব (Ledger), ক্যাটাগরি, রিমাইন্ডার ও মার্কেটিং। কাস্টমারের তথ্য ডাউনলোড পারবে না; স্ক্রিনশট/প্রিন্টের চেষ্টা হলে অপারেটরের নাম, ইমেইল ও নম্বরসহ ওয়েব নোটিফিকেশন ও ইমেইলে অ্যালার্ট যাবে। অপারেটর নিজের নাম, ইমেইল বা পাসওয়ার্ড বদলাতে পারবে না — শুধু অ্যাডমিন পারবে। Block চাপলেই অপারেটর সাথে সাথে লগআউট হয়ে যাবে।",
          "An operator logs in with their own email to a separate Operator Panel and can do everything except Dashboard, Statement, Settings, Coupons and this Operator Control — Products, Orders, Customers, Ledger, Categories, Reminders and Marketing. Customer info cannot be downloaded; screenshot/print attempts alert admin by web notification and email with the operator name, email and numbers. Operators cannot change their own name, email or password — only admin can. Block logs the operator out immediately.")}</p>
        <p className="text-sm font-bold break-all mt-2">🧑‍💼 {L("অপারেটর প্যানেল লিংক", "Operator panel link")}:{" "}
          <span className="text-purple-700">https://firoza-super-shop-admin.onrender.com/operator</span></p>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-purple-50 p-3">
          <b className="block text-xl">{operators.length}</b>
          <span className="text-xs font-bold text-slate-500">{L("মোট অপারেটর", "Total operators")}</span>
        </div>
        <div className="rounded-2xl bg-green-50 p-3">
          <b className="block text-xl text-green-700">{active}</b>
          <span className="text-xs font-bold text-slate-500">{L("চালু", "Active")}</span>
        </div>
        <div className="rounded-2xl bg-red-50 p-3">
          <b className="block text-xl text-red-600">{blocked}</b>
          <span className="text-xs font-bold text-slate-500">{L("বন্ধ (Block)", "Blocked")}</span>
        </div>
      </div>

      <div className="border-2 border-dashed border-purple-200 rounded-3xl p-4 space-y-3">
        <h3 className="font-black">➕ {L("নতুন অপারেটর যোগ করুন", "Add new operator")}</h3>
        <input value={name} onChange={e => setName(e.target.value)} className={input}
          placeholder={L("অপারেটরের নাম", "Operator name")} />
        <input value={email} onChange={e => setEmail(e.target.value)} type="email" className={input}
          placeholder={L("অপারেটরের ইমেইল", "Operator email")} />
        <input value={pass} onChange={e => setPass(e.target.value)} type="password" className={input}
          placeholder={L("পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)", "Password (min 6 characters)")} />
        <input value={phones} onChange={e => setPhones(e.target.value)} inputMode="tel" className={input}
          placeholder={L("মোবাইল নম্বর (একাধিক হলে কমা দিয়ে)", "Mobile numbers (comma-separated for multiple)")} />
        <button type="button" onClick={addOperator}
          className="grad text-white font-black w-full py-3 rounded-full">➕ {L("অপারেটর যোগ করুন", "Add operator")}</button>
      </div>

      {msg && <p className="text-sm font-bold bg-purple-50 text-purple-900 rounded-xl p-3">{msg}</p>}

      <h3 className="font-black">👥 {L("সব অপারেটর", "All operators")}</h3>
      {operators.map(o => {
        const e = edits[o.id] || {};
        const set = (k: string, v: string) => setEdits({ ...edits, [o.id]: { ...e, [k]: v } });
        return (
          <div key={o.id} className={`border rounded-3xl p-4 space-y-3 ${o.isBlocked ? "border-red-200 bg-red-50/50" : ""}`}>
            <div className="flex flex-wrap items-center gap-3">
              {o.avatar
                ? <img src={o.avatar} alt="" className="w-14 h-14 shrink-0 rounded-full object-cover" />
                : <span className="w-14 h-14 shrink-0 rounded-full grad text-white text-xl font-black flex items-center justify-center">{String(o.name || "O")[0]?.toUpperCase()}</span>}
              <div className="min-w-0 flex-1">
                <b className="block break-words text-base">🧑‍💼 {o.name}{" "}
                  {o.isBlocked
                    ? <span className="text-red-600 text-xs">🚫 {L("বন্ধ", "Blocked")}</span>
                    : <span className="text-green-700 text-xs">✅ {L("চালু", "Active")}</span>}</b>
                <span className="text-sm text-slate-500 break-all block">📧 {o.email}</span>
                <span className="text-sm font-bold text-slate-600 break-all flex flex-wrap items-center gap-2">📱 {(o.phones || []).join(", ") || L("নম্বর নেই", "No number")}{(o.phones || []).map((n: string) => <CopyNumber key={n} phone={n} compact />)}</span>
                {o.createdAt && <span className="text-xs text-slate-400 block">
                  {L("যোগ", "Joined")}: {new Date(o.createdAt).toLocaleDateString(bn ? "bn-BD" : "en-GB")}</span>}
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex gap-2">
                <input value={e.name ?? o.name} onChange={ev => set("name", ev.target.value)} className={small}
                  placeholder={L("নাম বদলান", "Change name")} />
                <input value={e.email ?? o.email} onChange={ev => set("email", ev.target.value)} type="email" className={small}
                  placeholder={L("ইমেইল বদলান", "Change email")} />
              </div>
              <div className="flex gap-2">
                <input value={e.phones ?? (o.phones || []).join(", ")} onChange={ev => set("phones", ev.target.value)}
                  inputMode="tel" className={small}
                  placeholder={L("নম্বর আপডেট (কমা দিয়ে একাধিক, মুছতে খালি)", "Update numbers (comma-separated, empty deletes)")} />
                <input value={e.password || ""} onChange={ev => set("password", ev.target.value)} type="password" className={small}
                  placeholder={L("নতুন পাসওয়ার্ড (খালি = আগেরটা)", "New password (empty = keep)")} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => saveEdit(o)}
                className="px-4 py-2 rounded-full text-sm font-black grad text-white">💾 {L("তথ্য সেভ করুন", "Save info")}</button>
              <button type="button" onClick={() => toggleBlock(o)}
                className={`px-4 py-2 rounded-full text-sm font-black ${o.isBlocked ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                {o.isBlocked ? "✅ " + L("চালু করুন", "Unblock") : "🚫 " + L("বন্ধ করুন (Block)", "Block")}</button>
              <button type="button" onClick={() => deleteOperator(o)}
                className="px-4 py-2 rounded-full text-sm font-black bg-red-600 text-white">🗑️ {L("মুছুন", "Delete")}</button>
            </div>
          </div>
        );
      })}
      {loaded && operators.length === 0 &&
        <p className="text-sm text-slate-400">{L("এখনো কোনো অপারেটর নেই — উপরে থেকে যোগ করুন", "No operators yet — add one above")}</p>}
      {!loaded && <p className="text-sm text-slate-400">{L("লোড হচ্ছে…", "Loading…")}</p>}
    </div>
  );
}
