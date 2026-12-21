import { ImageResponse } from "next/og";
// PWA icon generated at runtime (192/512 PNG) — purple-pink gradient, white F.
export function GET(_req: Request, { params }: { params: { size: string } }) {
  const size = params.size === "512" ? 512 : 192;
  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center",
        background: "linear-gradient(135deg,#6d28d9 0%,#2563eb 48%,#ec4899 100%)",
        color: "white", fontFamily: "sans-serif",
      }}>
        <div style={{ fontSize: size * 0.52, fontWeight: 900, lineHeight: 1 }}>F</div>
        <div style={{ fontSize: size * 0.11, fontWeight: 800, letterSpacing: size * 0.02 }}>FIROZA</div>
      </div>
    ),
    { width: size, height: size }
  );
}
