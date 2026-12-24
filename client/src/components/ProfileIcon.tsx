"use client";
import { Heart, Lock, LogOut, MailCheck, MapPin, Package, ScanFace, ShoppingBag } from "lucide-react";

export type ProfileIconKind = "orders" | "track" | "wishlist" | "security" | "face" | "twofa" | "address" | "logout";

const ICONS = {
  orders: ShoppingBag,
  track: Package,
  wishlist: Heart,
  security: Lock,
  face: ScanFace,
  twofa: MailCheck,
  address: MapPin,
  logout: LogOut,
};

const STYLES: Record<ProfileIconKind, string> = {
  orders: "bg-purple-100 text-purple-700",
  track: "bg-cyan-100 text-cyan-700",
  wishlist: "bg-pink-100 text-pink-600",
  security: "bg-blue-100 text-blue-700",
  face: "bg-amber-100 text-amber-700",
  twofa: "bg-emerald-100 text-emerald-700",
  address: "bg-violet-100 text-violet-700",
  logout: "bg-red-100 text-red-600",
};

/** Simple, clear profile icons that anyone can understand at a glance. */
export default function ProfileIcon({ kind }: { kind: ProfileIconKind }) {
  const Icon = ICONS[kind];
  return (
    <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${STYLES[kind]}`} aria-hidden="true">
      <Icon className="h-5 w-5" strokeWidth={2.2} />
    </span>
  );
}
