"use client";
import { Apple, Armchair, Baby, Bath, Briefcase, Brush, CakeSlice, Candy, Carrot, ChefHat, Coffee, Cookie, Croissant, CupSoda, Donut, Droplets, Earth, EggFried, Flame, Flower2, Gift, Globe2, HeartPulse, Layers, Leaf, Lollipop, Milk, PackageOpen, PencilRuler, Pill, Popcorn, Refrigerator, Scissors, ShoppingBasket, ShoppingCart, SoapDispenserDroplet, Soup, Sparkles, SprayCan, Store, Tag, Tags, Toothbrush, UtensilsCrossed, WashingMachine, Wheat, type LucideIcon } from "lucide-react";

// King 2026-12-28: every category gets its own recognizable icon —
// no repeated generic tag/candy. Exact slug map for all 34 live
// categories, keyword fallback only for future/unknown categories.
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  "bakery-cake": CakeSlice,
  "chocolate": Candy,
  "chocolate-confectionery": Lollipop,
  "grocery-pantry": ShoppingBasket,
  "health": HeartPulse,
  "household": Armchair,
  "noodles-ramen": Soup,
  "oral-care": Toothbrush,
  "snacks": Popcorn,
  "spices": Flame,
  "stationery": PencilRuler,
  "biscuits-cookies": Cookie,
  "imported-snacks": Globe2,
  "chips-crisps": Layers,
  "beverages": CupSoda,
  "instant-ready-food": UtensilsCrossed,
  "grocery-essentials": ShoppingCart,
  "breakfast-products": EggFried,
  "dairy-products": Milk,
  "cosmetics-beauty": Sparkles,
  "skin-care": Droplets,
  "hair-care": Scissors,
  "perfumes-fragrances": Flower2,
  "personal-care": Bath,
  "hygiene-products": SoapDispenserDroplet,
  "baby-care": Baby,
  "health-wellness": Pill,
  "home-cleaning": SprayCan,
  "kitchen-products": ChefHat,
  "home-appliances": Refrigerator,
  "stationery-office": Briefcase,
  "gifts-lifestyle": Gift,
  "imported-products": Earth,
  "all-brands": Tags,
};

export function categoryIconFor(slug = "", name = ""): LucideIcon {
  const exact = CATEGORY_ICONS[slug.toLowerCase()];
  if (exact) return exact;
  const k = `${slug} ${name}`.toLowerCase();
  if (/bakery|cake|bread/.test(k)) return Croissant;
  if (/chocolate|candy|sweet/.test(k)) return Donut;
  if (/biscuit|cookie/.test(k)) return Cookie;
  if (/noodle|ramen|soup/.test(k)) return Soup;
  if (/spice|chili|masala/.test(k)) return Flame;
  if (/tea|coffee/.test(k)) return Coffee;
  if (/fruit|apple/.test(k)) return Apple;
  if (/vegetable|carrot/.test(k)) return Carrot;
  if (/rice|wheat|flour|grain/.test(k)) return Wheat;
  if (/drink|beverage|juice|soda/.test(k)) return CupSoda;
  if (/dairy|milk|cheese/.test(k)) return Milk;
  if (/oral|tooth|dental/.test(k)) return Toothbrush;
  if (/hair/.test(k)) return Scissors;
  if (/skin/.test(k)) return Droplets;
  if (/perfume|fragrance/.test(k)) return Flower2;
  if (/cosmetic|beauty|makeup/.test(k)) return Sparkles;
  if (/baby|kids|child/.test(k)) return Baby;
  if (/health|medicine|wellness/.test(k)) return Pill;
  if (/clean|detergent|soap|hygiene/.test(k)) return SprayCan;
  if (/kitchen|cook/.test(k)) return ChefHat;
  if (/appliance|electric|electronic/.test(k)) return WashingMachine;
  if (/stationery|office|pen|paper|book/.test(k)) return PencilRuler;
  if (/gift|lifestyle/.test(k)) return Gift;
  if (/imported|foreign/.test(k)) return Earth;
  if (/brand/.test(k)) return Store;
  if (/grocery|pantry|essentials/.test(k)) return ShoppingBasket;
  if (/snack|chip|crisp/.test(k)) return Popcorn;
  if (/home|household|furniture/.test(k)) return Armchair;
  if (/personal|bath|body/.test(k)) return Bath;
  if (/organic|natural|leaf/.test(k)) return Leaf;
  if (/package|pack/.test(k)) return PackageOpen;
  if (/brush/.test(k)) return Brush;
  return Tag;
}

export default function CategoryIcon({ slug = "", name = "", size = 18, className = "" }: { slug?: string; name?: string; size?: number; className?: string }) {
  const Icon = categoryIconFor(slug, name);
  return <Icon size={size} className={className} aria-hidden="true" />;
}
