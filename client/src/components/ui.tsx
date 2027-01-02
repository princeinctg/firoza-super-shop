"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ShareButton from "@/components/ShareButton";
import { useEffect, useRef, useState } from "react";
import { Search, ShoppingCart, Heart, User, Menu, X, Plus, Minus, Star, Home, Store, Sun, Moon, Zap, Earth, Package, LogIn, ShoppingBag, Check, ArrowRight, Candy, Cookie, Popcorn, CupSoda, ShoppingBasket, Sparkles, Leaf, Baby, Flower2, Tag, LogOut, Download, ShieldCheck, Truck, BadgeCheck , CakeSlice , HeartPulse , Armchair , Soup , Toothbrush , Flame , PencilRuler , Globe2 , Layers , UtensilsCrossed , EggFried , Milk , Droplets , Scissors , Bath , SoapDispenserDroplet , Pill , SprayCan , ChefHat , Refrigerator , Briefcase , Gift , Tags , Wheat , Coffee , Apple , Brush , WashingMachine , PackageOpen , Croissant , Donut , Carrot , type LucideIcon } from "lucide-react";
import { taka, api, token, FALLBACK_CATEGORIES } from "@/lib/api";
import { clearSession } from "@/lib/session";
import NotificationBell from "@/components/NotificationBell";
import NotificationPermissionBanner from "@/components/NotificationPermissionBanner";
import { LangToggle, useLang, categoryLabel } from "@/lib/i18n";
import VisualSearchButton from "@/components/VisualSearch";
import { Mic, Clock } from "lucide-react";
import { loadSearchHistory, addSearchHistory, removeSearchHistory, clearSearchHistory, searchResultsUrl } from "@/lib/search-history";
import { optimizedImage, onImageError } from "@/lib/image";
import { useDialog } from "@/lib/use-dialog";
import { metaProductParams, trackMeta } from "@/lib/meta-pixel";

export const Reveal = ({ children, delay = 0, className }: any) => (
  <div className={`firoza-reveal ${className || ""}`} style={delay ? { animationDelay: `${delay}s` } : undefined}>{children}</div>
);


// King 2026-12-28: every category gets its own recognizable icon —
// no repeated generic tag/candy. Exact slug map for all 34 live
// categories, keyword fallback only for future/unknown categories.
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  "bakery-cake": CakeSlice,
  "chocolate": Candy,
  "chocolate-confectionery": Candy,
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

export function CategoryIcon({ slug = "", name = "", size = 18, className = "" }: { slug?: string; name?: string; size?: number; className?: string }) {
  const Icon = categoryIconFor(slug, name);
  return <Icon size={size} className={className} aria-hidden="true" />;
}

export function readLocalCart(): any[] {
  try {
    const raw = JSON.parse(localStorage.getItem("firoza-cart") || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((i: any) => i && i._id && Number.isFinite(Number(i.price)) && Number(i.quantity) > 0)
      .map((i: any) => ({ ...i, price: Number(i.price), quantity: Math.min(999, Math.floor(Number(i.quantity))) }));
  } catch { return []; }
}
export function cartCount() {
  return readLocalCart().reduce((s: number, i: any) => s + i.quantity, 0);
}
export function addToLocalCart(p: any, qty = 1) {
  const cart = readLocalCart();
  const cap = typeof p.availableStock === "number" ? Math.max(0, p.availableStock) : 999;
  qty = Math.max(1, Math.floor(qty) || 1);
  if (cap === 0) return;
  const item = cart.find((i: any) => i._id === p._id);
  const beforeQty = item ? item.quantity : 0;
  if (item) { item.quantity = Math.min(cap, item.quantity + qty); item.availableStock = cap; item.price = p.effectivePrice ?? p.price; item.basePrice = p.price; item.discountPrice = p.discountPrice; }
  else cart.push({ _id: p._id, name: p.name, price: p.effectivePrice ?? p.price, basePrice: p.price, discountPrice: p.discountPrice, image: p.images?.[0], quantity: Math.min(cap, qty), availableStock: cap });
  localStorage.setItem("firoza-cart", JSON.stringify(cart.filter((i: any) => i.quantity > 0)));
  window.dispatchEvent(new Event("firoza-cart"));
  // Meta Pixel AddToCart: only when the cart quantity really increased
  // (stock-capped no-op adds fire nothing).
  const afterQty = cart.find((i: any) => i._id === p._id)?.quantity || 0;
  if (afterQty > beforeQty) trackMeta("AddToCart", metaProductParams(p, afterQty - beforeQty));
  // Cart lives locally; checkout sends exact items. (Server-cart sync here
  // used to double quantities on retry / order stale items.)
}


// Wishlist (King): heart add/remove, persisted in localStorage; synced to
// server account when logged in (client). Guest keeps it on the device.
export function getWishlist(): any[] {
  try { const v = JSON.parse(localStorage.getItem("firoza-wishlist") || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function inWishlist(id: string) { return getWishlist().some((i: any) => i._id === id); }
export function toggleWishlist(p: any) {
  const list = getWishlist();
  const has = list.some((i: any) => i._id === p._id);
  const next = has ? list.filter((i: any) => i._id !== p._id)
    : [...list, { _id: p._id, name: p.name, price: p.price, discountPrice: p.discountPrice, effectivePrice: p.effectivePrice ?? p.price, discountPercent: p.discountPercent, image: p.images?.[0] || p.image, images: p.images || (p.image ? [p.image] : []), availableStock: p.availableStock, packageSize: p.packageSize, brand: p.brand, rating: p.rating, reviewCount: p.reviewCount }];
  try { localStorage.setItem("firoza-wishlist", JSON.stringify(next)); } catch {}
  window.dispatchEvent(new Event("firoza-wishlist"));
  try { if (localStorage.getItem("firoza-token")) api(`/api/wishlist/${p._id}`, { method: "POST" }).catch(() => {}); } catch {}
  return !has;
}
export function WishlistButton({ p, big = false, floating = false }: { p: any; big?: boolean; floating?: boolean }) {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [active, setActive] = useState(false);
  useEffect(() => {
    const sync = () => setActive(inWishlist(p._id));
    sync(); window.addEventListener("firoza-wishlist", sync);
    return () => window.removeEventListener("firoza-wishlist", sync);
  }, [p._id]);
  return (
    <button type="button" aria-label={t("wishlist")} aria-pressed={active}
      title={active ? L("পছন্দের তালিকা থেকে সরান", "Remove from wishlist") : L("পছন্দের তালিকায় যোগ করুন", "Add to wishlist")}
      onClick={() => setActive(toggleWishlist(p))}
      className={big
        ? `flex items-center gap-2 border-2 rounded-full px-5 py-3 font-bold ${active ? "border-pink-500 bg-pink-50 text-pink-600" : "border-pink-300 text-pink-600 hover:bg-pink-50"}`
        : floating
          ? `shrink-0 grid place-items-center w-10 h-10 rounded-full bg-white/85 backdrop-blur-md border border-white/70 shadow-sm transition active:scale-90 ${active ? "text-pink-600" : "text-slate-500 hover:text-pink-600"}`
          : `shrink-0 grid place-items-center w-10 h-10 rounded-full border-2 transition active:scale-90 ${active ? "border-pink-500 bg-pink-50 text-pink-600" : "border-pink-200 text-pink-500 hover:bg-pink-50"}`}>
      <Heart size={big ? 20 : floating ? 16 : 18} fill={active ? "currentColor" : "none"} />
      {big && <span>{active ? L("পছন্দে আছে", "In Wishlist") : t("wishlist")}</span>}
    </button>
  );
}

export function ThemeToggle() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.classList.contains("dark")); }, []);
  const toggle = () => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("firoza-theme", next ? "dark" : "light"); } catch {}
    setDark(next);
  };
  return (
    <button type="button" onClick={toggle} aria-label={dark ? L("লাইট মোডে যান", "Switch to light mode") : L("ডার্ক মোডে যান", "Switch to dark mode")}
      title={dark ? L("লাইট মোড", "Light mode") : L("ডার্ক মোড", "Dark mode")}
      className="flex min-h-10 min-w-10 flex-col items-center justify-center px-1.5 sm:px-2 py-1 text-lg leading-none hover:text-purple-700">
      {dark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
      <span className="hidden md:inline text-xs mt-0.5">{dark ? t("light") : t("dark")}</span>
    </button>
  );
}

// Buy Now: checkout reads this single item instead of the cart (cart is preserved).
export function buyNow(p: any, qty = 1) {
  const cap = typeof p.availableStock === "number" ? Math.max(1, p.availableStock) : 999;
  const item = { _id: p._id, name: p.name, price: p.effectivePrice ?? p.price, basePrice: p.price, discountPrice: p.discountPrice, _ts: Date.now(), image: p.images?.[0], quantity: Math.min(cap, Math.max(1, Math.floor(qty) || 1)), availableStock: p.availableStock };
  try { localStorage.setItem("firoza-buynow", JSON.stringify([item])); } catch {}
  location.href = localStorage.getItem("firoza-token") ? "/checkout" : "/login?next=/checkout";
}

export function Header() {
  const { lang, t } = useLang();
  const pathname = usePathname();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [count, setCount] = useState(0);
  const [wishCount, setWishCount] = useState(0);
  const [activeOrders, setActiveOrders] = useState(0); // King: Orders badge = choloman order songkhya
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  // King: instant search suggestions while typing (cached per term).
  const [suggest, setSuggest] = useState<any[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  // King 2026-12-29: recent searches dropdown on focus (latest 10 unique).
  const [history, setHistory] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const goSearch = (term: string) => {
    const clean = term.trim();
    if (!clean) { setHistory(loadSearchHistory()); setHistoryOpen(true); return; }
    setHistory(addSearchHistory(clean));
    setSuggestOpen(false); setHistoryOpen(false);
    location.href = searchResultsUrl(clean);
  };
  const suggestCache = useRef(new Map<string, any[]>());
  const suggestSeq = useRef(0);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setSuggest([]); setSuggestOpen(false); return; }
    const key = term.toLowerCase();
    const cached = suggestCache.current?.get(key);
    if (cached) { setSuggest(cached); setSuggestOpen(true); return; }
    const seq = ++suggestSeq.current;
    const id = setTimeout(() => {
      api("/api/products/suggest?q=" + encodeURIComponent(term))
        .then(d => {
          const rows = d.data || [];
          suggestCache.current.set(key, rows);
          if (suggestSeq.current === seq) { setSuggest(rows); setSuggestOpen(true); }
        })
        .catch(() => { if (suggestSeq.current === seq) setSuggest([]); });
    }, 120);
    return () => clearTimeout(id);
  }, [q]);
  const [cats, setCats] = useState<any[]>(FALLBACK_CATEGORIES);
  const [user, setUser] = useState<any>(null);
  useEffect(() => {
    const sync = () => setCount(cartCount());
    sync(); window.addEventListener("firoza-cart", sync);
    const syncWish = () => setWishCount(getWishlist().length);
    syncWish(); window.addEventListener("firoza-wishlist", syncWish);
    const syncUser = () => { try {
        const u = JSON.parse(localStorage.getItem("firoza-user") || "null");
        if (u && (u.email === "customer@firoza.shop" || u.name === "Demo Customer")) {
          clearSession(); setUser(null); return;
        }
        setUser(u);
      } catch {} };
    syncUser(); window.addEventListener("firoza-user", syncUser);
    const syncOrders = () => {
      try {
        if (!localStorage.getItem("firoza-token")) { setActiveOrders(0); return; }
        api("/api/orders/history").then(d => {
          const list = d?.data?.orders || [];
          setActiveOrders(list.filter((o: any) => !["Delivered", "Cancelled", "Returned", "Refunded"].includes(o.status)).length);
        }).catch(() => {});
      } catch {}
    };
    syncOrders();
    window.addEventListener("firoza-order", syncOrders);
    window.addEventListener("focus", syncOrders);
    const orderTimer = setInterval(syncOrders, 60000);
    return () => { window.removeEventListener("firoza-cart", sync); window.removeEventListener("firoza-wishlist", syncWish); window.removeEventListener("firoza-user", syncUser); window.removeEventListener("firoza-order", syncOrders); window.removeEventListener("focus", syncOrders); clearInterval(orderTimer); };
  }, []);
  useEffect(() => { api("/api/categories").then(d => d.data?.length && setCats(d.data)).catch(() => {}); }, []);
  const drawerRef = useRef<HTMLDivElement>(null);
  useDialog(open, () => setOpen(false), drawerRef);
  const nav = [[t("home"), "/"], [t("shop"), "/shop"], [t("chocolates"), "/shop?category=chocolate-confectionery"], [t("cosmetics"), "/shop?category=cosmetics-beauty"], [t("skincare"), "/shop?category=skin-care"], [t("grocery"), "/shop?category=grocery-essentials"], [t("babyCare"), "/shop?category=baby-care"], [t("imported"), "/shop?imported=1"]];
  return (
    <>
    <header className="sticky top-0 z-50 bg-white/95 shadow-sm transform-gpu">
      <div className="max-w-7xl mx-auto px-2 sm:px-3 pt-2.5 pb-1 flex items-center gap-1.5 sm:gap-3">
        <button type="button" className="md:hidden grid h-10 w-10 place-items-center -ml-1 shrink-0 rounded-xl hover:bg-purple-50 active:bg-purple-100" onClick={() => setOpen(true)} aria-label={t("menu")} aria-expanded={open}><Menu size={20} /></button>
        <Link href="/" className="shrink-0 flex items-center gap-2 sm:gap-2.5 leading-none" aria-label="Firoza Super Shop">
          <img decoding="async" src="/logo-mark.svg" alt="Firoza Super Shop logo" className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl object-cover shadow-sm" />
          <span><span className="text-[15px] min-[400px]:text-lg sm:text-3xl font-black grad-text">FIROZA</span>
          <span className="block text-[11px] tracking-[0.14em] sm:tracking-[0.3em] font-bold text-slate-500 truncate max-w-full">SUPER SHOP</span></span>
        </Link>
        <div className="ml-auto flex items-center gap-0.5 sm:gap-2 text-sm shrink-0">
          <NotificationBell /><ThemeToggle />
          {user ? (
            <a href="/profile" aria-label={t("profile")} aria-current={pathname === "/profile" ? "page" : undefined} className="flex min-h-11 min-w-11 touch-manipulation flex-col items-center justify-center px-1.5 sm:px-2 py-1 rounded-xl hover:text-purple-700 active:bg-purple-50 active:scale-95 transition">
              {user?.avatar
                ? <img decoding="async" loading="lazy" src={optimizedImage(user.avatar, 256)} alt="" className="w-6 h-6 rounded-full object-cover border-2 border-purple-300" />
                : <User size={20} />}
              <span className="text-[11px] sm:text-xs font-bold max-w-[64px] sm:max-w-[96px] truncate">{(user.name || "").split(" ")[0]}</span>
            </a>
          ) : (
            <>
              <Link href="/login" className="hidden sm:inline-flex items-center gap-1 border-2 border-purple-600 text-purple-700 font-black rounded-full px-3.5 sm:px-4 min-h-10 text-xs sm:text-sm whitespace-nowrap hover:bg-purple-50">
                <User size={16} />{t("login")}
              </Link>
              <Link href="/register" className="grad text-white font-black rounded-full px-3 sm:px-4 min-h-10 inline-flex items-center text-xs sm:text-sm whitespace-nowrap shadow">
                {t("signup")}
              </Link>
            </>
          )}
          <Link href="/wishlist" aria-current={pathname === "/wishlist" ? "page" : undefined} className="relative hidden min-h-10 min-w-10 sm:flex flex-col items-center justify-center px-1.5 sm:px-2 py-1 hover:text-pink-600"><Heart size={20} /><span className="hidden lg:inline text-xs">{t("wishlist")}</span>{wishCount > 0 && <span className="absolute -top-1 right-0 bg-pink-600 text-white text-[11px] font-bold rounded-full px-1.5 py-0.5 truncate max-w-full">{wishCount}</span>}</Link>
          <Link href="/cart" aria-label={t("cart")} aria-current={pathname === "/cart" ? "page" : undefined} className="relative flex min-h-10 min-w-10 flex-col items-center justify-center px-1.5 sm:px-2 py-1 hover:text-purple-700">
            <ShoppingCart size={20} /><span className="hidden lg:inline text-xs">{t("cart")}</span>
            {count > 0 && <span className="absolute -top-1 right-0 grad text-white text-[11px] font-bold rounded-full px-1.5 py-0.5">{count}</span>}
          </Link>
        </div>
      </div>
      {/* King shop template: ONE search bar (camera inside) + EN/BN pill */}
      <div className="max-w-7xl mx-auto px-3 sm:px-4 pb-2.5 flex items-center gap-2">
        <form className="relative flex-1 min-w-0" role="search"
          onSubmit={e => { e.preventDefault(); goSearch(q); }}
          onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setSuggestOpen(false); setHistoryOpen(false); } }}>
          <div className="flex items-center h-10 rounded-full bg-slate-100/90 border border-slate-200/80 focus-within:ring-2 focus-within:ring-purple-500/40 focus-within:bg-white transition pl-3.5 pr-1">
            <input value={q} onChange={e => { setQ(e.target.value); if (e.target.value.trim().length < 2) { setHistory(loadSearchHistory()); setHistoryOpen(true); } }} placeholder={t("searchProducts")} aria-label={t("search")}
              autoComplete="off" enterKeyHint="search"
              onFocus={() => { if (q.trim().length >= 2 && suggest.length) setSuggestOpen(true); else { setHistory(loadSearchHistory()); setHistoryOpen(true); } }}
              onKeyDown={e => { if (e.key === "Escape") { setSuggestOpen(false); setHistoryOpen(false); } }}
              className="flex-1 min-w-0 bg-transparent outline-none focus-visible:outline-none text-sm placeholder-slate-400" />
            <VisualSearchButton />
            <button type="button" aria-label={L("ভয়েসে সার্চ", "Voice search")} title={L("ভয়েসে অর্ডার", "Voice order")}
              onClick={() => { setSuggestOpen(false); setHistoryOpen(false); window.dispatchEvent(new Event("firoza-voice-order-open")); }}
              className="grid h-10 w-9 shrink-0 place-items-center rounded-full text-purple-600 hover:bg-purple-50 active:scale-95 transition"><Mic size={18} /></button>
            <button type="submit" className="grad text-white w-10 h-10 shrink-0 rounded-full grid place-items-center shadow-sm active:scale-95 transition" aria-label={t("search")}><Search size={16} /></button>
          </div>
          {historyOpen && q.trim().length < 2 && history.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-[60] mt-1.5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-slate-500"><Clock size={13} className="text-purple-600" aria-hidden="true" />{L("সাম্প্রতিক সার্চ", "Recent searches")}</span>
                <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => setHistory(clearSearchHistory())}
                  className="text-xs font-bold text-pink-600 hover:underline">{L("সব মুছুন", "Clear all")}</button>
              </div>
              {history.map(h => (
                <div key={h} className="flex items-center border-t border-slate-100 hover:bg-purple-50">
                  <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { setQ(h); goSearch(h); }}
                    className="flex min-h-11 flex-1 min-w-0 items-center gap-2.5 px-4 text-left text-sm font-semibold text-slate-700">
                    <Clock size={15} className="shrink-0 text-slate-400" aria-hidden="true" /><span className="truncate">{h}</span>
                  </button>
                  <button type="button" aria-label={L("মুছুন", "Delete") + " " + h} onMouseDown={e => e.preventDefault()}
                    onClick={() => setHistory(removeSearchHistory(h))}
                    className="mr-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-pink-50 hover:text-pink-600"><X size={15} /></button>
                </div>
              ))}
            </div>
          )}
          {suggestOpen && q.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-full z-[60] mt-1.5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
              {suggest.length === 0
                ? <p className="px-4 py-3 text-sm text-slate-400">{L("কিছু পাওয়া যায়নি", "Nothing found")}</p>
                : <>
                    {suggest.map((x: any) => (
                      <Link key={x._id} href={`/product/${x.slug || x._id}`} onClick={() => { setHistory(addSearchHistory(q)); setSuggestOpen(false); }}
                        className="flex items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0 hover:bg-purple-50">
                        {x.image
                          ? <img decoding="async" loading="lazy" src={optimizedImage(x.image, 192)} alt="" className="h-10 w-10 shrink-0 rounded-lg border object-cover" />
                          : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-purple-50 text-purple-500"><Search size={16} /></span>}
                        <span className="min-w-0 flex-1">
                          <b className="block truncate text-sm text-slate-800">{x.name}</b>
                          <span className="block truncate text-xs text-slate-500">{[x.brand, x.category, x.packageSize].filter(Boolean).join(" • ")}</span>
                        </span>
                        <span className="shrink-0 text-sm font-black text-purple-700">{taka(x.effectivePrice)}</span>
                      </Link>
                    ))}
                    <button type="submit" className="w-full bg-purple-50 px-4 py-2.5 text-sm font-black text-purple-700 hover:bg-purple-100">
                      {L("সব ফলাফল দেখুন", "See all results")} →
                    </button>
                  </>}
            </div>
          )}
        </form>
        <LangToggle />
      </div>
      <nav className="hidden md:block border-t">
        <div className="max-w-7xl mx-auto px-4 flex gap-5 lg:gap-8 py-3 text-[15px] lg:text-base font-semibold overflow-x-auto no-scrollbar">
          {nav.map(([label, href]) => {
            const active = href === pathname;
            return <Link key={label} href={href} aria-current={active ? "page" : undefined} className={`whitespace-nowrap hover:text-purple-700 ${active ? "text-purple-700 underline decoration-2 underline-offset-8" : ""}`}>{label}</Link>;
          })}
          <Link href="/shop?flash=1" className="ml-auto text-pink-600 font-bold whitespace-nowrap inline-flex items-center gap-1"><Zap size={16} fill="currentColor" aria-hidden="true" />{t("flashSale")}</Link>
        </div>
      </nav>
    </header>
    <NotificationPermissionBanner />
      {/* King shop template: slide-out drawer, real categories/account */}
      <div ref={drawerRef} className={`fixed inset-0 z-[80] ${open ? "" : "pointer-events-none invisible"}`} role="dialog" aria-modal="true" aria-label={t("menu")} aria-hidden={!open}>
        <div data-dialog-backdrop onClick={() => setOpen(false)} className={`absolute inset-0 bg-slate-900/55 backdrop-blur-[2px] transition-opacity duration-200 ${open ? "opacity-100" : "opacity-0"}`} />
        <aside className={`absolute inset-y-0 left-0 w-[82%] max-w-[300px] bg-white shadow-2xl flex flex-col border-r border-slate-200/70 transition-transform duration-300 ${open ? "translate-x-0" : "-translate-x-full"}`}>
          <div className="px-4 h-16 flex items-center justify-between border-b border-slate-100 shrink-0">
            <span className="flex items-center gap-2.5">
              <img decoding="async" loading="lazy" src="/logo-mark.svg" alt="" className="w-8 h-8 rounded-xl object-cover shadow-sm" />
              <span className="leading-tight"><span className="block text-sm font-black grad-text">FIROZA</span>
              <span className="block text-[11px] font-bold tracking-[0.16em] text-slate-500">SUPER SHOP</span></span>
            </span>
            <button type="button" data-dialog-initial onClick={() => setOpen(false)} aria-label={L("মেনু বন্ধ করুন", "Close menu")} className="grid h-10 w-10 place-items-center rounded-xl text-slate-500 hover:bg-slate-100"><X size={20} /></button>
          </div>
          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5 text-sm font-medium">
            <div>
              <p className="px-3 mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">{L("মূল মেনু", "Main Menu")}</p>
              <Link href="/" onClick={() => setOpen(false)} aria-current={pathname === "/" ? "page" : undefined} className={`flex items-center gap-3 px-3 py-2.5 rounded-xl ${pathname === "/" ? "bg-purple-50 text-purple-700 font-semibold" : "text-slate-700 hover:bg-slate-100"}`}><Home size={16} className="text-slate-400" />{t("home")}</Link>
              <Link href="/shop" onClick={() => setOpen(false)} aria-current={pathname === "/shop" ? "page" : undefined} className={`flex items-center gap-3 px-3 py-2.5 rounded-xl ${pathname === "/shop" ? "bg-purple-50 text-purple-700 font-semibold border border-purple-200/70" : "text-slate-700 hover:bg-slate-100"}`}><Store size={16} className="text-purple-600" />{t("shop")}</Link>
              <Link href="/shop?flash=1" onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-slate-700 hover:bg-slate-100"><Zap size={16} className="text-pink-600" fill="currentColor" aria-hidden="true" />{t("flashSale")}</Link>
              <Link href="/shop?imported=1" onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-slate-700 hover:bg-slate-100"><Earth size={16} className="text-slate-400" aria-hidden="true" />{t("importedProducts")}</Link>
            </div>
            <div>
              <p className="px-3 mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("categories")}</p>
              {cats.map(c => (
                <Link key={c._id} href={`/shop?category=${c.slug}`} onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-slate-700 hover:bg-slate-100">
                  <CategoryIcon slug={c.slug} name={c.name} size={16} className="shrink-0 text-purple-600" /><span className="min-w-0 break-words">{categoryLabel(c.name, lang)}</span>
                </Link>
              ))}
            </div>
            <div>
              <p className="px-3 mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">{L("অ্যাকাউন্ট", "Account")}</p>
              <Link href="/orders" onClick={() => setOpen(false)} aria-current={pathname === "/orders" ? "page" : undefined} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-slate-700 hover:bg-slate-100"><Package size={16} className="text-slate-400" aria-hidden="true" />{t("myOrders")}</Link>
              <Link href="/track" onClick={() => setOpen(false)} aria-current={pathname === "/track" ? "page" : undefined} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-slate-700 hover:bg-slate-100"><Package size={16} className="text-slate-400" aria-hidden="true" />{t("trackOrder")}</Link>
              <Link href="/wishlist" onClick={() => setOpen(false)} aria-current={pathname === "/wishlist" ? "page" : undefined} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-slate-700 hover:bg-slate-100"><Heart size={16} className="text-slate-400" />{t("wishlist")}{wishCount > 0 ? ` (${wishCount})` : ""}</Link>
              <a href="/profile" aria-current={pathname === "/profile" ? "page" : undefined} className="flex min-h-11 touch-manipulation items-center gap-3 px-3 py-2.5 rounded-xl text-slate-700 hover:bg-slate-100 active:bg-purple-50"><User size={16} className="text-slate-400" />{t("profile")}</a>
            </div>
          </nav>
          {user ? (
            <div className="p-4 border-t border-slate-100 shrink-0">
              <button type="button" className="w-full h-10 rounded-full border border-red-300 text-red-600 text-xs font-bold hover:bg-red-50 transition inline-flex items-center justify-center gap-1.5"
                onClick={async () => { await import("@/lib/push").then(m => m.unregisterNativeDevice()).catch(() => {}); await api("/api/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken: localStorage.getItem("firoza-refresh-token") || "" }) }).catch(() => {}); clearSession(); setOpen(false); location.href = "/login"; }}>
                <LogOut size={14} aria-hidden="true" />{L("লগআউট", "Logout")}
              </button>
            </div>
          ) : (
            <div className="p-4 border-t border-slate-100 grid grid-cols-2 gap-2.5 shrink-0">
              <Link href="/login" onClick={() => setOpen(false)} className="h-10 rounded-full border border-purple-300 text-purple-700 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-purple-50 transition whitespace-nowrap"><LogIn size={14} aria-hidden="true" />{t("login")}</Link>
              <Link href="/register" onClick={() => setOpen(false)} className="h-10 rounded-full grad text-white text-xs font-bold grid place-items-center shadow-sm transition whitespace-nowrap">{t("signup")}</Link>
            </div>
          )}
        </aside>
      </div>
      {/* King shop template: 5-item bottom nav, badges, active bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-[65] bg-white transform-gpu will-change-transform border-t-2 border-purple-200 shadow-[0_-6px_24px_rgba(76,29,149,0.22)] grid grid-cols-5 text-slate-600 pb-[env(safe-area-inset-bottom)]" aria-label={L("মোবাইল নেভিগেশন", "Mobile navigation")}>
        {[
          { href: "/", label: t("home"), icon: <Home size={22} />, badge: 0 },
          { href: "/shop", label: t("shop"), icon: <Store size={22} />, badge: 0 },
          { href: "/cart", label: t("cart"), icon: <ShoppingCart size={22} />, badge: count },
          { href: "/orders", label: L("অর্ডার", "Orders"), icon: <Package size={22} />, badge: activeOrders }, // King 2026-12-29: bottom nav e Wishlist er jaigai Orders (history + track vitore), Wishlist menu/profile e thakbe
          { href: user ? "/profile" : "/login", label: t("profile"), icon: user?.avatar ? <img decoding="async" loading="lazy" src={optimizedImage(user.avatar, 256)} alt="" className="w-[22px] h-[22px] rounded-full object-cover border-2 border-purple-300" /> : <User size={22} />, badge: 0 },
        ].map(item => {
          const active = pathname === item.href || (item.href === "/orders" && pathname === "/track");
          const hardNav = item.href === "/profile" || item.href === "/login";
          const cls = `relative flex touch-manipulation flex-col items-center gap-0.5 py-2 min-h-11 active:bg-purple-50 ${active ? "text-purple-700 font-semibold" : ""}`;
          const inner = (<>
              {active && <span className="absolute top-0 w-9 h-0.5 rounded-full grad" />}
              <span className="relative">{item.icon}
                {item.badge > 0 && <span className="absolute -top-1.5 -right-2.5 min-w-5 h-5 px-1 grad text-white text-[11px] font-bold rounded-full grid place-items-center ring-2 ring-white">{item.badge}</span>}
              </span>
              <span className="text-[11px] leading-none font-bold">{item.label}</span>
            </>);
          return hardNav
            ? <a key={item.label} href={item.href} aria-current={active ? "page" : undefined} className={cls}>{inner}</a>
            : <Link key={item.label} href={item.href} aria-current={active ? "page" : undefined} className={cls}>{inner}</Link>;

        })}
      </nav>
    </>
  );
}

export function Footer() {
  const { lang, t } = useLang();
  const [staffVersion, setStaffVersion] = useState("3.13");
  useEffect(() => { api("/api/app-version").then(d => { const v = d.data?.admin?.version; if (v) setStaffVersion(String(v)); }).catch(() => {}); }, []);
  const [newsMsg, setNewsMsg] = useState("");
  const [newsBusy, setNewsBusy] = useState(false);
  return (
    <footer className="mt-16 bg-[#17102e] text-purple-100">
      <div className="max-w-7xl mx-auto px-4 py-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 text-sm">
        <div>
          <div className="flex items-center gap-3"><img decoding="async" loading="lazy" src="/logo-mark.svg" alt="Firoza Super Shop logo" className="w-12 h-12 rounded-2xl object-cover shadow" /><div className="text-2xl font-black text-white">FIROZA <span className="block text-pink-400 text-sm tracking-[0.3em]">SUPER SHOP</span></div></div>
          <p className="mt-2 text-purple-200">{t("footerDesc")}</p>
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-emerald-300"><BadgeCheck size={15} aria-hidden="true" />{lang === "en" ? "Official Website of Firoza Super Shop" : "ফিরোজা সুপার শপের অফিসিয়াল ওয়েবসাইট"}</p>
          <p className="mt-3">{t("weAccept")}</p>
          <p className="mt-3 flex flex-wrap gap-2">
            <a href="https://wa.me/8801580453161" target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-10 px-4 rounded-full bg-[#15803d] text-white font-bold">WhatsApp</a>
            <a href="tel:+8801580453161" className="inline-flex items-center min-h-10 px-4 rounded-full bg-white/10 border border-white/25 text-white font-bold">{lang === "en" ? "Call: +880 1580-453161" : "কল: +880 1580-453161"}</a>
          </p>
          <p className="mt-4 flex flex-wrap gap-2" aria-label={lang === "en" ? "Follow Firoza Super Shop" : "ফিরোজা সুপার শপকে ফলো করুন"}>
            {[
              ["Facebook", "https://www.facebook.com/profile.php?id=61598400896313", <path key="i" d="M13.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V4.9c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5V11H8.5v3H11v7h2.5z" />],
              ["Instagram", "https://www.instagram.com/firozasupershop/", <g key="i" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="4" width="16" height="16" rx="4.5" /><circle cx="12" cy="12" r="3.6" /><circle cx="17" cy="7" r="1" fill="currentColor" stroke="none" /></g>],
              ["YouTube", "https://www.youtube.com/@firozasupershop", <path key="i" d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15.2V8.8L15.5 12z" />],
              ["TikTok", "https://www.tiktok.com/@firoza.super.shop", <path key="i" d="M16.6 3c.4 2 1.7 3.4 3.9 3.6v3c-1.5 0-2.8-.5-3.9-1.3v6.5a5.9 5.9 0 1 1-5.9-5.9c.3 0 .7 0 1 .1v3.1a2.8 2.8 0 1 0 1.9 2.7V3h3z" />],
              ["X", "https://x.com/FirozaSuperShop", <path key="i" d="M17.8 3h3l-6.7 7.7L22 21h-6.2l-4.8-6.3L5.4 21h-3l7.2-8.2L2 3h6.4l4.4 5.8zm-1.1 16.1h1.7L7.4 4.8H5.6z" />],
              ["Threads", "https://www.threads.com/@firozasupershop", <path key="i" d="M12 2a10 10 0 1 0 10 10h-2.2A7.8 7.8 0 1 1 12 4.2c3.2 0 5.7 2 6.9 4.9.3.8.4 1.7.2 2.5-.2 1-1 1.6-2 1.4-1.2-.2-1.7-1.4-1.9-2.7-.2-1.4-.9-2.3-2.2-2.3-1.6 0-2.6 1.3-2.6 3s1 3 2.6 3c1 0 1.9-.6 2.4-1.5l1.8 1.1A4.9 4.9 0 1 1 12 2z" transform="scale(0.92) translate(1 1)" />],
            ].map(([name, href, icon]: any) => (
              <a key={name} href={href} target="_blank" rel="noopener noreferrer" aria-label={`Firoza Super Shop on ${name}`} title={name}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 border border-white/25 text-white hover:bg-white/20 active:scale-95 transition">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">{icon}</svg>
              </a>
            ))}
          </p>
        </div>
        <div><h4 className="font-bold text-white mb-2">{t("quickLinks")}</h4>{[[t("shop"), "/shop"], [t("flashSale"), "/shop?flash=1"], [t("importedProducts"), "/shop?imported=1"], [t("myOrders"), "/orders"], [t("wishlist"), "/wishlist"]].map(([x, href]) => <Link key={x} href={href} className="flex min-h-10 items-center hover:text-white">{x}</Link>)}</div>
        <div><h4 className="font-bold text-white mb-2">{t("customerService")}</h4><Link href="/track" className="flex min-h-10 items-center hover:text-white">{t("trackOrder")}</Link><Link href="/terms#returns" className="flex min-h-10 items-center hover:text-white">{t("returns")}</Link><Link href="/terms#delivery" className="flex min-h-10 items-center hover:text-white">{t("deliveryInfo")}</Link><Link href="/terms" className="flex min-h-10 items-center hover:text-white">{lang === "en" ? "Terms of Service" : "সেবার শর্তাবলী"}</Link><Link href="/privacy" className="flex min-h-10 items-center hover:text-white">{t("privacy")}</Link></div>
        <div>
          <h4 className="font-bold text-white mb-2">{t("newsletter")}</h4>
          <p className="mb-2">{t("newsletterSub")}</p>
          <form onSubmit={e => { e.preventDefault(); if (newsBusy) return; setNewsBusy(true); setNewsMsg("");
            api("/api/newsletter",{method:"POST",body:JSON.stringify({email:String((e.target as any).email.value||"").trim().toLowerCase()})})
              .then(()=>{ setNewsMsg(t("subscribed")); (e.target as any).reset(); })
              .catch((err:any)=>setNewsMsg(err.message)).finally(()=>setNewsBusy(false)); }} className="flex rounded-full overflow-hidden bg-white focus-within:ring-2 focus-within:ring-pink-400">
            <input required name="email" type="email" autoComplete="email" placeholder={t("yourEmail")} aria-label={t("yourEmail")} className="min-h-11 flex-1 px-3 py-2 text-slate-800 outline-none focus-visible:outline-none min-w-0" />
            <button disabled={newsBusy} className="grad min-h-11 text-white px-4 shrink-0 disabled:opacity-60">{t("join")}</button>
          </form>
          {newsMsg && <p role="status" className="mt-2 text-xs font-bold text-purple-100">{newsMsg}</p>}
        </div>
      </div>
      {/* King 2026-12-26: Admin + Operator app footer-e thakbe (staff
          only) — customer app home page-er boro banner-e. App update
          King bolle ekhane version/size + lib/apk-data regenerate. */}
      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 py-5 flex flex-wrap items-center gap-3">
          <p className="text-xs font-bold uppercase tracking-wide text-purple-300">
            {lang === "en" ? "For shop staff only" : "শুধু দোকানের স্টাফদের জন্য"}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <a href="/downloads/firoza-admin.apk" download
              className="bg-white/10 hover:bg-white/20 border border-white/25 text-white font-bold text-sm px-5 py-2.5 rounded-full active:scale-[0.98] transition inline-flex items-center gap-2">
              <ShieldCheck size={17} aria-hidden="true" />
              {lang === "en" ? "Admin App" : "Admin অ্যাপ"} <span className="font-normal text-purple-200">v{staffVersion}</span>
              <Download size={15} aria-hidden="true" />
            </a>
            <a href="/downloads/firoza-operator.apk" download
              className="bg-white/10 hover:bg-white/20 border border-white/25 text-white font-bold text-sm px-5 py-2.5 rounded-full active:scale-[0.98] transition inline-flex items-center gap-2">
              <Truck size={17} aria-hidden="true" />
              {lang === "en" ? "Operator App" : "Operator অ্যাপ"} <span className="font-normal text-purple-200">v{staffVersion}</span>
              <Download size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
      <div className="border-t border-white/10 text-center text-xs py-3">© {new Date().getFullYear()} Firoza Super Shop — {lang === "en" ? "Official Website" : "অফিসিয়াল ওয়েবসাইট"}. {t("rights")}</div>
    </footer>
  );
}

export function ProductCard({ p, delay = 0 }: { p: any; delay?: number }) {
  const { lang, t } = useLang();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (typeof p.availableStock === "number" && p.availableStock > 0)
      setQty(q => Math.min(q, p.availableStock));
  }, [p.availableStock]);
  useEffect(() => {
    if (!added) return;
    const id = setTimeout(() => setAdded(false), 2200);
    return () => clearTimeout(id);
  }, [added]);
  const out = p.availableStock === 0;
  return (
    <Reveal delay={delay}>
      <div className="bg-white rounded-2xl border border-slate-200/75 shadow-sm hover:shadow-xl hover:-translate-y-1 transition overflow-hidden h-full flex flex-col min-w-0">
        {/* Template: discount badge top-left, floating share top-right */}
        <div className="relative w-full aspect-[4/3] max-h-52 sm:max-h-60 overflow-hidden shrink-0 bg-gradient-to-br from-purple-50 via-pink-50 to-cyan-50">
          <Link href={`/product/${p.slug || p._id}`} className="absolute inset-0 block" aria-label={p.name}>
            <div className="absolute inset-0 grid place-items-center text-purple-300" aria-hidden="true"><ShoppingBag size={56} strokeWidth={1.4} /></div>
            {p.images?.[0] && <img decoding="async" src={optimizedImage(p.images[0], 480)} onError={onImageError(p.images[0])} alt={p.name} className="absolute inset-0 w-full h-full object-cover" loading={delay === 0 ? "eager" : "lazy"} {...(delay === 0 ? { fetchPriority: "high" as const } : {})} />}
            {out && <span className="absolute inset-0 bg-white/70 grid place-items-center font-bold text-red-600">{t("outOfStock")}</span>}
          </Link>
          {p.discountPercent > 0 && <span className="absolute top-2.5 left-2.5 grad text-white text-[11px] font-bold px-2 py-0.5 rounded-full shadow-sm">-{p.discountPercent}%</span>}
          {p.isImported && <span className="absolute bottom-2.5 right-2.5 bg-blue-600 text-white text-[11px] font-black px-2 py-0.5 rounded-full shadow-sm">{lang === "en" ? "Imported" : "আমদানি করা"}</span>}
          {Number(p.rating) >= 4 && Number(p.reviewCount) > 0 && <span className="absolute bottom-2.5 left-2.5 bg-amber-400 text-amber-950 text-[11px] font-black px-2 py-0.5 rounded-full shadow-sm inline-flex items-center gap-1"><Star size={11} fill="currentColor" aria-hidden="true" />{lang === "en" ? "Top Rated" : "সেরা রেটিং"} {Number(p.rating).toFixed(1)}</span>}
          <span className="absolute top-2.5 right-2.5 z-10 flex flex-col gap-1.5">
            <ShareButton floating title={`${p.name} — Firoza Super Shop`} text={lang === "en" ? `${p.name} — ${taka(p.effectivePrice ?? p.price)} | Firoza Super Shop (authentic products, cash on delivery)` : `${p.name} — ${taka(p.effectivePrice ?? p.price)} | Firoza Super Shop (আসল পণ্য, ক্যাশ অন ডেলিভারি)`} path={`/product/${p.slug || p._id}`} />
            <WishlistButton p={p} floating />
          </span>
        </div>
        <div className="p-3 sm:p-4 flex flex-col gap-1 flex-1">
          <span className="text-[11px] uppercase tracking-wide text-purple-600 font-bold">{p.brand?.name || "Firoza"}</span>
          <Link href={`/product/${p.slug || p._id}`} className="font-semibold text-sm sm:text-base leading-snug line-clamp-3 hover:text-purple-700 break-words">{p.name}</Link>
          <span className="text-xs text-slate-500">{p.packageSize} {out ? "" : `• ${p.availableStock} ${t("inStock")}`}</span>
          <span className="flex items-center gap-1 text-xs text-amber-500"><Star size={13} fill="currentColor" aria-hidden="true" /> {Number(p.rating || 0).toFixed(1)} <span className="text-slate-400">({p.reviewCount || 0})</span></span>
          <div className="mt-auto pt-1">
            <span className="text-base sm:text-lg font-black text-purple-700">{taka(p.effectivePrice ?? p.price)}</span>{" "}
            {p.discountPrice && p.discountPrice < p.price && <span className="text-sm text-slate-400 line-through">{taka(p.price)}</span>}
          </div>
          {/* King shop template: compact qty stepper + Add row, zero overflow */}
          <div className="flex flex-wrap items-center gap-1.5 mt-2 min-w-0">
            <div className="h-11 w-[112px] shrink-0 rounded-full border border-slate-200 bg-slate-50 flex items-center justify-between">
              <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-white" onClick={() => setQty(Math.max(1, qty - 1))} aria-label={t("decrease")}><Minus size={16} aria-hidden="true" /></button>
              <span className="min-w-6 text-center text-sm font-bold tabular-nums">{qty}</span>
              <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-white" onClick={() => setQty(Math.min(typeof p.availableStock === "number" ? p.availableStock : 999, qty + 1))} aria-label={t("increase")}><Plus size={16} aria-hidden="true" /></button>
            </div>
            <button disabled={out} onClick={() => { addToLocalCart(p, qty); setAdded(true); }}
              className="flex-1 min-w-[76px] h-11 whitespace-nowrap grad text-white rounded-full px-2 text-xs font-bold shadow-sm transition active:scale-95 disabled:opacity-40 inline-flex items-center justify-center gap-1">
              <ShoppingCart size={14} className="shrink-0" />{added ? t("added") : (lang === "en" ? "Add" : "যোগ করুন")}
            </button>
          </div>
          {added && (
            <div role="status" className="pointer-events-none fixed bottom-24 left-1/2 z-[130] -translate-x-1/2 max-w-[calc(100vw-2rem)] whitespace-normal text-center rounded-full bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xl dark:bg-white dark:text-slate-900">
              <span className="inline-flex items-center gap-1.5"><Check size={16} aria-hidden="true" />{t("added")}</span>
            </div>
          )}
        </div>
      </div>
    </Reveal>
  );
}

export function SectionTitle({ title, sub, href }: any) {
  const { t } = useLang();
  return (
    <Reveal><div className="flex items-end justify-between gap-3 mb-4">
      <div className="min-w-0"><h2 className="text-xl sm:text-2xl lg:text-3xl font-black">{title}</h2>{sub && <p className="text-sm text-slate-500">{sub}</p>}</div>
      {href && <Link href={href} className="text-purple-700 font-bold text-sm whitespace-nowrap shrink-0 inline-flex min-h-10 items-center gap-1 px-1">{t("viewAll")}<ArrowRight size={15} aria-hidden="true" /></Link>}
    </div></Reveal>
  );
}
