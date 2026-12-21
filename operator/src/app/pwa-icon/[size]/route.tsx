import { ImageResponse } from "next/og";
// Firoza OPERATOR logo mark (separate from customer/admin): emerald/teal
// gradient, operator console card, headset over bold F, check badge.
export function GET(_req: Request, { params }: { params: { size: string } }) {
  const size = params.size === "512" ? 512 : 192;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "linear-gradient(135deg,#042f2e 0%,#065f46 42%,#0d9488 74%,#0891b2 100%)" }}>
        <svg width={size} height={size} viewBox="0 0 512 512">
          <circle cx="52" cy="34" r="155" fill="#5eead4" opacity="0.16" />
          <circle cx="478" cy="470" r="165" fill="#22d3ee" opacity="0.16" />
          <rect x="118" y="132" width="276" height="268" rx="44" fill="#ffffff" />
          <rect x="118" y="132" width="276" height="54" rx="27" fill="#ccfbf1" />
          <rect x="118" y="160" width="276" height="26" fill="#ccfbf1" />
          <circle cx="158" cy="159" r="10" fill="#f43f5e" /><circle cx="190" cy="159" r="10" fill="#f59e0b" /><circle cx="222" cy="159" r="10" fill="#10b981" />
          <path d="M176 252a80 80 0 0 1 160 0" fill="none" stroke="#0f766e" strokeWidth="24" strokeLinecap="round" />
          <rect x="152" y="238" width="42" height="78" rx="21" fill="#065f46" />
          <rect x="318" y="238" width="42" height="78" rx="21" fill="#065f46" />
          <rect x="164" y="254" width="18" height="46" rx="9" fill="#5eead4" />
          <rect x="330" y="254" width="18" height="46" rx="9" fill="#5eead4" />
          <path d="M338 316c0 30-24 46-58 48" fill="none" stroke="#0f766e" strokeWidth="15" strokeLinecap="round" />
          <circle cx="268" cy="365" r="17" fill="#2dd4bf" stroke="#ffffff" strokeWidth="5" />
          <rect x="222" y="232" width="36" height="128" rx="13" fill="#064e3b" />
          <rect x="222" y="232" width="96" height="36" rx="14" fill="#059669" />
          <rect x="222" y="288" width="74" height="32" rx="12" fill="#06b6d4" />
          <circle cx="382" cy="382" r="52" fill="#2dd4bf" stroke="#ffffff" strokeWidth="8" />
          <path d="M356 382l18 18 36-40" fill="none" stroke="#042f2e" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    ),
    { width: size, height: size }
  );
}
