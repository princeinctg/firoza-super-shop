"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ShareButton from "@/components/ShareButton";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Search, ShoppingCart, Heart, User, Menu, X, Plus, Minus, Star, Home, Store } from "lucide-react";
import { taka, api, token } from "@/lib/api";
import { clearSession } from "@/lib/session";
import NotificationBell from "@/components/NotificationBell";
import NotificationPermissionBanner from "@/components/NotificationPermissionBanner";
import { LangToggle, useLang } from "@/lib/i18n";
import VisualSearchButton from "@/components/VisualSearch";

export const Reveal = ({ children, delay = 0, className }: any) => (
  <motion.div className={className} initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, delay, ease: "easeOut" }}>{children}</motion.div>
);

export function cartCount() {
  try { return JSON.parse(localStorage.getItem("firoza-cart") || "[]").reduce((s: number, i: any) => s + i.quantity, 0); } catch { return 0; }
}
export function addToLocalCart(p: any, qty = 1) {
  const cart = JSON.parse(localStorage.getItem("firoza-cart") || "[]");
  const cap = typeof p.availableStock === "number" ? p.availableStock : 999;
  const item = cart.find((i: any) => i._id === p._id);
  if (item) { item.quantity = Math.min(cap, item.quantity + qty); item.availableStock = cap; }
  else cart.push({ _id: p._id, name: p.name, price: p.effectivePrice ?? p.price, image: p.images?.[0], quantity: Math.min(cap, qty), availableStock: cap });
  localStorage.setItem("firoza-cart", JSON.stringify(cart.filter((i: any) => i.quantity > 0)));
  window.dispatchEvent(new Event("firoza-cart"));
  // Cart lives locally; checkout sends exact items. (Server-cart sync here
  // used to double quantities on retry / order stale items.)
}


// Wishlist (King): heart add/remove, persisted in localStorage; synced to
// server account when logged in (client). Guest keeps it on the device.
export function getWishlist(): any[] {
  try { return JSON.parse(localStorage.getItem("firoza-wishlist") || "[]"); } catch { return []; }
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
export function WishlistButton({ p, big = false }: { p: any; big?: boolean }) {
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
        : `shrink-0 grid place-items-center w-10 h-10 rounded-full border-2 transition active:scale-90 ${active ? "border-pink-500 bg-pink-50 text-pink-600" : "border-pink-200 text-pink-500 hover:bg-pink-50"}`}>
      <Heart size={big ? 20 : 18} fill={active ? "currentColor" : "none"} />
      {big && <span>{active ? L("পছন্দে আছে ❤️", "In Wishlist ❤️") : t("wishlist")}</span>}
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
      className="flex flex-col items-center px-1.5 sm:px-2 py-1 text-lg leading-none hover:text-purple-700">
      <span aria-hidden="true">{dark ? "☀️" : "🌙"}</span>
      <span className="hidden md:inline text-xs mt-0.5">{dark ? t("light") : t("dark")}</span>
    </button>
  );
}

// Buy Now: checkout reads this single item instead of the cart (cart is preserved).
export function buyNow(p: any, qty = 1) {
  const item = { _id: p._id, name: p.name, price: p.effectivePrice ?? p.price, image: p.images?.[0], quantity: qty };
  try { localStorage.setItem("firoza-buynow", JSON.stringify([item])); } catch {}
  location.href = localStorage.getItem("firoza-token") ? "/checkout" : "/login?next=/checkout";
}

export function Header() {
  const { lang, t } = useLang();
  const pathname = usePathname();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [count, setCount] = useState(0);
  const [wishCount, setWishCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  // King: mobile hamburger stays sticky while scrolling. The banner and
  // mobile search row live OUTSIDE the sticky header (below), so they
  // scroll away naturally and the sticky header height never changes.
  // (Hiding them on scroll shrank the in-flow header, shifted the page
  // and toggled repeatedly near the threshold — navbar lafa-lafi.)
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
    return () => { window.removeEventListener("firoza-cart", sync); window.removeEventListener("firoza-wishlist", syncWish); window.removeEventListener("firoza-user", syncUser); };
  }, []);
  const nav = [[t("home"), "/"], [t("shop"), "/shop"], [t("chocolates"), "/shop?category=chocolate-confectionery"], [t("cosmetics"), "/shop?category=cosmetics-beauty"], [t("skincare"), "/shop?category=skin-care"], [t("grocery"), "/shop?category=grocery-essentials"], [t("babyCare"), "/shop?category=baby-care"], [t("imported"), "/shop?imported=1"]];
  return (
    <>
    <header className="sticky top-0 z-50 bg-white shadow-sm transform-gpu">
      <div className="max-w-7xl mx-auto px-2 sm:px-3 py-3 flex items-center gap-1.5 sm:gap-3">
        <button className="md:hidden p-2 -ml-1 shrink-0 rounded-full hover:bg-purple-50 active:bg-purple-100" onClick={() => setOpen(!open)} aria-label={t("menu")} aria-expanded={open}>{open ? <X /> : <Menu />}</button>
        <Link href="/" className="shrink-0 flex items-center gap-2 sm:gap-2.5 leading-none" aria-label="Firoza Super Shop">
          <img src="/logo-mark.svg" alt="Firoza Super Shop logo" className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl object-cover shadow-sm" />
          <span><span className="text-[15px] min-[400px]:text-lg sm:text-3xl font-black grad-text">FIROZA</span>
          <span className="block text-[9px] sm:text-[10px] tracking-[0.18em] sm:tracking-[0.3em] font-bold text-slate-500">SUPER SHOP</span></span>
        </Link>
        <form className="flex-1 hidden lg:flex" onSubmit={e => { e.preventDefault(); location.href = "/shop?search=" + encodeURIComponent(q); }}>
          <div className="flex w-full border-2 border-purple-200 rounded-full overflow-hidden focus-within:border-purple-500">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={t("searchPlaceholder")} className="flex-1 px-4 py-2 outline-none min-w-0" />
            <VisualSearchButton /><button className="grad text-white px-5" aria-label={t("search")}><Search size={18} /></button>
          </div>
        </form>
        <div className="ml-auto flex items-center gap-0.5 sm:gap-3 text-sm shrink-0">
          <span className="hidden lg:flex items-center gap-1"><LangToggle /></span><ThemeToggle />
          <NotificationBell />
          {user ? (
            <Link href="/profile" className="flex flex-col items-center px-1.5 sm:px-2 py-1 hover:text-purple-700">
              {user?.avatar
                ? <img src={user.avatar} alt="" className="w-6 h-6 rounded-full object-cover border-2 border-purple-300" />
                : <User size={20} />}
              <span className="text-[11px] sm:text-xs font-bold">{(user.name || "").split(" ")[0]}</span>
            </Link>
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
          <Link href="/wishlist" className="relative hidden sm:flex flex-col items-center px-1.5 sm:px-2 py-1 hover:text-pink-600"><Heart size={20} /><span className="hidden lg:inline text-xs">{t("wishlist")}</span>{wishCount > 0 && <span className="absolute -top-1 right-0 bg-pink-600 text-white text-[10px] rounded-full px-1.5 py-0.5">{wishCount}</span>}</Link>
          <Link href="/cart" className="relative hidden sm:flex flex-col items-center px-1.5 sm:px-2 py-1 hover:text-purple-700">
            <ShoppingCart size={20} /><span className="hidden lg:inline text-xs">{t("cart")}</span>
            {count > 0 && <span className="absolute -top-1 right-0 grad text-white text-[10px] rounded-full px-1.5 py-0.5">{count}</span>}
          </Link>
        </div>
      </div>
      <nav className="hidden md:block border-t">
        <div className="max-w-7xl mx-auto px-4 flex gap-5 lg:gap-8 py-3 text-[15px] lg:text-base font-semibold overflow-x-auto no-scrollbar">
          {nav.map(([label, href]) => <Link key={label} href={href} className="hover:text-purple-700 whitespace-nowrap">{label}</Link>)}
          <Link href="/shop?flash=1" className="ml-auto text-pink-600 font-bold whitespace-nowrap">⚡ {t("flashSale")}</Link>
        </div>
      </nav>
      {open && (
        <nav className="md:hidden border-t bg-white px-4 py-3 grid grid-cols-2 gap-2 text-sm font-medium max-h-[calc(100dvh-64px)] overflow-y-auto">
          <span className="col-span-2 flex items-center gap-3 pb-1 border-b"><LangToggle /><ThemeToggle /></span>
          {nav.map(([label, href]) => <Link key={label} href={href} onClick={() => setOpen(false)} className="py-2">{label}</Link>)}
          <Link href="/shop?flash=1" className="py-2 text-pink-600 font-bold" onClick={() => setOpen(false)}>⚡ {t("flashSale")}</Link>
          <Link href="/orders" className="py-2" onClick={() => setOpen(false)}>{t("myOrders")}</Link>
          {!user && <Link href="/login" className="py-2 font-black text-purple-700" onClick={() => setOpen(false)}>👤 {t("login")}</Link>}
          {!user && <Link href="/register" className="py-2 font-black text-pink-600" onClick={() => setOpen(false)}>✨ {t("signup")} — {t("createAccount")}</Link>}
          <Link href="/profile" className="py-2" onClick={() => setOpen(false)}>{t("profile")}</Link>
          <Link href="/wishlist" className="py-2" onClick={() => setOpen(false)}>❤️ {t("wishlist")}{wishCount > 0 ? ` (${wishCount})` : ""}</Link>
          {user && <button className="py-2 text-left font-bold text-red-600" onClick={async () => { await api("/api/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken: localStorage.getItem("firoza-refresh-token") || "" }) }).catch(() => {}); clearSession(); setOpen(false); location.href = "/login"; }}>{L("লগআউট", "Logout")}</button>}
        </nav>
      )}

    </header>
    <NotificationPermissionBanner />
    <div className="lg:hidden flex px-3 py-3 items-center gap-2 bg-white">
      <form className="flex-1 min-w-0" onSubmit={e => { e.preventDefault(); location.href = "/shop?search=" + encodeURIComponent(q); }}>
        <div className="flex border-2 border-purple-200 rounded-full overflow-hidden">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t("searchProducts")} className="flex-1 px-4 py-2 outline-none min-w-0" />
          <VisualSearchButton /><button className="grad text-white px-4" aria-label={t("search")}><Search size={18} /></button>
        </div>
      </form>
      <LangToggle />
    </div>
      {/* Mobile bottom navbar (King): Home Shop Cart Wishlist only; profile only when logged in, signup stays on top */}
      <nav className={`md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white transform-gpu will-change-transform border-t shadow-[0_-4px_20px_rgba(109,40,217,0.12)] grid ${user ? "grid-cols-5" : "grid-cols-4"} text-slate-700 pb-[env(safe-area-inset-bottom)]`} aria-label={L("মোবাইল নেভিগেশন", "Mobile navigation")}>
        <Link href="/" aria-current={pathname === "/" ? "page" : undefined} className={`flex flex-col items-center gap-0.5 py-2 min-h-11 ${pathname === "/" ? "text-purple-700" : ""}`}><Home size={22} /><span className="text-[11px] leading-none font-bold">{t("home")}</span></Link>
        <Link href="/shop" aria-current={pathname === "/shop" ? "page" : undefined} className={`flex flex-col items-center gap-0.5 py-2 min-h-11 ${pathname === "/shop" ? "text-purple-700" : ""}`}><Store size={22} /><span className="text-[11px] leading-none font-bold">{t("shop")}</span></Link>
        <Link href="/cart" aria-current={pathname === "/cart" ? "page" : undefined} className={`relative flex flex-col items-center gap-0.5 py-2 min-h-11 ${pathname === "/cart" ? "text-purple-700" : ""}`}><ShoppingCart size={22} /><span className="text-[11px] leading-none font-bold">{t("cart")}</span>{count > 0 && <span className="absolute top-1 right-1/2 translate-x-5 grad text-white text-[10px] rounded-full px-1.5 py-0.5">{count}</span>}</Link>
        <Link href="/wishlist" className="relative flex flex-col items-center gap-0.5 py-2 text-pink-600"><Heart size={22} /><span className="text-[11px] leading-none font-bold">{t("wishlist")}</span>{wishCount > 0 && <span className="absolute top-1 right-1/2 translate-x-5 bg-pink-600 text-white text-[10px] rounded-full px-1.5 py-0.5">{wishCount}</span>}</Link>
        {user && (
          <Link href="/profile" className="flex flex-col items-center gap-0.5 py-2 font-black text-purple-700">
            {user?.avatar ? <img src={user.avatar} alt="" className="w-6 h-6 rounded-full object-cover border-2 border-purple-300" /> : <User size={22} />}
            <span className="text-[11px] leading-none">{t("profile")}</span>
          </Link>
        )}
      </nav>
    </>
  );
}

export function Footer() {
  const { t } = useLang();
  return (
    <footer className="mt-16 bg-[#17102e] text-purple-100">
      <div className="max-w-7xl mx-auto px-4 py-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 text-sm">
        <div>
          <div className="flex items-center gap-3"><img src="/logo-mark.svg" alt="Firoza Super Shop logo" className="w-12 h-12 rounded-2xl object-cover shadow" /><div className="text-2xl font-black text-white">FIROZA <span className="block text-pink-400 text-sm tracking-[0.3em]">SUPER SHOP</span></div></div>
          <p className="mt-2 text-purple-200">{t("footerDesc")}</p>
          <p className="mt-3">{t("weAccept")}</p>
        </div>
        <div><h4 className="font-bold text-white mb-2">{t("quickLinks")}</h4>{[[t("shop"), "/shop"], [t("flashSale"), "/shop?flash=1"], [t("importedProducts"), "/shop?imported=1"], [t("myOrders"), "/orders"], [t("wishlist"), "/wishlist"]].map(([x, href]) => <Link key={x} href={href} className="block py-2 hover:text-white">{x}</Link>)}</div>
        <div><h4 className="font-bold text-white mb-2">{t("customerService")}</h4><Link href="/orders" className="block py-2 hover:text-white">{t("trackOrder")}</Link><p className="py-1">{t("returns")}</p><p className="py-1">{t("deliveryInfo")}</p><p className="py-1">{t("privacy")}</p></div>
        <div>
          <h4 className="font-bold text-white mb-2">{t("newsletter")}</h4>
          <p className="mb-2">{t("newsletterSub")}</p>
          <form onSubmit={e => { e.preventDefault(); api("/api/newsletter",{method:"POST",body:JSON.stringify({email:(e.target as any).email.value})}).then(()=>alert(t("subscribed"))).catch((err:any)=>alert(err.message)); }} className="flex rounded-full overflow-hidden bg-white">
            <input required name="email" type="email" placeholder={t("yourEmail")} className="flex-1 px-3 py-2 text-slate-800 outline-none min-w-0" />
            <button className="grad text-white px-4 shrink-0">{t("join")}</button>
          </form>
        </div>
      </div>
      <div className="border-t border-white/10 text-center text-xs py-3">© {new Date().getFullYear()} Firoza Super Shop. {t("rights")}</div>
    </footer>
  );
}

export function ProductCard({ p, delay = 0 }: { p: any; delay?: number }) {
  const { t } = useLang();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const out = p.availableStock === 0;
  return (
    <Reveal delay={delay}>
      <motion.div whileHover={{ y: -5 }} className="bg-white rounded-2xl border border-slate-200/75 shadow-sm hover:shadow-xl transition overflow-hidden h-full flex flex-col min-w-0">
        {/* Template: discount badge top-left, floating share top-right */}
        <div className="relative w-full aspect-[4/3] max-h-52 sm:max-h-60 overflow-hidden shrink-0 bg-gradient-to-br from-purple-50 via-pink-50 to-cyan-50">
          <Link href={`/product/${p.slug || p._id}`} className="absolute inset-0 block" aria-label={p.name}>
            {p.images?.[0]
              ? <img src={p.images[0]} alt={p.name} className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
              : <div className="absolute inset-0 grid place-items-center text-5xl sm:text-6xl">🛍️</div>}
            {out && <span className="absolute inset-0 bg-white/70 grid place-items-center font-bold text-red-600">{t("outOfStock")}</span>}
          </Link>
          {p.discountPercent > 0 && <span className="absolute top-2.5 left-2.5 grad text-white text-[11px] font-bold px-2 py-0.5 rounded-full shadow-sm">-{p.discountPercent}%</span>}
          <span className="absolute top-2.5 right-2.5 z-10">
            <ShareButton floating title={`${p.name} — Firoza Super Shop`} text={`🛍️ ${p.name} — ${taka(p.effectivePrice ?? p.price)} | Firoza Super Shop (আসল পণ্য, ক্যাশ অন ডেলিভারি)`} path={`/product/${p.slug || p._id}`} />
          </span>
        </div>
        <div className="p-3 flex flex-col gap-1 flex-1">
          <span className="text-[11px] uppercase tracking-wide text-purple-600 font-bold">{p.brand?.name || "Firoza"}</span>
          <Link href={`/product/${p.slug || p._id}`} className="font-semibold text-sm sm:text-base leading-snug line-clamp-2 hover:text-purple-700 break-words">{p.name}</Link>
          <span className="text-xs text-slate-500">{p.packageSize} {out ? "" : `• ${p.availableStock} ${t("inStock")}`}</span>
          <span className="flex items-center gap-1 text-xs text-amber-500"><Star size={13} fill="currentColor" /> {Number(p.rating || 0).toFixed(1)} <span className="text-slate-400">({p.reviewCount || 0})</span></span>
          <div className="mt-auto pt-1">
            <span className="text-base sm:text-lg font-black text-purple-700">{taka(p.effectivePrice ?? p.price)}</span>{" "}
            {p.discountPrice && p.discountPrice < p.price && <span className="text-sm text-slate-400 line-through">{taka(p.price)}</span>}
          </div>
          {/* Template zero-overflow: quantity pill + wishlist row, then
              full-width Add to Cart and Buy Now stacked — no truncation */}
          <div className="flex items-center gap-1.5 mt-2">
            <div className="flex flex-1 items-center justify-between h-10 rounded-full border border-slate-200 bg-slate-50/70 px-1">
              <button className="grid h-8 w-8 place-items-center rounded-full hover:bg-white" onClick={() => setQty(Math.max(1, qty - 1))} aria-label={t("decrease")}><Minus size={14} /></button>
              <span className="text-xs font-bold tabular-nums">{qty}</span>
              <button className="grid h-8 w-8 place-items-center rounded-full hover:bg-white" onClick={() => setQty(Math.min(typeof p.availableStock === "number" ? p.availableStock : 999, qty + 1))} aria-label={t("increase")}><Plus size={14} /></button>
            </div>
            <WishlistButton p={p} />
          </div>
          <div className="flex flex-col gap-1.5 mt-2">
            <button disabled={out} onClick={() => { addToLocalCart(p, qty); setAdded(true); setTimeout(() => setAdded(false), 2200); }}
              className="w-full h-10 whitespace-nowrap grad text-white rounded-full px-2 text-[13px] sm:text-sm font-bold shadow-sm transition active:scale-[0.98] disabled:opacity-40">
              {added ? t("added") : t("addToCart")}
            </button>
            <button disabled={out} onClick={() => buyNow(p, qty)}
              className="w-full h-10 whitespace-nowrap bg-slate-900 text-white rounded-full px-2 text-[13px] sm:text-sm font-bold transition active:scale-[0.98] disabled:opacity-40">
              ⚡ {t("buyNow")}
            </button>
          </div>
          {added && (
            <div role="status" className="pointer-events-none fixed bottom-24 left-1/2 z-[130] -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xl dark:bg-white dark:text-slate-900">
              ✅ {t("added")}
            </div>
          )}
        </div>
      </motion.div>
    </Reveal>
  );
}

export function SectionTitle({ title, sub, href }: any) {
  const { t } = useLang();
  return (
    <Reveal><div className="flex items-end justify-between gap-3 mb-4">
      <div className="min-w-0"><h2 className="text-xl sm:text-2xl lg:text-3xl font-black">{title}</h2>{sub && <p className="text-sm text-slate-500">{sub}</p>}</div>
      {href && <Link href={href} className="text-purple-700 font-bold text-sm whitespace-nowrap shrink-0">{t("viewAll")}</Link>}
    </div></Reveal>
  );
}
