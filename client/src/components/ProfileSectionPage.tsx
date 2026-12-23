"use client";
// King: every profile option opens its OWN webpage section — no long
// collapse page. Back button returns to the profile menu.
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useLang } from "@/lib/i18n";
import SecuritySettings from "@/components/SecuritySettings";
import { AddressBookManager } from "@/components/SavedAddresses";

export default function ProfileSectionPage({ section }: {
  section: "password" | "face" | "twofa" | "address";
}) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const title = section === "password" ? L("পাসওয়ার্ড বদলান", "Change Password")
    : section === "face" ? L("Face দিয়ে যাচাই", "Face Check")
    : section === "twofa" ? L("ইমেইল কোড ও অথেনটিকেটর", "Email Code & Authenticator")
    : L("ডেলিভারি ঠিকানা", "Delivery Address");
  return (
    <div className="pt-6 pb-36 md:pb-24 max-w-3xl mx-auto w-full min-w-0">
      <Link href="/profile" className="inline-flex items-center gap-1.5 font-black text-purple-700">
        <ArrowLeft size={18} aria-hidden="true" />{L("প্রোফাইলে ফিরুন", "Back to Profile")}
      </Link>
      <h1 className="text-3xl font-black mt-3 mb-2">{title}</h1>
      {section === "address"
        ? <AddressBookManager />
        : <SecuritySettings section={section} />}
    </div>
  );
}
