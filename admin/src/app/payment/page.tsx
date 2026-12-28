"use client";
// King 2026-12-28: Admin panel-e Payment Method alada option (Menu -> Payment).
import { CreditCard } from "lucide-react";
import { Reveal } from "@/components/Shell";
import PaymentSettings from "@/components/PaymentSettings";
import { useLang } from "@/lib/i18n";

export default function AdminPayment() {
  const { lang } = useLang();
  const bn = lang === "bn";
  const L = (b: string, e: string) => (bn ? b : e);
  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Reveal>
        <h1 className="text-2xl sm:text-3xl font-black flex items-center gap-2"><CreditCard aria-hidden="true" /> {L("পেমেন্ট", "Payment")}</h1>
        <p className="text-sm text-slate-500 mt-2">
          {L("দোকানের Bangla QR ছবি আপলোড করুন। কাস্টমার চেকআউটে bKash / Bangla QR বেছে নিলে এই QR দেখবে, স্ক্যান করে পরিশোধ করবে। অর্ডার অপেক্ষমাণ/অপরিশোধিত থাকবে — টাকা পেয়েছেন কিনা যাচাই করে অর্ডার থেকে পরিশোধিত করবেন। অটোমেটিক পরিশোধিত হবে না।",
             "Upload the shop Bangla QR image. Customers choosing bKash / Bangla QR in checkout see this QR and pay by scanning. Orders stay Pending/Unpaid — verify the money arrived, then mark Paid from Orders. Never auto-Paid.")}
        </p>
      </Reveal>
      <PaymentSettings />
    </div>
  );
}
