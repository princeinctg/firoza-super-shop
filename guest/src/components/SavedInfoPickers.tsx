"use client";
// King: label/area chip pickers — no overlay list, no free-text area.
import { useLang } from "@/lib/i18n";
import { Home, Building2, MapPin } from "lucide-react";

export const LABELS = ["Home", "Office", "Other"];
export function LabelChips({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const isOther = value !== "Home" && value !== "Office";
  const chip = (active: boolean) =>
    `text-sm font-black px-4 py-2 rounded-full border-2 min-h-[44px] inline-flex items-center gap-1.5 ${active ? "border-purple-600 bg-purple-600 text-white" : "border-slate-200 bg-white text-slate-600"}`;
  return (
    <div className="min-w-0 space-y-2">
      <p className="text-xs font-bold text-slate-500">{L("তথ্যের নাম", "Info label")}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={L("তথ্যের নাম", "Info label")}>
        <button type="button" aria-pressed={value === "Home"} onClick={() => onChange("Home")} className={chip(value === "Home")}><Home size={15} aria-hidden="true" />{L("বাসা", "Home")}</button>
        <button type="button" aria-pressed={value === "Office"} onClick={() => onChange("Office")} className={chip(value === "Office")}><Building2 size={15} aria-hidden="true" />{L("অফিস", "Office")}</button>
        <button type="button" aria-pressed={isOther} onClick={() => onChange("Other")} className={chip(isOther)}><MapPin size={15} aria-hidden="true" />{L("অন্য", "Other")}</button>
      </div>
      {isOther && (
        <input placeholder={L("নিজের নাম লিখুন (যেমন: মামার বাসা)", "Custom name (e.g. Uncle's house)")}
          value={value === "Other" ? "" : value}
          onChange={e => onChange(e.target.value.trim() ? e.target.value : "Other")}
          className="w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white min-w-0" />
      )}
    </div>
  );
}

