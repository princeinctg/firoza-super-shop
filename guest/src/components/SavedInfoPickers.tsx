"use client";
// King: label/area chip pickers — no overlay list, no free-text area.
import { useLang } from "@/lib/i18n";
import { Home, Building2, MapPin } from "lucide-react";

export const LABELS = ["Home", "Office", "Other"];
export const AREAS = ["Halishahar L Block", "Halishahar", "Other Area"];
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
export function AreaChips({ value, onChange, showCharge }: { value: string; onChange: (v: string) => void; showCharge?: boolean }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const label = (a: string) => a === "Halishahar L Block"
    ? L("হালিশহর এল ব্লক", a) + (showCharge ? L(" • ডেলিভারি ফ্রি", " • Free delivery") : "")
    : a === "Halishahar" ? L("হালিশহর", a) + (showCharge ? L(" • ডেলিভারি ৳৪০", " • Delivery ৳40") : "")
    : L("অন্য এলাকা", a) + (showCharge ? L(" • ডেলিভারি ৳৬০", " • Delivery ৳60") : "");
  return (
    <div className="min-w-0 space-y-2">
      <p className="text-xs font-bold text-slate-500">{L("এলাকা *", "Area *")}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={L("এলাকা", "Area")}>
        {AREAS.map(a => (
          <button type="button" key={a} aria-pressed={value === a} onClick={() => onChange(a)}
            className={`text-sm font-black px-3.5 py-2 rounded-full border-2 min-h-[44px] inline-flex items-center gap-1.5 ${value === a ? "border-purple-600 bg-purple-600 text-white" : "border-slate-200 bg-white text-slate-600"}`}><MapPin size={14} aria-hidden="true" />{label(a)}</button>
        ))}
      </div>
      {value && !AREAS.includes(value) && (
        <p className="text-xs text-amber-600">{L(`আগের এলাকা: ${value} — উপরে থেকে বেছে নিন`, `Previous area: ${value} — choose above`)}</p>
      )}
    </div>
  );
}

