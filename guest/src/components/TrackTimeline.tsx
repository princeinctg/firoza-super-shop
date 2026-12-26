"use client";
// King 2026-12-24: order status must show clearly — big current status +
// step timeline with the time of each status change. Old orders missing
// statusHistory still render (server derives steps; client fallback here).
import { Check, Clock, CircleX, PackageCheck, Truck, ChefHat, Package, BadgeCheck } from "lucide-react";
import { fmtDateTime } from "@/lib/api";
import { useLang, statusLabel } from "@/lib/i18n";

const CHAIN = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "OutForDelivery", "Delivered"];
const ICONS: any = { Pending: Clock, Confirmed: BadgeCheck, Processing: ChefHat, Packed: Package, Shipped: Truck, OutForDelivery: Truck, Delivered: PackageCheck, Cancelled: CircleX, Returned: CircleX, Refunded: CircleX, ReturnRequested: Clock };
const LABEL_EN: any = { Pending: "Pending", Confirmed: "Accepted", Processing: "Preparing", Packed: "Packed", Shipped: "Shipped", OutForDelivery: "Out for delivery", Delivered: "Delivered", Cancelled: "Cancelled", Returned: "Returned", Refunded: "Refunded", ReturnRequested: "Return requested" };

export function deriveSteps(order: any) {
  if (Array.isArray(order?.timeline) && order.timeline.length) return order.timeline;
  const current = String(order?.status || "Pending");
  const hist = new Map<string, any>();
  for (const h of order?.statusHistory || []) if (h?.status && !hist.has(h.status)) hist.set(h.status, h.at);
  if (!hist.has("Pending")) hist.set("Pending", order?.createdAt);
  const terminal = ["Cancelled", "Returned", "Refunded", "ReturnRequested"].includes(current);
  const upto = CHAIN.indexOf(current);
  const steps = CHAIN.map((s, i) => ({ status: s, at: hist?.get(s) || null, done: terminal ? hist.has(s) : i <= upto, current: s === current }));
  if (terminal) steps.push({ status: current, at: hist?.get(current) || order?.updatedAt || null, done: true, current: true });
  return steps;
}

export default function TrackTimeline({ order }: { order: any }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const current = String(order?.status || "Pending");
  const steps = deriveSteps(order);
  const bad = ["Cancelled", "Returned", "Refunded"].includes(current);
  const label = (s: string) => (lang === "en" ? LABEL_EN[s] || s : statusLabel(s, lang));
  return (
    <div className="mt-4 rounded-2xl bg-purple-50/70 border border-purple-100 p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{L("অর্ডারের অবস্থা", "Order Status")}</p>
      <p className={`text-2xl font-black mt-1 ${bad ? "text-red-600" : current === "Delivered" ? "text-green-700" : "text-purple-700"}`}>
        {label(current)}
      </p>
      <ol className="mt-4 space-y-0">
        {steps.map((s: any, i: number) => {
          const Icon = ICONS[s.status] || Clock;
          const isBad = ["Cancelled", "Returned", "Refunded"].includes(s.status);
          return (
            <li key={s.status + i} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span className={`w-9 h-9 rounded-full grid place-items-center shrink-0 border-2 ${s.current ? (isBad ? "bg-red-600 border-red-600 text-white" : "grad border-transparent text-white") : s.done ? "bg-green-100 border-green-300 text-green-700" : "bg-white border-slate-200 text-slate-300"}`}>
                  {s.done && !s.current ? <Check size={17} aria-hidden="true" /> : <Icon size={17} aria-hidden="true" />}
                </span>
                {i < steps.length - 1 && <span className={`w-0.5 flex-1 min-h-6 ${s.done ? "bg-green-300" : "bg-slate-200"}`} />}
              </div>
              <div className="pb-5 min-w-0">
                <p className={`font-black text-sm ${s.current ? (isBad ? "text-red-600" : "text-purple-700") : s.done ? "text-slate-800" : "text-slate-400"}`}>{label(s.status)}</p>
                {s.at
                  ? <p className="text-xs text-slate-500">{fmtDateTime(s.at)}</p>
                  : s.current
                    ? <p className="text-xs text-slate-500">{L("এখন এই ধাপে আছে", "Order is at this step now")}</p>
                    : <p className="text-xs text-slate-400">{L("এখনো হয়নি", "Not yet")}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
