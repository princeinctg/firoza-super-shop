import { ImageResponse } from "next/og";
// Firoza Super Shop logo mark generated as PNG for PWA/apple icons:
// gradient squircle, white shopping bag, bold F, turquoise (firoza) gem.
export function GET(_req: Request, { params }: { params: { size: string } }) {
  const size = params.size === "512" ? 512 : 192;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "linear-gradient(135deg,#5b21b6 0%,#2563eb 42%,#0ea5b7 72%,#ec4899 100%)" }}>
        <svg width={size} height={size} viewBox="0 0 512 512">
          <circle cx="62" cy="48" r="150" fill="#ffffff" opacity="0.14" />
          <circle cx="470" cy="62" r="118" fill="#67e8f9" opacity="0.2" />
          <circle cx="478" cy="468" r="150" fill="#ffffff" opacity="0.13" />
          <path d="M122 124l7 20 20 7-20 7-7 20-7-20-20-7 20-7zM405 135l5 15 15 5-15 5-5 15-5-15-15-5 15-5zM398 370l4 12 12 4-12 4-4 12-4-12-12-4 12-4z" fill="#ffffff" />
          <path d="M196 176a60 60 0 0 1 120 0" fill="none" stroke="#67e8f9" strokeWidth="25" />
          <path d="M196 176a60 60 0 0 1 120 0" fill="none" stroke="#ffffff" strokeWidth="15" />
          <rect x="142" y="168" width="228" height="250" rx="36" fill="#ffffff" />
          <rect x="142" y="168" width="228" height="42" rx="21" fill="#ede9fe" />
          <rect x="142" y="190" width="228" height="20" fill="#ede9fe" />
          <circle cx="202" cy="189" r="13" fill="#7c3aed" /><circle cx="202" cy="189" r="5" fill="#ffffff" />
          <circle cx="310" cy="189" r="13" fill="#7c3aed" /><circle cx="310" cy="189" r="5" fill="#ffffff" />
          <rect x="202" y="228" width="40" height="158" rx="14" fill="#6d28d9" />
          <rect x="202" y="228" width="132" height="40" rx="15" fill="#7c3aed" />
          <rect x="202" y="295" width="104" height="36" rx="14" fill="#db2777" />
          <path d="M346 214l30 28-13 38h-34l-13-38z" fill="#14b8a6" stroke="#ffffff" strokeWidth="6" />
          <path d="M346 214l30 28h-60z" fill="#67e8f9" />
          <path d="M316 242h60M346 214v66" stroke="#ecfeff" strokeWidth="4" />
        </svg>
      </div>
    ),
    { width: size, height: size }
  );
}
