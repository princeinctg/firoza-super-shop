"use client";
import { ArrowLeft, Ban, Check, ChevronDown, Download, FileText, Heart, Lock, Mail, MapPin, MessageCircle, NotebookPen, Phone, ReceiptText, Smartphone, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Reveal } from "@/components/Shell";
import { api, taka, isOperator, fmtDate, fmtDateTime } from "@/lib/api";
import { SlipModal } from "@/components/Slip";
import { PaymentLogo } from "@/components/PaymentLogo";
import { downloadCustomerCsv, printCustomerPdf } from "@/lib/customerSheet";
import { useLang, type TKey } from "@/lib/i18n";
import { CopyNumber, CopyEmail } from "@/components/CopyNumber";
import CustomerFixTools from "@/components/CustomerFixTools";
import { optimizedImage } from "@/lib/image";
import { DeliveryNames } from "@/components/DeliveryNames";

const addrLine = (a: any) => [a?.details || a?.address, a?.house, a?.road, a?.flat, a?.area, a?.upazila, a?.district, a?.division, a?.postalCode]
  .filter(Boolean).join(", ");

// King prototype: avatar initials (first letters of first two words).
const initials = (name: string) => {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[1][0]).toUpperCase();
};

function Section({ title, badge, open, onToggle, children }: any) {
  return (
    <section className="bg-white rounded-2xl shadow-sm border border-slate-200/70 overflow-hidden">
      <button type="button" onClick={onToggle} aria-expanded={open}
        className="w-full px-5 sm:px-6 py-4 flex items-center justify-between text-left hover:bg-purple-50/60 transition">
        <h2 className="text-base sm:text-lg font-black flex items-center gap-2">{title}
          {badge != null && <span className="inline-flex items-center justify-center px-2 py-0.5 text-xs font-bold rounded-full bg-purple-100 text-purple-700">{badge}</span>}
        </h2>
        <span className={`text-slate-400 transition-transform duration-200 ${open ? "" : "-rotate-90"}`}><ChevronDown size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
      </button>
      {open && <div className="px-5 sm:px-6 pb-5">{children}</div>}
    </section>
  );
}

export default function CustomerDetail() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const statusLabel = (s: string) => (["Pending","Confirmed","Processing","Packed","Shipped","Delivered","Cancelled","ReturnRequested","Returned","Refunded"].includes(s) ? t(`status.${s}`as TKey) : s);
  const payLabel = (s: string) => (["Paid","Due","Unpaid","Pending","Failed","Refunded"].includes(s) ? t(`pay.${s}`as TKey) : s);
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [slip, setSlip] = useState<any>(null);
  const [toast, setToast] = useState("");
  const [sheetBusy, setSheetBusy] = useState("");
  const [openSec, setOpenSec] = useState({ reg: true, addr: true, orders: true });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (m: string) => {
    setToast(m);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2400);
  };
  useEffect(() => {
    api(`/api/admin/customers/${encodeURIComponent(String(id))}`)
      .then(r => setD(r.data)).catch(e => setMsg(e.message));
  }, [id]);
  if (msg && !d) return <div className="bg-white rounded-2xl p-8 text-center text-red-600">{msg}<br /><Link className="text-purple-700 font-bold" href="/customers"><ArrowLeft size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("কাস্টমার তালিকা", "Customer list")}</Link></div>;
  if (!d) return <div className="bg-white rounded-2xl h-40 animate-pulse" />;
  const c = d.customer, s = d.summary;
  const wa = c.phone ? `https://wa.me/880${String(c.phone).replace(/\D/g, "").replace(/^880/, "").replace(/^0/, "")}` : "";
  const verifiedPill = (ok: boolean) => ok
    ? <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-700 border border-green-200"><Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("হ্যাঁ", "Yes")}</span>
    : <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200">{L("না", "No")}</span>;
  const info: [string, any][] = [
    [L("কাস্টমার সিরিয়াল", "Customer serial"), c.serial != null ? `#${c.serial}${c.totalCustomers != null && !c.isGuest ? ` / ${c.totalCustomers}` : ""}` : "—"],
    [L("অ্যাকাউন্টের নাম", "Account name"), c.accountName || c.name],
    [L("অর্ডারের নাম", "Order name(s)"), c.orderNames?.length ? c.orderNames.map((x: any, i: number) => `${i + 1}. ${x.name} (${x.count} ${L("অর্ডার", "order")}${x.lastOrderAt ? `, ${fmtDate(x.lastOrderAt)}` : ""})`).join("  ") : L("অর্ডার নেই", "No orders")], [L("ইমেইল", "Email"), c.email || L("দেওয়া নেই", "Not given")],
    [L("মোবাইল", "Phone"), c.phone || L("দেওয়া নেই", "Not given")], [L("এলাকা", "Area"), c.area || L("দেওয়া নেই", "Not given")],
    [L("ঠিকানা", "Address"), c.address || L("দেওয়া নেই", "Not given")],
    [L("অ্যাকাউন্ট", "Account"), c.isGuest ? L("অতিথি (প্রবেশ ছাড়া অর্ডার)", "Guest (ordered without login)") : L("নিবন্ধিত", "Registered")],
    [L("ইমেইল যাচাই", "Email verified"), verifiedPill(!!c.emailVerified)],
    [L("মোবাইল যাচাই", "Mobile verified"), verifiedPill(!!c.phoneVerified)],
    [L("যোগ দিয়েছে", "Joined"), c.registeredAt ? fmtDateTime(c.registeredAt) : "—"],
    [L("সর্বশেষ অর্ডার", "Last order"), s.lastOrderAt ? fmtDateTime(s.lastOrderAt) : L("অর্ডার নেই", "No orders")],
    [L("পছন্দের তালিকা", "Wishlist"), L(`${c.wishlistCount || 0}টি পণ্য`, `${c.wishlistCount || 0} products`)],
  ];
  const btn = "inline-flex items-center justify-center gap-2 px-4 min-h-[48px] rounded-xl text-sm font-bold transition active:scale-[0.98]";
  return (
    <div className="space-y-4 sm:space-y-5">
      <Link href="/customers" className="inline-flex items-center gap-1.5 text-purple-700 font-bold text-sm"><ArrowLeft size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("সব কাস্টমার", "All customers")}</Link>

      {/* Profile header card — stacked on mobile (King prototype) */}
      <Reveal><section className="bg-white rounded-2xl shadow-sm border border-slate-200/70 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row items-start gap-4 min-w-0">
          {c.avatar
            ? <img decoding="async" loading="lazy" src={optimizedImage(c.avatar, 160)} alt="" className="w-16 h-16 rounded-2xl object-cover shrink-0 shadow-md" />
            : <span className="w-16 h-16 rounded-2xl grad text-white text-xl font-black flex items-center justify-center shrink-0 shadow-md">{initials(c.name)}</span>}
          <div className="min-w-0 w-full space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black leading-tight break-words"><span className="mr-2 inline-flex items-center justify-center min-w-8 h-8 px-2 rounded-full grad text-white text-sm font-black align-middle">#{c.serial ?? "—"}</span>{c.name}</h1>
              <p className="w-full text-sm font-bold text-slate-500 break-words">{L("অ্যাকাউন্টের নাম", "Account name")}: {c.accountName || c.name}</p>
              <DeliveryNames names={c.orderNames} accountName={c.accountName || c.name} />
              {c.isGuest
                ? <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" />{L("অতিথি", "Guest")}</span>
                : <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-700 border border-green-200"><span className="w-1.5 h-1.5 rounded-full bg-green-500" />{L("নিবন্ধিত", "Registered")}</span>}
              {!!c.isBlocked && <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-red-100 text-red-700 border border-red-200"><Ban size={13} strokeWidth={2.4} aria-hidden="true" /> {L("ব্লক করা", "Blocked")}</span>}
            </div>
            <div className="space-y-2 text-sm text-slate-600">
              <p className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 min-w-0"><span className="shrink-0"><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
                  <span className="font-medium [overflow-wrap:anywhere]">{c.email || L("ইমেইল দেওয়া নেই", "No email given")}</span></span>
                <CopyEmail email={c.email} compact />
              </p>
              <p className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2"><span className="shrink-0"><Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
                  <span className="font-medium tabular-nums">{c.phone || "—"}</span></span>
                <CopyNumber phone={c.phone} compact />
              </p>
              <p className="flex items-start gap-2"><span className="shrink-0"><MapPin size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
                <span className="leading-snug break-words min-w-0">{[c.area, c.address].filter(Boolean).join(" • ") || L("ঠিকানা দেওয়া নেই", "No address given")}</span></p>
            </div>
          </div>
        </div>
        <div className="my-5 border-t border-slate-100" />
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5">
          {c.phone && <a href={`tel:${c.phone}`} className={`${btn} grad text-white shadow-sm`}><Phone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("কল করুন", "Call")}</a>}
          {wa && <a href={wa} target="_blank" rel="noreferrer" className={`${btn} bg-green-600 text-white shadow-sm hover:bg-green-700`}><MessageCircle size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> WhatsApp</a>}
          {c.email && <a href={`mailto:${c.email}`} className={`${btn} bg-white border border-slate-200 text-slate-700 hover:bg-slate-50`}><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ইমেইল", "Email")}</a>}
          <CopyNumber phone={c.phone} />
          {!isOperator() && <>
            <button type="button" disabled={!!sheetBusy} onClick={() => { if (sheetBusy) return; setSheetBusy("csv"); showToast(L("CSV ফাইল ডাউনলোড হচ্ছে...", "Exporting Info Sheet CSV...")); downloadCustomerCsv(`/api/admin/customers/${encodeURIComponent(String(id))}/export.csv`, `firoza-customer-${c.serial ?? "sheet"}-info-sheet.csv`).catch(e => showToast(e.message)).finally(() => setTimeout(() => setSheetBusy(""), 2500)); }}
              className={`${btn} grad text-white shadow-sm disabled:opacity-60`}><Download size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("তথ্য শিট CSV", "Info Sheet CSV")}</button>
            <button type="button" disabled={!!sheetBusy} onClick={() => { if (sheetBusy) return; setSheetBusy("pdf"); showToast(L("PDF ফাইল তৈরি হচ্ছে...", "Generating Info Sheet PDF...")); printCustomerPdf(String(id), d).catch(e => showToast(e.message)).finally(() => setTimeout(() => setSheetBusy(""), 2500)); }}
              className={`${btn} bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-60`}><FileText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("তথ্য শিট PDF", "Info Sheet PDF")}</button></>}
        </div>
      </section></Reveal>

      {/* Financial summary: 2x2 mobile, 4-col desktop */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[[L("মোট কেনাকাটা", "Total purchases"), taka(s.total), "text-purple-700"], [`${L("পরিশোধিত", "Paid")} (${s.paidPercent}%)`, taka(s.paid), "text-green-700"],
          [`${L("বাকি", "Due")} (${s.duePercent}%)`, taka(s.due), "text-red-600"], [L("অপরিশোধিত", "Unpaid"), taka(s.unpaid), "text-amber-600"]].map(([label, val, cls]) => (
          <div key={label} className="bg-white rounded-2xl shadow-sm border border-slate-200/70 p-4 sm:p-5">
            <p className="text-xs sm:text-sm text-slate-500 font-medium">{label}</p>
            <p className={`mt-1.5 text-2xl sm:text-3xl font-black tabular-nums ${cls}`}>{val}</p>
          </div>))}
      </section>
      <section className="bg-white rounded-2xl shadow-sm border border-slate-200/70 px-4 py-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold">
        <span><ReceiptText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মোট অর্ডার", "Total orders")} {s.orders || 0}</span>
        <span className="text-amber-600">{L("অপেক্ষমাণ", "Pending")} {s.pendingOrders || 0}</span>
        <span className="text-green-700">{L("Paid অর্ডার", "Paid orders")} {s.paidOrders || 0}</span>
        <span className="text-amber-700">{L("Unpaid অর্ডার", "Unpaid orders")} {s.unpaidOrders || 0}</span>
        <span className="text-red-600">{L("Due অর্ডার", "Due orders")} {s.dueOrders || 0}</span>
        {!!s.cancelledOrders && <span className="text-slate-500">{L("বাতিল", "Cancelled")} {s.cancelledOrders}</span>}
      </section>

      {!c.isGuest && (
        <CustomerFixTools id={String(id)} customer={c}
          onBlockedChange={isBlocked => setD((prev: any) => prev ? { ...prev, customer: { ...prev.customer, isBlocked } } : prev)} />
      )}

      <Reveal><Section title={L("রেজিস্ট্রেশনের তথ্য", "Registration info")} open={openSec.reg}
        onToggle={() => setOpenSec(o => ({ ...o, reg: !o.reg }))}>
        <dl className="divide-y divide-slate-100 text-sm">
          {info.map(([k, v]) => (
            <div key={k} className="py-3 grid grid-cols-12 gap-2">
              <dt className="col-span-5 sm:col-span-4 text-slate-500 font-medium">{k}</dt>
              <dd className="col-span-7 sm:col-span-8 font-semibold break-words min-w-0">{v}</dd>
            </div>))}
        </dl>
        <div className="mt-4 flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-500">
          <span className="shrink-0"><Lock size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
          <p>{L("পাসওয়ার্ড ও OTP কখনো দেখানো হয় না — কাস্টমার ভুলে গেলে তাকে নতুন করে ঠিক করতে বলুন।", "Passwords and OTPs are never shown — if the customer forgets, ask them to reset it.")}</p>
        </div>
      </Section></Reveal>

      <Reveal delay={0.08}><Section title={L("ঠিকানাসমূহ", "Addresses")} badge={c.addresses?.length || 0} open={openSec.addr}
        onToggle={() => setOpenSec(o => ({ ...o, addr: !o.addr }))}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(c.addresses || []).map((a: any, i: number) => (
            <div key={i} className="rounded-xl p-3.5 bg-purple-50 border border-purple-100 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-purple-700">{a.label || L("ঠিকানা", "Address")}{a.isDefault ? <> <Star size={12} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-1px]" />{L("মূল", "Default")}</> : ""}</span>
                <CopyNumber phone={a.phone || c.phone} compact />
              </div>
              <p className="text-sm font-semibold break-words">{a.fullName || c.name} <span className="text-slate-400">•</span> <span className="tabular-nums">{a.phone || c.phone}</span></p>
              <p className="text-xs text-slate-600 break-words">{addrLine(a) || "—"}</p>
              {a.instructions && <p className="text-xs text-amber-700 bg-amber-50 inline-block px-2 py-0.5 rounded-md border border-amber-200/70 break-words"><NotebookPen size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {a.instructions}</p>}
            </div>))}
          {!c.addresses?.length && <p className="text-slate-400 text-sm">{L("কোনো ঠিকানা দেওয়া নেই", "No address given")}</p>}
        </div>
        {!!c.wishlist?.length && <>
          <h3 className="font-black mt-5 mb-2">{L("পছন্দের তালিকা", "Wishlist")}</h3>
          <ul className="text-sm space-y-1">{c.wishlist.map((w: any) => <li key={w.id}><Heart size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {w.name} — {taka(w.price)}</li>)}</ul>
        </>}
      </Section></Reveal>

      <Section title={L("অর্ডারের ইতিহাস", "Order history")} badge={d.orders.length} open={openSec.orders}
        onToggle={() => setOpenSec(o => ({ ...o, orders: !o.orders }))}>
        <div className="space-y-3">
          {d.orders.map((o: any, i: number) => (
            <Reveal key={o._id} delay={(i % 5) * 0.04}><div className="bg-slate-50 rounded-2xl border border-slate-200/60 p-4">
              <div className="flex flex-wrap gap-2 items-center">
                <b>{o.orderNumber}</b>
                <span className="text-xs bg-purple-50 text-purple-700 font-bold px-2 py-1 rounded-full">{statusLabel(o.status)}</span>
                <span className={`inline-flex items-center gap-2 rounded-full pl-1 pr-2 py-0.5 ${o.paymentStatus === "Paid" ? "bg-green-100" : "bg-red-50"}`}>
                  <PaymentLogo method={o.paymentMethod} height={26} />
                  <span className={`text-xs font-black ${o.paymentStatus === "Paid" ? "text-green-700" : "text-red-600"}`}>{o.paymentMethod} • {payLabel(o.paymentStatus)}</span></span>
                <b className="ml-auto text-purple-700 tabular-nums">{taka(o.total)}</b>
              </div>
              <p className="text-sm text-slate-600 mt-1 break-words">{o.items.map((x: any) => `${x.name} ×${x.quantity}`).join(", ")}</p>
              <p className="text-xs text-slate-400 break-words"><MapPin size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {addrLine(o.address)} • {fmtDateTime(o.createdAt)}</p>
              <p className="text-sm mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="text-green-700 font-bold">{L("পরিশোধিত", "Paid")} {taka(o.paidAmount)}</span>
                <span className="text-red-600 font-bold">{L("বাকি", "Due")} {taka(o.dueAmount)}</span>
                <button onClick={() => setSlip(o)} className="grad text-white font-bold text-sm px-4 py-1.5 rounded-full"><ReceiptText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("স্লিপ", "Slip")}</button>
              </p>
            </div></Reveal>
          ))}
          {d.orders.length === 0 && <p className="p-8 text-center text-slate-400">{L("এখনো অর্ডার করেনি", "No orders yet")}</p>}
        </div>
      </Section>

      {!!d.returns?.length && <>
        <h2 className="font-black text-xl mb-3">{L("ফেরত", "Returns")} ({d.returns.length})</h2>
        <div className="space-y-2">{d.returns.map((r: any) => (
          <div key={r.id} className="bg-white rounded-2xl shadow-sm border border-slate-200/70 p-4 text-sm">
            <b>{r.orderNumber}</b> • {r.product} ×{r.quantity} • {statusLabel(r.status)} ({r.condition})
            {r.reason ? ` • ${r.reason}` : ""} • {fmtDate(r.createdAt)}
          </div>))}</div>
      </>}
      {slip && <SlipModal order={slip} onClose={() => setSlip(null)} />}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
          <div className="toast-in flex items-center gap-2 px-4 py-2.5 rounded-full bg-slate-900 text-white text-sm font-medium shadow-xl">
            <span className="text-green-400"><Check size={16} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span><span>{toast}</span>
          </div>
        </div>)}
    </div>
  );
}
