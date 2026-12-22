"use client";
import { useEffect, useRef, useState } from "react";
import { Share2, Link2, Check } from "lucide-react";
import { useLang } from "@/lib/i18n";

// King: product/shop link public share — name, price, picture preview (OG
// metadata) so nobody thinks scam. Web Share on phone, else WhatsApp /
// Facebook / copy-link menu. Canonical URL = current origin (Vercel or
// Render, whichever the customer is on) + path.
export function shareUrl(path: string) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return origin + (path.startsWith("/") ? path : "/" + path);
}
export default function ShareButton({ title, text, path, big = false, compact = false }: { title: string; text: string; path: string; big?: boolean; compact?: boolean }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (!open) return; const close = (e: any) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); }; const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); document.addEventListener("mousedown", close); document.addEventListener("keydown", esc); return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); }; }, [open]);
  const url = shareUrl(path);
  const fullText = `${text}\n${url}`;
  async function onShare() {
    if (typeof navigator !== "undefined" && (navigator as any).share) {
      try { await (navigator as any).share({ title, text, url }); return; } catch { /* user cancelled / unsupported */ }
    }
    setOpen(o => !o);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); }
    catch {
      const ta = document.createElement("textarea"); ta.value = url; document.body.appendChild(ta);
      ta.select(); try { document.execCommand("copy"); } catch {} ta.remove();
    }
    setCopied(true); setTimeout(() => { setCopied(false); setOpen(false); }, 1500);
  }
  return (
    <span ref={wrapRef} className="relative inline-flex shrink-0">
      <button type="button" onClick={onShare} aria-label={L("শেয়ার করুন", "Share")}
        className={big
          ? "bg-green-600 text-white font-bold px-6 py-3 rounded-full inline-flex items-center gap-2"
          : compact ? "border-2 border-green-600 text-green-700 rounded-full w-11 h-11 grid place-items-center shrink-0" : "border-2 border-green-600 text-green-700 rounded-full px-3 min-h-11 text-[13px] sm:text-sm font-bold inline-flex items-center gap-1 shrink-0"}>
        <Share2 size={big ? 18 : 16} /> {!compact && L("শেয়ার", "Share")}
      </button>
      {open && (
        <span className="absolute bottom-full mb-2 right-0 z-40 bg-white shadow-xl border rounded-2xl p-2 flex flex-col gap-1 w-[190px] max-w-[calc(100vw-2rem)] text-sm font-bold">
          <a className="px-3 py-2 rounded-xl hover:bg-green-50 text-green-700" target="_blank" rel="noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(fullText)}`}>💬 WhatsApp</a>
          <a className="px-3 py-2 rounded-xl hover:bg-blue-50 text-blue-700" target="_blank" rel="noreferrer"
            href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}>📘 Facebook</a>
          <button type="button" onClick={copy} className="px-3 py-2 rounded-xl hover:bg-purple-50 text-left inline-flex items-center gap-2">
            {copied ? <Check size={15} className="text-green-600" /> : <Link2 size={15} />}
            {copied ? L("লিংক কপি হয়েছে ✅", "Link copied ✅") : L("লিংক কপি করুন", "Copy link")}
          </button>
        </span>
      )}
    </span>
  );
}
