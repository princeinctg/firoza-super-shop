"use client";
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
  useEffect(() => {
    api("/api/auth/me").then(d => setMe(d.user)).catch(() => {});
    api("/api/admin/orders?status=Pending")
      .then(d => setPending(Array.isArray(d.data) ? d.data.length : 0)).catch(() => {});
  }, []);
  const cards: [string, string, string][] = [
    ["🛍️", L("অর্ডার", "Orders"), "/orders"],
    ["📦", L("প্রোডাক্ট", "Products"), "/products"],
    ["👥", L("কাস্টমার", "Customers"), "/customers"],
    ["🧾", L("কাস্টমার হিসাব", "Customer Ledger"), "/ledger"],
    ["🗂️", L("ক্যাটাগরি", "Categories"), "/categories"],
    ["⏰", L("রিমাইন্ডার", "Reminders"), "/reminders"],
    ["🎯", L("মার্কেটিং", "Marketing"), "/marketing"],
  ];
  return (
    <div>
      <div className="grad text-white rounded-3xl shadow p-5 sm:p-7 mb-5">
        <p className="text-sm font-bold opacity-90">🧑‍💼 {L("অপারেটর প্যানেল", "Operator Panel")}</p>
        <h1 className="text-2xl sm:text-3xl font-black mt-1 break-words">
          {me ? `${L("স্বাগতম", "Welcome")}, ${me.name}` : L("স্বাগতম", "Welcome")}
        </h1>
        {me?.email && <p className="text-sm opacity-90 break-all mt-1">✉️ {me.email}</p>}
        {pending !== null && (
          <Link href="/orders" className="inline-block mt-4 bg-white text-purple-800 font-black px-5 py-2.5 rounded-full">
            🔔 {L(`অপেক্ষমাণ অর্ডার: ${pending}`, `Pending orders: ${pending}`)}
          </Link>
        )}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {cards.map(([icon, label, href]) => (
          <Link key={href} href={href}
            className="bg-white rounded-3xl shadow-sm p-5 text-center hover:shadow-md transition">
            <span className="text-3xl block mb-2">{icon}</span>
            <b className="block break-words">{label}</b>
          </Link>
        ))}
      </div>
      <div className="bg-amber-50 border border-amber-200 rounded-3xl p-5 text-sm font-bold text-amber-900 space-y-1.5">
        <p>🔒 {L("ড্যাশবোর্ড, স্টেটমেন্ট, সেটিংস ও কুপন শুধু অ্যাডমিনের জন্য।", "Dashboard, Statement, Settings and Coupons are admin-only.")}</p>
        <p>🔒 {L("কাস্টমারের তথ্য/হিসাব ডাউনলোড করা যাবে না। স্ক্রিনশট বা প্রিন্টের চেষ্টা হলে আপনার নাম ও ইমেইলসহ অ্যাডমিনকে জানানো হবে।",
          "Customer info/ledger cannot be downloaded. Screenshot or print attempts are reported to admin with your name and email.")}</p>
      </div>
    </div>
  );
}
