// King 2026-12-28: instant navigation feedback (see client loading).
export default function Loading() {
  return (
    <div className="grid place-items-center py-24" role="status" aria-label="Loading">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 rounded-full border-4 border-emerald-200 border-t-emerald-700 animate-spin" />
        <p className="text-sm font-black text-emerald-700">Loading…</p>
      </div>
    </div>
  );
}
