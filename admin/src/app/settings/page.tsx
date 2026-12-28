"use client";
import { useEffect, useRef, useState } from "react";
import { QrCode, Upload, Trash2, Save,
  ArrowRight, Banknote, BarChart3, Bike, Camera, Check, CreditCard, Download, Hourglass, Landmark, LockKeyhole, Mail, Mailbox, MessageCircle, Phone, Plus, ReceiptText, Smartphone, X,
} from "lucide-react";
import { Reveal } from "@/components/Shell";
import { api, API, fetchApi, timeoutSignal, handleUnauthorized, refreshStaffSessionDetailed, storeStaffSession, adminRole, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { PaymentLogo } from "@/components/PaymentLogo";
import AlertControls from "@/components/AlertControls";
import CdnStatus from "@/components/CdnStatus";
import OperatorControl from "@/components/OperatorControl";
import { optimizedImage } from "@/lib/image";

export default function AdminSettings() {
  const { lang } = useLang();
  const bn = lang === "bn";
  const L = (b: string, e: string) => (bn ? b : e);
  const [qr, setQr] = useState<any>(null);
  const [preview, setPreview] = useState("");
  const [dataUrl, setDataUrl] = useState("");
  const [instructions, setInstructions] = useState("");
  const [accountName, setAccountName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [methods, setMethods] = useState<Record<string, boolean>>({});
  const [methodMsg, setMethodMsg] = useState("");
  const [methodBusy, setMethodBusy] = useState("");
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
      await api("/api/auth/security/password-change", { method: "POST", body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }) });
      setCurPass(""); setNewPass(""); setConfirmPass("");
      setPassMsg(L("ইমেইলে Approve / Reject পাঠানো হয়েছে। ইমেইলে Approve চাপলেই নতুন পাসওয়ার্ড চালু হবে, অন্য ডিভাইস লগআউট হবে। Face চালু থাকলে Profile → Security থেকে Face যাচাইসহ বদলান।", "Approve / Reject sent to your email. Tap Approve and the new password starts working; other devices are logged out. If Face is on, change it from Profile → Security with Face verification."));
    } catch (e: any) { setPassMsg(e.message); }
    setPassBusy(false);
  }
  const fileRef = useRef<HTMLInputElement>(null);
  async function load() {
    try {
      const d = await api("/api/admin/settings/payment-qr");
      setQr(d.data); setInstructions(d.data.instructions || ""); setAccountName(d.data.accountName || "");
    } catch (e: any) { setMsg(e.message); }
  }
  useEffect(() => {
    load();
    api("/api/admin/settings/payment-methods").then(d => setMethods(d.data)).catch(() => {});
    api("/api/admin/settings/delivery-areas").then(d => setAreas(d.data)).catch(() => {});
    api("/api/admin/settings/notifications").then(d => { setNotif(d.data); setNotifEmail(d.data.notificationEmail || ""); }).catch(() => {});
    api("/api/admin/email-logs").then(d => setEmailLogs(d.data)).catch(() => {});
  }, []);

  async function toggleMethod(name: string) {
    if (methodBusy) return;
    const next = { ...methods, [name]: methods[name] === false ? true : false };
    if (!Object.values(next).some(Boolean)) {
      setMethodMsg(L("অন্তত একটি পেমেন্ট মাধ্যম চালু রাখতে হবে", "At least one payment method must stay active"));
      return;
    }
    const prev = methods; setMethods(next); setMethodMsg(""); setMethodBusy(name);
    try {
      const d = await api("/api/admin/settings/payment-methods", { method: "POST", body: JSON.stringify({ methods: next }) });
      setMethods(d.data);
      setMethodMsg(L("সেভ হয়েছে — বন্ধ মাধ্যম চেকআউটে দেখা যাবে না", "Saved — inactive methods are hidden from checkout"));
    } catch (e: any) { setMethods(prev); setMethodMsg(e.message); }
    setMethodBusy("");
  }

  function onFile(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { setMsg(L("শুধু ছবি আপলোড করুন", "Upload an image only")); return; }
    if (file.size > 4 * 1024 * 1024) { setMsg(L("ছবি ৪MB-এর বেশি", "Image larger than 4MB")); return; }
    const reader = new FileReader();
    reader.onload = () => { setDataUrl(String(reader.result)); setPreview(String(reader.result)); setMsg(""); };
    reader.onerror = () => setMsg(L("ছবি পড়া যায়নি — আবার চেষ্টা করুন", "Could not read the image — try again"));
    reader.readAsDataURL(file);
  }

  async function save() {
    setBusy(true); setMsg("");
    try {
      const d = await api("/api/admin/settings/payment-qr", {
        method: "POST",
        body: JSON.stringify({ dataUrl: dataUrl || undefined, instructions, accountName }),
      });
      setQr(d.data); setDataUrl(""); setPreview("");
      setMsg(L("Bangla QR সেভ হয়েছে — চেকআউটে এখন দেখা যাবে", "Bangla QR saved — now shown in checkout") + (d.provider ? ` (${d.provider})` : ""));
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }

  async function remove() {
    if (!confirm(L("QR ছবি মুছে ফেলবেন?", "Remove the QR image?"))) return;
    setBusy(true);
    try {
      const d = await api("/api/admin/settings/payment-qr", { method: "DELETE" });
      setQr(d.data); setInstructions(""); setAccountName(""); setPreview(""); setDataUrl("");
      setMsg(L("QR মুছে ফেলা হয়েছে", "QR removed"));
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }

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
  const shown = preview || qr?.imageUrl || "";
  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Reveal>
        <h1 className="text-2xl sm:text-3xl font-black flex items-center gap-2"><QrCode aria-hidden="true" /> {L("সেটিংস — Bangla QR পেমেন্ট", "Settings — Bangla QR Payment")}</h1>
        <p className="text-sm text-slate-500 mt-2">
          {L("দোকানের Bangla QR ছবি আপলোড করুন। কাস্টমার চেকআউটে bKash / Bangla QR বেছে নিলে এই QR দেখবে, স্ক্যান করে পরিশোধ করবে। অর্ডার অপেক্ষমাণ/অপরিশোধিত থাকবে — টাকা পেয়েছেন কিনা যাচাই করে অর্ডার থেকে পরিশোধিত করবেন। অটোমেটিক পরিশোধিত হবে না।",
             "Upload the shop Bangla QR image. Customers choosing bKash / Bangla QR in checkout see this QR and pay by scanning. Orders stay Pending/Unpaid — verify the money arrived, then mark Paid from Orders. Never auto-Paid.")}
        </p>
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
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-4">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img decoding="async" src={optimizedImage(shown, 640)} alt="Bangla QR" className="w-64 max-w-full mx-auto rounded-2xl border p-2" />
          ) : (
            <p className="text-center text-slate-400 bg-slate-50 rounded-2xl py-10 px-4"><Camera size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("এখনো QR যোগ করা হয়নি — চেকআউটে কাস্টমার দেখবে অ্যাডমিন শীঘ্রই যোগ করবেন", "No QR added yet — checkout shows admin will add it soon")}</p>
          )}
          <input ref={fileRef} type="file" accept="image/*" className="sr-only absolute opacity-0 pointer-events-none" onChange={e => { const f = e.target.files; e.target.value = ""; onFile(f); }} />
          <button type="button" onClick={() => fileRef.current?.click()}
            className="w-full border-2 border-dashed border-purple-300 text-purple-700 font-bold py-3 rounded-2xl flex items-center justify-center gap-2">
            <Upload size={18} /> {L("QR ছবি আপলোড করুন", "Upload QR image")}
          </button>
          <input value={accountName} onChange={e => setAccountName(e.target.value)} className={input}
            aria-label={L("অ্যাকাউন্টের নাম (ঐচ্ছিক) — যেমন Firoza Super Shop", "Account name (optional) — e.g. Firoza Super Shop")} placeholder={L("অ্যাকাউন্টের নাম (ঐচ্ছিক) — যেমন Firoza Super Shop", "Account name (optional) — e.g. Firoza Super Shop")} />
          <textarea value={instructions} onChange={e => setInstructions(e.target.value)} className={input} rows={3}
            aria-label={L("কাস্টমারের জন্য নির্দেশনা (ঐচ্ছিক)", "Instructions for customers (optional)")} placeholder={L("কাস্টমারের জন্য নির্দেশনা (ঐচ্ছিক)", "Instructions for customers (optional)")} />
          {msg && <p role="status" className="text-sm font-bold bg-purple-50 text-purple-800 rounded-xl p-3">{msg}</p>}
          <div className="flex flex-wrap gap-3">
            <button disabled={busy} onClick={save} className="grad text-white font-black px-6 py-3 rounded-full disabled:opacity-40 flex items-center gap-2">
              <Save size={18} /> {busy ? L("সেভ হচ্ছে…", "Saving…") : L("সেভ করুন", "Save")}
            </button>
            {qr?.configured && (
              <button disabled={busy} onClick={remove} className="border-2 border-red-200 text-red-600 font-bold px-6 py-3 rounded-full flex items-center gap-2">
                <Trash2 size={18} /> {L("QR মুছুন", "Remove QR")}
              </button>
            )}
          </div>
        </div>
      </Reveal>
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
          <h2 className="font-black text-lg"><CreditCard size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("পেমেন্ট মাধ্যম চালু / বন্ধ", "Payment Methods On / Off")}</h2>
          <p className="text-sm text-slate-500">{L("বন্ধ করা মাধ্যম কাস্টমার ও অতিথি চেকআউটে দেখা যাবে না।", "Inactive methods are hidden from customer and guest checkout.")}</p>
          {[
            { icon: Banknote, title: L("ক্যাশ", "Cash"), items: [["COD", L("ক্যাশ অন ডেলিভারি", "Cash on Delivery")]] },
            { icon: Smartphone, title: L("মোবাইল ব্যাংকিং", "Mobile Banking"), items: [["bKash", "bKash"], ["Nagad", "Nagad"], ["Rocket", "Rocket"], ["Upay", "Upay"], ["OKWallet", "OK Wallet"], ["BanglaQR", "Bangla QR"]] },
            { icon: Landmark, title: L("ব্যাংক", "Bank"), items: [["Bank", L("ব্যাংক", "Bank")]] },
            { icon: CreditCard, title: L("কার্ড পেমেন্ট", "Card Payment"), items: [["Visa", L("Visa কার্ড", "Visa Card")], ["Mastercard", "Mastercard"]] },
          ].map(group => (
            <div key={group.title} className="space-y-2">
              <h3 className="font-black text-sm pt-2"><group.icon size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px] text-purple-700" />{group.title}</h3>
              {group.items.map(([name, label]) => {
                const on = methods[name] !== false;
                return (
                  <div key={name} className="flex items-center justify-between border rounded-2xl px-4 py-3">
                    <span className="font-bold flex items-center gap-3"><PaymentLogo method={name} /><span>{label}</span></span>
                    <button type="button" disabled={!!methodBusy} onClick={() => toggleMethod(name)} aria-pressed={on} aria-label={label}
                      className={`relative w-14 h-11 shrink-0 rounded-full transition-colors ${on ? "bg-green-600" : "bg-slate-300"}`}>
                      <span aria-hidden="true" className={`absolute top-1/2 -translate-y-1/2 w-6 h-6 bg-white rounded-full shadow transition-all ${on ? "left-7" : "left-1"}`} />
                    </button>
                    <span className={`text-sm font-black w-16 text-right ${on ? "text-green-600" : "text-slate-400"}`}>
                      {on ? L("চালু", "Active") : L("বন্ধ", "Inactive")}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
          {methodMsg && <p role="status" className="text-sm font-bold bg-purple-50 text-purple-800 rounded-xl p-3">{methodMsg}</p>}
        </div>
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
