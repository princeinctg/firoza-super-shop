import { ImageResponse } from "next/og";
// Firoza Super Shop ADMIN logo mark generated as PNG for PWA/apple icons:
// dark navy/purple squircle, gold crown + shield, bold F (separate from the
// colourful customer shopping-bag logo).
export function GET(_req: Request, { params }: { params: { size: string } }) {
  const size = params.size === "512" ? 512 : 192;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "linear-gradient(135deg,#020617 0%,#1e1b4b 45%,#4c1d95 78%,#701a3d 100%)" }}>
        <svg width={size} height={size} viewBox="0 0 512 512">
          <circle cx="52" cy="34" r="150" fill="#818cf8" opacity="0.16" />
          <circle cx="478" cy="470" r="160" fill="#ec4899" opacity="0.14" />
          <path d="M92 402l5 14 14 5-14 5-5 14-5-14-14-5 14-5zM424 96l5 14 14 5-14 5-5 14-5-14-14-5 14-5z" fill="#fde68a" opacity="0.9" />
          <path d="M256 108l118 40v104c0 92-50 154-118 190-68-36-118-98-118-190V148z" fill="#3b1d8f" stroke="#f59e0b" strokeWidth="11" strokeLinejoin="round" />
          <path d="M256 130l96 33v90c0 76-40 128-96 158-56-30-96-82-96-158v-90z" fill="none" stroke="#fde68a" strokeOpacity="0.45" strokeWidth="4" strokeLinejoin="round" />
          <path d="M196 196l14-52 34 34 12-58 12 58 34-34 14 52z" fill="#f59e0b" stroke="#fff7ed" strokeWidth="5" strokeLinejoin="round" />
          <rect x="196" y="196" width="120" height="18" rx="9" fill="#f59e0b" stroke="#fff7ed" strokeWidth="4" />
          <circle cx="210" cy="138" r="9" fill="#fde68a" />
          <circle cx="256" cy="112" r="10" fill="#fde68a" />
          <circle cx="302" cy="138" r="9" fill="#fde68a" />
          <rect x="222" y="238" width="34" height="118" rx="12" fill="#ffffff" />
          <rect x="222" y="238" width="92" height="34" rx="13" fill="#ffffff" />
          <rect x="222" y="292" width="70" height="30" rx="12" fill="#f59e0b" />
          <rect x="330" y="322" width="17" height="34" rx="6" fill="#2dd4bf" />
          <rect x="354" y="302" width="17" height="54" rx="6" fill="#38bdf8" />
        </svg>
      </div>
    ),
    { width: size, height: size }
  );
}
