"use client";
// King 2026-12-26: malik er purono phone e app first open e sada screen.
// Root cause: native WebView blank + SSR skeleton white-on-light, JS
// download/parse hote old phone e onek time lage. Ei splash SSR HTML-ei
// thake (inline style, CSS file lagbe na), hydration hole sore jay.
// Marker: FIROZA-BOOT-SPLASH-V1
import { useEffect, useState } from "react";
export default function BootSplash({ label }: { label: string }) {
  const [gone, setGone] = useState(false);
  const [fade, setFade] = useState(false);
  useEffect(() => {
    const a = setTimeout(() => setFade(true), 150);
    const b = setTimeout(() => setGone(true), 450);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, []);
  if (gone) return null;
  return (
    <div aria-label="Loading" style={{
      position: "fixed", inset: 0, zIndex: 9999, display: "flex",
      flexDirection: "column", alignItems: "center", justifyContent: "center",
      gap: 14, background: "linear-gradient(135deg,#4c1d95,#7c3aed 55%,#db2777)",
      color: "#fff", fontFamily: "system-ui,-apple-system,'Segoe UI',sans-serif",
      opacity: fade ? 0 : 1, transition: "opacity .3s ease",
      pointerEvents: fade ? "none" : "auto", textAlign: "center", padding: 24,
    }}>
      <style>{"@keyframes firozaBootSpin{to{transform:rotate(360deg)}}@keyframes firozaBootHint{to{opacity:1}}"}</style>
      <div style={{ width: 76, height: 76, borderRadius: 22, background: "rgba(255,255,255,.18)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 42, fontWeight: 900 }}>F</div>
      <div style={{ fontSize: 26, fontWeight: 900, letterSpacing: 1 }}>FIROZA</div>
      <div style={{ fontSize: 14, fontWeight: 700, opacity: .92 }}>{label}</div>
      <div style={{ width: 34, height: 34, borderRadius: "50%", border: "4px solid rgba(255,255,255,.35)", borderTopColor: "#fff", animation: "firozaBootSpin .8s linear infinite" }} />
      <div style={{ fontSize: 13, opacity: 0, animation: "firozaBootHint .5s ease 12s forwards" }}>
        Slow hole ektu wait koro… / Please wait, loading…
        <br /><a href="" style={{ color: "#fff", fontWeight: 800 }}>Reload</a>
      </div>
    </div>
  );
}
