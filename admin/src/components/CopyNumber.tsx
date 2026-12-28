"use client";
import { Check, Copy, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isOperator } from "@/lib/api";
import { useLang } from "@/lib/i18n";

// King: admin can copy a customer/operator number or a customer email with
// one tap. Operator never sees these buttons (their numbers/emails stay
// masked **** on the server, so there is nothing full to copy anyway).
function CopyValue({ value: raw, compact = false, kind }: { value?: string | null; compact?: boolean; kind: "number" | "email" }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [state, setState] = useState<"idle" | "done" | "fail">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const value = String(raw || "").trim();
  if (!value || value.includes("*") || isOperator()) return null;
  if (kind === "email" && !value.includes("@")) return null;

  const copy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      // Fallback for WebView / older browsers without clipboard permission.
      try {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, value.length);
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch { ok = false; }
    }
    setState(ok ? "done" : "fail");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  };

  const label = kind === "email" ? L("ইমেইল কপি", "Copy email") : L("নম্বর কপি", "Copy number");
  return (
    <button type="button" onClick={copy}
      aria-label={kind === "email" ? L(`ইমেইল কপি করুন ${value}`, `Copy email ${value}`) : L(`নম্বর কপি করুন ${value}`, `Copy number ${value}`)}
      title={kind === "email" ? L("এক চাপে ইমেইল কপি", "Tap to copy email") : L("এক চাপে নম্বর কপি", "Tap to copy number")}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-black transition active:scale-95 ${
        compact ? "min-h-[36px] px-3 py-1.5 text-xs" : "min-h-[40px] px-3.5 py-2 text-xs"
      } ${state === "done" ? "bg-green-700 text-white" : state === "fail" ? "bg-red-600 text-white" : "bg-purple-100 text-purple-700 hover:bg-purple-200"}`}>
      {state === "done" ? <><Check size={14} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" />{L("কপি হয়েছে", "Copied")}</> : state === "fail" ? <><TriangleAlert size={14} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" />{L("আবার চাপুন", "Tap again")}</> : <><Copy size={14} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" />{label}</>}
    </button>
  );
}

export function CopyNumber({ phone, compact = false }: { phone?: string | null; compact?: boolean }) {
  return <CopyValue value={phone} compact={compact} kind="number" />;
}

export function CopyEmail({ email, compact = false }: { email?: string | null; compact?: boolean }) {
  return <CopyValue value={email} compact={compact} kind="email" />;
}
