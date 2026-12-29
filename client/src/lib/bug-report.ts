// King 2026-12-28: kono option bug hole Admin kache notification ashbe.
// Global JS error / unhandled rejection / failed API (5xx/network) ->
// POST /api/bug-report (server dedupes 1/error/hour, Admin-only).
// No PII/secrets: only error name/message (sanitized server-side),
// page path (no query), panel, browser/Android UA. Throttled client-side
// too, and the reporter itself can never throw or loop.
const PANEL = "customer-web";
const PROD_API = "https://firoza-api-backup.vercel.app";
function apiBase(): string {
  try {
    const host = window.location.hostname;
    if (["localhost", "127.0.0.1", "::1"].includes(host)) return "http://localhost:4000";
  } catch {}
  return PROD_API;
}
const sent = new Map<string, number>();
let sending = false;
export function reportBug(kind: string, message: string, detail = ""): void {
  try {
    if (typeof window === "undefined" || sending) return;
    const msg = String(message || "Unknown error").slice(0, 300);
    if (/ResizeObserver loop|Script error\.?$/i.test(msg)) return; // browser noise
    const page = window.location.pathname.slice(0, 160);
    const key = kind + "|" + page + "|" + msg.slice(0, 120);
    const now = Date.now();
    if (now - (sent.get(key) || 0) < 3600_000) return; // 1/hour per error
    let burst = 0; sent.forEach(t => { if (now - t < 60_000) burst++; }); if (burst >= 5) return; // burst cap
    sent.set(key, now);
    sending = true;
    const body = JSON.stringify({
      source: PANEL, kind, message: msg, detail: String(detail || "").slice(0, 400),
      page, userAgent: navigator.userAgent.slice(0, 200),
    });
    // keepalive so a crashing page still delivers; never awaited by UI.
    fetch(apiBase() + "/api/bug-report", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body, keepalive: true, cache: "no-store",
    }).catch(() => {}).finally(() => { sending = false; });
  } catch { sending = false; }
}
let networkCheckPending = false;
export function reportApiFailure(path: string, status: number | "network"): void {
  try {
    if (path.includes("/api/bug-report") || path.includes("/api/health")) return;
    if (status !== "network" && status < 500) return; // 4xx = user/validation, not bug
    if (status === "network") {
      // King 2026-12-29: deploy-er somoy ek muhurter network fail-e bug
      // spam na. Offline hole report na; 15s por health retry — API fire
      // ashle chup, tokhono down thakle tokhon report (server 24h dedupe).
      if (networkCheckPending) return;
      try { if (typeof navigator !== "undefined" && navigator.onLine === false) return; } catch {}
      networkCheckPending = true;
      setTimeout(() => {
        networkCheckPending = false;
        fetch(apiBase() + "/api/health", { cache: "no-store" })
          .then(r => { if (!r.ok) reportBug("api-network", `API network ${path.split("?")[0]}`, "option kaj kore nai — health retry-o fail"); })
          .catch(() => reportBug("api-network", `API network ${path.split("?")[0]}`, "option kaj kore nai — health retry-o fail"));
      }, 15_000);
      return;
    }
    reportBug("api-5xx", `API ${status} ${path.split("?")[0]}`, "option kaj kore nai");
  } catch {}
}
let installed = false;
export function installBugReporter(): void {
  try {
    if (installed || typeof window === "undefined") return;
    installed = true;
    window.addEventListener("error", (e: any) => {
      const m = e?.message || e?.error?.message || "";
      if (m) reportBug("js-error", m, e?.filename ? String(e.filename).split("/").pop() : "");
    });
    window.addEventListener("unhandledrejection", (e: any) => {
      const r = e?.reason;
      reportBug("unhandled-rejection", r?.message || String(r || "Unhandled rejection"));
    });
  } catch {}
}
