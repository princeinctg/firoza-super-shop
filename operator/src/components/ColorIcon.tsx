"use client";
import { useId } from "react";

export type ColorIconKind =
  | "home" | "orders" | "products" | "customers" | "ledger" | "statement"
  | "categories" | "coupons" | "reviews" | "reminders" | "marketing"
  | "operators" | "profile" | "settings" | "menu" | "check" | "warning"
  | "receipt" | "support" | "dashboard";

const PALETTES: Record<ColorIconKind, [string, string, string]> = {
  home: ["#fbbf24", "#f97316", "#dc2626"],
  orders: ["#f9a8d4", "#ec4899", "#7c3aed"],
  products: ["#fcd34d", "#d97706", "#2563eb"],
  customers: ["#93c5fd", "#3b82f6", "#ec4899"],
  ledger: ["#a5b4fc", "#6366f1", "#f59e0b"],
  statement: ["#fda4af", "#8b5cf6", "#06b6d4"],
  categories: ["#fde68a", "#f59e0b", "#f97316"],
  coupons: ["#f9a8d4", "#db2777", "#7c3aed"],
  reviews: ["#fde047", "#f59e0b", "#ec4899"],
  reminders: ["#fca5a5", "#ef4444", "#f59e0b"],
  marketing: ["#fda4af", "#ef4444", "#2563eb"],
  operators: ["#c4b5fd", "#7c3aed", "#06b6d4"],
  profile: ["#93c5fd", "#6366f1", "#ec4899"],
  settings: ["#cbd5e1", "#64748b", "#2563eb"],
  menu: ["#c4b5fd", "#7c3aed", "#ec4899"],
  check: ["#86efac", "#22c55e", "#059669"],
  warning: ["#fde047", "#f59e0b", "#dc2626"],
  receipt: ["#fecdd3", "#f43f5e", "#7c3aed"],
  support: ["#67e8f9", "#06b6d4", "#7c3aed"],
  dashboard: ["#c4b5fd", "#7c3aed", "#ec4899"],
};

export function iconKindForHref(href: string): ColorIconKind {
  if (href === "/" || href === "/operator") return "home";
  const key = href.replace(/^\//, "").split("/")[0];
  const map: Record<string, ColorIconKind> = {
    orders: "orders", products: "products", customers: "customers",
    ledger: "ledger", statement: "statement", categories: "categories",
    coupons: "coupons", "coupon-abuse": "coupons", reviews: "reviews", reminders: "reminders",
    marketing: "marketing", operators: "operators", profile: "profile",
    settings: "settings", support: "support",
  };
  return map[key] || "dashboard";
}

/** Local-only colorful 3D-style icon set (King screenshot direction).
 *  Pure inline SVG: no external image, no extra menu option is created here. */
export default function ColorIcon({ kind, size = 52, className = "" }: {
  kind: ColorIconKind; size?: number; className?: string;
}) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const a = `ci-a-${raw}`, b = `ci-b-${raw}`, c = `ci-c-${raw}`;
  const [c1, c2, c3] = PALETTES[kind];
  const A = `url(#${a})`, B = `url(#${b})`, C = `url(#${c})`;
  const body = (() => {
    switch (kind) {
      case "home": return (<>
        <path d="M8 31 32 10l24 21-5 5-4-3v20H17V33l-4 3z" fill={A}/>
        <path d="M17 53V33l15-13v33z" fill="#fff" opacity=".28"/>
        <rect x="27" y="39" width="10" height="14" rx="2" fill={C}/>
        <rect x="20" y="34" width="7" height="7" rx="1.5" fill="#fff"/><rect x="38" y="34" width="7" height="7" rx="1.5" fill="#fff"/>
      </>);
      case "orders": return (<>
        <path d="M14 22h27l3 32H11z" fill={A}/><path d="M38 27h12l3 27H39z" fill={C}/>
        <path d="M20 22c0-8 15-8 15 0" fill="none" stroke={c3} strokeWidth="4" strokeLinecap="round"/>
        <path d="M43 27c0-6 8-6 8 0" fill="none" stroke={c2} strokeWidth="3.5" strokeLinecap="round"/>
        <circle cx="21" cy="29" r="2.4" fill="#fff"/><circle cx="34" cy="29" r="2.4" fill="#fff"/>
        <path d="M17 40h20" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".75"/>
      </>);
      case "products": return (<>
        <path d="m32 8 22 11v26L32 56 10 45V19z" fill={A}/>
        <path d="m10 19 22 11 22-11-22-11z" fill="#fde68a"/>
        <path d="M32 30v26L10 45V19z" fill="#92400e" opacity=".18"/>
        <path d="M32 30v26l22-11V19z" fill="#fff" opacity=".16"/>
        <path d="M21 14l22 11M43 14 21 25" stroke="#b45309" strokeWidth="3" opacity=".55"/>
        <circle cx="47" cy="45" r="9" fill={C}/><path d="m43 45 3 3 6-7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>
      </>);
      case "customers": case "profile": case "operators": return (<>
        <circle cx="25" cy="24" r="11" fill="#fbbf24"/><path d="M7 54c2-12 10-18 18-18s16 6 18 18z" fill={A}/>
        <circle cx="43" cy="27" r="9" fill="#f9a8d4"/><path d="M31 54c1-10 7-15 13-15 6 0 11 5 13 15z" fill={C}/>
        <path d="M14 20c3-6 9-9 15-7-4 1-7 4-8 8z" fill="#78350f"/>
        {kind === "operators" && <><circle cx="50" cy="14" r="8" fill={B}/><circle cx="50" cy="14" r="3" fill="#fff"/></>}
      </>);
      case "ledger": case "receipt": return (<>
        <rect x="15" y="10" width="34" height="45" rx="5" fill={A}/>
        <rect x="20" y="17" width="24" height="33" rx="3" fill="#fff"/>
        <rect x="26" y="6" width="12" height="10" rx="3" fill={C}/>
        <path d="M25 27h14M25 34h14M25 41h9" stroke={c2} strokeWidth="3.5" strokeLinecap="round"/>
        <circle cx="45" cy="47" r="9" fill="#f59e0b"/><path d="m41 47 3 3 6-7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>
      </>);
      case "statement": case "dashboard": return (<>
        <rect x="10" y="12" width="44" height="42" rx="6" fill="#fff"/>
        <path d="M10 18a6 6 0 0 1 6-6h32a6 6 0 0 1 6 6v5H10z" fill={A}/>
        <rect x="17" y="38" width="7" height="10" rx="2" fill={C}/><rect x="28" y="32" width="7" height="16" rx="2" fill={B}/><rect x="39" y="26" width="7" height="22" rx="2" fill="#22c55e"/>
        <path d="m16 34 11-8 8 4 12-11" fill="none" stroke="#f59e0b" strokeWidth="3.5" strokeLinecap="round"/>
        <circle cx="47" cy="19" r="5" fill="#facc15"/>
      </>);
      case "categories": return (<>
        <path d="M7 20a5 5 0 0 1 5-5h13l5 7h22a5 5 0 0 1 5 5v4H7z" fill="#fbbf24"/>
        <path d="M5 28h54l-5 24a5 5 0 0 1-5 4H14a5 5 0 0 1-5-4z" fill={A}/>
        <path d="M5 28h54l-2 9H7z" fill="#fff" opacity=".3"/>
      </>);
      case "coupons": return (<>
        <path d="M8 20h48v9a7 7 0 0 0 0 14v9H8v-9a7 7 0 0 0 0-14z" fill={A}/>
        <path d="M38 22v28" stroke="#fff" strokeWidth="3" strokeDasharray="4 4"/>
        <text x="15" y="43" fontSize="22" fontWeight="900" fill="#fff">%</text>
        <circle cx="47" cy="36" r="5" fill="#fff" opacity=".9"/>
      </>);
      case "reviews": return (<>
        <path d="m32 7 7 16 17 2-13 12 4 17-15-9-15 9 4-17L8 25l17-2z" fill={A}/>
        <path d="M32 7v39l-15 9 4-17L8 25l17-2z" fill="#fff" opacity=".25"/>
      </>);
      case "reminders": return (<>
        <path d="M15 13 8 6M49 13l7-7" stroke={c2} strokeWidth="6" strokeLinecap="round"/>
        <circle cx="32" cy="35" r="21" fill={A}/><circle cx="32" cy="35" r="16" fill="#fff"/>
        <path d="M32 25v11l8 5" fill="none" stroke={c3} strokeWidth="4" strokeLinecap="round"/>
        <path d="m20 52-4 6M44 52l4 6" stroke={c2} strokeWidth="5" strokeLinecap="round"/>
      </>);
      case "marketing": return (<>
        <circle cx="29" cy="35" r="23" fill={A}/><circle cx="29" cy="35" r="16" fill="#fff"/>
        <circle cx="29" cy="35" r="9" fill={B}/><circle cx="29" cy="35" r="4" fill="#fff"/>
        <path d="M35 29 54 10" stroke="#334155" strokeWidth="5" strokeLinecap="round"/>
        <path d="M43 8h13v13l-7-4-6 4z" fill={C}/>
      </>);
      case "settings": return (<>
        <path d="M32 8l4 7 8-2 1 8 8 3-3 8 3 8-8 3-1 8-8-2-4 7-4-7-8 2-1-8-8-3 3-8-3-8 8-3 1-8 8 2z" fill={A}/>
        <circle cx="32" cy="32" r="11" fill="#fff"/><circle cx="32" cy="32" r="6" fill={C}/>
      </>);
      case "menu": return (<>
        <rect x="10" y="14" width="44" height="9" rx="4.5" fill={A}/>
        <rect x="10" y="28" width="44" height="9" rx="4.5" fill={B}/>
        <rect x="10" y="42" width="30" height="9" rx="4.5" fill={C}/>
      </>);
      case "check": return (<>
        <circle cx="32" cy="32" r="24" fill={A}/><circle cx="32" cy="32" r="19" fill="#fff" opacity=".22"/>
        <path d="m20 33 8 8 17-19" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/>
      </>);
      case "warning": return (<>
        <path d="M32 8 58 54H6z" fill={A}/><path d="M32 8v46H6z" fill="#fff" opacity=".22"/>
        <path d="M32 25v14" stroke="#7f1d1d" strokeWidth="6" strokeLinecap="round"/><circle cx="32" cy="46" r="3.5" fill="#7f1d1d"/>
      </>);
      case "support": return (<>
        <path d="M12 18h40a6 6 0 0 1 6 6v22a6 6 0 0 1-6 6H28l-13 8v-8h-3a6 6 0 0 1-6-6V24a6 6 0 0 1 6-6z" fill={A} transform="translate(-2 -4)"/>
        <circle cx="22" cy="30" r="3.5" fill="#fff"/><circle cx="33" cy="30" r="3.5" fill="#fff"/><circle cx="44" cy="30" r="3.5" fill="#fff"/>
      </>);
    }
  })();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-hidden="true"
      className={`shrink-0 drop-shadow-[0_5px_6px_rgba(76,29,149,0.25)] ${className}`}>
      <defs>
        <linearGradient id={a} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c1}/><stop offset="1" stopColor={c2}/>
        </linearGradient>
        <linearGradient id={b} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c2}/><stop offset="1" stopColor={c3}/>
        </linearGradient>
        <linearGradient id={c} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c3}/><stop offset="1" stopColor={c2}/>
        </linearGradient>
      </defs>
      <ellipse cx="32" cy="58" rx="20" ry="3.5" fill="#4c1d95" opacity=".14"/>
      {body}
      <ellipse cx="23" cy="16" rx="13" ry="6" fill="#fff" opacity=".18" transform="rotate(-18 23 16)"/>
    </svg>
  );
}
