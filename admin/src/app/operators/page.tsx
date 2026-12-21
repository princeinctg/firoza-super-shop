"use client";
// King: dedicated Operator Control page/menu for admin (was buried in Settings).
import { Reveal } from "@/components/Shell";
import OperatorControl from "@/components/OperatorControl";
import { useLang } from "@/lib/i18n";

export default function AdminOperatorControl() {
  const { lang } = useLang();
  const bn = lang === "bn";
  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <Reveal>
        <h1 className="text-2xl font-black">🧑‍💼 {bn ? "অপারেটর কন্ট্রোল" : "Operator Control"}</h1>
        <p className="text-sm text-slate-500 mt-1">{bn
          ? "অপারেটর তৈরি, তথ্য বদল, Block/Unblock ও মুছে ফেলা — সব এখান থেকে।"
          : "Create operators, edit their info, Block/Unblock and delete — all from here."}</p>
      </Reveal>
      <Reveal><OperatorControl /></Reveal>
    </div>
  );
}
