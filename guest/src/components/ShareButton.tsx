"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Share2, Link2, Check, X } from "lucide-react";
import { useLang } from "@/lib/i18n";

// King: product/shop link public share — name, price, picture preview (OG
// metadata) so nobody thinks scam. Canonical URL = current origin (Vercel
// or Render, whichever the customer is on) + path.
// King 2026-12-22: share menu was clipped at the left edge on mobile
// (absolute popover anchored to a left-side button) — viewport-safe
// bottom sheet in a portal, always fully visible.
// King 2026-12-23 template: centered bottom sheet, drag handle, product
// title, WhatsApp / Facebook / Copy Link 3-column tiles, link preview
// box with Copy. Sheet always opens (no native-share shortcut hiding it).
export function shareUrl(path: string) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return origin + (path.startsWith("/") ? path : "/" + path);
}
export default function ShareButton({ title, text, path, big = false, compact = false, floating = false }: { title: string; text: string; path: string; big?: boolean; compact?: boolean; floating?: boolean }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = prevOverflow; };
  }, [open]);
  const url = shareUrl(path);
  const fullText = `${text}\n${url}`;
  async function copy() {
    try { await navigator.clipboard.writeText(url); }
    catch {
      const ta = document.createElement("textarea"); ta.value = url; document.body.appendChild(ta);
      ta.select(); try { document.execCommand("copy"); } catch {} ta.remove();
    }
    setCopied(true); setTimeout(() => { setCopied(false); setOpen(false); }, 1400);
  }
  const tile = "flex flex-col items-center gap-2 rounded-2xl border p-3 transition active:scale-95";
  const tileIcon = "grid h-11 w-11 place-items-center rounded-full text-white shadow-sm";
  return (
    <span className="relative inline-flex shrink-0">
      <button type="button" onClick={() => setOpen(true)} aria-label={L("শেয়ার করুন", "Share")} aria-haspopup="dialog" aria-expanded={open}
        className={big
          ? "bg-green-600 text-white font-bold px-6 py-3 rounded-full inline-flex items-center gap-2"
          : floating ? "grid h-10 w-10 place-items-center rounded-full border border-slate-200/70 bg-white/90 text-slate-700 shadow-sm backdrop-blur-md transition hover:text-purple-700 active:scale-90 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-200"
          : compact ? "border-2 border-green-600 bg-white text-green-700 rounded-full w-11 h-11 grid place-items-center shrink-0" : "border-2 border-green-600 text-green-700 rounded-full px-3 min-h-11 text-[13px] sm:text-sm font-bold inline-flex items-center gap-1 shrink-0"}>
        <Share2 size={big ? 18 : 16} /> {!compact && !floating && L("শেয়ার", "Share")}
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[120]" role="dialog" aria-modal="true" aria-label={L("পণ্য শেয়ার করুন", "Share Product")}>
          <button type="button" aria-label={L("বন্ধ করুন", "Close")} onClick={() => setOpen(false)}
            className="absolute inset-0 h-full w-full bg-black/50 backdrop-blur-[2px]" />
          <div className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-md rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl dark:bg-neutral-900 sm:bottom-6 sm:rounded-3xl">
            <div aria-hidden="true" className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-600" />
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-extrabold">{L("পণ্য শেয়ার করুন", "Share Product")}</h3>
                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{title}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label={L("বন্ধ করুন", "Close")}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-neutral-100 dark:bg-neutral-800">
                <X size={18} />
              </button>
            </div>
            <div className="mb-5 grid grid-cols-3 gap-3">
              <a className={`${tile} border-emerald-200/70 bg-emerald-50 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40`} target="_blank" rel="noreferrer"
                onClick={() => setOpen(false)} href={`https://wa.me/?text=${encodeURIComponent(fullText)}`}>
                <span className={`${tileIcon} bg-emerald-500`} aria-hidden="true">💬</span>
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">WhatsApp</span>
              </a>
              <a className={`${tile} border-blue-200/70 bg-blue-50 hover:bg-blue-100 dark:border-blue-800/60 dark:bg-blue-950/40`} target="_blank" rel="noreferrer"
                onClick={() => setOpen(false)} href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}>
                <span className={`${tileIcon} bg-blue-600`} aria-hidden="true">📘</span>
                <span className="text-xs font-bold text-blue-700 dark:text-blue-300">Facebook</span>
              </a>
              <button type="button" onClick={copy} className={`${tile} border-purple-200/70 bg-purple-50 hover:bg-purple-100 dark:border-purple-800/60 dark:bg-purple-950/40`}>
                <span className={`${tileIcon} grad`} aria-hidden="true">{copied ? <Check size={18} /> : <Link2 size={18} />}</span>
                <span className="text-xs font-bold text-purple-700 dark:text-purple-300">{copied ? L("কপি হয়েছে ✅", "Copied ✅") : L("লিংক কপি", "Copy Link")}</span>
              </button>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200/70 bg-slate-100 p-2.5 dark:border-slate-700 dark:bg-slate-800/70">
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-600 dark:text-slate-300">{url}</span>
              <button type="button" onClick={copy} className="shrink-0 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-purple-700">
                {copied ? L("হয়েছে ✅", "Copied ✅") : L("কপি", "Copy")}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </span>
  );
}
