"use client";
// King 2026-12-25: layout-level crash e Next raw "Application error"
// dekhaito, karon error.tsx layout er vitore thake, layout crash dhorte
// pare na. global-error root layout shoho sob dhore: chunk/network
// error hole ekbar auto-reload, onno hole Retry button.
// Marker: FIROZA-GLOBAL-ERROR-V1
import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const msg = String(error?.message || error?.name || "");
  const isChunk = /chunk|dynamically imported|loading css|failed to fetch|readablestream/i.test(msg);
  useEffect(() => {
    if (!isChunk) return;
    try {
      const last = Number(sessionStorage.getItem("firoza-global-error-reloaded-at") || 0);
      if (Date.now() - last < 30000) return;
      sessionStorage.setItem("firoza-global-error-reloaded-at", String(Date.now()));
    } catch {}
    const id = setTimeout(() => window.location.reload(), 600);
    return () => clearTimeout(id);
  }, [isChunk]);
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f5f3ff" }}>
        <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
          <div style={{ background: "#fff", borderRadius: 24, boxShadow: "0 10px 30px rgba(0,0,0,.12)", padding: 28, width: "100%", maxWidth: 420, textAlign: "center" }}>
            <p style={{ fontWeight: 900, fontSize: 18, margin: "0 0 8px" }}>Firoza Super Shop</p>
            <p style={{ fontSize: 14, color: "#64748b", margin: "0 0 16px" }}>
              {isChunk
                ? "Notun update esheche — page abar load hocche… / A new update arrived — reloading…"
                : "Kichu ekta problem hoise — abar try korun / Something went wrong — please try again"}
            </p>
            {msg ? <p data-error-detail="1" style={{ fontSize: 11, color: "#94a3b8", margin: "0 0 12px", wordBreak: "break-word" }}>{msg.slice(0, 180)}</p> : null}
            <button onClick={() => (isChunk ? window.location.reload() : reset())}
              style={{ background: "linear-gradient(135deg,#7c3aed,#db2777)", color: "#fff", fontWeight: 900, width: "100%", padding: "12px 0", borderRadius: 999, border: 0, fontSize: 16 }}>
              Abar try korun / Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
