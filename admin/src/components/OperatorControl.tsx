"use client";
import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronUp, EllipsisVertical, Eye, EyeOff, Lock, Mail, Phone, Plus, Save, Search, Smartphone, Store, Trash2, UserCog, UserPlus, UserRound, Users, X, Ban,
} from "lucide-react";
import { optimizedImage } from "@/lib/image";
// King: dedicated Operator Control portion for admin — create operators,
// see pic/name/email/numbers, edit name/email/password/numbers,
// Block/Unblock, Delete. Operator cannot change own name/email/password.
import { useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { CopyNumber } from "@/components/CopyNumber";

type StatusFilter = "all" | "active" | "blocked";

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
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [showAdd, setShowAdd] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState<Record<string, boolean>>({});
  const [sessions, setSessions] = useState<Record<string, any[] | null>>({});

  const load = () => api("/api/admin/operators")
    .then(d => { setOperators(d.data); setLoaded(true); })
    .catch((e: any) => { setLoaded(true); setMsg(e.message); });
  useEffect(() => { load(); }, []);

  const validPhones = (v: string) => {
    const list = v.split(",").map(s => s.trim()).filter(Boolean);
    return list.length <= 5 && list.every(s => /^01\d{9}$/.test(s.replace(/[\s-]/g, "")));
  };
  async function addOperator() {
    setMsg("");
    if (!name.trim()) { setMsg(L("অপারেটরের নাম লিখুন", "Write the operator name")); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setMsg(L("সঠিক ইমেইল লিখুন", "Write a valid email")); return; }
    if (pass.length < 6) { setMsg(L("পাসওয়ার্ড কমপক্ষে ৬ অক্ষর হতে হবে", "Password must be at least 6 characters")); return; }
    if (phones.trim() && !validPhones(phones)) { setMsg(L("নম্বর 01 দিয়ে ১১ সংখ্যা হতে হবে, সর্বোচ্চ ৫টা", "Numbers must be 11 digits starting 01, max 5")); return; }
    try {
      const created = await api("/api/admin/operators", { method: "POST",
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password: pass, phones }) });
      setName(""); setEmail(""); setPass(""); setPhones(""); setShowAdd(false); load();
      setMsg(created.invite?.sent
        ? L("✅ অপারেটর তৈরি হয়েছে — invite email operator er Gmail-e geche, she nijer password set korbe",
            "✅ Operator created — invite email sent to the operator Gmail, they set their own password")
        : L("⚠️ অপারেটর তৈরি হয়েছে, kintu invite email jay nai — operator card theke Resend korun",
            "⚠️ Operator created, but invite email failed — use Resend on the operator card"));
    } catch (e: any) { setMsg(e.message); }
  }
  async function emergency(o: any, action: string) {
    const labels: any = {
      "logout-all": L(`${o.name}-এর সব ডিভাইস লগআউট করবেন?`, `Force logout ALL devices of ${o.name}?`),
      "block": L(`${o.name} বন্ধ করবেন? সাথে সাথে সব ডিভাইস লগআউট হবে।`, `Block ${o.name}? All devices logout immediately.`),
      "unblock": L(`${o.name} আবার চালু করবেন?`, `Re-enable ${o.name}?`),
      "reset-password": L(`${o.name}-এর পাসওয়ার্ড রিসেট করবেন? সব ডিভাইস লগআউট হবে, নতুন পাসওয়ার্ড সেটের invite email যাবে।`,
        `Reset password of ${o.name}? All devices logout, invite email to set a new password.`),
    };
    if (!confirm(labels[action])) return;
    try {
      const d = await api(`/api/admin/operators/${o.id}/emergency`, { method: "POST",
        body: JSON.stringify({ action }) });
      load();
      setMsg(action === "reset-password"
        ? (d.invite?.sent ? L("✅ পাসওয়ার্ড রিসেট + সব ডিভাইস লগআউট + invite email গেছে", "✅ Password reset + all devices logged out + invite email sent")
          : L("⚠️ পাসওয়ার্ড রিসেট + সব ডিভাইস লগআউট, invite email যায়নি — Resend করুন", "⚠️ Password reset + all devices logged out, invite email failed — Resend"))
        : L("✅ হয়ে গেছে", "✅ Done"));
    } catch (e: any) { setMsg(e.message); }
  }
  async function toggleBlock(o: any) {
    if (!confirm(o.isBlocked
      ? L(`${o.name} আবার চালু করবেন?`, `Re-enable ${o.name}?`)
      : L(`${o.name} বন্ধ করবেন? সাথে সাথে লগআউট হয়ে যাবে।`, `Block ${o.name}? Logged out immediately.`))) return;
    try {
      await api(`/api/admin/operators/${o.id}/block`, { method: "PATCH",
        body: JSON.stringify({ blocked: !o.isBlocked }) });
      load();
      setMsg(o.isBlocked
        ? L(`${o.name} চালু করা হয়েছে`, `${o.name} unblocked`)
        : L(`${o.name} বন্ধ করা হয়েছে — সাথে সাথে লগআউট হয়ে গেছে`, `${o.name} blocked — logged out immediately`));
    } catch (e: any) { setMsg(e.message); }
  }
  async function saveEdit(o: any) {
    const e = edits[o.id] || {};
    const nextName = e.name ?? o.name, nextEmail = e.email ?? o.email;
    const nextPhones = e.phones ?? (o.phones || []).join(", ");
    if (!String(nextName).trim()) { setMsg(L("নাম খালি রাখা যাবে না", "Name cannot be empty")); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(nextEmail).trim())) { setMsg(L("সঠিক ইমেইল লিখুন", "Write a valid email")); return; }
    if (e.password && e.password.length < 6) { setMsg(L("পাসওয়ার্ড কমপক্ষে ৬ অক্ষর হতে হবে", "Password must be at least 6 characters")); return; }
    if (String(nextPhones).trim() && !validPhones(String(nextPhones))) { setMsg(L("নম্বর 01 দিয়ে ১১ সংখ্যা হতে হবে, সর্বোচ্চ ৫টা", "Numbers must be 11 digits starting 01, max 5")); return; }
    try {
      const saved = await api(`/api/admin/operators/${o.id}`, { method: "PATCH", body: JSON.stringify({
        name: e.name ?? o.name, email: e.email ?? o.email,
        phones: e.phones ?? (o.phones || []).join(", "),
        ...(e.password ? { password: e.password } : {}),
      }) });
      setEdits({ ...edits, [o.id]: {} }); load();
      setMsg(saved.invite
        ? (saved.invite.sent
          ? L("✅ তথ্য আপডেট + invite email operator er Gmail-e geche", "✅ Updated + invite email sent to operator Gmail")
          : L("⚠️ তথ্য আপডেট হয়েছে, kintu invite email jay nai — Resend korun", "⚠️ Updated, but invite email failed — please Resend"))
        : L("অপারেটরের তথ্য আপডেট হয়েছে", "Operator info updated"));
    } catch (err: any) { setMsg(err.message); }
  }
  async function resendInvite(o: any) {
    try {
      const d = await api(`/api/admin/operators/${o.id}/invite`, { method: "POST" });
      setMsg(d.invite?.sent
        ? L(`✅ Invite email ${o.email}-e geche`, `✅ Invite email sent to ${o.email}`)
        : L("⚠️ Invite email jay nai — abar try korun", "⚠️ Invite email failed — please retry"));
    } catch (e: any) { setMsg(e.message); }
  }
  async function toggleSessions(o: any) {
    if (sessions[o.id] !== undefined) { setSessions({ ...sessions, [o.id]: undefined }); return; }
    setSessions({ ...sessions, [o.id]: null });
    try {
      const d = await api(`/api/admin/users/${o.id}/sessions`);
      setSessions(s => ({ ...s, [o.id]: d.data || [] }));
    } catch (e: any) { setSessions(s => ({ ...s, [o.id]: [] })); setMsg(e.message); }
  }
  async function revokeSession(o: any, s: any) {
    if (!confirm(L(`${o.name}-এর এই ডিভাইস থেকে লগআউট করবেন?`, `Log ${o.name} out of this device?`))) return;
    try {
      await api(`/api/auth/sessions/${s.id}`, { method: "DELETE" });
      setSessions(prev => ({ ...prev, [o.id]: (prev[o.id] || []).filter((x: any) => x.id !== s.id) }));
      setMsg(L("ডিভাইস থেকে লগআউট করা হয়েছে", "Device logged out"));
    } catch (e: any) { setMsg(e.message); }
  }
  async function deleteOperator(o: any) {
    if (!confirm(L(`${o.name} (${o.email}) একদম মুছে ফেলবেন?`, `Permanently remove ${o.name} (${o.email})?`))) return;
    try {
      await api(`/api/admin/operators/${o.id}`, { method: "DELETE" }); load();
      setMsg(L("অপারেটর মুছে ফেলা হয়েছে", "Operator removed"));
    } catch (e: any) { setMsg(e.message); }
  }

  const active = operators.filter(o => !o.isBlocked).length;
  const blocked = operators.length - active;
  const visibleOperators = useMemo(() => {
    const q = search.trim().toLowerCase();
    return operators.filter(o => {
      if (statusFilter === "active" && o.isBlocked) return false;
      if (statusFilter === "blocked" && !o.isBlocked) return false;
      if (!q) return true;
      return [o.name, o.email, ...(o.phones || [])].join(" ").toLowerCase().includes(q);
    });
  }, [operators, search, statusFilter]);

  const input = "w-full min-w-0 rounded-2xl border border-purple-100 bg-white py-3 pl-11 pr-4 text-base outline-none transition focus:border-purple-500 focus:ring-4 focus:ring-purple-100 dark:border-purple-500/30 dark:bg-[#211b3d] dark:focus:ring-purple-500/20 sm:text-sm";
  const small = "w-full min-w-0 rounded-2xl border border-purple-100 bg-white py-2.5 pl-10 pr-3 text-base outline-none transition focus:border-purple-500 focus:ring-4 focus:ring-purple-100 dark:border-purple-500/30 dark:bg-[#211b3d] dark:focus:ring-purple-500/20 sm:text-sm";
  const icon = "pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-purple-500";
  const statCard = "relative overflow-hidden rounded-3xl border p-4 text-left shadow-sm";

  return (
    <div className="space-y-4">
      <section className="rounded-[2rem] border border-purple-100 bg-white p-5 shadow-sm dark:border-purple-500/25 dark:bg-[#17142b]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-purple-100 text-2xl text-purple-700 dark:bg-purple-500/20 dark:text-purple-200"><Users size={24} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
            <div className="min-w-0">
              <h2 className="text-2xl font-black leading-tight">{L("সব অপারেটর", "All Operators")}</h2>
              <p className="mt-1 text-sm text-slate-500">{L("দোকানের অপারেটর পরিচালনা করুন", "Manage your shop operators")}</p>
            </div>
          </div>
          <span className="rounded-full bg-purple-100 px-4 py-2 text-sm font-black text-purple-700 dark:bg-purple-500/20 dark:text-purple-200">
            {L("মোট", "Total")}: {operators.length}
          </span>
        </div>

        <details className="mt-4 rounded-2xl bg-purple-50 p-3 text-sm text-slate-600 dark:bg-purple-500/10 dark:text-slate-300">
          <summary className="cursor-pointer font-black text-purple-700 dark:text-purple-200">{L("অপারেটর কী কী করতে পারবে?", "What can an operator do?")}</summary>
          <p className="mt-2 leading-relaxed">{L(
            "অপারেটর নিজের ইমেইল দিয়ে আলাদা অপারেটর প্যানেলে লগইন করবে। ড্যাশবোর্ড, স্টেটমেন্ট, সেটিংস, কুপন ও এই অপারেটর কন্ট্রোল ছাড়া সব কাজ করতে পারবে — প্রোডাক্ট, অর্ডার, কাস্টমার, হিসাব (Ledger), ক্যাটাগরি, রিমাইন্ডার ও মার্কেটিং। কাস্টমারের তথ্য ডাউনলোড পারবে না; স্ক্রিনশট/প্রিন্টের চেষ্টা হলে অপারেটরের নাম, ইমেইল ও নম্বরসহ ওয়েব নোটিফিকেশন ও ইমেইলে অ্যালার্ট যাবে। অপারেটর নিজের নাম, ইমেইল বা পাসওয়ার্ড বদলাতে পারবে না — শুধু অ্যাডমিন পারবে। Block চাপলেই অপারেটর সাথে সাথে লগআউট হয়ে যাবে।",
            "An operator logs in with their own email to a separate Operator Panel and can do everything except Dashboard, Statement, Settings, Coupons and this Operator Control — Products, Orders, Customers, Ledger, Categories, Reminders and Marketing. Customer info cannot be downloaded; screenshot/print attempts alert admin by web notification and email with the operator name, email and numbers. Operators cannot change their own name, email or password — only admin can. Block logs the operator out immediately.")}</p>
          <p className="mt-2 break-all font-bold"><UserCog size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অপারেটর প্যানেল লিংক", "Operator panel link")}:{" "}
            <a href="https://firoza-super-shop-1j8x.vercel.app" target="_blank" rel="noreferrer"
              className="text-purple-700 underline dark:text-purple-200">https://firoza-super-shop-1j8x.vercel.app</a></p>
        </details>
      </section>

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <button type="button" onClick={() => setStatusFilter("all")} aria-pressed={statusFilter === "all"}
          className={`${statCard} border-purple-200 bg-gradient-to-br from-purple-100 via-white to-fuchsia-50 dark:border-purple-400/40 dark:from-purple-700/70 dark:via-[#24104d] dark:to-[#160b33] ${statusFilter === "all" ? "ring-2 ring-purple-500" : ""}`}>
          <span className="block text-2xl"><Users size={24} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
          <b className="mt-1 block text-2xl leading-none">{operators.length}</b>
          <span className="mt-1 block text-xs font-bold text-slate-500 dark:text-purple-100">{L("মোট অপারেটর", "Total Operators")}</span>
        </button>
        <button type="button" onClick={() => setStatusFilter("active")} aria-pressed={statusFilter === "active"}
          className={`${statCard} border-green-200 bg-gradient-to-br from-green-100 via-white to-emerald-50 dark:border-green-400/40 dark:from-green-700/70 dark:via-[#07351f] dark:to-[#061a12] ${statusFilter === "active" ? "ring-2 ring-green-500" : ""}`}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-green-700 font-black text-white"><Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
          <b className="mt-1 block text-2xl leading-none">{active}</b>
          <span className="mt-1 block text-xs font-bold text-slate-500 dark:text-green-100">{L("চালু অপারেটর", "Active Operators")}</span>
        </button>
        <button type="button" onClick={() => setStatusFilter("blocked")} aria-pressed={statusFilter === "blocked"}
          className={`${statCard} border-red-200 bg-gradient-to-br from-red-100 via-white to-rose-50 dark:border-red-400/40 dark:from-red-800/70 dark:via-[#3d0d1c] dark:to-[#1c0710] ${statusFilter === "blocked" ? "ring-2 ring-red-500" : ""}`}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-red-500 font-black text-red-500"><Ban size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
          <b className="mt-1 block text-2xl leading-none">{blocked}</b>
          <span className="mt-1 block text-xs font-bold text-slate-500 dark:text-red-100">{L("বন্ধ অপারেটর", "Blocked Operators")}</span>
        </button>
      </div>

      <button type="button" onClick={() => setShowAdd(v => !v)} aria-expanded={showAdd}
        className="grad w-full rounded-full px-5 py-4 text-base font-black text-white shadow-lg shadow-purple-500/25 transition active:scale-[.99]">
        {showAdd ? <><X size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("ফর্ম বন্ধ করুন", "Close form")}</> : <><Plus size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("নতুন অপারেটর যোগ করুন", "Add New Operator")}</>}
      </button>

      {showAdd && (
        <section className="overflow-hidden rounded-[2rem] border border-purple-200 bg-white p-5 shadow-sm dark:border-purple-400/40 dark:bg-[#17142b] dark:shadow-[0_0_35px_rgba(124,58,237,.25)]">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h3 className="text-xl font-black"><UserPlus size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("নতুন অপারেটর যোগ করুন", "Add New Operator")}</h3>
              <p className="mt-1 text-sm text-slate-500">{L("অ্যাক্সেসসহ নতুন অপারেটর অ্যাকাউন্ট তৈরি করুন।", "Create a new operator account with access.")}</p>
            </div>
            <span className="hidden text-4xl sm:block" aria-hidden="true"><Store size={34} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
          </div>
          <div className="space-y-3">
            <label className="relative block"><span className={icon}><UserRound size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
              <input value={name} onChange={e => setName(e.target.value)} className={input} autoComplete="name"
                aria-label={L("অপারেটরের নাম", "Operator name")} placeholder={L("অপারেটরের নাম", "Operator name")} /></label>
            <label className="relative block"><span className={icon}><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
              <input value={email} onChange={e => setEmail(e.target.value)} type="email" className={input} autoComplete="email"
                aria-label={L("অপারেটরের ইমেইল", "Operator email")} placeholder={L("অপারেটরের ইমেইল", "Operator email")} /></label>
            <label className="relative block"><span className={icon}><Lock size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
              <input value={pass} onChange={e => setPass(e.target.value)} type={showPassword ? "text" : "password"}
                className={`${input} pr-12`} autoComplete="new-password"
                aria-label={L("পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)", "Password (min 6 characters)")} placeholder={L("পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)", "Password (min 6 characters)")} />
              <button type="button" onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? L("পাসওয়ার্ড লুকান", "Hide password") : L("পাসওয়ার্ড দেখুন", "Show password")}
                className="absolute right-1.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-slate-500 hover:bg-purple-50">{showPassword ? <EyeOff size={18} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /> : <Eye size={18} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" />}</button>
            </label>
            <label className="relative block"><span className={icon}><Phone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
              <input value={phones} onChange={e => setPhones(e.target.value)} inputMode="tel" className={input} autoComplete="tel"
                aria-label={L("মোবাইল নম্বর (একাধিক হলে কমা দিয়ে)", "Mobile numbers (comma-separated)")} placeholder={L("মোবাইল নম্বর (একাধিক হলে কমা দিয়ে)", "Mobile numbers (comma-separated)")} /></label>
            <button type="button" onClick={addOperator}
              className="grad flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 font-black text-white shadow-lg shadow-purple-500/25">
              <UserPlus size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অপারেটর যোগ করুন", "Add Operator")} <span aria-hidden="true"><ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
            </button>
          </div>
        </section>
      )}

      {msg && <p role="status" className="rounded-2xl bg-purple-50 p-3 text-sm font-bold text-purple-900 dark:bg-purple-500/15 dark:text-purple-100">{msg}</p>}

      <div className="flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className={icon}><Search size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
          <input value={search} onChange={e => setSearch(e.target.value)} className={`${input} rounded-full`}
            aria-label={L("নাম বা ইমেইল দিয়ে অপারেটর খুঁজুন…", "Search operator by name or email…")} placeholder={L("নাম বা ইমেইল দিয়ে অপারেটর খুঁজুন…", "Search operator by name or email…")} />
        </label>
        <label className="relative shrink-0">
          <span className="sr-only">{L("অবস্থা অনুযায়ী ফিল্টার", "Filter by status")}</span>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as StatusFilter)}
            className="h-[50px] appearance-none rounded-2xl border border-purple-100 bg-white py-2 pl-3 pr-9 text-sm font-black outline-none focus:border-purple-500 dark:border-purple-500/30 dark:bg-[#211b3d]">
            <option value="all">{L("সব", "All")}</option>
            <option value="active">{L("চালু", "Active")}</option>
            <option value="blocked">{L("বন্ধ", "Blocked")}</option>
          </select>
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-purple-500"><ChevronDown size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
        </label>
      </div>

      <div className="space-y-3">
        {visibleOperators.map(o => {
          const e = edits[o.id] || {};
          const set = (k: string, v: string) => setEdits({ ...edits, [o.id]: { ...e, [k]: v } });
          return (
            <article key={o.id} className={`overflow-hidden rounded-[2rem] border bg-white p-4 shadow-sm dark:bg-[#17142b] sm:p-5 ${o.isBlocked ? "border-red-200 dark:border-red-400/40" : "border-purple-100 dark:border-purple-500/25"}`}>
              <div className="flex items-start gap-3">
                <div className="relative shrink-0">
                  {o.avatar
                    ? <img decoding="async" loading="lazy" src={optimizedImage(o.avatar, 192)} alt="" className="h-16 w-16 rounded-full object-cover ring-4 ring-purple-100 dark:ring-purple-500/20" />
                    : <span className="grad flex h-16 w-16 items-center justify-center rounded-full text-2xl font-black text-white ring-4 ring-purple-100 dark:ring-purple-500/20">{String(o.name || "O")[0]?.toUpperCase()}</span>}
                  <span className={`absolute bottom-0 right-0 h-4 w-4 rounded-full border-2 border-white dark:border-[#17142b] ${o.isBlocked ? "bg-red-500" : "bg-green-500"}`} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words text-lg font-black leading-tight"><UserCog size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {o.name}</h3>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-black ${o.isBlocked ? "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-200" : "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-200"}`}>
                      {o.isBlocked ? <><Ban size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("বন্ধ", "Blocked")}</> : <><Check size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("চালু", "Active")}</>}
                    </span>
                  </div>
                  <p className="mt-1 break-all text-sm text-slate-500"><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {o.email}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 break-all text-sm font-bold text-slate-600 dark:text-slate-300">
                    <Phone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {(o.phones || []).join(", ") || L("নম্বর নেই", "No number")}
                    {(o.phones || []).map((n: string) => <CopyNumber key={n} phone={n} compact />)}
                  </p>
                  {o.createdAt && <p className="mt-1 text-xs text-slate-400"><CalendarDays size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("যোগ", "Joined")}: {fmtDate(o.createdAt)}</p>}
                </div>
                <span className="shrink-0 text-xl font-black text-slate-400" aria-hidden="true"><EllipsisVertical size={20} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2 border-t border-purple-100 pt-4 dark:border-purple-500/20 min-[430px]:grid-cols-2">
                <label className="relative block"><span className={icon}><UserRound size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
                  <input value={e.name ?? o.name} onChange={ev => set("name", ev.target.value)} className={small}
                    aria-label={L("নাম বদলান", "Change name")} placeholder={L("নাম বদলান", "Change name")} /></label>
                <label className="relative block"><span className={icon}><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
                  <input value={e.email ?? o.email} onChange={ev => set("email", ev.target.value)} type="email" className={small}
                    aria-label={L("ইমেইল বদলান", "Change email")} placeholder={L("ইমেইল বদলান", "Change email")} /></label>
                <label className="relative block"><span className={icon}><Phone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
                  <input value={e.phones ?? (o.phones || []).join(", ")} onChange={ev => set("phones", ev.target.value)}
                    inputMode="tel" className={small}
                    aria-label={L("নম্বর আপডেট (কমা দিয়ে)", "Update numbers (comma)")} placeholder={L("নম্বর আপডেট (কমা দিয়ে)", "Update numbers (comma)")} /></label>
                <label className="relative block"><span className={icon}><Lock size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
                  <input value={e.password || ""} onChange={ev => set("password", ev.target.value)}
                    type={showEditPassword[o.id] ? "text" : "password"} className={`${small} pr-11`} autoComplete="new-password"
                    aria-label={L("নতুন পাসওয়ার্ড (ঐচ্ছিক)", "New password (optional)")} placeholder={L("নতুন পাসওয়ার্ড (ঐচ্ছিক)", "New password (optional)")} />
                  <button type="button" onClick={() => setShowEditPassword({ ...showEditPassword, [o.id]: !showEditPassword[o.id] })}
                    aria-label={showEditPassword[o.id] ? L("পাসওয়ার্ড লুকান", "Hide password") : L("পাসওয়ার্ড দেখুন", "Show password")}
                    className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-slate-500 hover:bg-purple-50">{showEditPassword[o.id] ? <EyeOff size={18} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /> : <Eye size={18} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" />}</button>
                </label>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <button type="button" onClick={() => saveEdit(o)}
                  className="grad min-w-0 rounded-full px-2 py-3 text-sm font-black text-white shadow"><Save size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("তথ্য সেভ", "Save Info")}</button>
                <button type="button" onClick={() => toggleBlock(o)}
                  className={`min-w-0 rounded-full px-2 py-3 text-sm font-black ${o.isBlocked ? "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-200" : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-200"}`}>
                  {o.isBlocked ? <><Check size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("চালু করুন", "Unblock")}</> : <><Ban size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("বন্ধ করুন", "Block")}</>}</button>
                <button type="button" onClick={() => deleteOperator(o)}
                  className="min-w-0 rounded-full bg-red-100 px-2 py-3 text-sm font-black text-red-600 dark:bg-red-500/15 dark:text-red-200"><Trash2 size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মুছুন", "Delete")}</button>
              </div>
              <div className="mt-2 rounded-2xl border border-red-200 bg-red-50/60 p-3 dark:border-red-400/30 dark:bg-red-500/10">
                <b className="text-sm text-red-700 dark:text-red-200">🚨 {L("জরুরি (হ্যাক হলে)", "Emergency (if hacked)")}</b>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => emergency(o, "logout-all")}
                    className="min-h-[44px] rounded-full bg-red-100 px-3 py-2 text-sm font-black text-red-700 dark:bg-red-500/15 dark:text-red-200">
                    {L("সব ডিভাইস লগআউট", "Force logout all")}</button>
                  <button type="button" onClick={() => emergency(o, o.isBlocked ? "unblock" : "block")}
                    className="min-h-[44px] rounded-full bg-red-600 px-3 py-2 text-sm font-black text-white">
                    {o.isBlocked ? L("আবার চালু করুন", "Re-enable") : L("এখনই বন্ধ করুন", "Block now")}</button>
                  <button type="button" onClick={() => emergency(o, "reset-password")}
                    className="col-span-2 min-h-[44px] rounded-full bg-white px-3 py-2 text-sm font-black text-red-700 ring-1 ring-red-300 dark:bg-transparent dark:text-red-200">
                    {L("পাসওয়ার্ড রিসেট + লগআউট", "Reset password + logout all")}</button>
                </div>
              </div>
              <button type="button" onClick={() => resendInvite(o)}
                className="mt-2 min-h-[44px] w-full rounded-full bg-green-50 px-4 py-2.5 text-sm font-black text-green-700 dark:bg-green-500/15 dark:text-green-200">
                <Mail size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("Invite email abar pathao", "Resend invite email")}
              </button>
              <button type="button" onClick={() => toggleSessions(o)} aria-expanded={sessions[o.id] !== undefined}
                className="mt-2 min-h-[44px] w-full rounded-full bg-purple-50 px-4 py-2.5 text-sm font-black text-purple-700 dark:bg-purple-500/15 dark:text-purple-200">
                <Smartphone size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("লগইন করা ডিভাইস", "Logged-in devices")} {sessions[o.id] !== undefined ? <ChevronUp size={16} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-3px]" /> : <ChevronDown size={16} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-3px]" />}
              </button>
              {sessions[o.id] !== undefined && (
                <div className="mt-2 space-y-2">
                  {sessions[o.id] === null && <p className="text-sm text-slate-400">{L("লোড হচ্ছে…", "Loading…")}</p>}
                  {sessions[o.id]?.length === 0 && <p className="text-sm text-slate-400">{L("কোনো সক্রিয় লগইন নেই", "No active logins")}</p>}
                  {(sessions[o.id] || []).map((s: any) => (
                    <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-purple-100 px-3 py-2 text-sm dark:border-purple-500/25">
                      <span className="min-w-0 break-words"><Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {s.deviceName || L("ডিভাইস", "Device")}{s.ip ? ` • ${s.ip}` : ""}</span>
                      <span className="text-xs text-slate-400">{s.lastUsedAt ? fmtDateTime(s.lastUsedAt) : ""}</span>
                      <button type="button" onClick={() => revokeSession(o, s)}
                        className="ml-auto inline-flex min-h-[40px] items-center rounded-full bg-red-50 px-3.5 py-1.5 text-xs font-black text-red-600 dark:bg-red-500/15 dark:text-red-200">
                        {L("লগআউট করুন", "Log out")}</button>
                    </div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {loaded && operators.length === 0 &&
        <p className="rounded-[2rem] bg-white p-8 text-center text-sm text-slate-400 dark:bg-[#17142b]">{L("এখনো কোনো অপারেটর নেই — উপরে থেকে যোগ করুন", "No operators yet — add one above")}</p>}
      {loaded && operators.length > 0 && visibleOperators.length === 0 &&
        <p className="rounded-[2rem] bg-white p-8 text-center text-sm text-slate-400 dark:bg-[#17142b]">{L("এই খোঁজ/ফিল্টারে কোনো অপারেটর নেই", "No operators match this search/filter")}</p>}
      {!loaded && <p className="text-sm text-slate-400">{L("লোড হচ্ছে…", "Loading…")}</p>}
    </div>
  );
}
