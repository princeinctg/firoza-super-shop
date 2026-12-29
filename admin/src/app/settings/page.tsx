"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Trash2, Save, Settings as SettingsIcon,
  ArrowRight, BarChart3, Bike, Check, CreditCard, Download, Hourglass, LockKeyhole, Mail, Mailbox, MessageCircle, Phone, Plus, ReceiptText, X,
} from "lucide-react";
import { Reveal } from "@/components/Shell";
import { api, API, fetchApi, timeoutSignal, handleUnauthorized, refreshStaffSessionDetailed, storeStaffSession, clearStaffSession, adminRole, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import AlertControls from "@/components/AlertControls";
import CdnStatus from "@/components/CdnStatus";
import OperatorControl from "@/components/OperatorControl";

export default function AdminSettings() {
  const { lang } = useLang();
  const bn = lang === "bn";
  const L = (b: string, e: string) => (bn ? b : e);
  const [areas, setAreas] = useState<any[]>([]);
  const [areaMsg, setAreaMsg] = useState("");
  const [notif, setNotif] = useState<any>(null);
  const [notifEmail, setNotifEmail] = useState("");
  const [notifMsg, setNotifMsg] = useState("");
  const [statement, setStatement] = useState<any>(null);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [passMsg, setPassMsg] = useState("");
  const [passBusy, setPassBusy] = useState(false);
  async function changePassword() {
    if (newPass.length < 8) { setPassMsg(L("নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষর হতে হবে", "New password must be at least 8 characters")); return; }
    if (newPass !== confirmPass) { setPassMsg(L("দুইবার দেওয়া নতুন পাসওয়ার্ড মেলেনি", "The two new passwords do not match")); return; }
    setPassBusy(true); setPassMsg("");
    try {
      // Audit fix: secure flow only — current password (+ face if on,
      // via Profile → Security) then email Approve/Reject decides.
      const d = await api("/api/auth/security/password-change", { method: "POST", body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }) });
      setCurPass(""); setNewPass(""); setConfirmPass("");
      if (d.data?.changedDirectly) {
        setPassMsg(L("পাসওয়ার্ড বদলে গেছে। সব ডিভাইস লগআউট হয়েছে — নতুন পাসওয়ার্ড দিয়ে আবার লগইন করুন।", "Password changed. All devices logged out — login again with the new password."));
        clearStaffSession();
        setTimeout(() => window.location.replace("/login?expired=1"), 1200);
      } else
      setPassMsg(L("ইমেইলে Approve / Reject পাঠানো হয়েছে। ইমেইলে Approve চাপলেই নতুন পাসওয়ার্ড চালু হবে, সব ডিভাইস লগআউট হবে। Face চালু থাকলে Profile → Security থেকে Face যাচাইসহ বদলান।", "Approve / Reject sent to your email. Tap Approve and the new password starts working; all devices are logged out. If Face is on, change it from Profile → Security with Face verification."));
    } catch (e: any) { setPassMsg(e.message); }
    setPassBusy(false);
  }
  useEffect(() => {
    api("/api/admin/settings/delivery-areas").then(d => setAreas(d.data)).catch(() => {});
    api("/api/admin/settings/notifications").then(d => { setNotif(d.data); setNotifEmail(d.data.notificationEmail || ""); }).catch(() => {});
    api("/api/admin/email-logs").then(d => setEmailLogs(d.data)).catch(() => {});
  }, []);





  const [backupMsg, setBackupMsg] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupCurPass, setBackupCurPass] = useState("");
  const [backupPass, setBackupPass] = useState("");
  const [backupPass2, setBackupPass2] = useState("");
  async function downloadBackup(retried = false) {
    setBackupBusy(true); setBackupMsg("");
    try {
      const t = localStorage.getItem("firoza-admin-token");
      const timer = timeoutSignal(60_000);
      const r = await fetchApi("/api/admin/backup", { method: "POST", cache: "no-store", signal: timer.signal,
        headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) },
        body: JSON.stringify({ currentPassword: backupCurPass, backupPassword: backupPass }) }).finally(() => timer.done());
      if (r.status === 401 && !retried) {
        const s = await refreshStaffSessionDetailed().catch(() => "transient" as const);
        if (s === "ok") return downloadBackup(true);
      }
      if (handleUnauthorized(r.status)) throw new Error(L("সেশন শেষ — আবার লগইন করুন", "Session expired — please login again"));
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || L("ব্যাকআপ হয়নি", "Backup failed"));
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `firoza-backup-${(() => { const d = new Date(Date.now() + 6 * 3600_000);
        return `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCFullYear()).slice(2)}`; })()}.encrypted.json`;
      a.click(); URL.revokeObjectURL(a.href);
      setBackupPass(""); setBackupPass2(""); setBackupCurPass("");
      setBackupMsg(L("এনক্রিপ্টেড ব্যাকআপ ডাউনলোড হয়েছে — অডিট ইমেইল পাঠানো হয়েছে। পেনড্রাইভে কপি হলেও ব্যাকআপ পাসওয়ার্ড ছাড়া পড়া যাবে না; পাসওয়ার্ড মনে রাখুন, কারো কাছে পাঠাবেন না।",
        "Encrypted backup downloaded — audit email sent. Even if copied to a pendrive it cannot be read without the backup password; remember it and never share it."));
    } catch (e: any) { setBackupMsg(e.message); }
    setBackupBusy(false);
  }

  const [cleanPass, setCleanPass] = useState("");
  const [cleanMsg, setCleanMsg] = useState("");
  const [cleanBusy, setCleanBusy] = useState(false);
  async function fakeCleanup() {
    if (!confirm(L("10টি fake test order ও fake customer মুছে যাবে। Md Adnan (real) থাকবে। নিশ্চিত?",
      "10 fake test orders and fake customers will be deleted. Md Adnan (real) stays. Sure?"))) return;
    setCleanBusy(true); setCleanMsg("");
    try {
      const d = await api("/api/admin/cleanup/fake-test-data", { method: "POST",
        body: JSON.stringify({ confirm: "DELETE FAKE", currentPassword: cleanPass }) });
      setCleanPass("");
      setCleanMsg(`✅ Orders deleted: ${d.data.deletedOrders} • Customers deleted: ${d.data.deletedCustomers} • Stock released: ${d.data.stockReleased} • Md Adnan kept: ${d.data.mdAdnanKept ? "✅" : "check"}`);
    } catch (e: any) { setCleanMsg(e.message); }
    setCleanBusy(false);
  }
  const input = "w-full min-h-[44px] border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white";
  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Reveal>
        <h1 className="text-2xl sm:text-3xl font-black flex items-center gap-2"><SettingsIcon aria-hidden="true" /> {L("সেটিংস", "Settings")}</h1>
      </Reveal>
      <Reveal><CdnStatus /></Reveal>
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
          <h2 className="font-black text-lg"><LockKeyhole size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("অ্যাডমিন পাসওয়ার্ড বদলান", "Change Admin Password")}</h2>
          <p className="text-sm text-slate-500">{L("মালিক নিজে শক্ত পাসওয়ার্ড বসান (বড়-ছোট অক্ষর, সংখ্যা মিশিয়ে)। পাসওয়ার্ড বদলালে অন্য সব ডিভাইস থেকে অ্যাডমিন লগআউট হয়ে যাবে। পাসওয়ার্ড চ্যাটে বা কারো কাছে পাঠাবেন না।",
            "The owner sets a strong password here (mix upper/lowercase letters and numbers). Changing it logs the admin out on all other devices. Never send the password in chat or to anyone.")}</p>
          <input type="password" autoComplete="current-password" value={curPass} onChange={e => setCurPass(e.target.value)} className={input}
            aria-label={L("বর্তমান পাসওয়ার্ড", "Current password")} placeholder={L("বর্তমান পাসওয়ার্ড", "Current password")} />
          <input type="password" autoComplete="new-password" value={newPass} onChange={e => setNewPass(e.target.value)} className={input}
            aria-label={L("নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)", "New password (at least 8 characters)")} placeholder={L("নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)", "New password (at least 8 characters)")} />
          <input type="password" autoComplete="new-password" value={confirmPass} onChange={e => setConfirmPass(e.target.value)} className={input}
            aria-label={L("নতুন পাসওয়ার্ড আবার লিখুন", "Type the new password again")} placeholder={L("নতুন পাসওয়ার্ড আবার লিখুন", "Type the new password again")} />
          {passMsg && <p role="status" className="text-sm font-bold bg-purple-50 text-purple-800 rounded-xl p-3">{passMsg}</p>}
          <button type="button" disabled={passBusy || !curPass || !newPass || !confirmPass} onClick={changePassword}
            className="grad text-white font-black px-6 py-3 rounded-full disabled:opacity-40">
            {passBusy ? L("বদল হচ্ছে…", "Changing…") : <><LockKeyhole size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("পাসওয়ার্ড বদলান", "Change password")}</>}
          </button>
        </div>
      </Reveal>
      <Reveal><div id="alerts" className="scroll-mt-32"><AlertControls /></div></Reveal>
      {adminRole() === "admin" && <Reveal><div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
        <h2 className="font-black text-lg"><Save size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("ডেটাবেস ব্যাকআপ", "Database backup")}</h2>
        <p className="text-sm text-slate-500">{L("সব ডেটার এনক্রিপ্টেড ব্যাকআপ ডাউনলোড করুন। ডাউনলোডের সময় অডিট ইমেইল যাবে (অ্যাকাউন্ট, ডিভাইস, IP, লোকেশন)। পেনড্রাইভ/USB-তে কপি হলেও ব্যাকআপ পাসওয়ার্ড ছাড়া ফাইল পড়া যাবে না — পাসওয়ার্ড ভুললে ব্যাকআপ আর খোলা যাবে না, কারো কাছে পাঠাবেন না।",
          "Download an encrypted backup of all data. An audit email is sent on download (account, device, IP, location). Even if copied to a pendrive/USB the file cannot be read without the backup password — if you forget it the backup can never be opened; never share it.")}</p>
        <input type="password" autoComplete="current-password" value={backupCurPass} onChange={e => setBackupCurPass(e.target.value)} className={input}
          aria-label={L("বর্তমান অ্যাডমিন পাসওয়ার্ড", "Current admin password")} placeholder={L("বর্তমান অ্যাডমিন পাসওয়ার্ড", "Current admin password")} />
        <input type="password" autoComplete="new-password" value={backupPass} onChange={e => setBackupPass(e.target.value)} className={input}
          aria-label={L("ব্যাকআপ পাসওয়ার্ড (কমপক্ষে ১০ অক্ষর, মনে রাখুন)", "Backup password (at least 10 characters, remember it)")} placeholder={L("ব্যাকআপ পাসওয়ার্ড (কমপক্ষে ১০ অক্ষর, মনে রাখুন)", "Backup password (at least 10 characters, remember it)")} />
        <input type="password" autoComplete="new-password" value={backupPass2} onChange={e => setBackupPass2(e.target.value)} className={input}
          aria-label={L("ব্যাকআপ পাসওয়ার্ড আবার লিখুন", "Type backup password again")} placeholder={L("ব্যাকআপ পাসওয়ার্ড আবার লিখুন", "Type backup password again")} />
        {backupPass && backupPass2 && backupPass !== backupPass2 && <p className="text-sm text-red-600 font-bold">{L("ব্যাকআপ পাসওয়ার্ড দুটি মিলছে না", "Backup passwords do not match")}</p>}
        {backupMsg && <p role="status" className="text-sm font-bold bg-purple-50 text-purple-800 rounded-xl p-3">{backupMsg}</p>}
        <button type="button" disabled={backupBusy || !backupCurPass || backupPass.length < 10 || backupPass !== backupPass2} onClick={() => downloadBackup()}
          className="grad text-white font-black px-6 py-3 rounded-full disabled:opacity-40">
          {backupBusy ? L("তৈরি হচ্ছে…", "Preparing…") : <><Download size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("এনক্রিপ্টেড ব্যাকআপ ডাউনলোড", "Download encrypted backup")}</>}
        </button>
      </div></Reveal>}
      {adminRole() === "admin" && <Reveal><div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
        <h2 className="font-black text-lg"><Trash2 size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("Fake test data পরিষ্কার", "Fake test data cleanup")}</h2>
        <p className="text-sm text-slate-500">{L("King-এর বলা 10টি fake test order ও fake customer মুছবে, stock/হিসাব ঠিক হবে। Md Adnan (real customer) থাকবে।",
          "Deletes King's listed 10 fake test orders and fake customers, stock/accounts corrected. Md Adnan (real customer) stays.")}</p>
        <input type="password" autoComplete="current-password" value={cleanPass} onChange={e => setCleanPass(e.target.value)} className={input}
          aria-label={L("বর্তমান অ্যাডমিন পাসওয়ার্ড", "Current admin password")} placeholder={L("বর্তমান অ্যাডমিন পাসওয়ার্ড", "Current admin password")} />
        {cleanMsg && <p role="status" className="text-sm font-bold bg-purple-50 text-purple-800 rounded-xl p-3">{cleanMsg}</p>}
        <button type="button" disabled={cleanBusy || !cleanPass} onClick={fakeCleanup}
          className="bg-red-600 text-white font-black px-6 py-3 rounded-full disabled:opacity-40">
          {cleanBusy ? L("মুছছে…", "Deleting…") : L("Fake data মুছুন", "Delete fake data")}
        </button>
      </div></Reveal>}
      {adminRole() === "admin" && <Reveal><OperatorControl /></Reveal>}
      <Reveal>
        <Link href="/payment" className="flex min-h-[56px] items-center justify-between gap-3 bg-white rounded-3xl shadow-sm p-5 font-black active:scale-[0.99]">
          <span className="flex items-center gap-2"><CreditCard size={24} strokeWidth={2.2} aria-hidden="true" className="text-purple-700" /> {L("পেমেন্ট — Bangla QR ও মাধ্যম চালু/বন্ধ", "Payment — Bangla QR & methods on/off")}</span>
          <ArrowRight size={20} aria-hidden="true" className="shrink-0 text-purple-700" />
        </Link>
      </Reveal>
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
          <h2 className="font-black text-lg"><Bike size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("এলাকা অনুযায়ী ডেলিভারি চার্জ", "Delivery Charge by Area")}</h2>
          <p className="text-sm text-slate-500">{L("ঠিকানা লিখলেই চার্জ অটো বসবে — কাস্টমার এলাকার বাটন দেখবে না। Dhaka, Khulna, Chattogram-এর মতো যেকোনো জেলা/এলাকা যোগ করুন। সবচেয়ে নির্দিষ্টটা আগে: Halishahar L Block ফ্রি > Halishahar ৳40 > Chattogram। মিল না থাকলে Other Area।", "Charge applies automatically from the written address — customer sees no area buttons. Add any district/area, e.g. Dhaka, Khulna, Chattogram. Most specific match wins: Halishahar L Block free > Halishahar ৳40 > Chattogram. No match = Other Area.")}</p>
          {areas.map((a, i) => (
            <div key={i} className="flex gap-2 items-center">
              <input aria-label={L("এলাকার নাম", "Area name")} value={a.name} onChange={e => setAreas(areas.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} className="min-h-[44px] border rounded-xl px-3 py-2 flex-1 min-w-0 font-bold" />
              <input type="number" min="0" value={a.charge} aria-label={L("ডেলিভারি চার্জ ৳", "Delivery charge ৳")} onChange={e => setAreas(areas.map((x, j) => j === i ? { ...x, charge: e.target.value } : x))} className="min-h-[44px] border rounded-xl px-3 py-2 w-24" />
              <button type="button" onClick={() => setAreas(areas.filter((_, j) => j !== i))} className="text-red-600 font-black px-2"><X size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setAreas([...areas, { name: "", charge: 60 }])} className="inline-flex min-h-[44px] items-center border-2 border-purple-200 text-purple-700 font-bold px-4 py-2 rounded-full"><Plus size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("এলাকা যোগ", "Add area")}</button>
            <button type="button" onClick={async () => {
                const clean = areas.map((a: any) => ({ name: String(a.name || "").trim(), charge: Number(a.charge) }));
                if (clean.some((a: any) => !a.name)) { setAreaMsg(L("প্রতিটি এলাকার নাম লিখুন", "Write a name for every area")); return; }
                if (clean.some((a: any) => !Number.isFinite(a.charge) || a.charge < 0)) { setAreaMsg(L("চার্জ ০ বা তার বেশি হতে হবে", "Charge must be 0 or more")); return; }
                const seen = new Set<string>();
                for (const a of clean) { const k = a.name.toLowerCase(); if (seen.has(k)) { setAreaMsg(L(`"${a.name}" এলাকা দুইবার আছে`, `Area "${a.name}" is duplicated`)); return; } seen.add(k); }
                try { const d = await api("/api/admin/settings/delivery-areas", { method: "POST", body: JSON.stringify({ areas: clean }) }); setAreas(d.data); setAreaMsg(L("সেভ হয়েছে", "Saved")); } catch (e: any) { setAreaMsg(e.message); }
              }}
              className="inline-flex min-h-[44px] items-center grad text-white font-black px-6 py-2 rounded-full">{L("সেভ করুন", "Save")}</button>
          </div>
          {areaMsg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3">{areaMsg}</p>}
        </div>
      </Reveal>

      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
          <h2 className="font-black text-lg"><Mail size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("অর্ডার ইমেইল, স্টেটমেন্ট ও মালিক অ্যালার্ট", "Order Email, Statements & Owner Alert")}</h2>
          <p className="text-sm text-slate-500">{L("ডেলিভারি / বাতিল / পরিশোধিত-বাকি বদল হলেই অ্যাডমিন ইমেইলে অটোমেটিক মেইল যাবে (কর্মচারী চুরি ঠেকাতে)। মাস শেষে মাসিক ও বছরে বার্ষিক স্টেটমেন্টও এই ইমেইলে যাবে। কাস্টমার অর্ডার/ডেলিভারি/পরিশোধিত-বাকিতে স্লিপ ইমেইল পাবে।",
            "Delivered / cancelled / Paid-Due changes auto-email the admin (anti-theft). Monthly and yearly statements go to this email. Customers get slip emails on order, delivery and Paid/Due change.")}</p>
          <div className="flex flex-wrap gap-2">
            <input type="text" inputMode="email" autoComplete="email" aria-label={L("নোটিফিকেশন ইমেইল", "Notification email")} value={notifEmail} onChange={e => setNotifEmail(e.target.value)} className={input + " flex-1 min-w-[220px]"}
              placeholder={L("নিজের ইচ্ছামতো ইমেইল — যেমন owner@gmail.com (একাধিক হলে কমা দিন)", "Your own email — e.g. owner@gmail.com (comma-separate multiple)")} />
            <button type="button" className="grad text-white font-black px-6 py-2.5 rounded-full"
              onClick={async () => { try { const d = await api("/api/admin/settings/notifications", { method: "POST", body: JSON.stringify({ notificationEmail: notifEmail }) }); setNotif((n: any) => ({ ...n, ...d.data })); setNotifMsg(L("সেভ হয়েছে", "Saved")); } catch (e: any) { setNotifMsg(e.message); } }}>
              {L("ইমেইল সেভ করুন", "Save email")}</button>
            <button type="button" disabled={!notifEmail} className="border-2 border-red-200 text-red-600 font-black px-6 py-2.5 rounded-full disabled:opacity-40"
              onClick={async () => {
                if (!confirm(L("সেভ করা অ্যাডমিন ইমেইল মুছে ফেলবেন?", "Remove the saved admin email?"))) return;
                try {
                  const d = await api("/api/admin/settings/notifications", { method: "POST", body: JSON.stringify({ notificationEmail: "" }) });
                  setNotifEmail(""); setNotif((n: any) => ({ ...n, ...d.data }));
                  setNotifMsg(L("ইমেইল মুছে ফেলা হয়েছে", "Email removed"));
                } catch (e: any) { setNotifMsg(e.message); }
              }}><Trash2 size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মুছুন", "Remove")}</button>
          </div>
          {notif && (
            <div className="text-sm space-y-1.5 bg-slate-50 rounded-2xl p-3">
              <p>{notif.emailConfigured ? <Check size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-2px] text-green-600" /> : <X size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-2px] text-red-600" />} {L("ইমেইল পাঠানো (Brevo)", "Email sending (Brevo)")}</p>
              <p>{notif.whatsappConfigured ? <Check size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-2px] text-green-600" /> : <Hourglass size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-2px] text-amber-600" />} {L("নতুন অর্ডারে WhatsApp মেসেজ (Meta সেটআপ লাগবে)", "WhatsApp message on new order (needs Meta setup)")}</p>
              <p>{notif.autoCallConfigured ? <Check size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-2px] text-green-600" /> : <Hourglass size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-2px] text-amber-600" />} {L("নতুন অর্ডারে অটো ফোন কল (Twilio কলিং API লাগবে — ছাড়া অটো কল সম্ভব নয়)", "Auto phone call on new order (needs Twilio calling API — not possible without it)")}</p>
              <p><Mailbox size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মেইল যাবে", "Mail goes to")}: <b>{(notif.effectiveAdminEmails || []).join(", ") || "—"}</b></p>
              <div className="flex flex-wrap gap-2 pt-1">
                {notif.whatsappLink && <a href={notif.whatsappLink} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center bg-green-700 text-white font-black px-4 py-2 rounded-full"><MessageCircle size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> WhatsApp</a>}
                {notif.telLink && <a href={notif.telLink} className="inline-flex min-h-[44px] items-center grad text-white font-black px-4 py-2 rounded-full"><Phone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মালিককে কল", "Call owner")}</a>}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {(["monthly", "yearly"] as const).map(period => (
              <span key={period} className="flex gap-2">
                <button type="button" className="inline-flex min-h-[44px] items-center border-2 border-purple-200 text-purple-700 font-bold px-4 py-2 rounded-full"
                  onClick={async () => { try { const d = await api(`/api/admin/statements/preview?period=${period}`); setStatement(d.data); } catch (e: any) { setNotifMsg(e.message); } }}>
                  <BarChart3 size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {period === "monthly" ? L("এই মাসের স্টেটমেন্ট", "This month statement") : L("এই বছরের স্টেটমেন্ট", "This year statement")}</button>
                <button type="button" className="grad text-white font-black px-4 py-2 rounded-full"
                  onClick={async () => { try { const d = await api("/api/admin/statements/send", { method: "POST", body: JSON.stringify({ period }) }); setStatement(d.data.statement); setNotifMsg(d.data.results.map((r: any) => `${r.to || "—"}: ${r.status === "sent" ? L("পাঠানো হয়েছে", "sent") : r.status === "failed" ? L("ব্যর্থ", "failed") : r.status}`).join(", ")); api("/api/admin/email-logs").then(x => setEmailLogs(x.data)).catch(() => {}); } catch (e: any) { setNotifMsg(e.message); } }}>
                  <Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ইমেইলে পাঠাও", "Email it")}</button>
              </span>
            ))}
          </div>
          {statement && (
            <div className="text-sm bg-purple-50 rounded-2xl p-4 space-y-1">
              <b>{statement.label}</b>
              <p>{L("অর্ডার", "Orders")}: {statement.orders} • {L("ডেলিভারি", "Delivered")}: {statement.delivered} • {L("বাতিল", "Cancelled")}: {statement.cancelled}</p>
              <p>{L("বিক্রি", "Sales")}: <b>৳{Number(statement.sales).toLocaleString("en-IN")}</b> • {L("লাভ", "Gross profit")}: ৳{Number(statement.grossProfit).toLocaleString("en-IN")}</p>
              <p>{L("পরিশোধিত", "Paid")}: ৳{Number(statement.paid).toLocaleString("en-IN")} • {L("বাকি", "Due")}: ৳{Number(statement.due).toLocaleString("en-IN")} • {L("অপরিশোধিত", "Unpaid")}: ৳{Number(statement.unpaid).toLocaleString("en-IN")}</p>
            </div>
          )}
          {notifMsg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3 break-words">{notifMsg}</p>}
          {emailLogs.length > 0 && (
            <div>
              <h3 className="font-black text-sm mb-2"><ReceiptText size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("সাম্প্রতিক ইমেইল রেকর্ড", "Recent email records")}</h3>
              <div className="space-y-1 max-h-56 overflow-y-auto">
                {emailLogs.slice(0, 20).map((l: any) => (
                  <p key={l._id} className="text-xs bg-slate-50 rounded-lg px-3 py-2 break-words">
                    {l.status === "sent" ? <Check size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-2px] text-green-600" /> : l.status === "failed" ? <X size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-2px] text-red-600" /> : <Hourglass size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-2px] text-amber-600" />} {l.type} <ArrowRight size={12} strokeWidth={2.2} aria-hidden="true" className="mx-0.5 inline-block shrink-0 align-[-1px]" /> {l.to || "—"} • {l.subject} • {fmtDateTime(l.createdAt)}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      </Reveal>
    </div>
  );
}
// district-rules-v2
