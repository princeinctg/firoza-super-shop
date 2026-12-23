"use client";
import {
  AlarmClock, BarChart3, Check, FolderOpen, Headset, History, Home, LayoutDashboard,
  LayoutGrid, Megaphone, Menu, NotebookText, Package, ReceiptText, Settings, ShieldCheck,
  ShoppingBag, Star, TicketPercent, TriangleAlert, Undo2, UserCog, UserRound, Users,
  Warehouse, type LucideIcon,
} from "lucide-react";

export type ColorIconKind =
  | "home" | "orders" | "products" | "customers" | "ledger" | "statement"
  | "categories" | "coupons" | "reviews" | "reminders" | "marketing"
  | "operators" | "profile" | "settings" | "menu" | "check" | "warning"
  | "receipt" | "support" | "dashboard" | "returns" | "inventory"
  | "activity" | "security";

const ICONS: Record<ColorIconKind, LucideIcon> = {
  home: Home,
  orders: ShoppingBag,
  products: Package,
  customers: Users,
  ledger: NotebookText,
  statement: BarChart3,
  categories: LayoutGrid,
  coupons: TicketPercent,
  reviews: Star,
  reminders: AlarmClock,
  marketing: Megaphone,
  operators: UserCog,
  profile: UserRound,
  settings: Settings,
  menu: Menu,
  check: Check,
  warning: TriangleAlert,
  receipt: ReceiptText,
  support: Headset,
  dashboard: LayoutDashboard,
  returns: Undo2,
  inventory: Warehouse,
  activity: History,
  security: ShieldCheck,
};

// Soft two-stop gradients keep the colourful admin identity while the glyph
// itself is a simple, crisp Lucide SVG stroke (no emoji, no image icon).
const GRADIENTS: Record<ColorIconKind, string> = {
  home: "from-amber-400 to-orange-600",
  orders: "from-pink-500 to-purple-700",
  products: "from-amber-500 to-blue-600",
  customers: "from-sky-500 to-pink-600",
  ledger: "from-indigo-500 to-amber-600",
  statement: "from-violet-600 to-cyan-600",
  categories: "from-amber-400 to-orange-600",
  coupons: "from-pink-600 to-violet-700",
  reviews: "from-amber-400 to-pink-600",
  reminders: "from-red-500 to-amber-600",
  marketing: "from-rose-500 to-blue-600",
  operators: "from-violet-600 to-cyan-600",
  profile: "from-blue-500 to-pink-600",
  settings: "from-slate-500 to-blue-700",
  menu: "from-violet-600 to-pink-600",
  check: "from-emerald-400 to-emerald-700",
  warning: "from-amber-400 to-red-600",
  receipt: "from-rose-500 to-violet-700",
  support: "from-cyan-500 to-violet-700",
  dashboard: "from-violet-600 to-pink-600",
  returns: "from-rose-500 to-red-600",
  inventory: "from-cyan-600 to-sky-600",
  activity: "from-purple-700 to-indigo-600",
  security: "from-emerald-600 to-teal-700",
};

export function iconKindForHref(href: string): ColorIconKind {
  if (href === "/" || href === "/operator") return "home";
  const key = href.replace(/^\//, "").split("/")[0];
  const map: Record<string, ColorIconKind> = {
    orders: "orders", products: "products", customers: "customers",
    ledger: "ledger", statement: "statement", categories: "categories",
    coupons: "coupons", "coupon-abuse": "coupons", reviews: "reviews", reminders: "reminders",
    marketing: "marketing", operators: "operators", profile: "profile",
    settings: "settings", support: "support", returns: "returns",
    inventory: "inventory", activity: "activity", security: "security",
  };
  return map[key] || "dashboard";
}

/** Simple beautiful code-SVG icon tile (Lucide) for nav, menu and cards. */
export default function ColorIcon({ kind, size = 52, className = "" }: {
  kind: ColorIconKind; size?: number; className?: string;
}) {
  const Icon = ICONS[kind] || FolderOpen;
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`inline-grid shrink-0 place-items-center rounded-[28%] bg-gradient-to-br ${GRADIENTS[kind]} text-white shadow-[0_5px_12px_rgba(76,29,149,0.25)] ${className}`}
    >
      <Icon size={Math.max(14, Math.round(size * 0.54))} strokeWidth={2.1} />
    </span>
  );
}
