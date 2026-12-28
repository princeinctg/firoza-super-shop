"use client";
// King 2026-12-24: Admin login-er por "Application error: a client-side
// exception" dekhacchilo, reload-e dashboard thik. Root cause class:
// deploy flip-er somoy purano page notun chunk khuje na peye crash
// (ChunkLoadError / dynamic import fail), ar kono error boundary chilo
// na bole Next raw application error dekhay. Ekhon: chunk error hole
// ekbar auto-reload (loop guard shoho), onno error hole Retry button.
import { useEffect } from "react";
import { reportBug } from "@/lib/bug-report";

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const msg = String(error?.message || error?.name || "");
  const isChunk = /chunk|dynamically imported|loading css|failed to fetch/i.test(msg);
  useEffect(() => {
    if (!isChunk) reportBug("react-boundary", msg || "Page crash");
    if (!isChunk) return;
    try {
      const last = Number(sessionStorage.getItem("firoza-admin-error-reloaded-at") || 0);
      if (Date.now() - last < 30000) return;
      sessionStorage.setItem("firoza-admin-error-reloaded-at", String(Date.now()));
    } catch {}
    const id = setTimeout(() => window.location.reload(), 600);
    return () => clearTimeout(id);
  }, [isChunk]);
  return (
    <div className="min-h-screen grid place-items-center p-4">
      <div role="alert" className="bg-white rounded-3xl shadow-xl p-7 w-full max-w-md text-center space-y-3">
        <h1 className="font-black text-lg">Firoza Super Shop Admin</h1>
        <p className="text-sm text-slate-500">
          {isChunk
            ? "Notun update esheche — page abar load hocche… / A new update arrived — reloading…"
            : "Kichu ekta problem hoise — abar try korun / Something went wrong — please try again"}
        </p>
        <button onClick={() => (isChunk ? window.location.reload() : reset())}
          className="grad text-white font-black w-full min-h-[48px] py-3 rounded-full">
          Abar try korun / Try again
        </button>
        {/* FIROZA-ADMIN-ERROR-BOUNDARY-V1 */}
      </div>
    </div>
  );
}
