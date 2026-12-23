"use client";
// King: operator coupon abuse view — suspect customers (email/phone
// masked server-side), block/unblock, coupon usage table.
import { ShieldAlert } from "lucide-react";
import CouponAbuse from "@/components/CouponAbuse";
import { Reveal } from "@/components/Shell";
import { useLang } from "@/lib/i18n";

export default function OperatorCouponAbuse() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  return (
    <div className="mx-auto max-w-4xl">
      <Reveal>
        <h1 className="text-2xl sm:text-3xl font-black mb-1 flex items-center gap-2">
          <ShieldAlert size={26} strokeWidth={2.2} aria-hidden="true" className="text-red-600 shrink-0" />
          {L("কুপন অপব্যবহার", "Coupon Abuse")}
        </h1>
        <p className="text-sm text-slate-500 mb-4">
          {L("সন্দেহজনক কাস্টমার দেখুন, দরকার হলে ব্লক করুন। মোবাইল/ইমেইল **** থাকবে।",
            "Check suspect customers and block if needed. Phone/email stay masked ****.")}
        </p>
      </Reveal>
      <div className="bg-white rounded-3xl shadow-sm border border-slate-200/70 p-4 sm:p-5">
        <CouponAbuse />
      </div>
    </div>
  );
}
