"use client";
import { useId } from "react";

export type ProfileIconKind = "orders" | "wishlist" | "security" | "face" | "twofa" | "address" | "logout";

const PALETTES: Record<ProfileIconKind, [string, string, string]> = {
  orders: ["#a78bfa", "#7c3aed", "#4f46e5"],
  wishlist: ["#fda4af", "#ec4899", "#be123c"],
  security: ["#7dd3fc", "#0284c7", "#1d4ed8"],
  face: ["#fcd34d", "#f59e0b", "#ea580c"],
  twofa: ["#6ee7b7", "#059669", "#0f766e"],
  address: ["#c4b5fd", "#8b5cf6", "#db2777"],
  logout: ["#fca5a5", "#ef4444", "#9f1239"],
};

/** Premium colorful 3D-style profile icons. Pure inline SVG, no emoji/external image. */
export default function ProfileIcon({ kind }: { kind: ProfileIconKind }) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const a = `pi-a-${raw}`, b = `pi-b-${raw}`, s = `pi-s-${raw}`;
  const [c1, c2, c3] = PALETTES[kind];
  const A = `url(#${a})`, B = `url(#${b})`;
  const glyph = (() => {
    switch (kind) {
      case "orders": return (<>
        <path d="M20 15h24l2 34-6-4-5 4-5-4-5 4-5-4-2-30z" fill="#fff"/>
        <path d="M20 15h24l.7 12H19.3z" fill={B}/>
        <path d="M25 34h14M25 40h10" stroke={c2} strokeWidth="3.4" strokeLinecap="round"/>
        <circle cx="41" cy="21" r="2.2" fill="#fff"/>
      </>);
      case "wishlist": return (<>
        <path d="M32 50S14 39 14 26c0-7 5-11 10-11 4 0 7 2 8 5 1-3 4-5 8-5 5 0 10 4 10 11 0 13-18 24-18 24z" fill="#fff"/>
        <path d="M32 50S14 39 14 26c0-7 5-11 10-11 4 0 7 2 8 5z" fill="#fff" opacity=".45"/>
        <ellipse cx="24" cy="23" rx="5" ry="3" fill={c1} opacity=".8" transform="rotate(-25 24 23)"/>
      </>);
      case "security": return (<>
        <path d="M32 11l17 6v13c0 12-7 20-17 24C22 50 15 42 15 30V17z" fill="#fff"/>
        <path d="M32 11v43C22 50 15 42 15 30V17z" fill={c1} opacity=".55"/>
        <rect x="24" y="29" width="16" height="13" rx="3" fill={B}/>
        <path d="M27 29v-4a5 5 0 0 1 10 0v4" fill="none" stroke={c3} strokeWidth="3.5"/>
        <circle cx="32" cy="35" r="2.4" fill="#fff"/>
      </>);
      case "face": return (<>
        <path d="M14 24v-6a4 4 0 0 1 4-4h6M40 14h6a4 4 0 0 1 4 4v6M50 40v6a4 4 0 0 1-4 4h-6M24 50h-6a4 4 0 0 1-4-4v-6" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round"/>
        <circle cx="32" cy="29" r="10" fill="#fff"/>
        <circle cx="28" cy="28" r="1.8" fill={c3}/><circle cx="36" cy="28" r="1.8" fill={c3}/>
        <path d="M27 34c3 3 7 3 10 0" fill="none" stroke={c3} strokeWidth="2.6" strokeLinecap="round"/>
        <path d="M22 47c2-5 6-7 10-7s8 2 10 7" fill="#fff"/>
      </>);
      case "twofa": return (<>
        <rect x="13" y="19" width="38" height="27" rx="5" fill="#fff"/>
        <path d="m15 22 17 13 17-13" fill="none" stroke={c2} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round"/>
        <circle cx="45" cy="43" r="9" fill={B} stroke="#fff" strokeWidth="2.5"/>
        <path d="m41 43 3 3 5-6" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
      </>);
      case "address": return (<>
        <path d="M20 48 14 18l12 5 12-5 12 5v30l-12-5-12 5z" fill="#fff" opacity=".92"/>
        <path d="M26 23v25M38 18v25" stroke={c1} strokeWidth="2.6"/>
        <path d="M32 13c7 0 12 5 12 12 0 9-12 20-12 20S20 34 20 25c0-7 5-12 12-12z" fill={B} stroke="#fff" strokeWidth="2.5"/>
        <circle cx="32" cy="25" r="5" fill="#fff"/>
      </>);
      case "logout": return (<>
        <path d="M18 13h18a4 4 0 0 1 4 4v30a4 4 0 0 1-4 4H18z" fill="#fff"/>
        <path d="M18 13h9v38h-9z" fill={c1} opacity=".6"/>
        <circle cx="35" cy="32" r="2.3" fill={c3}/>
        <path d="M27 32h17M39 25l7 7-7 7" fill="none" stroke="#fff" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M27 32h17M39 25l7 7-7 7" fill="none" stroke={c3} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
      </>);
    }
  })();
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 shrink-0 drop-shadow-[0_6px_8px_rgba(76,29,149,0.28)]" role="img" aria-hidden="true">
      <defs>
        <linearGradient id={a} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c1}/><stop offset=".55" stopColor={c2}/><stop offset="1" stopColor={c3}/>
        </linearGradient>
        <linearGradient id={b} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c2}/><stop offset="1" stopColor={c3}/>
        </linearGradient>
        <linearGradient id={s} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".5"/><stop offset="1" stopColor="#fff" stopOpacity="0"/>
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="58" height="58" rx="16" fill={A}/>
      <rect x="3" y="3" width="58" height="29" rx="16" fill={`url(#${s})`}/>
      <rect x="3.8" y="3.8" width="56.4" height="56.4" rx="15.2" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.6"/>
      {glyph}
      <ellipse cx="22" cy="13" rx="13" ry="5" fill="#fff" opacity=".22" transform="rotate(-16 22 13)"/>
    </svg>
  );
}
