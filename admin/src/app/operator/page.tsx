"use client";
import { Bell, Lock, Mail, Plus, Smartphone, UserCog } from "lucide-react";
import ColorIcon, { iconKindForHref } from "@/components/ColorIcon";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";

// King: operator gets a SEPARATE panel (own landing page, own menu) —
// not the admin dashboard. Login sends operators here directly.
export default function OperatorPanel() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [me, setMe] = useState<any>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [newPhone, setNewPhone] = useState(""); const [phoneMsg, setPhoneMsg] = useState("");
  useEffect(() => {
    api("/api/auth/me").then(d => setMe(d.user)).catch(() => {});
    api("/api/admin/orders?status=Pending")
      .then(d => setPending(Array.isArray(d.data) ? d.data.length : 0)).catch(() => {});
  }, []);
  async function addPhone() {
    setPhoneMsg("");
    try {
      const d = await api("/api/admin/operator/phones", { method: "POST", body: JSON.stringify({ phone: newPhone }) });
      setMe((m: any) => ({ ...m, phones: d.data.phones })); setNewPhone("");
      setPhoneMsg(L("নম্বর যোগ হয়েছে", "Number added"));
    } catch (e: any) { setPhoneMsg(e.message); }
  }
  const cards: [string, string][] = [
    [L("অর্ডার", "Orders"), "/orders"],
    [L("প্রোডাক্ট", "Products"), "/products"],
    [L("কাস্টমার", "Customers"), "/customers"],
    [L("কাস্টমার হিসাব", "Customer Ledger"), "/ledger"],
    [L("ক্যাটাগরি", "Categories"), "/categories"],
    [L("নোটিফিকেশন", "Notification"), "/reminders"],
    [L("মার্কেটিং", "Marketing"), "/marketing"],
    [L("সাপোর্ট", "Support"), "/support"],
  ];
  return (
    <div>
      <div className="grad text-white rounded-3xl shadow p-5 sm:p-7 mb-5">
        <p className="text-sm font-bold opacity-90"><UserCog size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অপারেটর প্যানেল", "Operator Panel")}</p>
        <h1 className="text-2xl sm:text-3xl font-black mt-1 break-words">
          {(() => { const h = new Date().getHours(); return h < 12 ? L("শুভ সকাল", "Good morning") : h < 18 ? L("শুভ দুপুর", "Good afternoon") : L("শুভ সন্ধ্যা", "Good evening"); })()}{me?.name ? `, ${me.name}` : ""} 
        </h1>
        {me?.email && <p className="text-sm opacity-90 break-all mt-1"><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {me.email}</p>}
        {pending !== null && (
          <Link href="/orders" className="inline-flex min-h-[44px] items-center mt-4 bg-white text-purple-800 font-black px-5 py-2.5 rounded-full">
            <Bell size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L(`অপেক্ষমাণ অর্ডার: ${pending}`, `Pending orders: ${pending}`)}
          </Link>
        )}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {cards.map(([label, href]) => (
          <Link key={href} href={href}
            className="bg-white rounded-3xl shadow-sm p-5 text-center hover:shadow-md active:scale-[0.99] transition">
            <span className="mb-2 flex justify-center"><ColorIcon kind={iconKindForHref(href)} size={48} /></span>
            <b className="block break-words">{label}</b>
          </Link>
        ))}
      </div>
      <div className="bg-white rounded-3xl shadow-sm p-5 mb-5">
        <h2 className="font-black text-lg mb-1"><Smartphone size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("আমার মোবাইল নম্বর", "My mobile numbers")}</h2>
        <p className="text-sm text-slate-500 mb-3">{L("নতুন নম্বর যোগ করতে পারবেন, কিন্তু নম্বর মুছতে পারবেন না — মুছতে/বদলাতে অ্যাডমিনকে বলুন।",
          "You can add a new number, but cannot delete numbers — ask admin to delete/change.")}</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {(me?.phones || []).map((n: string) => (
            <span key={n} className="bg-purple-50 text-purple-800 font-black px-3 py-1.5 rounded-full text-sm"><Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {n}</span>
          ))}
          {!(me?.phones || []).length && <span className="text-sm text-slate-400">{L("এখনো নম্বর নেই", "No number yet")}</span>}
        </div>
        <div className="flex gap-2">
          <input value={newPhone} onChange={e => setNewPhone(e.target.value)} inputMode="tel"
            aria-label={L("নতুন মোবাইল নম্বর", "New mobile number")} placeholder={L("নতুন মোবাইল নম্বর", "New mobile number")}
            className="min-h-[44px] border-2 border-purple-200 rounded-full px-4 py-2.5 flex-1 min-w-0 outline-none focus:border-purple-500" />
          <button type="button" onClick={addPhone} className="inline-flex min-h-[44px] items-center grad text-white font-black px-5 py-2.5 rounded-full shrink-0">
            <Plus size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("যোগ করুন", "Add")}
          </button>
        </div>
        {phoneMsg && <p role="status" className="text-sm font-bold mt-2">{phoneMsg}</p>}
      </div>
      <div className="bg-amber-50 border border-amber-200 rounded-3xl p-5 text-sm font-bold text-amber-900 space-y-1.5">
        <p><Lock size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ড্যাশবোর্ড, স্টেটমেন্ট, সেটিংস ও কুপন শুধু অ্যাডমিনের জন্য।", "Dashboard, Statement, Settings and Coupons are admin-only.")}</p>
        <p><Lock size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("কাস্টমারের তথ্য/হিসাব ডাউনলোড করা যাবে না। স্ক্রিনশট বা প্রিন্টের চেষ্টা হলে আপনার নাম ও ইমেইলসহ অ্যাডমিনকে জানানো হবে।",
          "Customer info/ledger cannot be downloaded. Screenshot or print attempts are reported to admin with your name and email.")}</p>
      </div>
    </div>
  );
}
