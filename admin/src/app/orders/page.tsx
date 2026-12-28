"use client";
import { ArrowRight, BadgeCheck, Banknote, Bell, CalendarDays, Check, CircleCheck, CircleX, ClipboardList, FilterX, Home, LucideIcon, Mail, Package, PackageCheck, Phone, ReceiptText, Save, Search, ShoppingBag, ShoppingCart, Truck, Undo2, UserCog } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Reveal } from "@/components/Shell";
import { api, taka, isOperator, adminRole, fmtDate, fmtDateTime } from "@/lib/api";
import { enqueueCallAudit } from "@/lib/callQueue";
import { useLang, type TKey } from "@/lib/i18n";
import { SlipModal } from "@/components/Slip";
import { PaymentLogo } from "@/components/PaymentLogo";
import { CopyNumber, CopyEmail } from "@/components/CopyNumber";
import { optimizedImage } from "@/lib/image";
const STATUSES = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "OutForDelivery", "Delivered", "Cancelled", "ReturnRequested", "Returned", "Refunded"];
const STATUS_ICON: Record<string, LucideIcon> = {
  Pending: Bell, Confirmed: CircleCheck, Processing: Package, Packed: PackageCheck, Shipped: Truck,
  OutForDelivery: Home, Delivered: BadgeCheck, Cancelled: CircleX, ReturnRequested: Undo2, Returned: Undo2, Refunded: Banknote,
};
export default function AdminOrders() {
  const { t, lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  // Status/payment values sent to the server stay English; only labels translate.
  const statusLabel = (s: string) => (STATUSES.includes(s) ? t(`status.${s}`as TKey) : s);
  const payLabel = (s: string) => (["Paid", "Due", "Unpaid", "Pending", "Failed", "Refunded"].includes(s) ? t(`pay.${s}`as TKey) : s);
  const [allOrders, setAllOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState("");
  const [msgOk, setMsgOk] = useState(false);
  const [slip, setSlip] = useState<any>(null);
  const [paidInputs, setPaidInputs] = useState<any>({});
  const [paidMethods, setPaidMethods] = useState<any>({});
  const [operators, setOperators] = useState<any[]>([]);
  const showMsg = (m: string, ok = false) => { setMsg(m); setMsgOk(ok); };
  // Double-tap guard: one in-flight action per order (status / payment /
  // call / cancel / assign). Sync ref blocks the second tap before React
  // re-renders; busy state disables the controls + shows progress. The
  // api() in-flight dedupe alone was not enough — after the first PATCH
  // settled but before load() returned, the old button was tappable again.
  const [busyOrders, setBusyOrders] = useState<Record<string, boolean>>({});
  const busyRef = useRef<Set<string>>(new Set());
  const runOrderAction = async (o: any, fn: () => Promise<any>) => {
    const id = String(o._id);
    if (busyRef.current.has(id)) return;
    busyRef.current.add(id);
    setBusyOrders(prev => ({ ...prev, [id]: true }));
    try { await fn(); }
    finally {
      busyRef.current.delete(id);
      setBusyOrders(prev => { const n = { ...prev }; delete n[id]; return n; });
    }
  };
  // One fetch (server returns latest 200); status + search filter locally
  // so counts and results always agree and search really matches
  // name/phone/email, not only the order number.
  const load = () => {
    setLoading(true);
    api("/api/admin/orders")
      .then(d => setAllOrders(Array.isArray(d.data) ? d.data : []))
      .catch(e => showMsg(e.message))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("search");
    if (q) setSearch(q);
    load();
    if (adminRole() === "admin") api("/api/admin/operators").then(d => setOperators(d.data || [])).catch(() => {});
    /* eslint-disable-next-line */
  }, []);
  const counts: Record<string, number> = { all: allOrders.length };
  for (const o of allOrders) counts[o.status] = (counts[o.status] || 0) + 1;
  const orders = allOrders.filter(o => {
    if (filter && o.status !== filter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${o.orderNumber} ${o.user?.name || o.guestName || o.address?.fullName || ""} ${o.user?.phone || o.guestPhone || o.address?.phone || ""} ${o.user?.email || o.guestEmail || o.address?.email || ""}`.toLowerCase().includes(q);
  });
  // Audit fix: real number is never in the orders list. Tap -> server
  // audits + alerts admin -> returns this one number -> dialer opens.
  // Offline tap queues the audit but cannot reveal a number it never got.
  const callCustomer = (o: any) => runOrderAction(o, async () => {
    const auditId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const d = await api(`/api/admin/orders/${o._id}/call`, { method: "POST",
        body: JSON.stringify({ auditId, at: Date.now() }) });
      if (d.data?.phone) { window.location.href = `tel:${d.data.phone}`; return; }
      showMsg(L("কাস্টমারের মোবাইল নম্বর নেই", "Customer mobile number not available"));
    } catch (e: any) {
      if (e?.data?.phone) { // admin email failed (502): audit queued server-side dedupe, still call
        enqueueCallAudit(o._id);
        window.location.href = `tel:${e.data.phone}`;
        return;
      }
      enqueueCallAudit(o._id);
      showMsg(L("ইন্টারনেট নেই — কল করা যাচ্ছে না, আবার চেষ্টা করুন", "No internet — cannot call right now, try again"));
    }
  });
  const savePaid = (o: any) => {
    const v = Number(paidInputs[o._id] ?? o.paidAmount ?? 0);
    if (!Number.isFinite(v) || v < 0 || v > o.total) {
      showMsg(L(`পরিশোধিত টাকা ০ থেকে ${o.total} এর মধ্যে দিন`, `Paid amount must be between 0 and ${o.total}`));
      return;
    }
    void runOrderAction(o, () => api(`/api/admin/orders/${o._id}/payment`, { method: "PATCH",
      body: JSON.stringify({ paymentStatus: v >= o.total ? "Paid" : "Due", paidAmount: v, paidMethod: paidMethods[o._id] || o.paidMethod || o.paymentMethod, expectedVersion: o.__v }) })
      .then(() => { showMsg(L("পেমেন্ট সেভ হয়েছে", "Payment saved"), true); load(); })
      .catch((e: any) => showMsg(e.message)));
  };

  const field = "w-full min-w-0 rounded-full border border-purple-200 bg-white px-4 py-3 text-base font-bold outline-none transition focus:border-purple-500 focus:ring-4 focus:ring-purple-100 dark:border-purple-500/35 dark:bg-[#211b3d] dark:focus:ring-purple-500/20 sm:text-sm";
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-3xl font-black leading-tight"><ShoppingCart size={28} strokeWidth={2.2} aria-hidden="true" className="shrink-0 text-purple-700" />{t("orders.title")}</h1>
          <p className="mt-1 text-sm text-slate-500">{L("সব অর্ডার পরিচালনা ও ট্র্যাক করুন", "Manage and track all orders")}</p>
        </div>
        <span className="hidden shrink-0 text-5xl drop-shadow sm:block" aria-hidden="true"><ShoppingBag size={44} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
      </div>

      <div className="mb-3 flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"><Search size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
          <input value={search} aria-label={L("অর্ডার খুঁজুন", "Search orders")} onChange={e => setSearch(e.target.value)}
            placeholder={L("অর্ডার নম্বর, কাস্টমার বা ফোন খুঁজুন…", "Search order no., customer, or phone…")}
            className={`${field} pl-11`} />
        </label>
        <button type="button" onClick={() => { setFilter(""); setSearch(""); }}
          aria-label={L("খোঁজ ও ফিল্টার পরিষ্কার করুন", "Clear search and filter")}
          title={L("খোঁজ ও ফিল্টার পরিষ্কার করুন", "Clear search and filter")}
          className="grad flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-2xl text-xl text-white shadow-lg shadow-purple-500/25 transition active:scale-95"><FilterX size={22} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
      </div>

      <div className="-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-2" style={{ scrollbarWidth: "none" }}>
        {["", ...STATUSES].map(st => (
          <button key={st || "all"} type="button" onClick={() => setFilter(st)} aria-pressed={filter === st}
            className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border-2 px-4 py-2.5 text-sm font-black transition ${filter === st ? "grad border-transparent text-white shadow-lg shadow-purple-500/25" : "border-purple-100 bg-white text-slate-600 dark:border-purple-500/25 dark:bg-[#17142b] dark:text-slate-200"}`}>
            {st === "" ? <ClipboardList size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /> : (() => { const StatusIcon = STATUS_ICON[st]; return <StatusIcon size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" />; })()}
            <span>{st === "" ? t("orders.allStatuses") : statusLabel(st)}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] ${filter === st ? "bg-white/25 text-white" : st === "Pending" ? "bg-amber-100 text-amber-700" : st === "Confirmed" || st === "Delivered" ? "bg-green-100 text-green-700" : st === "Cancelled" ? "bg-red-100 text-red-600" : "bg-purple-100 text-purple-700"}`}>
              {counts[st || "all"] ?? 0}
            </span>
          </button>
        ))}
      </div>
      {msg && <p role="status" className={`mb-3 rounded-2xl p-3 text-sm font-bold ${msgOk ? "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-200" : "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-200"}`}>{msg}</p>}
      {loading && <div role="status" aria-busy="true" aria-label={L("লোড হচ্ছে", "Loading")} className="bg-white rounded-3xl h-40 animate-pulse dark:bg-[#17142b]" />}

      <div className="space-y-4">
        {orders.map((o, i) => {
          const orderName = o.address?.fullName || o.guestName || "";
          const accountName = o.user?.name || "";
          const customerName = orderName || accountName || L("কাস্টমার", "Customer");
          const phone = o.user?.phone || o.guestPhone || o.address?.phone;
          const email = o.user?.email || o.guestEmail || o.address?.email;
          const address = [o.address?.details || o.address?.address, o.address?.house, o.address?.road, o.address?.flat, o.address?.area, o.address?.upazila, o.address?.district, o.address?.division, o.address?.postalCode].filter(Boolean).join(", ");
          const paid = o.paidAmount ?? (o.paymentStatus === "Paid" ? o.total : 0);
          const due = o.dueAmount ?? (o.paymentStatus === "Paid" ? 0 : o.total);
          return (
          <Reveal key={o._id} delay={(i % 5) * 0.04}>
            <article className="overflow-hidden rounded-3xl border border-purple-100 bg-white p-4 shadow-sm dark:border-purple-400/35 dark:bg-[#17142b] dark:shadow-[0_0_35px_rgba(124,58,237,.22)] sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-purple-600 text-sm font-black text-white">{i + 1}</span>
                <span className="text-xl" aria-hidden="true"><ReceiptText size={20} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>
                <b className="min-w-0 break-all text-lg font-black">{o.orderNumber}</b>
                {o.isGuest && <span className="rounded-full bg-green-100 px-2 py-1 text-xs font-black text-green-700 dark:bg-green-500/15 dark:text-green-200">{t("orders.guest")}</span>}
                <span className="ml-auto rounded-full bg-purple-50 px-3 py-1.5 text-xs font-bold text-slate-500 dark:bg-purple-500/15 dark:text-purple-100">
                  <CalendarDays size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অর্ডারের সময়", "Order time")}: {fmtDateTime(o.createdAt)}
                </span>
              </div>

              <div className="mt-4 grid gap-3 border-b border-purple-100 pb-4 dark:border-purple-500/20 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0 space-y-2">
                  <Link href={`/customers/${encodeURIComponent(o.customerKey || o.user?._id || o.orderNumber)}`}
                    className="block break-words font-black text-purple-700 hover:underline dark:text-purple-200">1. {L("ডেলিভারি নাম", "Delivery name")}: {customerName}</Link>
                    {accountName && orderName && accountName !== orderName && <p className="text-xs font-semibold text-slate-500">2. {L("অ্যাকাউন্ট", "Account")}: {accountName}</p>}
                    {!orderName && accountName && <p className="text-xs font-semibold text-slate-500">{L("অ্যাকাউন্টের নাম (অর্ডারের নাম নেই)", "Account name (no order name)")}</p>}
                    <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                      <span aria-hidden="true"><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
                      <span className="min-w-0 break-all font-semibold">{email || L("ইমেইল দেওয়া নেই", "No email given")}</span>
                      {email && <CopyEmail email={email} compact />}
                    </p>
                    <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                      <span aria-hidden="true"><Phone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /></span>
                      <span className="min-w-0 break-all font-bold">{phone || L("নম্বর নেই", "No number")}</span>
                      {phone && <CopyNumber phone={phone} compact />}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <span className="inline-flex items-center gap-2 rounded-full bg-green-100 py-1 pl-1 pr-3 dark:bg-green-500/15">
                    <PaymentLogo method={o.paymentMethod} height={26} />
                    <span className="text-xs font-black text-green-700 dark:text-green-200">{o.paymentMethod}</span>
                  </span>
                  <span className="rounded-full bg-purple-100 px-3 py-1.5 text-xs font-black text-purple-700 dark:bg-purple-500/20 dark:text-purple-100">
                    {o.paymentMethod} • {payLabel(o.paymentStatus)}
                  </span>
                  <b className="w-full text-2xl font-black text-purple-700 dark:text-fuchsia-300 sm:text-right">{taka(o.total)}</b>
                </div>
              </div>

              <div className="space-y-3 py-4">
                {(o.items || []).map((x: any, itemIndex: number) => (
                  <div key={`${x.product || x.name}-${itemIndex}`} className="flex min-w-0 items-center gap-3">
                    {x.image
                      ? <img decoding="async" loading="lazy" src={optimizedImage(x.image, 192)} alt="" className="h-16 w-16 shrink-0 rounded-2xl border border-purple-100 object-cover dark:border-purple-500/25" />
                      : <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-purple-50 text-3xl dark:bg-purple-500/15" aria-hidden="true"><Package size={30} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></span>}
                    <div className="min-w-0">
                      <p className="break-words font-black leading-snug">{x.name}</p>
                      <p className="mt-1 text-sm font-semibold text-slate-500">
                        {[x.packageSize, x.unit].filter(Boolean).join(" ")} {x.packageSize || x.unit ? "×" : "×"} {x.quantity}
                      </p>
                    </div>
                  </div>
                ))}
                {address && <p className="break-words text-sm font-semibold text-slate-500"><Home size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {address}</p>}
              </div>

              <div className="space-y-3">
                {(() => {
                  const NEXT: Record<string, [string, string, string]> = {
                    Pending: ["Confirmed", "অর্ডার গ্রহণ করুন", "Accept order"],
                    Confirmed: ["Processing", "প্যাকিং শুরু করুন", "Start packing"],
                    Processing: ["Packed", "প্যাক হয়ে গেছে", "Packed"],
                    Packed: ["Shipped", "পাঠিয়ে দিয়েছি", "Shipped"],
                    Shipped: ["OutForDelivery", "ডেলিভারির পথে", "Out for Delivery"],
                    OutForDelivery: ["Delivered", "ডেলিভারি হয়েছে", "Delivered"],
                  };
                  const nx = NEXT[o.status];
                  if (!nx) return null;
                  return (
                    <button type="button" disabled={!!busyOrders[o._id]} aria-busy={!!busyOrders[o._id]} onClick={() => void runOrderAction(o, () => api(`/api/admin/orders/${o._id}/status`, { method: "PATCH", body: JSON.stringify({ status: nx[0] }) }).then(load).catch(err => setMsg(err.message)))}
                      className="grad flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-sm font-black text-white shadow-lg shadow-purple-500/25 transition active:scale-[.99] disabled:opacity-50">
                      {nx[0] === "Confirmed" ? <Check size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /> : nx[0] === "Shipped" ? <Truck size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /> : nx[0] === "Delivered" ? <BadgeCheck size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /> : <Package size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" />} {L(nx[1], nx[2])} <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" />
                    </button>
                  );
                })()}
                {isOperator() && (
                  <button type="button" disabled={!!busyOrders[o._id]} onClick={() => callCustomer(o)}
                    className="flex min-h-[48px] w-full items-center justify-center rounded-full bg-green-700 px-5 py-3 text-sm font-black text-white shadow transition active:scale-[.99] disabled:opacity-50">
                    <Phone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("কাস্টমারকে কল করুন", "Call customer")}
                  </button>
                )}
                {adminRole() === "admin" && operators.length > 0 && (
                  <label className="block min-w-0">
                    <span className="mb-1.5 block text-sm font-bold text-slate-500"><UserCog size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অপারেটরকে দায়িত্ব দিন", "Assign to operator")}</span>
                    <select value={String(o.assignedOperator?._id || o.assignedOperator || "")} disabled={!!busyOrders[o._id]}
                      onChange={e => { const operatorId = e.target.value || null; void runOrderAction(o, () => api(`/api/admin/orders/${o._id}/assign`, { method: "PATCH", body: JSON.stringify({ operatorId }) })
                        .then(() => { showMsg(L("দায়িত্ব দেওয়া হয়েছে", "Assigned"), true); load(); })
                        .catch(err => showMsg(err.message))); }}
                      className={field}>
                      <option value="">{L("কাউকে দেওয়া হয়নি", "Unassigned")}</option>
                      {operators.filter((op: any) => !op.isBlocked).map((op: any) => (
                        <option key={op.id} value={op.id}>{op.name} ({op.email})</option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="grid grid-cols-1 gap-3 min-[430px]:grid-cols-2">
                  <label className="block min-w-0">
                    <span className="mb-1.5 block text-sm font-bold text-slate-500">{t("orders.status")}</span>
                    <select value={o.status} disabled={!!busyOrders[o._id]} onChange={e => {
                        if (e.target.value === "Cancelled" && !window.confirm(L(`অর্ডার ${o.orderNumber} বাতিল করবেন? মজুদ ফেরত যাবে।`, `Cancel order ${o.orderNumber}? Stock will be returned.`))) return;
                        const nextStatus = e.target.value;
                        const refundReference = nextStatus === "Refunded" ? window.prompt(L("Refund reference দিন (TrxID)", "Refund reference (TrxID)"))?.trim() : "";
                        if (nextStatus === "Refunded" && !refundReference) return;
                        void runOrderAction(o, () => api(`/api/admin/orders/${o._id}/status`, { method: "PATCH", body: JSON.stringify({ status: nextStatus, refundReference }) }).then(load).catch(err => showMsg(err.message)));
                      }}
                      className={field}>
                      {STATUSES.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
                    </select>
                  </label>
                  <label className="block min-w-0">
                    <span className="mb-1.5 block text-sm font-bold text-slate-500">{L("পেমেন্টের অবস্থা", "Payment Status")}</span>
                    <select value={o.paymentStatus} disabled={!!busyOrders[o._id]}
                      onChange={e => { const nextPay = e.target.value; void runOrderAction(o, () => api(`/api/admin/orders/${o._id}/payment`, { method: "PATCH", body: JSON.stringify({ paymentStatus: nextPay, paidAmount: paidInputs[o._id] !== undefined ? Number(paidInputs[o._id]) : undefined, paidMethod: paidMethods[o._id] || o.paidMethod || o.paymentMethod, expectedVersion: o.__v }) })
                        .then(d => { setSlip(d.slip); load(); }).catch(err => setMsg(err.message))); }}
                      className={`${field} ${o.paymentStatus === "Paid" ? "border-green-400 text-green-700" : "border-red-300 text-red-600"}`}>
                      {!["Due", "Paid"].includes(o.paymentStatus) && <option value={o.paymentStatus}>{payLabel(o.paymentStatus)}</option>}
                      <option value="Due">{t("pay.Due")}</option>
                      <option value="Paid">{t("pay.Paid")}</option>
                      <option value="Unpaid">{t("pay.Unpaid")}</option>
                      <option value="Pending">{t("pay.Pending")}</option>
                    </select>
                  </label>
                </div>

                <label className="block min-w-0">
                  <span className="mb-1.5 block text-sm font-bold text-slate-500">{L("টাকা পেয়েছেন যেভাবে", "Paid via")}</span>
                  <select value={paidMethods[o._id] || o.paidMethod || o.paymentMethod || "COD"}
                    onChange={e => setPaidMethods({ ...paidMethods, [o._id]: e.target.value })} className={field}>
                    <optgroup label={L("মোবাইল ব্যাংকিং", "Mobile Banking")}>
                      {["bKash", "Nagad", "Upay", "Rocket", "SureCash", "OKWallet", "BanglaQR"].map(m => <option key={m} value={m}>{m === "OKWallet" ? "OK Wallet" : m === "BanglaQR" ? "Bangla QR" : m}</option>)}
                    </optgroup>
                    <optgroup label={L("ব্যাংক ও কার্ড", "Bank & Card")}>
                      <option value="Bank">{L("ব্যাংক", "Bank")}</option><option value="Visa">Visa</option><option value="Mastercard">Mastercard</option>
                    </optgroup>
                    <optgroup label={L("ক্যাশ", "Cash")}><option value="COD">Cash on Delivery</option></optgroup>
                  </select>
                </label>
                {(o.paidAmount > 0 || o.paymentStatus === "Paid") && <p className="flex items-center gap-2 text-sm font-black text-green-700"><PaymentLogo method={o.paidMethod || o.paymentMethod} height={24} />{L("পরিশোধিত", "Paid")} via {o.paidMethod || o.paymentMethod}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <input type="number" min="0" max={o.total} placeholder={L("পরিশোধিত ৳", "Paid ৳")} aria-label={L("পরিশোধিত টাকা", "Paid amount")} value={paidInputs[o._id] ?? (o.paidAmount ?? "")}
                    onChange={e => setPaidInputs({ ...paidInputs, [o._id]: e.target.value })}
                    className="min-h-11 w-28 min-w-0 rounded-full border border-purple-200 bg-white px-4 py-2 text-base font-bold outline-none focus:border-purple-500 dark:border-purple-500/35 dark:bg-[#211b3d] sm:text-sm" />
                  <button type="button" disabled={!!busyOrders[o._id]} className="grad inline-flex min-h-[44px] items-center rounded-full px-5 py-2.5 text-sm font-black text-white shadow disabled:opacity-50"
                    onClick={() => savePaid(o)}>
                    <Save size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("সেভ", "Save")}
                  </button>
                  <span className="text-sm font-black">{t("pay.Paid")} {taka(paid)} <span className="ml-2 text-red-600 dark:text-red-300">{t("pay.Due")} {taka(due)}</span></span>
                </div>

                {o.status === "Cancelled" && o.cancellation && (
                  <div className="rounded-2xl bg-red-50 p-3 text-sm dark:bg-red-500/10">
                    <p className="font-black text-red-700 dark:text-red-300">{L("বাতিলের তথ্য", "Cancellation")}: {o.cancellation.byName || o.cancellation.byRole} ({o.cancellation.byRole}) • {o.cancellation.previousStatus} → Cancelled</p>
                    <p>{L("কারণ", "Reason")}: {o.cancellation.reason || "—"}</p>
                    {o.cancellation.refundStatus && o.cancellation.refundStatus !== "None" && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <b>Refund {taka(o.cancellation.refundAmount || 0)} • {o.cancellation.refundStatus}{o.cancellation.refundReference ? ` • ${o.cancellation.refundReference}` : ""}</b>
                        {o.cancellation.refundStatus !== "Refunded" && ["Processing", "Refunded", "Failed"].map(rs => (
                          <button key={rs} type="button" disabled={!!busyOrders[o._id]} className="inline-flex min-h-[40px] items-center rounded-full bg-purple-700 px-4 py-1.5 text-sm font-black text-white disabled:opacity-50"
                            onClick={() => {
                              const ref = rs === "Refunded" ? window.prompt(L("Refund reference দিন (TrxID)", "Refund reference (TrxID)"))?.trim() : "";
                              if (rs === "Refunded" && !ref) return;
                              void runOrderAction(o, () => api(`/api/admin/orders/${o._id}/refund`, { method: "PATCH", body: JSON.stringify({ refundStatus: rs, refundReference: ref }) })
                                .then(() => { showMsg(`Refund ${rs} ✅`, true); load(); }).catch(err => showMsg(err.message)));
                            }}>{rs}</button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-2 min-[430px]:grid-cols-2">
                  <button type="button" onClick={() => setSlip(o)}
                    className="rounded-full border-2 border-purple-300 bg-white px-4 py-3 text-sm font-black text-purple-700 transition active:scale-[.99] dark:border-purple-400/50 dark:bg-[#211b3d] dark:text-purple-100">
                    <ReceiptText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("স্লিপ", "Slip")}
                  </button>
                  {!["Cancelled", "Delivered", "Returned", "Refunded"].includes(o.status) && (
                    <button type="button" disabled={!!busyOrders[o._id]} onClick={() => {
                      const reason = window.prompt(L(`অর্ডার ${o.orderNumber} বাতিলের কারণ লিখুন (অবশ্যই)`, `Cancellation reason for ${o.orderNumber} (required)`))?.trim();
                      if (!reason) { showMsg(L("বাতিলের কারণ দিন", "Cancellation reason is required")); return; }
                      if (!window.confirm(L(`অর্ডার ${o.orderNumber} বাতিল করবেন? কারণ: ${reason}`, `Cancel order ${o.orderNumber}? Reason: ${reason}`))) return;
                      void runOrderAction(o, () => api(`/api/admin/orders/${o._id}/status`, { method: "PATCH", body: JSON.stringify({ status: "Cancelled", reason }) })
                        .then(() => { showMsg(L(`অর্ডার ${o.orderNumber} বাতিল হয়েছে — মজুদ ফেরত, ইমেইল পাঠানো হয়েছে`, `Order ${o.orderNumber} cancelled — stock returned, email sent`), true); load(); })
                        .catch(err => showMsg(err.message)));
                    }} className="rounded-full bg-gradient-to-r from-red-700 to-rose-500 px-4 py-3 text-sm font-black text-white shadow-lg shadow-red-500/20 transition active:scale-[.99] disabled:opacity-50">
                      <CircleX size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অর্ডার বাতিল", "Cancel Order")}
                    </button>
                  )}
                </div>
              </div>
            </article>
          </Reveal>
        );
        })}
        {!loading && orders.length === 0 && <p className="rounded-3xl bg-white p-8 text-center text-slate-400 dark:bg-[#17142b]">{t("orders.empty")}</p>}
      </div>
      {slip && <SlipModal order={slip} onClose={() => setSlip(null)} />}
    </div>
  );
}
