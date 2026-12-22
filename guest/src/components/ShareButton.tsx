"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Share2, Link2, Check, X } from "lucide-react";
import { useLang } from "@/lib/i18n";

// King: product/shop link public share — name, price, picture preview (OG
// metadata) so nobody thinks scam. Web Share on phone, else WhatsApp /
// Facebook / copy-link menu. Canonical URL = current origin (Vercel or
// Render, whichever the customer is on) + path.
// King 2026-12-22: share menu was clipped at the left edge on mobile
// (absolute popover anchored to a left-side button). Menu is now a
// viewport-safe bottom sheet rendered in a portal — always fully visible.
export function shareUrl(path: string) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return origin + (path.startsWith("/") ? path : "/" + path);
}
export default function ShareButton({ title, text, path, big = false, compact = false }: { title: string; text: string; path: string; big?: boolean; compact?: boolean }) {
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
  async function onShare() {
    if (typeof navigator !== "undefined" && (navigator as any).share) {
      try { await (navigator as any).share({ title, text, url }); return; } catch { /* user cancelled / unsupported */ }
    }
    setOpen(true);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); }
    catch {
      const ta = document.createElement("textarea"); ta.value = url; document.body.appendChild(ta);
      ta.select(); try { document.execCommand("copy"); } catch {} ta.remove();
    }
    setCopied(true); setTimeout(() => { setCopied(false); setOpen(false); }, 1500);
  }
  const item = "flex w-full min-h-[52px] items-center gap-3 rounded-2xl px-4 py-3 text-left text-base font-bold";
  return (
    <span className="relative inline-flex shrink-0">
      <button type="button" onClick={onShare} aria-label={L("শেয়ার করুন", "Share")} aria-haspopup="dialog" aria-expanded={open}
        className={big
          ? "bg-green-600 text-white font-bold px-6 py-3 rounded-full inline-flex items-center gap-2"
          : compact ? "border-2 border-green-600 text-green-700 rounded-full w-11 h-11 grid place-items-center shrink-0" : "border-2 border-green-600 text-green-700 rounded-full px-3 min-h-11 text-[13px] sm:text-sm font-bold inline-flex items-center gap-1 shrink-0"}>
        <Share2 size={big ? 18 : 16} /> {!compact && L("শেয়ার", "Share")}
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[120]" role="dialog" aria-modal="true" aria-label={L("শেয়ার করুন", "Share")}>
          <button type="button" aria-label={L("বন্ধ করুন", "Close")} onClick={() => setOpen(false)}
            className="absolute inset-0 h-full w-full bg-black/50" />
          <div className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-md rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl dark:bg-neutral-900 sm:bottom-6 sm:rounded-3xl">
            <div className="mb-2 flex items-center justify-between gap-3 px-1">
              <p className="min-w-0 truncate text-base font-extrabold">{L("শেয়ার করুন", "Share")}</p>
              <button type="button" onClick={() => setOpen(false)} aria-label={L("বন্ধ করুন", "Close")}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-neutral-100 dark:bg-neutral-800">
                <X size={20} />
              </button>
            </div>
            <div className="flex flex-col gap-1">
              <a className={`${item} text-green-700 hover:bg-green-50 dark:hover:bg-green-950`} target="_blank" rel="noreferrer"
                onClick={() => setOpen(false)}
                href={`https://wa.me/?text=${encodeURIComponent(fullText)}`}>💬 WhatsApp</a>
              <a className={`${item} text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950`} target="_blank" rel="noreferrer"
                onClick={() => setOpen(false)}
                href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}>📘 Facebook</a>
              <button type="button" onClick={copy} className={`${item} hover:bg-purple-50 dark:hover:bg-purple-950`}>
                {copied ? <Check size={18} className="shrink-0 text-green-600" /> : <Link2 size={18} className="shrink-0" />}
                <span className="min-w-0 break-words">{copied ? L("লিংক কপি হয়েছে ✅", "Link copied ✅") : L("লিংক কপি করুন", "Copy link")}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </span>
  );
}
