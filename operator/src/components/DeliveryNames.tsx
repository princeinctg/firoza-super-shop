"use client";
import { fmtDate } from "@/lib/api";
import { useLang } from "@/lib/i18n";

// King 2026-12-24: delivery names serial-wise (1, 2, 3…) — latest first,
// clean aligned rows with order count + last order date.
export function DeliveryNames({ names, accountName }: { names?: any[]; accountName?: string }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  if (!names?.length) return null;
  return (
    <div className="mt-1.5 w-full rounded-2xl border border-purple-100 bg-purple-50/70 p-2.5 text-left">
      <p className="text-xs font-black uppercase tracking-wide text-purple-700">
        {L("ডেলিভারি নাম", "Delivery names")} ({names.length})
        {accountName ? <span className="normal-case tracking-normal text-slate-500"> — {L("অ্যাকাউন্ট", "Account")}: {accountName}</span> : null}
      </p>
      <ol className="mt-1.5 space-y-1">
        {names.map((x: any, i: number) => (
          <li key={`${x.name}-${i}`} className="flex items-center gap-2 rounded-xl bg-white px-2.5 py-1.5 shadow-sm">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-purple-600 text-xs font-black text-white">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <b className="block break-words text-sm leading-snug text-slate-900">{x.name}</b>
              <span className="block text-xs font-semibold text-slate-500">
                {x.count} {L("অর্ডার", x.count === 1 ? "order" : "orders")}
                {x.lastOrderAt ? ` • ${L("শেষ অর্ডার", "Last order")}: ${fmtDate(x.lastOrderAt)}` : ""}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
