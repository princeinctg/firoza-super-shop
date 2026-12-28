"use client";
// King: coupon abuse view (admin coupons page, collapsed by default +
// operator /coupon-abuse page). Server: GET /api/admin/coupons/abuse
// -> {summary, coupons[], suspects[]} (operator email/phone masked
// server-side). Block/Unblock uses the customer fix endpoint.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Ban, ChevronDown, CircleCheck, LoaderCircle, LockOpen, Mail, Phone,
  RefreshCw, ShieldAlert, ShoppingBag, TicketPercent, TriangleAlert, UserRound, Users,
} from "lucide-react";
import { api, pickServerMessage, taka } from "@/lib/api";
import { useLang } from "@/lib/i18n";

const reasonText = (r: any) =>
  typeof r === "string" ? r : String(r?.label || r?.text || r?.reason || r?.code || "");

export default function CouponAbuse({ collapsible = false }: { collapsible?: boolean }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [open, setOpen] = useState(!collapsible);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState("");
  const loadedOnce = useRef(false);

  async function load() {
    setLoading(true); setMsg("");
    try {
      const d = await api("/api/admin/coupons/abuse");
      setData(d?.data ?? d);
      loadedOnce.current = true;
    } catch (e: any) {
      setMsg(e.message || L("লোড হয়নি — আবার চেষ্টা করুন", "Could not load — please try again"));
    } finally { setLoading(false); }
  }
  // Collapsed section loads only when first opened (King).
  useEffect(() => { if (open && !loadedOnce.current) load(); }, [open]);

  async function toggleBlock(s: any) {
    if (busyId) return;
    const action = s.isBlocked ? "unblock" : "block";
    let reason = "";
    if (action === "block") {
      if (!window.confirm(L(
        `"${s.name || ""}"-এর অ্যাকাউন্ট ব্লক করবেন?\nতিনি আর লগইন/অর্ডার করতে পারবেন না। পরে আনব্লক করা যাবে।`,
        `Block "${s.name || ""}"'s account?\nThey will not be able to log in or order. You can unblock later.`))) return;
      const r = window.prompt(L(
        "ব্লকের কারণ লিখুন (ঐচ্ছিক — খালি রাখলেও হবে)",
        "Reason for blocking (optional — can leave empty)"), L("কুপন অপব্যবহার সন্দেহ", "Suspected coupon abuse"));
      if (r === null) return;
      reason = r.trim();
    } else if (!window.confirm(L(
      `"${s.name || ""}"-এর অ্যাকাউন্ট আনব্লক করবেন?`,
      `Unblock "${s.name || ""}"'s account?`))) return;
    setBusyId(String(s.id)); setMsg("");
    try {
      const d = await api(`/api/admin/customers/${encodeURIComponent(String(s.id))}/fix`, {
        method: "POST", body: JSON.stringify({ action, reason }),
      });
      const next = d?.data?.isBlocked ?? d?.customer?.isBlocked ?? action === "block";
      setData((prev: any) => prev ? {
        ...prev,
        suspects: (prev.suspects || []).map((x: any) =>
          String(x.id) === String(s.id) ? { ...x, isBlocked: !!next } : x),
      } : prev);
      if (d?.message) setMsg(pickServerMessage(String(d.message)));
    } catch (e: any) {
      setMsg(e.message || L("কাজটি হয়নি — আবার চেষ্টা করুন", "That did not work — please try again"));
    } finally { setBusyId(""); }
  }

  const coupons: any[] = data?.coupons || [];
  const suspects: any[] = data?.suspects || [];
  const sum = data?.summary || {};
  const num = (...vals: any[]) => {
    for (const v of vals) if (v != null && !isNaN(Number(v))) return Number(v);
    return 0;
  };
  const cards: [string, string][] = data ? [
    [L("সন্দেহজনক কাস্টমার", "Suspect customers"),
      String(num(sum.suspectCount, sum.suspects, sum.suspectCustomers, suspects.length))],
    [L("কুপন অর্ডার", "Coupon orders"),
      String(num(sum.couponOrders, sum.totalCouponOrders, sum.orders,
        coupons.reduce((a, c) => a + num(c.orders, c.usedCount), 0)))],
    [L("মোট ছাড় দেওয়া", "Total discount given"),
      taka(num(sum.discountTotal, sum.totalDiscount,
        coupons.reduce((a, c) => a + num(c.discountTotal), 0)))],
    [L("বাতিল কুপন অর্ডার", "Cancelled coupon orders"),
      String(num(sum.cancelledOrders, sum.cancelled,
        coupons.reduce((a, c) => a + num(c.cancelledOrders), 0)))],
  ] : [];

  const scoreCls = (score: any) => Number(score) >= 70
    ? "bg-red-600 text-white" : Number(score) >= 40
      ? "bg-amber-100 text-amber-800 border border-amber-200"
      : "bg-slate-100 text-slate-600 border border-slate-200";

  const body = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-500 flex-1 min-w-[200px]">
          {L("একই নম্বরে অনেক অ্যাকাউন্ট, বারবার কুপন, বাতিল অর্ডার — সন্দেহজনক কাস্টমার এখানে ধরা পড়বে।",
            "Many accounts on one phone, repeated coupons, cancelled orders — suspicious customers show up here.")}
        </p>
        <button type="button" onClick={load} disabled={loading}
          className="inline-flex items-center gap-1.5 bg-purple-50 text-purple-800 font-black text-sm px-4 min-h-[44px] rounded-full disabled:opacity-50 shrink-0">
          {loading
            ? <LoaderCircle size={16} strokeWidth={2.2} aria-hidden="true" className="animate-spin" />
            : <RefreshCw size={16} strokeWidth={2.2} aria-hidden="true" />}
          {L("আবার লোড", "Reload")}
        </button>
      </div>
      {msg && <p role="status" className="bg-red-50 text-red-700 rounded-xl p-3 text-sm font-bold break-words">{msg}</p>}
      {loading && !data && <div className="bg-slate-50 rounded-2xl h-32 animate-pulse" />}
      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {cards.map(([label, value]) => (
              <div key={label} className="bg-slate-50 rounded-2xl border border-slate-200/70 p-4 min-w-0">
                <p className="text-xs sm:text-sm text-slate-500 font-bold">{label}</p>
                <p className="mt-1 text-2xl sm:text-3xl font-black tabular-nums text-purple-700 break-words">{value}</p>
              </div>
            ))}
          </div>

          <div>
            <h3 className="font-black text-base sm:text-lg mb-2 flex items-center gap-2">
              <ShieldAlert size={20} strokeWidth={2.2} aria-hidden="true" className="text-red-600 shrink-0" />
              {L("সন্দেহজনক কাস্টমার", "Suspect customers")}
              <span className="inline-flex items-center justify-center px-2 py-0.5 text-xs font-bold rounded-full bg-red-100 text-red-700">{suspects.length}</span>
            </h3>
            {suspects.length === 0
              ? <p className="bg-green-50 text-green-800 rounded-2xl p-5 text-center font-bold flex items-center justify-center gap-2">
                  <CircleCheck size={18} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
                  {L("সন্দেহজনক কেউ নেই — ভালো খবর!", "No suspects — good news!")}
                </p>
              : <div className="space-y-3">{suspects.map((s: any) => (
                <div key={String(s.id)} className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-4 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="break-words min-w-0">{s.name || L("কাস্টমার", "Customer")}</b>
                    {s.score != null && (
                      <span className={`text-xs font-black px-2.5 py-1 rounded-full ${scoreCls(s.score)}`}>
                        {L("ঝুঁকি স্কোর", "Risk score")} {s.score}
                      </span>
                    )}
                    {s.isBlocked && (
                      <span className="inline-flex items-center gap-1 text-xs font-black px-2.5 py-1 rounded-full bg-red-100 text-red-700 border border-red-200">
                        <Ban size={12} strokeWidth={2.4} aria-hidden="true" /> {L("ব্লক করা", "Blocked")}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-500 mt-1 flex flex-wrap gap-x-4 gap-y-1 break-all">
                    {s.email && <span className="inline-flex items-center gap-1.5 min-w-0"><Mail size={14} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />{s.email}</span>}
                    {s.phone && <span className="inline-flex items-center gap-1.5"><Phone size={14} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />{s.phone}</span>}
                  </p>
                  {(s.reasons || []).length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {(s.reasons || []).map((r: any, i: number) => (
                        <li key={i} className="text-sm font-bold text-amber-800 bg-amber-50 border border-amber-200/70 rounded-xl px-3 py-1.5 flex items-start gap-2 break-words">
                          <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" className="shrink-0 mt-0.5" />
                          <span className="min-w-0">{reasonText(r)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3 text-center">
                    {[
                      [L("কুপন অর্ডার", "Coupon orders"), s.couponOrders ?? 0],
                      [L("ছাড় পেয়েছে", "Discount taken"), taka(s.discountTotal || 0)],
                      [L("একই নম্বরে অ্যাকাউন্ট", "Accounts, same phone"), s.accountsSamePhone ?? 0],
                      [L("মোট অর্ডার", "Total orders"), s.orders ?? 0],
                      [L("বাতিল", "Cancelled"), s.cancelled ?? s.cancelledOrders ?? 0],
                    ].map(([label, value]) => (
                      <div key={String(label)} className="bg-slate-50 rounded-xl px-2 py-2 min-w-0">
                        <p className="text-[11px] font-bold text-slate-500 leading-tight">{label}</p>
                        <p className="font-black tabular-nums break-words">{value}</p>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2 mt-3">
                    <Link href={`/customers/${encodeURIComponent(String(s.id))}`}
                      className="inline-flex items-center justify-center gap-2 px-4 min-h-[48px] rounded-xl text-sm font-bold bg-purple-50 text-purple-800">
                      <UserRound size={16} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
                      {L("কাস্টমার দেখুন", "View customer")}
                    </Link>
                    {s.isBlocked ? (
                      <button type="button" disabled={!!busyId} onClick={() => toggleBlock(s)}
                        className="inline-flex items-center justify-center gap-2 px-4 min-h-[48px] rounded-xl text-sm font-bold bg-green-700 text-white disabled:opacity-50">
                        {busyId === String(s.id)
                          ? <LoaderCircle size={16} strokeWidth={2.2} aria-hidden="true" className="animate-spin shrink-0" />
                          : <LockOpen size={16} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />}
                        {L("আনব্লক করুন", "Unblock")}
                      </button>
                    ) : (
                      <button type="button" disabled={!!busyId} onClick={() => toggleBlock(s)}
                        className="inline-flex items-center justify-center gap-2 px-4 min-h-[48px] rounded-xl text-sm font-bold bg-red-600 text-white disabled:opacity-50">
                        {busyId === String(s.id)
                          ? <LoaderCircle size={16} strokeWidth={2.2} aria-hidden="true" className="animate-spin shrink-0" />
                          : <Ban size={16} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />}
                        {L("ব্লক করুন", "Block")}
                      </button>
                    )}
                  </div>
                </div>
              ))}</div>}
          </div>

          <div>
            <h3 className="font-black text-base sm:text-lg mb-2 flex items-center gap-2">
              <TicketPercent size={20} strokeWidth={2.2} aria-hidden="true" className="text-purple-700 shrink-0" />
              {L("কুপন অনুযায়ী ব্যবহার", "Usage by coupon")}
            </h3>
            {coupons.length === 0
              ? <p className="bg-slate-50 rounded-2xl p-5 text-center text-slate-400 font-bold">{L("কুপন ব্যবহারের তথ্য নেই", "No coupon usage yet")}</p>
              : <div className="overflow-x-auto rounded-2xl border border-slate-200/70" tabIndex={0} role="region" aria-label={L("কুপন অনুযায়ী ব্যবহার", "Usage by coupon")}>
                  <table className="w-full text-sm min-w-[640px]">
                    <thead>
                      <tr className="bg-purple-50 text-left text-purple-900">
                        <th scope="col" className="px-3 py-2.5 font-black">{L("কোড", "Code")}</th>
                        <th scope="col" className="px-3 py-2.5 font-black text-right">{L("ব্যবহৃত", "Used")}</th>
                        <th scope="col" className="px-3 py-2.5 font-black text-right">
                          <Users size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block align-[-2px]" />{L("আলাদা কাস্টমার", "Unique users")}
                        </th>
                        <th scope="col" className="px-3 py-2.5 font-black text-right">
                          <Phone size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block align-[-2px]" />{L("আলাদা নম্বর", "Unique phones")}
                        </th>
                        <th scope="col" className="px-3 py-2.5 font-black text-right">{L("মোট ছাড়", "Discount total")}</th>
                        <th scope="col" className="px-3 py-2.5 font-black text-right">
                          <ShoppingBag size={14} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block align-[-2px]" />{L("অর্ডার", "Orders")}
                        </th>
                        <th scope="col" className="px-3 py-2.5 font-black text-right">{L("বাতিল", "Cancelled")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {coupons.map((c: any, i: number) => (
                        <tr key={String(c.code || i)} className="border-t border-slate-100">
                          <td className="px-3 py-2.5 font-black text-purple-700 break-all">{c.code}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{c.usedCount ?? 0}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{c.uniqueUsers ?? 0}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{c.uniquePhones ?? 0}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums font-bold">{taka(c.discountTotal || 0)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{c.orders ?? 0}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{c.cancelledOrders ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>}
          </div>
        </>
      )}
    </div>
  );

  if (!collapsible) return body;
  return (
    <section className="bg-white rounded-3xl shadow-sm border border-slate-200/70 overflow-hidden mb-4">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="w-full px-4 sm:px-5 py-4 flex items-center gap-2 text-left hover:bg-purple-50/60 transition min-h-[56px]">
        <ShieldAlert size={21} strokeWidth={2.2} aria-hidden="true" className="text-red-600 shrink-0" />
        <span className="font-black text-base sm:text-lg flex-1 min-w-0">
          {L("কুপন অপব্যবহার দেখুন", "Coupon abuse check")}
          <span className="block text-xs sm:text-sm font-bold text-slate-500">
            {L("সন্দেহজনক কাস্টমার ও কুপন ব্যবহার — খুললেই লোড হবে", "Suspect customers and coupon usage — loads when opened")}
          </span>
        </span>
        <ChevronDown size={20} strokeWidth={2.2} aria-hidden="true"
          className={`text-slate-400 shrink-0 transition-transform duration-200 ${open ? "" : "-rotate-90"}`} />
      </button>
      {open && <div className="px-4 sm:px-5 pb-5">{body}</div>}
    </section>
  );
}
