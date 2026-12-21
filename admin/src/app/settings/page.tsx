"use client";
import { useEffect, useRef, useState } from "react";
import { QrCode, Upload, Trash2, Save } from "lucide-react";
import { Reveal } from "@/components/Shell";
import { api, API } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { PaymentLogo } from "@/components/PaymentLogo";
import AlertControls from "@/components/AlertControls";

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
  const [areas, setAreas] = useState<any[]>([]);
  const [areaMsg, setAreaMsg] = useState("");
  const [notif, setNotif] = useState<any>(null);
  const [notifEmail, setNotifEmail] = useState("");
  const [notifMsg, setNotifMsg] = useState("");
  const [statement, setStatement] = useState<any>(null);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  // King: operator accounts — own email login, no accounts/statement access.
  const [operators, setOperators] = useState<any[]>([]);
  const [opName, setOpName] = useState(""); const [opEmail, setOpEmail] = useState("");
  const [opPass, setOpPass] = useState(""); const [opMsg, setOpMsg] = useState("");
  const [opPhones, setOpPhones] = useState(""); const [phoneEdits, setPhoneEdits] = useState<Record<string, string>>({});
  const loadOperators = () => api("/api/admin/operators").then(d => setOperators(d.data)).catch(() => {});
  useEffect(() => { loadOperators(); }, []);
  async function addOperator() {
    setOpMsg("");
    try {
      await api("/api/admin/operators", { method: "POST", body: JSON.stringify({ name: opName, email: opEmail, password: opPass, phones: opPhones }) });
      setOpName(""); setOpEmail(""); setOpPass(""); setOpPhones(""); loadOperators();
      setOpMsg("✅ " + L("অপারেটর তৈরি হয়েছে — এই ইমেইল+পাসওয়ার্ড দিয়ে অ্যাডমিন প্যানেলে লগইন করবে", "Operator created — they log in to the admin panel with this email + password"));
    } catch (e: any) { setOpMsg("❌ " + e.message); }
  }
  async function toggleOperator(o: any) {
    try { await api(`/api/admin/operators/${o.id}/block`, { method: "PATCH", body: JSON.stringify({ blocked: !o.isBlocked }) }); loadOperators(); }
    catch (e: any) { setOpMsg("❌ " + e.message); }
  }
  async function saveOperatorPhones(o: any) {
    try {
      await api(`/api/admin/operators/${o.id}/phones`, { method: "PATCH",
        body: JSON.stringify({ phones: phoneEdits[o.id] ?? (o.phones || []).join(", ") }) });
      loadOperators(); setOpMsg("✅ " + L("অপারেটরের নম্বর আপডেট হয়েছে", "Operator numbers updated"));
    } catch (e: any) { setOpMsg("❌ " + e.message); }
  }
  async function deleteOperator(o: any) {
    if (!confirm(L(`${o.name} (${o.email}) মুছে ফেলবেন?`, `Remove ${o.name} (${o.email})?`))) return;
    try { await api(`/api/admin/operators/${o.id}`, { method: "DELETE" }); loadOperators(); }
    catch (e: any) { setOpMsg("❌ " + e.message); }
  }

  async function load() {
    try {
      const d = await api("/api/admin/settings/payment-qr");
      setQr(d.data); setInstructions(d.data.instructions || ""); setAccountName(d.data.accountName || "");
    } catch (e: any) { setMsg("❌ " + e.message); }
  }
  useEffect(() => {
    load();
    api("/api/admin/settings/payment-methods").then(d => setMethods(d.data)).catch(() => {});
    api("/api/admin/settings/delivery-areas").then(d => setAreas(d.data)).catch(() => {});
    api("/api/admin/settings/notifications").then(d => { setNotif(d.data); setNotifEmail(d.data.notificationEmail || ""); }).catch(() => {});
    api("/api/admin/email-logs").then(d => setEmailLogs(d.data)).catch(() => {});
  }, []);

  async function toggleMethod(name: string) {
    const next = { ...methods, [name]: methods[name] === false ? true : false };
    if (!Object.values(next).some(Boolean)) {
      setMethodMsg("❌ " + L("অন্তত একটি পেমেন্ট মাধ্যম চালু রাখতে হবে", "At least one payment method must stay active"));
      return;
    }
    setMethods(next); setMethodMsg("");
    try {
      const d = await api("/api/admin/settings/payment-methods", { method: "POST", body: JSON.stringify({ methods: next }) });
      setMethods(d.data);
      setMethodMsg("✅ " + L("সেভ হয়েছে — বন্ধ মাধ্যম চেকআউটে দেখা যাবে না", "Saved — inactive methods are hidden from checkout"));
    } catch (e: any) { setMethodMsg("❌ " + e.message); }
  }

  function onFile(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { setMsg("❌ " + L("শুধু ছবি আপলোড করুন", "Upload an image only")); return; }
    if (file.size > 4 * 1024 * 1024) { setMsg("❌ " + L("ছবি ৪MB-এর বেশি", "Image larger than 4MB")); return; }
    const reader = new FileReader();
    reader.onload = () => { setDataUrl(String(reader.result)); setPreview(String(reader.result)); setMsg(""); };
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
      setMsg("✅ " + L("Bangla QR সেভ হয়েছে — চেকআউটে এখন দেখা যাবে", "Bangla QR saved — now shown in checkout") + (d.provider ? ` (${d.provider})` : ""));
    } catch (e: any) { setMsg("❌ " + e.message); }
    setBusy(false);
  }

  async function remove() {
    if (!confirm(L("QR ছবি মুছে ফেলবেন?", "Remove the QR image?"))) return;
    setBusy(true);
    try {
      const d = await api("/api/admin/settings/payment-qr", { method: "DELETE" });
      setQr(d.data); setInstructions(""); setAccountName(""); setPreview(""); setDataUrl("");
      setMsg("✅ " + L("QR মুছে ফেলা হয়েছে", "QR removed"));
    } catch (e: any) { setMsg("❌ " + e.message); }
    setBusy(false);
  }

  const [backupMsg, setBackupMsg] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  async function downloadBackup() {
    setBackupBusy(true); setBackupMsg("");
    try {
      const t = localStorage.getItem("firoza-admin-token");
      const r = await fetch(API + "/api/admin/backup", { cache: "no-store", headers: t ? { Authorization: `Bearer ${t}` } : {} });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || L("ব্যাকআপ হয়নি", "Backup failed"));
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `firoza-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click(); URL.revokeObjectURL(a.href);
      setBackupMsg("✅ " + L("ব্যাকআপ ডাউনলোড হয়েছে — ফাইলটা নিরাপদ জায়গায় রাখুন", "Backup downloaded — keep the file somewhere safe"));
    } catch (e: any) { setBackupMsg("❌ " + e.message); }
    setBackupBusy(false);
  }

  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white";
  const shown = preview || qr?.imageUrl || "";
  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Reveal>
        <h1 className="text-2xl font-black flex items-center gap-2"><QrCode /> {L("সেটিংস — Bangla QR পেমেন্ট", "Settings — Bangla QR Payment")}</h1>
        <p className="text-sm text-slate-500 mt-2">
          {L("দোকানের Bangla QR ছবি আপলোড করুন। কাস্টমার চেকআউটে bKash / Bangla QR বেছে নিলে এই QR দেখবে, স্ক্যান করে পরিশোধ করবে। অর্ডার অপেক্ষমাণ/অপরিশোধিত থাকবে — টাকা পেয়েছেন কিনা যাচাই করে অর্ডার থেকে পরিশোধিত করবেন। অটোমেটিক পরিশোধিত হবে না।",
             "Upload the shop Bangla QR image. Customers choosing bKash / Bangla QR in checkout see this QR and pay by scanning. Orders stay Pending/Unpaid — verify the money arrived, then mark Paid from Orders. Never auto-Paid.")}
        </p>
      </Reveal>
      <Reveal><AlertControls /></Reveal>
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
          <h2 className="font-black text-lg">🧑‍💼 {L("অপারেটর অ্যাকাউন্ট", "Operator accounts")}</h2>
          <p className="text-sm text-slate-500">{L("অপারেটর নিজের ইমেইল দিয়ে আলাদা অপারেটর প্যানেলে লগইন করবে। ড্যাশবোর্ড, স্টেটমেন্ট, সেটিংস ও কুপন ছাড়া সব কাজ করতে পারবে — প্রোডাক্ট, অর্ডার, কাস্টমার, হিসাব (Ledger), ক্যাটাগরি, রিমাইন্ডার ও মার্কেটিং। কাস্টমারের তথ্য ডাউনলোড পারবে না; স্ক্রিনশট/প্রিন্টের চেষ্টা হলে অপারেটরের নাম ও ইমেইলসহ ওয়েব নোটিফিকেশন ও ইমেইলে অ্যালার্ট যাবে। Block চাপলেই অপারেটর সাথে সাথে লগআউট হয়ে যাবে।",
            "An operator logs in with their own email to a separate Operator Panel and can do everything except Dashboard, Statement, Settings and Coupons — Products, Orders, Customers, Ledger, Categories, Reminders and Marketing. Customer info cannot be downloaded; screenshot/print attempts alert admin by web notification and email with the operator name and email. Block logs the operator out immediately.")}</p>
          <p className="text-sm font-bold break-all">🧑‍💼 {L("অপারেটর প্যানেল লিংক", "Operator panel link")}: <span className="text-purple-700">https://firoza-super-shop-admin.onrender.com/operator</span></p>
          <input value={opName} onChange={e => setOpName(e.target.value)} className={input} placeholder={L("অপারেটরের নাম", "Operator name")} />
          <input value={opEmail} onChange={e => setOpEmail(e.target.value)} type="email" className={input} placeholder={L("অপারেটরের ইমেইল", "Operator email")} />
          <input value={opPass} onChange={e => setOpPass(e.target.value)} type="password" className={input} placeholder={L("পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)", "Password (min 6 characters)")} />
          <input value={opPhones} onChange={e => setOpPhones(e.target.value)} inputMode="tel" className={input} placeholder={L("মোবাইল নম্বর (একাধিক হলে কমা দিয়ে)", "Mobile numbers (comma-separated for multiple)")} />
          <button type="button" onClick={addOperator} className="grad text-white font-black w-full py-3 rounded-full">➕ {L("অপারেটর যোগ করুন", "Add operator")}</button>
          {opMsg && <p className="text-sm font-bold">{opMsg}</p>}
          {operators.map(o => (
            <div key={o.id} className="flex flex-wrap items-center gap-2 border rounded-2xl p-3">
              {o.avatar
                ? <img src={o.avatar} alt="" className="w-11 h-11 shrink-0 rounded-full object-cover" />
                : <span className="w-11 h-11 shrink-0 rounded-full grad text-white font-black flex items-center justify-center">{String(o.name || "O")[0]?.toUpperCase()}</span>}
              <div className="min-w-0 flex-1">
                <b className="block break-words">🧑‍💼 {o.name} {o.isBlocked && <span className="text-red-600 text-xs">({L("বন্ধ", "Blocked")})</span>}</b>
                <span className="text-xs text-slate-500 break-all block">{o.email}</span>
                <span className="text-xs font-bold text-slate-600 break-all block">📱 {(o.phones || []).join(", ") || L("নম্বর নেই", "No number")}</span>
                <span className="flex gap-1.5 mt-1.5">
                  <input value={phoneEdits[o.id] ?? (o.phones || []).join(", ")} inputMode="tel"
                    onChange={e => setPhoneEdits({ ...phoneEdits, [o.id]: e.target.value })}
                    placeholder={L("নম্বর আপডেট (কমা দিয়ে একাধিক, মুছতে খালি)", "Update numbers (comma-separated, empty deletes)")}
                    className="border rounded-full px-3 py-1.5 text-xs flex-1 min-w-0 outline-none focus:border-purple-500" />
                  <button type="button" onClick={() => saveOperatorPhones(o)}
                    className="px-3 py-1.5 rounded-full text-xs font-black grad text-white shrink-0">{L("নম্বর সেভ", "Save numbers")}</button>
                </span>
              </div>
              <button type="button" onClick={() => toggleOperator(o)} className="px-3 py-1.5 rounded-full text-xs font-black bg-amber-100 text-amber-700">{o.isBlocked ? L("চালু করুন", "Unblock") : L("বন্ধ করুন", "Block")}</button>
              <button type="button" onClick={() => deleteOperator(o)} className="px-3 py-1.5 rounded-full text-xs font-black bg-red-600 text-white">🗑️ {L("মুছুন", "Delete")}</button>
            </div>
          ))}
          {operators.length === 0 && <p className="text-sm text-slate-400">{L("এখনো কোনো অপারেটর নেই", "No operators yet")}</p>}
        </div>
      </Reveal>
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-4">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt="Bangla QR" className="w-64 max-w-full mx-auto rounded-2xl border p-2" />
          ) : (
            <p className="text-center text-slate-400 bg-slate-50 rounded-2xl py-10 px-4">📷 {L("এখনো QR যোগ করা হয়নি — চেকআউটে কাস্টমার দেখবে অ্যাডমিন শীঘ্রই যোগ করবেন", "No QR added yet — checkout shows admin will add it soon")}</p>
          )}
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => onFile(e.target.files)} />
          <button type="button" onClick={() => fileRef.current?.click()}
            className="w-full border-2 border-dashed border-purple-300 text-purple-700 font-bold py-3 rounded-2xl flex items-center justify-center gap-2">
            <Upload size={18} /> {L("QR ছবি আপলোড করুন", "Upload QR image")}
          </button>
          <input value={accountName} onChange={e => setAccountName(e.target.value)} className={input}
            placeholder={L("অ্যাকাউন্টের নাম (ঐচ্ছিক) — যেমন Firoza Super Shop", "Account name (optional) — e.g. Firoza Super Shop")} />
          <textarea value={instructions} onChange={e => setInstructions(e.target.value)} className={input} rows={3}
            placeholder={L("কাস্টমারের জন্য নির্দেশনা (ঐচ্ছিক)", "Instructions for customers (optional)")} />
          {msg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3">{msg}</p>}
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
          <h2 className="font-black text-lg">💳 {L("পেমেন্ট মাধ্যম চালু / বন্ধ", "Payment Methods On / Off")}</h2>
          <p className="text-sm text-slate-500">{L("বন্ধ করা মাধ্যম কাস্টমার ও অতিথি চেকআউটে দেখা যাবে না।", "Inactive methods are hidden from customer and guest checkout.")}</p>
          {[
            { title: L("💵 ক্যাশ", "💵 Cash"), items: [["COD", L("💵 ক্যাশ অন ডেলিভারি", "💵 Cash on Delivery")]] },
            { title: L("📱 মোবাইল ব্যাংকিং", "📱 Mobile Banking"), items: [["bKash", "📱 bKash"], ["Nagad", "📱 Nagad"], ["Rocket", "📱 Rocket"], ["Upay", "📱 Upay"], ["OKWallet", "👛 OK Wallet"], ["BanglaQR", "📷 Bangla QR"]] },
            { title: L("🏦 ব্যাংক", "🏦 Bank"), items: [["Bank", L("🏦 ব্যাংক", "🏦 Bank")]] },
            { title: L("💳 কার্ড পেমেন্ট", "💳 Card Payment"), items: [["Visa", L("💳 Visa কার্ড", "💳 Visa Card")], ["Mastercard", "💳 Mastercard"]] },
          ].map(group => (
            <div key={group.title} className="space-y-2">
              <h3 className="font-black text-sm pt-2">{group.title}</h3>
              {group.items.map(([name, label]) => {
                const on = methods[name] !== false;
                return (
                  <div key={name} className="flex items-center justify-between border rounded-2xl px-4 py-3">
                    <span className="font-bold flex items-center gap-3"><PaymentLogo method={name} /><span>{label.replace(/^[^ ]+ /, "")}</span></span>
                    <button type="button" onClick={() => toggleMethod(name)} aria-pressed={on}
                      className={`relative w-14 h-8 rounded-full transition-colors ${on ? "bg-green-500" : "bg-slate-300"}`}>
                      <span className={`absolute top-1 w-6 h-6 bg-white rounded-full shadow transition-all ${on ? "left-7" : "left-1"}`} />
                    </button>
                    <span className={`text-sm font-black w-16 text-right ${on ? "text-green-600" : "text-slate-400"}`}>
                      {on ? L("চালু", "Active") : L("বন্ধ", "Inactive")}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
          {methodMsg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3">{methodMsg}</p>}
        </div>
      </Reveal>
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
          <h2 className="font-black text-lg">🛵 {L("এলাকা অনুযায়ী ডেলিভারি চার্জ", "Delivery Charge by Area")}</h2>
          <p className="text-sm text-slate-500">{L("কাস্টমার ঠিকানায় এলাকার নাম লিখলেই সেই চার্জ বসবে। Halishahar L Block = ৳0 (ফ্রি)।", "Charge applies when the customer writes the area in the address. Halishahar L Block = ৳0 (free).")}</p>
          {areas.map((a, i) => (
            <div key={i} className="flex gap-2 items-center">
              <input value={a.name} onChange={e => setAreas(areas.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} className="border rounded-xl px-3 py-2 flex-1 min-w-0 font-bold" />
              <input type="number" min="0" value={a.charge} onChange={e => setAreas(areas.map((x, j) => j === i ? { ...x, charge: Number(e.target.value) } : x))} className="border rounded-xl px-3 py-2 w-24" />
              <button type="button" onClick={() => setAreas(areas.filter((_, j) => j !== i))} className="text-red-600 font-black px-2">✕</button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setAreas([...areas, { name: "", charge: 60 }])} className="border-2 border-purple-200 text-purple-700 font-bold px-4 py-2 rounded-full">+ {L("এলাকা যোগ", "Add area")}</button>
            <button type="button" onClick={async () => { try { const d = await api("/api/admin/settings/delivery-areas", { method: "POST", body: JSON.stringify({ areas }) }); setAreas(d.data); setAreaMsg("✅ " + L("সেভ হয়েছে", "Saved")); } catch (e: any) { setAreaMsg("❌ " + e.message); } }}
              className="grad text-white font-black px-6 py-2 rounded-full">{L("সেভ করুন", "Save")}</button>
          </div>
          {areaMsg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3">{areaMsg}</p>}
        </div>
      </Reveal>

      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
          <h2 className="font-black text-lg">📧 {L("অর্ডার ইমেইল, স্টেটমেন্ট ও মালিক অ্যালার্ট", "Order Email, Statements & Owner Alert")}</h2>
          <p className="text-sm text-slate-500">{L("ডেলিভারি / বাতিল / পরিশোধিত-বাকি বদল হলেই অ্যাডমিন ইমেইলে অটোমেটিক মেইল যাবে (কর্মচারী চুরি ঠেকাতে)। মাস শেষে মাসিক ও বছরে বার্ষিক স্টেটমেন্টও এই ইমেইলে যাবে। কাস্টমার অর্ডার/ডেলিভারি/পরিশোধিত-বাকিতে স্লিপ ইমেইল পাবে।",
            "Delivered / cancelled / Paid-Due changes auto-email the admin (anti-theft). Monthly and yearly statements go to this email. Customers get slip emails on order, delivery and Paid/Due change.")}</p>
          <div className="flex flex-wrap gap-2">
            <input type="text" inputMode="email" autoComplete="email" value={notifEmail} onChange={e => setNotifEmail(e.target.value)} className={input + " flex-1 min-w-[220px]"}
              placeholder={L("নিজের ইচ্ছামতো ইমেইল — যেমন owner@gmail.com (একাধিক হলে কমা দিন)", "Your own email — e.g. owner@gmail.com (comma-separate multiple)")} />
            <button type="button" className="grad text-white font-black px-6 py-2.5 rounded-full"
              onClick={async () => { try { const d = await api("/api/admin/settings/notifications", { method: "POST", body: JSON.stringify({ notificationEmail: notifEmail }) }); setNotif((n: any) => ({ ...n, ...d.data })); setNotifMsg("✅ " + L("সেভ হয়েছে", "Saved")); } catch (e: any) { setNotifMsg("❌ " + e.message); } }}>
              {L("ইমেইল সেভ করুন", "Save email")}</button>
            <button type="button" disabled={!notifEmail} className="border-2 border-red-200 text-red-600 font-black px-6 py-2.5 rounded-full disabled:opacity-40"
              onClick={async () => {
                if (!confirm(L("সেভ করা অ্যাডমিন ইমেইল মুছে ফেলবেন?", "Remove the saved admin email?"))) return;
                try {
                  const d = await api("/api/admin/settings/notifications", { method: "POST", body: JSON.stringify({ notificationEmail: "" }) });
                  setNotifEmail(""); setNotif((n: any) => ({ ...n, ...d.data }));
                  setNotifMsg("🗑️ " + L("ইমেইল মুছে ফেলা হয়েছে", "Email removed"));
                } catch (e: any) { setNotifMsg("❌ " + e.message); }
              }}>🗑️ {L("মুছুন", "Remove")}</button>
          </div>
          {notif && (
            <div className="text-sm space-y-1.5 bg-slate-50 rounded-2xl p-3">
              <p>{notif.emailConfigured ? "✅" : "❌"} {L("ইমেইল পাঠানো (Brevo)", "Email sending (Brevo)")}</p>
              <p>{notif.whatsappConfigured ? "✅" : "⏳"} {L("নতুন অর্ডারে WhatsApp মেসেজ (Meta সেটআপ লাগবে)", "WhatsApp message on new order (needs Meta setup)")}</p>
              <p>{notif.autoCallConfigured ? "✅" : "⏳"} {L("নতুন অর্ডারে অটো ফোন কল (Twilio কলিং API লাগবে — ছাড়া অটো কল সম্ভব নয়)", "Auto phone call on new order (needs Twilio calling API — not possible without it)")}</p>
              <p>📬 {L("মেইল যাবে", "Mail goes to")}: <b>{(notif.effectiveAdminEmails || []).join(", ") || "—"}</b></p>
              <div className="flex flex-wrap gap-2 pt-1">
                {notif.whatsappLink && <a href={notif.whatsappLink} target="_blank" rel="noreferrer" className="bg-green-500 text-white font-black px-4 py-2 rounded-full">💬 WhatsApp</a>}
                {notif.telLink && <a href={notif.telLink} className="grad text-white font-black px-4 py-2 rounded-full">📞 {L("মালিককে কল", "Call owner")}</a>}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {(["monthly", "yearly"] as const).map(period => (
              <span key={period} className="flex gap-2">
                <button type="button" className="border-2 border-purple-200 text-purple-700 font-bold px-4 py-2 rounded-full"
                  onClick={async () => { try { const d = await api(`/api/admin/statements/preview?period=${period}`); setStatement(d.data); } catch (e: any) { setNotifMsg("❌ " + e.message); } }}>
                  📊 {period === "monthly" ? L("এই মাসের স্টেটমেন্ট", "This month statement") : L("এই বছরের স্টেটমেন্ট", "This year statement")}</button>
                <button type="button" className="grad text-white font-black px-4 py-2 rounded-full"
                  onClick={async () => { try { const d = await api("/api/admin/statements/send", { method: "POST", body: JSON.stringify({ period }) }); setStatement(d.data.statement); setNotifMsg("📧 " + d.data.results.map((r: any) => `${r.to || "—"}: ${r.status === "sent" ? L("পাঠানো হয়েছে", "sent") : r.status === "failed" ? L("ব্যর্থ", "failed") : r.status}`).join(", ")); api("/api/admin/email-logs").then(x => setEmailLogs(x.data)).catch(() => {}); } catch (e: any) { setNotifMsg("❌ " + e.message); } }}>
                  ✉️ {L("ইমেইলে পাঠাও", "Email it")}</button>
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
              <h3 className="font-black text-sm mb-2">🧾 {L("সাম্প্রতিক ইমেইল রেকর্ড", "Recent email records")}</h3>
              <div className="space-y-1 max-h-56 overflow-y-auto">
                {emailLogs.slice(0, 20).map((l: any) => (
                  <p key={l._id} className="text-xs bg-slate-50 rounded-lg px-3 py-2 break-words">
                    {l.status === "sent" ? "✅" : l.status === "failed" ? "❌" : "⏳"} {l.type} → {l.to || "—"} • {l.subject} • {new Date(l.createdAt).toLocaleString()}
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
