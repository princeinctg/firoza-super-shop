"use client";
import { useEffect, useRef, useState } from "react";
import { isOperator } from "@/lib/api";
import { useLang } from "@/lib/i18n";

// King: admin can copy a customer/operator number with one tap.
// Operator never sees this button (their numbers stay masked **** on the
// server, so there is nothing full to copy anyway).
export function CopyNumber({ phone, compact = false }: { phone?: string | null; compact?: boolean }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [state, setState] = useState<"idle" | "done" | "fail">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const value = String(phone || "").trim();
  if (!value || value.includes("*") || isOperator()) return null;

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

  return (
    <button type="button" onClick={copy}
      aria-label={L(`নম্বর কপি করুন ${value}`, `Copy number ${value}`)}
      title={L("এক চাপে নম্বর কপি", "Tap to copy number")}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-black transition active:scale-95 ${
        compact ? "px-2.5 py-1 text-[11px]" : "px-3.5 py-2 text-xs"
      } ${state === "done" ? "bg-green-600 text-white" : state === "fail" ? "bg-red-600 text-white" : "bg-purple-100 text-purple-700 hover:bg-purple-200"}`}>
      {state === "done" ? `✅ ${L("কপি হয়েছে", "Copied")}` : state === "fail" ? `⚠️ ${L("আবার চাপুন", "Tap again")}` : `📋 ${L("নম্বর কপি", "Copy number")}`}
    </button>
  );
}
