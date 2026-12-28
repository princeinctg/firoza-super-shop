// King 2026-12-28: "Button sob quickly kaj kore na" — navigation tap-e
// page ashar age screen faka thakto, tai button kaj kore na mone hoto.
// Ei loading screen tap-er sathe sathe dekhai; design/function same.
export default function Loading() {
  return (
    <div className="grid place-items-center py-24" role="status" aria-label="Loading">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 rounded-full border-4 border-purple-200 border-t-purple-700 animate-spin" />
        <p className="text-sm font-black text-purple-700">Loading…</p>
      </div>
    </div>
  );
}
