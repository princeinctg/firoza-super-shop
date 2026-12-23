"use client";
import { ArrowRight, Banknote, BarChart3, Bell, CalendarDays, ChevronDown, ChevronUp, CircleCheck, Hourglass, Lightbulb, LucideIcon, PackageCheck, Pencil, Plus, ReceiptText, RefreshCw, ShoppingBag, TrendingUp, TriangleAlert, Wallet, X, PackageX,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { Reveal } from "@/components/Shell";
import ColorIcon, { iconKindForHref } from "@/components/ColorIcon";
import { api, taka, fmtGraphDate } from "@/lib/api";
import { useLang, type TKey } from "@/lib/i18n";

const truncLabel = (v: any, n = 14) => { const s = String(v ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const COLORS = ["#6d28d9", "#ec4899", "#06b6d4", "#2563eb", "#f59e0b", "#10b981"];
export default function Dashboard() {
  const { t, lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [s, setS] = useState<any>(null);
  const [days, setDays] = useState(30);
  const daysRef = useRef(30);
  const [chart, setChart] = useState("line");
  const [msg, setMsg] = useState("");
  const [me, setMe] = useState<any>(null);
  const [showCharts, setShowCharts] = useState(false);
  const [showHelp, setShowHelp] = useState(true);
  const [showAllOptions, setShowAllOptions] = useState(true);
  const [showAllKpis, setShowAllKpis] = useState(false);
  useEffect(() => {
    try {
      localStorage.removeItem("firoza-admin-charts");
      setShowHelp(localStorage.getItem("firoza-admin-help") !== "0");
    } catch {}
  }, []);
  useEffect(() => { api("/api/auth/me").then(d => setMe(d.user)).catch(() => {}); }, []);
  const loadStats = () => {
    setMsg("");
    const want = days;
    api(`/api/admin/stats?days=${days}`)
      .then(d => { if (want === daysRef.current) setS(d.data); })
      .catch(e => setMsg(e.message));
  };
  useEffect(loadStats, [days]); // eslint-disable-line
  if (msg) return (
    <div className="bg-white rounded-3xl p-8 text-center text-red-600">
      <p className="break-words">{msg} {t("dash.backendError")}</p>
      <button onClick={loadStats} className="mt-4 bg-white border-2 border-red-200 text-red-600 font-black px-5 py-2 rounded-full"><RefreshCw size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("আবার চেষ্টা", "Retry")}</button>
    </div>);
  if (!s) return <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">{[...Array(8)].map((_, i) => <div key={i} className="bg-white rounded-3xl h-28 animate-pulse" />)}</div>;
  const kpis: [TKey, any, LucideIcon][] = [
    ["dash.totalSales", taka(s.totalSales), Banknote], ["dash.todaySales", taka(s.todaySales), CalendarDays],
    ["dash.totalOrders", s.totalOrders, ReceiptText], ["dash.pendingOrders", s.pendingOrders, Hourglass],
    ["dash.completed", s.completedOrders, CircleCheck], ["dash.productsSold", s.productsSold, PackageCheck],
    ["dash.totalProducts", s.totalProducts, ShoppingBag], ["dash.grossProfit", taka(s.grossProfit), TrendingUp],
    ["dash.lowStock", s.lowStock, TriangleAlert], ["dash.outOfStock", s.outOfStock, PackageX],
  ];
  const sales = s.salesChart?.length ? s.salesChart : [{ date: t("dash.noDataYet"), sales: 0 }];
  const ChartEl = chart === "bar" ? (
    <BarChart data={sales}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={10} minTickGap={28} tickFormatter={(v: any) => fmtGraphDate(v)} /><YAxis fontSize={10} width={42} tickFormatter={(v: any) => v >= 1000 ? `${Math.round(v / 100) / 10}k` : v} /><Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} formatter={(v: any) => taka(v)} /><Bar dataKey="sales" fill="#6d28d9" radius={[6, 6, 0, 0]} /></BarChart>
  ) : chart === "area" ? (
    <AreaChart data={sales}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={10} minTickGap={28} tickFormatter={(v: any) => fmtGraphDate(v)} /><YAxis fontSize={10} width={42} tickFormatter={(v: any) => v >= 1000 ? `${Math.round(v / 100) / 10}k` : v} /><Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} formatter={(v: any) => taka(v)} /><Area dataKey="sales" stroke="#ec4899" fill="#ec489955" /></AreaChart>
  ) : (
    <LineChart data={sales}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={10} minTickGap={28} tickFormatter={(v: any) => fmtGraphDate(v)} /><YAxis fontSize={10} width={42} tickFormatter={(v: any) => v >= 1000 ? `${Math.round(v / 100) / 10}k` : v} /><Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} formatter={(v: any) => taka(v)} /><Line type="monotone" dataKey="sales" stroke="#6d28d9" strokeWidth={3} dot={{ r: 3 }} /></LineChart>
  );
  return (
    <div>
      {/* King: beautiful welcome + option cards at the front of admin home */}
      <Reveal><div className="relative overflow-hidden bg-gradient-to-br from-blue-600 via-purple-600 to-pink-500 text-white rounded-[1.75rem] shadow-xl p-5 sm:p-8 mb-5">
        <div aria-hidden className="absolute -right-10 -top-10 w-48 h-48 rounded-full bg-white/20" />
        <div aria-hidden className="absolute right-24 -bottom-16 w-40 h-40 rounded-full bg-white/10" />
        <div className="relative">
          <p className="text-sm font-black opacity-90"><ShoppingBag size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> FIROZA SUPER SHOP • {L("অ্যাডমিন প্যানেল", "Admin Panel")}</p>
          <h1 className="text-2xl sm:text-4xl font-black mt-2 leading-tight">
            {(() => { const h = new Date().getHours(); return h < 12 ? L("শুভ সকাল", "Good morning") : h < 18 ? L("শুভ দুপুর", "Good afternoon") : L("শুভ সন্ধ্যা", "Good evening"); })()}
            {me?.name ? `, ${me.name}` : ""} 
          </h1>
          <p className="mt-2 text-sm sm:text-base font-medium opacity-95 max-w-xl">
            {L("আসসালামু আলাইকুম! আজকের দোকানের সব হিসাব, অর্ডার আর স্টক এক জায়গায়।", "Assalamu Alaikum! Today's sales, orders and stock — all in one place.")}
          </p>
          <Link href="/profile" className="inline-flex items-center gap-2.5 mt-3 bg-white/20 hover:bg-white/30 rounded-full pl-1.5 pr-4 py-1.5 font-black text-sm max-w-full">
            {me?.avatar
              ? <img src={me.avatar} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
              : <span className="w-8 h-8 rounded-full bg-white/30 flex items-center justify-center shrink-0">{String(me?.name || "A")[0]?.toUpperCase()}</span>}
            <span className="truncate">{me?.title || L("আমার প্রোফাইল সাজান", "Set up my profile")} <Pencil size={13} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-1px]" /></span>
          </Link>
          <div className="flex flex-wrap gap-2 mt-4">
            <Link href="/orders" className="bg-white text-purple-800 font-black px-4 py-2 rounded-full text-sm shadow"><Bell size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L(`অপেক্ষমাণ অর্ডার: ${s.pendingOrders}`, `Pending orders: ${s.pendingOrders}`)}</Link>
            <span className="bg-white/20 font-black px-4 py-2 rounded-full text-sm"><Wallet size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("আজকের বিক্রি", "Today's sales")}: {taka(s.todaySales)}</span>
            <span className="bg-white/20 font-black px-4 py-2 rounded-full text-sm"><TriangleAlert size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("স্টক কম", "Low stock")}: {s.lowStock}</span>
          </div>
        </div>
      </div></Reveal>

      {/* King: user-friendly — "what do I do today?" first, one tap each */}
      <Reveal><div className="mb-5">
        <h2 className="font-black text-lg sm:text-xl mb-3">{L("আজকে কী করতে হবে?", "What to do today?")}</h2>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <Link href="/orders" className={`rounded-2xl p-3 sm:p-5 min-h-[118px] block shadow-sm ${s.pendingOrders > 0 ? "bg-red-50 border border-red-200" : "bg-green-50 border border-green-200"}`}>
            <ColorIcon kind={s.pendingOrders > 0 ? "reminders" : "check"} size={34} />
            <b className="block mt-1">{s.pendingOrders > 0
              ? L(`${s.pendingOrders}টা নতুন অর্ডার অপেক্ষা করছে`, `${s.pendingOrders} new order(s) waiting`)
              : L("নতুন অর্ডার নেই", "No new orders")}</b>
            <span className="text-sm text-purple-700 font-black">{L("অর্ডার খুলুন", "Open orders")} <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-2px]" /></span>
          </Link>
          <Link href="/products" className={`rounded-2xl p-3 sm:p-5 min-h-[118px] block shadow-sm ${(s.lowStock + s.outOfStock) > 0 ? "bg-amber-50 border border-amber-200" : "bg-green-50 border border-green-200"}`}>
            <ColorIcon kind={(s.lowStock + s.outOfStock) > 0 ? "warning" : "check"} size={34} />
            <b className="block mt-1">{(s.lowStock + s.outOfStock) > 0
              ? L(`স্টক কম ${s.lowStock}টা • শেষ ${s.outOfStock}টা`, `Low stock ${s.lowStock} • Out ${s.outOfStock}`)
              : L("স্টক ঠিক আছে", "Stock is fine")}</b>
            <span className="text-sm text-purple-700 font-black">{L("প্রোডাক্ট খুলুন", "Open products")} <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-2px]" /></span>
          </Link>
          <Link href="/ledger" className={`rounded-2xl p-3 sm:p-5 min-h-[118px] block shadow-sm ${(s.paymentSummary?.due || 0) + (s.paymentSummary?.unpaid || 0) > 0 ? "bg-rose-50 border border-rose-200" : "bg-green-50 border border-green-200"}`}>
            <ColorIcon kind="receipt" size={34} />
            <b className="block mt-1">{L("বাকি + অপরিশোধিত", "Due + Unpaid")}: {taka((s.paymentSummary?.due || 0) + (s.paymentSummary?.unpaid || 0))}</b>
            <span className="text-sm text-purple-700 font-black">{L("হিসাব খুলুন", "Open ledger")} <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-2px]" /></span>
          </Link>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <Link href="/products?new=1" className="grad text-white font-black px-5 py-3 rounded-full shadow"><Plus size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("নতুন প্রোডাক্ট যোগ করুন", "Add new product")}</Link>
          <Link href="/orders" className="bg-purple-50 text-purple-800 font-black px-5 py-3 rounded-full"><ShoppingBag size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অর্ডার দেখুন", "View orders")}</Link>
          <Link href="/statement" className="bg-purple-50 text-purple-800 font-black px-5 py-3 rounded-full"><BarChart3 size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("আজকের হিসাব", "Today's accounts")}</Link>
        </div>
        {showHelp && (
          <div className="mt-4 bg-purple-50/70 rounded-3xl p-4 text-sm leading-relaxed">
            <div className="flex items-start gap-2">
              <b><Lightbulb size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("সহজে কাজ করুন — ৩ ধাপ", "Work easily — 3 steps")}</b>
              <button className="ml-auto shrink-0 font-black text-slate-400 px-2" aria-label={L("বন্ধ করুন", "Dismiss")}
                onClick={() => { setShowHelp(false); try { localStorage.setItem("firoza-admin-help", "0"); } catch {} }}><X size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
            </div>
            <p className="mt-1 text-slate-600">
              <span className="mr-1.5 inline-grid h-5 w-5 place-items-center rounded-full bg-purple-600 text-[11px] font-black text-white align-[-4px]">1</span>{L("নতুন অর্ডার এলে অ্যালার্ম বাজবে — অর্ডারে গিয়ে সবুজ বাটনে এক চাপে গ্রহণ করুন।", "New order rings the alarm — open Orders and accept with one tap.")}<br />
              <span className="mr-1.5 inline-grid h-5 w-5 place-items-center rounded-full bg-purple-600 text-[11px] font-black text-white align-[-4px]">2</span>{L("প্রোডাক্টের দাম/স্টক বদলাতে উপরের খোঁজার ঘরে নাম লিখুন, চাপলেই এডিট খুলবে।", "To change price/stock, type the name in search above and tap to edit.")}<br />
              <span className="mr-1.5 inline-grid h-5 w-5 place-items-center rounded-full bg-purple-600 text-[11px] font-black text-white align-[-4px]">3</span>{L("মোবাইলে নিচের বাটন দিয়ে হোম • অর্ডার • প্রোডাক্ট • কাস্টমার এক চাপে যাওয়া যাবে।", "On mobile, the bottom buttons jump to Home • Orders • Products • Customers.")}
            </p>
          </div>
        )}
      </div></Reveal>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4 mb-6">
        {([
          [L("অর্ডার", "Orders"), L("অর্ডার গ্রহণ ও স্ট্যাটাস", "Accept & manage orders"), "/orders", "from-purple-600 to-pink-500"],
          [L("প্রোডাক্ট", "Products"), L("দাম, ছবি ও স্টক", "Price, photo & stock"), "/products", "from-blue-600 to-cyan-500"],
          [L("কাস্টমার", "Customers"), L("কাস্টমারের সব তথ্য", "All customer info"), "/customers", "from-pink-600 to-rose-500"],
          [L("কাস্টমার হিসাব", "Customer Ledger"), L("Paid / Due / Unpaid", "Paid / Due / Unpaid"), "/ledger", "from-emerald-600 to-teal-500"],
          [L("স্টেটমেন্ট", "Statement"), L("মাসিক ও বার্ষিক হিসাব", "Monthly & yearly accounts"), "/statement", "from-indigo-600 to-purple-500"],
          [L("ক্যাটাগরি", "Categories"), L("প্রোডাক্টের বিভাগ", "Product categories"), "/categories", "from-amber-500 to-orange-500"],
          [L("কুপন", "Coupons"), L("ছাড়ের কুপন সাজান", "Manage discount coupons"), "/coupons", "from-fuchsia-600 to-pink-500"],
          [L("রিমাইন্ডার", "Reminders"), L("স্টক ও অ্যালার্ম সেটিং", "Stock & alarm settings"), "/reminders", "from-red-500 to-orange-500"],
          [L("মার্কেটিং", "Marketing"), L("Facebook ও বিজ্ঞাপন", "Facebook & ads"), "/marketing", "from-sky-600 to-blue-500"],
          [L("অপারেটর কন্ট্রোল", "Operator Control"), L("অপারেটর যোগ ও ব্লক", "Add & block operators"), "/operators", "from-violet-600 to-indigo-500"],
          [L("সেটিংস", "Settings"), L("পেমেন্ট, QR ও ইমেইল", "Payments, QR & email"), "/settings", "from-slate-600 to-slate-800"],
          [L("রিভিউ", "Reviews"), L("কাস্টমারের রিভিউ অনুমোদন", "Approve customer reviews"), "/reviews", "from-amber-500 to-yellow-500"],
          [L("সাপোর্ট", "Support"), L("অভিযোগ ও ঘোষণা", "Complaints & announcements"), "/support", "from-teal-600 to-emerald-500"],
          [L("রিটার্ন", "Returns"), L("রিটার্ন পরীক্ষা ও ফেরত", "Inspect returns & refunds"), "/returns", "from-rose-600 to-red-500"],
          [L("মজুদ লগ", "Inventory Log"), L("মজুদ ঢোকা/বের হওয়ার রেকর্ড", "Stock movement records"), "/inventory", "from-cyan-600 to-sky-500"],
          [L("কার্যকলাপ লগ", "Activity Log"), L("কে কখন কী করেছে", "Who did what, when"), "/activity", "from-purple-700 to-indigo-600"],
          [L("প্রোফাইল", "Profile"), L("নিজের প্রোফাইল ও পাসওয়ার্ড", "Your profile & password"), "/profile", "from-pink-600 to-purple-500"],
        ] as [string, string, string, string][]).filter((_, i) => showAllOptions || i < 4).map(([title, sub, href, grad], i) => (
          <Reveal key={href} delay={(i % 4) * 0.05}>
            <Link href={href} className="flex items-center gap-2.5 sm:gap-3 bg-white rounded-2xl border border-slate-100 shadow-[0_3px_14px_rgba(76,29,149,0.07)] hover:shadow-lg hover:-translate-y-0.5 transition p-3 sm:p-4 h-full min-w-0">
              <ColorIcon kind={iconKindForHref(href)} size={50} className="w-11 h-11 sm:w-[52px] sm:h-[52px]" />
              <span className="min-w-0">
                <b className="block text-sm sm:text-lg leading-snug break-words">{title}</b>
                <span className="block text-[11px] sm:text-sm text-slate-500 mt-0.5 leading-snug">{sub}</span>
                <span className="block mt-1 text-xs sm:text-sm font-black text-purple-700">{L("খুলুন", "Open")} <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-2px]" /></span>
              </span>
            </Link>
          </Reveal>
        ))}
      </div>
      <button type="button" aria-expanded={showAllOptions} onClick={() => setShowAllOptions(v => !v)}
        className="w-full -mt-2 mb-6 bg-white rounded-3xl shadow-sm border-2 border-purple-100 font-black text-base px-5 py-4">
        {showAllOptions ? <><ChevronUp size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("কম অপশন দেখুন", "Show fewer options")}</> : <><ChevronDown size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("সব অপশন দেখুন", "Show all options")}</>}
      </button>
      <div className="flex flex-wrap gap-3 items-center mb-5">
        <h1 className="text-2xl sm:text-3xl font-black"><BarChart3 size={26} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px] text-purple-700" />{t("dash.title")}</h1>
        <select value={days} onChange={e => { setDays(Number(e.target.value)); daysRef.current = Number(e.target.value); }} className="ml-auto border rounded-full px-3 py-2 bg-white max-w-full min-w-0">
          <option value={1}>{t("dash.today")}</option><option value={7}>{t("dash.last7")}</option><option value={30}>{t("dash.last30")}</option><option value={365}>{t("dash.thisYear")}</option>
        </select>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        {kpis.filter((_, i) => showAllKpis || i < 4).map(([label, value, KpiIcon], i) => (
          <Reveal key={label} delay={(i % 5) * 0.05}>
            <div className="bg-white rounded-3xl shadow-sm p-4 h-full"><p className="flex items-center gap-1.5 text-xs sm:text-sm text-slate-500 font-medium"><KpiIcon size={16} strokeWidth={2.2} aria-hidden="true" className="shrink-0 text-purple-600" />{t(label)}</p><p className="text-lg sm:text-2xl font-black mt-1 break-words">{value}</p></div>
          </Reveal>
        ))}
      </div>
      <button type="button" aria-expanded={showAllKpis} onClick={() => setShowAllKpis(v => !v)}
        className="w-full mt-3 bg-white rounded-3xl shadow-sm border-2 border-purple-100 font-black text-base px-5 py-3.5">
        {showAllKpis ? <><ChevronUp size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("কম হিসাব দেখুন", "Show fewer numbers")}</> : <><ChevronDown size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("আরো হিসাব দেখুন", "Show more numbers")}</>}
      </button>

      {s.paymentSummary && (
        <Reveal className="mt-5"><div className="bg-white rounded-3xl shadow-sm p-4 sm:p-5">
          <div className="flex flex-wrap gap-2 items-center">
            <h2 className="font-black text-lg">{L("পরিশোধিত বনাম বাকি", "Paid vs Due")}</h2>
            <a href="/ledger" className="ml-auto text-purple-700 font-bold text-sm">{L("কাস্টমার হিসাব দেখুন", "View customer ledger")} <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-2px]" /></a>
          </div>
          <div className="grid grid-cols-3 gap-3 mt-4 text-center">
            <div><p className="text-xs text-slate-500 font-bold">{L("পরিশোধিত", "Paid")} {s.paymentSummary.paidPercent}%</p><p className="text-lg sm:text-2xl font-black text-green-700">{taka(s.paymentSummary.paid)}</p></div>
            <div><p className="text-xs text-slate-500 font-bold">{L("বাকি", "Due")} {s.paymentSummary.duePercent}%</p><p className="text-lg sm:text-2xl font-black text-red-600">{taka(s.paymentSummary.due)}</p></div>
            <div><p className="text-xs text-slate-500 font-bold">{L("অপরিশোধিত", "Unpaid")} {s.paymentSummary.unpaidPercent}%</p><p className="text-lg sm:text-2xl font-black text-amber-600">{taka(s.paymentSummary.unpaid)}</p></div>
          </div>
          <div className="flex h-4 rounded-full overflow-hidden bg-slate-100 mt-4">
            <div className="bg-green-600" style={{ width: `${s.paymentSummary.paidPercent}%` }} />
            <div className="bg-red-600" style={{ width: `${s.paymentSummary.duePercent}%` }} />
            <div className="bg-amber-500" style={{ width: `${s.paymentSummary.unpaidPercent}%` }} />
          </div>
          <p className="text-xs text-slate-400 mt-2">{L("পরিশোধিত অর্ডার", "Paid orders")} {s.paymentSummary.paidOrders} • {L("বাকি", "Due")} {s.paymentSummary.dueOrders} • {L("অপরিশোধিত", "Unpaid")} {s.paymentSummary.unpaidOrders}</p>
        </div></Reveal>
      )}


      <button type="button" aria-expanded={showCharts} onClick={() => setShowCharts(v => !v)}
        className="w-full mt-5 bg-white rounded-3xl shadow-sm border-2 border-purple-100 font-black text-base sm:text-lg px-5 py-4 flex items-center gap-2">
        <TrendingUp size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("বিস্তারিত গ্রাফ ও রিপোর্ট", "Detailed graphs & reports")}
        <span className="ml-auto inline-flex items-center gap-1 text-purple-700">{showCharts ? <>{L("লুকান", "Hide")} <ChevronUp size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></> : <>{L("দেখুন", "Show")} <ChevronDown size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></>}</span>
      </button>
      {showCharts && (<>
      <Reveal className="mt-5">
        <div className="bg-white rounded-3xl shadow-sm p-4 sm:p-5">
          <div className="flex flex-wrap gap-2 items-center mb-3">
            <h2 className="font-black text-lg">{t("dash.salesAnalytics")}</h2>
            <div className="ml-auto flex gap-1">
              {(["line", "bar", "area"] as const).map(kind => (
                <button key={kind} onClick={() => setChart(kind)} className={`px-3 py-1.5 rounded-full text-sm font-bold ${chart === kind ? "grad text-white" : "bg-purple-50"}`}>{t(kind === "line" ? "dash.chartLine" : kind === "bar" ? "dash.chartBar" : "dash.chartArea")}</button>
              ))}
            </div>
          </div>
          <div className="h-72 w-full min-w-0"><ResponsiveContainer width="100%" height="100%">{ChartEl}</ResponsiveContainer></div>
          {!s.salesChart?.length && <p className="text-center text-sm text-slate-400">{t("dash.noSalesData")}</p>}
        </div>
      </Reveal>

      <div className="grid lg:grid-cols-2 gap-4 mt-4">
        <Reveal>
          <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
            <h2 className="font-black text-lg mb-3">{t("dash.categorySales")}</h2>
            {s.categorySales?.length ? (
              <div className="h-64"><ResponsiveContainer width="100%" height="100%">
                <BarChart data={s.categorySales} layout="vertical"><XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={92} fontSize={10} interval={0} tickFormatter={(v: any) => truncLabel(v, 14)} /><Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} formatter={(v: any) => taka(v)} /><Bar dataKey="sales" fill="#ec4899" radius={[0, 6, 6, 0]} /></BarChart>
              </ResponsiveContainer></div>
            ) : <p className="text-slate-400 text-sm">{t("dash.noCategorySales")}</p>}
          </div>
        </Reveal>
        <Reveal delay={0.08}>
          <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
            <h2 className="font-black text-lg mb-3">{t("dash.paymentMethods")}</h2>
            {s.paymentDist?.length ? (
              <div className="h-64"><ResponsiveContainer width="100%" height="100%">
                <PieChart><Pie data={s.paymentDist} dataKey="value" nameKey="name" innerRadius={50} outerRadius={76} label={({ percent }: any) => percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : ""} labelLine={false}>
                  {s.paymentDist.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie><Tooltip formatter={(v: any) => taka(v)} /></PieChart>
              </ResponsiveContainer>
              <div className="flex flex-wrap gap-2 justify-center">{s.paymentDist.map((x: any, i: number) => <span key={x.name} className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 border border-slate-200 px-3 py-1 text-xs font-black text-slate-700"><span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COLORS[i % COLORS.length] }} />{x.name} • {taka(x.value)}</span>)}</div></div>
            ) : <p className="text-slate-400 text-sm">{t("dash.noPayments")}</p>}
          </div>
        </Reveal>
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mt-4">
        <Reveal><div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-1">{L("মজুদের চিত্র", "Inventory / Stock Graph")} </h2>
          <p className="text-xs text-slate-400 mb-3">{L("সবচেয়ে কম মজুদ আগে", "Lowest stock first")} • {L("মজুদ কম", "Low stock")} {s.lowStock} • {L("মজুদ শেষ", "Out of stock")} {s.outOfStock}</p>
          {s.inventoryChart?.length ? (
            <div className="h-80"><ResponsiveContainer width="100%" height="100%">
              <BarChart data={s.inventoryChart} layout="vertical">
                <XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={104} fontSize={10} interval={0} tickFormatter={(v: any) => truncLabel(v, 16)} />
                <Tooltip formatter={(v: any, name: any) => [v, name]} />
                <Bar dataKey="available" stackId="a" fill="#10b981" name={L("বিক্রির জন্য আছে", "Available")} />
                <Bar dataKey="reserved" stackId="a" fill="#f59e0b" name={L("অর্ডারে সংরক্ষিত", "Reserved")} radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer></div>
          ) : <p className="text-slate-400 text-sm">{L("মজুদের তথ্য নেই", "No stock data")}</p>}
          <div className="mt-3 space-y-1.5">
            {(s.inventoryChart || []).filter((p: any) => p.low).slice(0, 5).map((p: any) => (
              <p key={p.name} className="text-xs flex justify-between gap-2">
                <span className="truncate"><TriangleAlert size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {p.name}</span>
                <b className={p.available === 0 ? "text-red-600" : "text-amber-600"}>{p.available} {L("বাকি", "left")} ({p.stockPercent}%)</b>
              </p>
            ))}
          </div>
        </div></Reveal>
        <Reveal delay={0.08}><div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-1">{L("মজুদ ঢোকা / বের হওয়ার চিত্র", "Stock In / Out Graph")}</h2>
          <p className="text-xs text-slate-400 mb-3">{L("দিন অনুযায়ী মজুদ ঢুকেছে / বের হয়েছে / বিক্রি", "Stock in / out / sold by day")}</p>
          {s.stockFlowChart?.length ? (
            <div className="h-80"><ResponsiveContainer width="100%" height="100%">
              <BarChart data={s.stockFlowChart}>
                <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={10} minTickGap={28} tickFormatter={(v: any) => fmtGraphDate(v)} /><YAxis fontSize={10} width={36} />
                <Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} />
                <Bar dataKey="stockIn" fill="#10b981" name={L("মজুদ ঢুকেছে", "Stock In")} radius={[6, 6, 0, 0]} />
                <Bar dataKey="stockOut" fill="#dc2626" name={L("মজুদ বের হয়েছে", "Stock Out")} radius={[6, 6, 0, 0]} />
                <Bar dataKey="sold" fill="#6d28d9" name={L("বিক্রিত", "Sold")} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer></div>
          ) : <p className="text-slate-400 text-sm">{L("এই সময়ে মজুদ ঢোকা/বের হওয়া নেই", "No stock in/out in this period")}</p>}
        </div></Reveal>
      </div>

      <Reveal className="mt-4">
        <div className="bg-white rounded-3xl shadow-sm p-5 overflow-x-auto max-w-full">
          <h2 className="font-black text-lg mb-3">{t("dash.topProducts")}</h2>
          <table className="w-full text-sm min-w-[420px]"><thead><tr className="text-left text-slate-500"><th className="py-2">{t("dash.colProduct")}</th><th>{t("dash.colSold")}</th><th>{t("dash.colStock")}</th></tr></thead>
            <tbody>{(s.topProducts || []).map((p: any) => <tr key={p.name} className="border-t"><td className="py-2 font-medium">{p.name}</td><td>{p.sold}</td><td>{p.stock}</td></tr>)}</tbody></table>
        </div>
      </Reveal>
      </>)}
    </div>
  );
}
