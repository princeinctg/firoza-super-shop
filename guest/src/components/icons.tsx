"use client";
// Code SVG icons (Lucide) for category / notification slots that used to
// render emoji strings stored on the category or picked per category.
// The stored emoji is never shown: the icon is chosen from the slug/name
// (categories) or notification category, so admin-entered emoji and the
// offline fallback data cannot leak emoji back into menus or cards.
import {
  Baby, Candy, Coffee, Cookie, CupSoda, Droplets, Flame, Flower2, Globe,
  LayoutGrid, Megaphone, Milk, Package, Popcorn, ShoppingBasket, ShoppingBag,
  Sparkles, SprayCan, Tag, Truck, Zap,
} from "lucide-react";

type IconProps = { size?: number; className?: string; strokeWidth?: number };

const CATEGORY_ICONS: [RegExp, any][] = [
  [/chocolate|confectionery|candy|sweet/, Candy],
  [/biscuit|cookie/, Cookie],
  [/snack|popcorn/, Popcorn],
  [/chip|crisp/, Popcorn],
  [/beverage|drink|juice|soda/, CupSoda],
  [/coffee|tea/, Coffee],
  [/dairy|milk/, Milk],
  [/grocery|breakfast|food/, ShoppingBasket],
  [/cosmetic|beauty|makeup/, Sparkles],
  [/skin|skincare/, Droplets],
  [/perfume|fragrance/, SprayCan],
  [/flower/, Flower2],
  [/baby|kids|child/, Baby],
  [/imported|global|world/, Globe],
  [/household|home/, ShoppingBag],
];

/** Category icon from slug/name — never renders the stored emoji. */
export function CategoryIcon({ slug, name, size = 18, className, strokeWidth = 1.9 }: IconProps & { slug?: string; name?: string }) {
  const key = `${slug || ""} ${name || ""}`.toLowerCase();
  const Icon = CATEGORY_ICONS.find(([re]) => re.test(key))?.[1] || Tag;
  return <Icon size={size} className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
}

const NOTIFICATION_ICONS: Record<string, any> = {
  all: LayoutGrid,
  products: Package,
  offers: Flame,
  mega: Zap,
  orders: Package,
  delivery: Truck,
};

/** Notification category icon (menu tabs, list rows, toast). */
export function NotificationIcon({ category, size = 18, className, strokeWidth = 1.9 }: IconProps & { category?: string }) {
  const Icon = NOTIFICATION_ICONS[category || ""] || Megaphone;
  return <Icon size={size} className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
}
