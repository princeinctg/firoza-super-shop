"use client";
// King: every security option opens its OWN webpage section.
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useLang } from "@/lib/i18n";
import SecuritySettings from "@/components/SecuritySettings";

export default function SecuritySectionPage({ section }: {
  section: "password" | "face" | "twofa";
}) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const title = section === "password" ? L("পাসওয়ার্ড বদলান", "Change Password")
    : section === "face" ? L("Face দিয়ে যাচাই", "Face Check")
    : L("ইমেইল কোড ও অথেনটিকেটর", "Email Code & Authenticator");
  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/security" className="inline-flex items-center gap-1.5 font-black text-purple-700">
        <ArrowLeft size={18} aria-hidden="true" />{L("নিরাপত্তায় ফিরুন", "Back to Security")}
      </Link>
      <h1 className="text-2xl sm:text-3xl font-black mt-3">{title}</h1>
      <SecuritySettings section={section} />
    </div>
  );
}
