"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import ColorIcon, { iconKindForHref } from "@/components/ColorIcon";
import AppIcon from "@/components/AppIcon";

// King: operator gets a SEPARATE panel (own landing page, own menu) —
// not the admin dashboard. Login sends operators here directly.
export default function OperatorPanel() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [me, setMe] = useState<any>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [stock, setStock] = useState<{ low: number; out: number } | null>(null);
  const [showHelp, setShowHelp] = useState(true);
  const [newPhone, setNewPhone] = useState(""); const [phoneMsg, setPhoneMsg] = useState("");
  useEffect(() => {
    api("/api/auth/me").then(d => setMe(d.user)).catch(() => {});
    api("/api/admin/orders?status=Pending")
      .then(d => setPending(Array.isArray(d.data) ? d.data.length : 0)).catch(() => {});
    api("/api/admin/products?search=")
      .then(d => {
        const items = Array.isArray(d.data) ? d.data : [];
        setStock({
          out: items.filter((x: any) => (x.availableStock ?? 0) === 0).length,
          low: items.filter((x: any) => (x.availableStock ?? 0) > 0 && x.availableStock <= (x.lowStockThreshold ?? 5)).length,
        });
      }).catch(() => {});
    try { setShowHelp(localStorage.getItem("firoza-operator-help") !== "0"); } catch {}
  }, []);
  async function addPhone() {
    setPhoneMsg("");
    try {
      const d = await api("/api/admin/operator/phones", { method: "POST", body: JSON.stringify({ phone: newPhone }) });
      setMe((m: any) => ({ ...m, phones: d.data.phones })); setNewPhone("");
      setPhoneMsg(L("নম্বর যোগ হয়েছে", "Number added"));
    } catch (e: any) { setPhoneMsg(e.message); }
  }
  // Existing operator options ONLY — do not add admin options here.
  const cards: [string, string, string][] = [
    [L("অর্ডার", "Orders"), L("অর্ডার গ্রহণ ও স্ট্যাটাস", "Accept & manage orders"), "/orders"],
    [L("প্রোডাক্ট", "Products"), L("দাম, ছবি ও স্টক", "Price, photo & stock"), "/products"],
    [L("কাস্টমার", "Customers"), L("নাম/ঠিকানা পরিষ্কার, মোবাইল/ইমেইল ****", "Name/address clear, phone/email ****"), "/customers"],
    [L("কাস্টমার হিসাব", "Customer Ledger"), L("Paid / Due / Unpaid", "Paid / Due / Unpaid"), "/ledger"],
    [L("ক্যাটাগরি", "Categories"), L("প্রোডাক্টের বিভাগ", "Product categories"), "/categories"],
    [L("নোটিফিকেশন", "Notification"), L("স্টক ও অ্যালার্ম সেটিং", "Stock & alarm settings"), "/reminders"],
    [L("মার্কেটিং", "Marketing"), L("Facebook ও বিজ্ঞাপন (দেখা যাবে)", "Facebook & ads "), "/marketing"],
    [L("সাপোর্ট", "Support"), L("অভিযোগ ও স্টক অনুরোধ", "Complaints & stock requests"), "/support"],
    [L("রিভিউ", "Reviews"), L("কাস্টমার রিভিউতে উত্তর দিন", "Reply to customer reviews"), "/reviews"],
    [L("কুপন অপব্যবহার", "Coupon Abuse"), L("সন্দেহজনক কাস্টমার দেখুন ও ব্লক করুন", "Check suspect customers & block"), "/coupon-abuse"],
  ];
  return (
    <div>
      <div className="relative overflow-hidden bg-gradient-to-br from-blue-600 via-purple-600 to-pink-500 text-white rounded-[1.75rem] shadow-xl p-5 sm:p-7 mb-5">
        <p className="flex items-center gap-1.5 text-sm font-bold opacity-90"><AppIcon kind="briefcase" size={16} /> {L("অপারেটর প্যানেল", "Operator Panel")}</p>
        <h1 className="text-2xl sm:text-3xl font-black mt-1 break-words">
          {(() => { const h = new Date().getHours(); return h < 12 ? L("শুভ সকাল", "Good morning") : h < 18 ? L("শুভ দুপুর", "Good afternoon") : L("শুভ সন্ধ্যা", "Good evening"); })()}
          {me?.name ? `, ${me.name}` : ""}
        </h1>
        {me?.email && <p className="flex items-center gap-1.5 text-sm opacity-90 break-all mt-1"><AppIcon kind="mail" size={15} /> {me.email}</p>}
        {pending !== null && (
          <Link href="/orders" className="mt-4 inline-flex items-center gap-2 bg-white text-purple-800 font-black px-5 py-2.5 rounded-full">
            <AppIcon kind="bellRing" size={17} /> {L(`অপেক্ষমাণ অর্ডার: ${pending}`, `Pending orders: ${pending}`)}
          </Link>
        )}
      </div>
      {/* King: operator user-friendly — "what do I do today?" first */}
      <div className="mb-5">
        <h2 className="font-black text-lg sm:text-xl mb-3">{L("আজকে কী করতে হবে?", "What to do today?")}</h2>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <Link href="/orders" className={`rounded-2xl p-3 sm:p-4 block shadow-sm ${(pending ?? 0) > 0 ? "bg-red-50 border border-red-200" : "bg-green-50 border border-green-200"}`}>
            <ColorIcon kind={(pending ?? 0) > 0 ? "reminders" : "check"} size={34} />
            <b className="block mt-1">{(pending ?? 0) > 0
              ? L(`${pending}টা নতুন অর্ডার অপেক্ষা করছে`, `${pending} new order(s) waiting`)
              : pending === null ? L("লোড হচ্ছে…", "Loading…") : L("নতুন অর্ডার নেই", "No new orders")}</b>
            <span className="inline-flex items-center gap-1 text-sm text-purple-700 font-black">{L("অর্ডার খুলুন", "Open orders")} <AppIcon kind="next" size={14} /></span>
          </Link>
          <Link href="/products" className={`rounded-2xl p-3 sm:p-4 block shadow-sm ${stock && (stock.low + stock.out) > 0 ? "bg-amber-50 border border-amber-200" : "bg-green-50 border border-green-200"}`}>
            <ColorIcon kind={stock && (stock.low + stock.out) > 0 ? "warning" : "check"} size={34} />
            <b className="block mt-1">{stock && (stock.low + stock.out) > 0
              ? L(`স্টক কম ${stock.low}টা • শেষ ${stock.out}টা`, `Low stock ${stock.low} • Out ${stock.out}`)
              : stock ? L("স্টক ঠিক আছে", "Stock is fine") : L("লোড হচ্ছে…", "Loading…")}</b>
            <span className="inline-flex items-center gap-1 text-sm text-purple-700 font-black">{L("প্রোডাক্ট খুলুন", "Open products")} <AppIcon kind="next" size={14} /></span>
          </Link>
          <Link href="/reminders" className="rounded-2xl p-3 sm:p-4 block shadow-sm bg-purple-50 border border-purple-200">
            <ColorIcon kind="reminders" size={34} />
            <b className="block mt-1">{L("রিমাইন্ডার দেখুন", "Check reminders")}</b>
            <span className="inline-flex items-center gap-1 text-sm text-purple-700 font-black">{L("রিমাইন্ডার খুলুন", "Open reminders")} <AppIcon kind="next" size={14} /></span>
          </Link>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <Link href="/products?new=1" className="grad inline-flex items-center gap-1.5 text-white font-black px-5 py-3 rounded-full shadow"><AppIcon kind="plus" size={17} /> {L("নতুন প্রোডাক্ট যোগ করুন", "Add new product")}</Link>
          <Link href="/orders" className="inline-flex items-center gap-1.5 bg-purple-50 text-purple-800 font-black px-5 py-3 rounded-full"><AppIcon kind="bag" size={17} /> {L("অর্ডার দেখুন", "View orders")}</Link>
          <Link href="/customers" className="inline-flex items-center gap-1.5 bg-purple-50 text-purple-800 font-black px-5 py-3 rounded-full"><AppIcon kind="users" size={17} /> {L("কাস্টমার দেখুন", "View customers")}</Link>
        </div>
        {showHelp && (
          <div className="mt-4 bg-purple-50/70 rounded-3xl p-4 text-sm leading-relaxed">
            <div className="flex items-start gap-2">
              <b className="inline-flex items-center gap-1.5"><AppIcon kind="idea" size={17} className="text-amber-500" /> {L("সহজে কাজ করুন — ৩ ধাপ", "Work easily — 3 steps")}</b>
              <button className="ml-auto shrink-0 font-black text-slate-400 px-2" aria-label={L("বন্ধ করুন", "Dismiss")}
                onClick={() => { setShowHelp(false); try { localStorage.setItem("firoza-operator-help", "0"); } catch {} }}><AppIcon kind="x" size={16} /></button>
            </div>
            <p className="mt-1 text-slate-600">
              <b>1.</b> {L("নতুন অর্ডার এলে অ্যালার্ম বাজবে — অর্ডারে গিয়ে বড় বাটনে এক চাপে গ্রহণ করুন, তারপর প্যাকিং, পাঠানো, ডেলিভারি।", "New order rings the alarm — open Orders and use the big one-tap button: Accept, Packing, Shipped, Delivered.")}<br />
              <b>2.</b> {L("প্রোডাক্টের দাম/স্টক বদলাতে উপরের খোঁজার ঘরে নাম লিখুন, চাপলেই এডিট খুলবে।", "To change price/stock, type the name in search above and tap to edit.")}<br />
              <b>3.</b> {L("মোবাইলে নিচের বাটন দিয়ে হোম • অর্ডার • প্রোডাক্ট • কাস্টমার এক চাপে যাওয়া যাবে।", "On mobile, the bottom buttons jump to Home • Orders • Products • Customers.")}
            </p>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4 mb-5">
        {cards.map(([label, sub, href]) => (
          <Link key={href} href={href}
            className="flex items-center gap-2.5 sm:gap-3 bg-white rounded-2xl border border-slate-100 shadow-[0_3px_14px_rgba(76,29,149,0.07)] p-3 sm:p-4 hover:shadow-lg hover:-translate-y-0.5 transition min-w-0">
            <ColorIcon kind={iconKindForHref(href)} size={50} className="w-11 h-11 sm:w-[52px] sm:h-[52px]" />
            <span className="min-w-0">
              <b className="block text-sm sm:text-lg leading-snug break-words">{label}</b>
              <span className="block text-[11px] sm:text-sm text-slate-500 mt-0.5 leading-snug">{sub}</span>
              <span className="mt-1 inline-flex items-center gap-1 text-xs sm:text-sm font-black text-purple-700">{L("খুলুন", "Open")} <AppIcon kind="next" size={13} /></span>
            </span>
          </Link>
        ))}
      </div>
      <div className="bg-white rounded-3xl shadow-sm p-5 mb-5">
        <h2 className="flex items-center gap-2 font-black text-lg mb-1"><AppIcon kind="phoneDevice" size={19} className="text-purple-600" /> {L("আমার মোবাইল নম্বর", "My mobile numbers")}</h2>
        <p className="text-sm text-slate-500 mb-3">{L("নতুন নম্বর যোগ করতে পারবেন, কিন্তু নম্বর মুছতে পারবেন না — মুছতে/বদলাতে অ্যাডমিনকে বলুন।",
          "You can add a new number, but cannot delete numbers — ask admin to delete/change.")}</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {(me?.phones || []).map((n: string) => (
            <span key={n} className="inline-flex items-center gap-1.5 bg-purple-50 text-purple-800 font-black px-3 py-1.5 rounded-full text-sm"><AppIcon kind="phone" size={14} /> {n}</span>
          ))}
          {!(me?.phones || []).length && <span className="text-sm text-slate-400">{L("এখনো নম্বর নেই", "No number yet")}</span>}
        </div>
        <div className="flex gap-2">
          <input type="tel" autoComplete="tel" aria-label={L("নতুন মোবাইল নম্বর", "New mobile number")} value={newPhone} onChange={e => setNewPhone(e.target.value)} inputMode="tel"
            placeholder={L("নতুন মোবাইল নম্বর", "New mobile number")}
            className="border-2 border-purple-200 rounded-full px-4 py-2.5 flex-1 min-w-0 outline-none focus:border-purple-500" />
          <button type="button" onClick={addPhone} className="grad inline-flex items-center gap-1.5 text-white font-black px-5 py-2.5 rounded-full shrink-0">
            <AppIcon kind="plus" size={16} /> {L("যোগ করুন", "Add")}
          </button>
        </div>
        {phoneMsg && <p role="status" className="text-sm font-bold mt-2 break-words">{phoneMsg}</p>}
      </div>
      <div className="bg-amber-50 border border-amber-200 rounded-3xl p-5 text-sm font-bold text-amber-900 space-y-1.5">
        <p className="flex items-start gap-1.5"><AppIcon kind="lock" size={15} className="mt-0.5" /> {L("ড্যাশবোর্ড, স্টেটমেন্ট, সেটিংস ও কুপন শুধু অ্যাডমিনের জন্য।", "Dashboard, Statement, Settings and Coupons are admin-only.")}</p>
        <p className="flex items-start gap-1.5"><AppIcon kind="lock" size={15} className="mt-0.5" /> {L("কাস্টমারের তথ্য/হিসাব ডাউনলোড করা যাবে না। স্ক্রিনশট বা প্রিন্টের চেষ্টা হলে আপনার নাম ও ইমেইলসহ অ্যাডমিনকে জানানো হবে।",
          "Customer info/ledger cannot be downloaded. Screenshot or print attempts are reported to admin with your name and email.")}</p>
      </div>
    </div>
  );
}
