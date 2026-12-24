"use client";
// King 2026-12-24 CDN brief: monitoring with REAL measured data only.
// Provider-wide bandwidth/cache totals are not available to the app, so
// this card measures a live sample from THIS browser (6 product pics via
// CDN vs direct Mongo/Render) and labels the scope honestly.
import { useState } from "react";
import { API } from "@/lib/api";
import { optimizedImage } from "@/lib/image";

export default function CdnStatus() {
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<any[]>([]);
  const [msg, setMsg] = useState("");

  async function measure(url: string) {
    const t0 = performance.now();
    const r = await fetch(url, { cache: "no-store" });
    const buf = await r.arrayBuffer();
    return { ok: r.ok, ms: Math.round(performance.now() - t0), kb: Math.round(buf.byteLength / 102.4) / 10, cache: r.headers.get("x-vercel-cache") || "—" };
  }

  async function run() {
    setBusy(true); setMsg(""); setRows([]);
    try {
      const d = await (await fetch(`${API}/api/products?limit=6`)).json();
      const imgs = (d?.data || []).map((p: any) => p.images?.[0]).filter(Boolean).slice(0, 6);
      const out: any[] = [];
      for (const src of imgs) {
        const cdn = await measure(optimizedImage(src, 480)).catch(() => ({ ok: false, ms: 0, kb: 0, cache: "fail" }));
        const direct = await measure(src).catch(() => ({ ok: false, ms: 0, kb: 0, cache: "fail" }));
        out.push({ cdn, direct });
        setRows([...out]);
      }
      const okRows = out.filter((r) => r.cdn.ok && r.direct.ok);
      if (okRows.length) {
        const avg = (f: (r: any) => number) => Math.round(okRows.reduce((a, r) => a + f(r), 0) / okRows.length);
        setMsg(`Sample avg (${okRows.length} pics, this device): CDN ${avg((r) => r.cdn.ms)}ms / ${avg((r) => r.cdn.kb * 10) / 10}KB vs Direct ${avg((r) => r.direct.ms)}ms / ${avg((r) => r.direct.kb * 10) / 10}KB. Provider total bandwidth/cache ratio app theke paoa jay na — eta measured sample, estimate na.`);
      } else setMsg("❌ Sample measure fail — net check kore abar try koro.");
    } catch (e: any) { setMsg("❌ " + (e?.message || "measure failed")); }
    setBusy(false);
  }

  return (
    <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
      <h2 className="font-black text-lg">🖼️ CDN Image Status</h2>
      <p className="text-sm text-slate-500">
        Product pics MongoDB te source thake, delivery hoy owner Vercel CDN diye (480/750/1080 width, WebP/AVIF, long cache).
        CDN fail hole pic auto MongoDB theke ashe. Niche button e real sample measure hobe.
      </p>
      <button type="button" disabled={busy} onClick={run}
        className="bg-purple-600 text-white font-bold rounded-xl px-4 py-2.5 disabled:opacity-50">
        {busy ? "Measure hocche…" : "CDN speed measure koro"}
      </button>
      {rows.length > 0 && (
        <div className="text-xs space-y-1">
          {rows.map((r, i) => (
            <p key={i}>Pic {i + 1}: CDN {r.cdn.ok ? `${r.cdn.ms}ms • ${r.cdn.kb}KB • cache ${r.cdn.cache}` : "❌ fail"} | Direct {r.direct.ok ? `${r.direct.ms}ms • ${r.direct.kb}KB` : "❌ fail"}</p>
          ))}
        </div>
      )}
      {msg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3">{msg}</p>}
    </div>
  );
}
