"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Search, ShoppingCart, Heart, User, Menu, X, Plus, Minus, Star } from "lucide-react";
import { taka, api, token } from "@/lib/api";

export const Reveal = ({ children, delay = 0, className }: any) => (
  <motion.div className={className} initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.55, delay, ease: "easeOut" }}>{children}</motion.div>
);

export function cartCount() {
  try { return JSON.parse(localStorage.getItem("firoza-cart") || "[]").reduce((s: number, i: any) => s + i.quantity, 0); } catch { return 0; }
}
export function addToLocalCart(p: any, qty = 1) {
  const cart = JSON.parse(localStorage.getItem("firoza-cart") || "[]");
  const item = cart.find((i: any) => i._id === p._id);
  if (item) item.quantity += qty; else cart.push({ _id: p._id, name: p.name, price: p.effectivePrice ?? p.price, image: p.images?.[0], quantity: qty });
  localStorage.setItem("firoza-cart", JSON.stringify(cart));
  window.dispatchEvent(new Event("firoza-cart"));
  if (token() && !String(p._id).startsWith("sample")) api("/api/cart", { method: "POST", body: JSON.stringify({ productId: p._id, quantity: qty }) }).catch(() => {});
}

export function Header() {
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [user, setUser] = useState<any>(null);
  useEffect(() => {
    const sync = () => setCount(cartCount());
    sync(); window.addEventListener("firoza-cart", sync);
    try { setUser(JSON.parse(localStorage.getItem("firoza-user") || "null")); } catch {}
    return () => window.removeEventListener("firoza-cart", sync);
  }, []);
  const nav = [["Home", "/"], ["Shop", "/shop"], ["Chocolates", "/shop?category=chocolate-confectionery"], ["Cosmetics", "/shop?category=cosmetics-beauty"], ["Skincare", "/shop?category=skin-care"], ["Grocery", "/shop?category=grocery-essentials"], ["Baby Care", "/shop?category=baby-care"], ["Imported", "/shop?imported=1"]];
  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur shadow-sm">
      <div className="grad text-white text-xs sm:text-sm">
        <div className="max-w-7xl mx-auto px-3 py-1.5 flex justify-between gap-2">
          <span>🚚 ৳১,৫০০+ অর্ডারে ফ্রি ডেলিভারি</span>
          <span className="hidden sm:inline">100% Authentic Imported Products</span>
          {process.env.NEXT_PUBLIC_CALL_NUMBER && (
            <a href={`tel:${process.env.NEXT_PUBLIC_CALL_NUMBER}`} className="hidden md:inline font-bold">📞 {process.env.NEXT_PUBLIC_CALL_NUMBER}</a>
          )}
        </div>
      </div>
      <div className="max-w-7xl mx-auto px-3 py-3 flex items-center gap-3">
        <button className="lg:hidden p-2" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X /> : <Menu />}</button>
        <Link href="/" className="shrink-0 leading-none">
          <span className="text-2xl sm:text-3xl font-black grad-text">FIROZA</span>
          <span className="block text-[10px] tracking-[0.3em] font-bold text-slate-500">SUPER SHOP</span>
        </Link>
        <form className="flex-1 hidden sm:flex" onSubmit={e => { e.preventDefault(); location.href = "/shop?search=" + encodeURIComponent(q); }}>
          <div className="flex w-full border-2 border-purple-200 rounded-full overflow-hidden focus-within:border-purple-500">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search chocolates, cosmetics, skincare…" className="flex-1 px-4 py-2 outline-none min-w-0" />
            <button className="grad text-white px-5" aria-label="Search"><Search size={18} /></button>
          </div>
        </form>
        <div className="ml-auto flex items-center gap-1 sm:gap-3 text-sm">
          <Link href={user ? "/orders" : "/login"} className="flex flex-col items-center px-2 py-1 hover:text-purple-700">
            <User size={20} /><span className="hidden md:inline text-xs">{user ? user.name.split(" ")[0] : "Login"}</span>
          </Link>
          <Link href="/shop" className="hidden sm:flex flex-col items-center px-2 py-1 hover:text-pink-600"><Heart size={20} /><span className="hidden md:inline text-xs">Wishlist</span></Link>
          <Link href="/cart" className="relative flex flex-col items-center px-2 py-1 hover:text-purple-700">
            <ShoppingCart size={20} /><span className="hidden md:inline text-xs">Cart</span>
            {count > 0 && <span className="absolute -top-1 right-0 grad text-white text-[10px] rounded-full px-1.5 py-0.5">{count}</span>}
          </Link>
        </div>
      </div>
      <form className="sm:hidden px-3 pb-3" onSubmit={e => { e.preventDefault(); location.href = "/shop?search=" + encodeURIComponent(q); }}>
        <div className="flex border-2 border-purple-200 rounded-full overflow-hidden">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search products…" className="flex-1 px-4 py-2 outline-none min-w-0" />
          <button className="grad text-white px-4" aria-label="Search"><Search size={18} /></button>
        </div>
      </form>
      <nav className="hidden lg:block border-t">
        <div className="max-w-7xl mx-auto px-3 flex gap-6 py-2 text-sm font-medium overflow-x-auto no-scrollbar">
          {nav.map(([label, href]) => <Link key={label} href={href} className="hover:text-purple-700 whitespace-nowrap">{label}</Link>)}
          <Link href="/shop?flash=1" className="ml-auto text-pink-600 font-bold whitespace-nowrap">⚡ Flash Sale</Link>
        </div>
      </nav>
      {open && (
        <nav className="lg:hidden border-t bg-white px-4 py-3 grid grid-cols-2 gap-2 text-sm font-medium">
          {nav.map(([label, href]) => <Link key={label} href={href} onClick={() => setOpen(false)} className="py-2">{label}</Link>)}
          <Link href="/shop?flash=1" className="py-2 text-pink-600 font-bold">⚡ Flash Sale</Link>
          <Link href="/orders" className="py-2">My Orders</Link>
        </nav>
      )}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-16 bg-[#17102e] text-purple-100">
      <div className="max-w-7xl mx-auto px-4 py-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 text-sm">
        <div>
          <div className="text-2xl font-black text-white">FIROZA <span className="text-pink-400 text-sm tracking-widest">SUPER SHOP</span></div>
          <p className="mt-2 text-purple-200">100% authentic imported & local products, delivered across Bangladesh.</p>
          <p className="mt-3">We accept: bKash • Nagad • Rocket • Upay • Bank • COD</p>
        </div>
        <div><h4 className="font-bold text-white mb-2">Quick Links</h4>{["Shop", "Flash Sale", "Imported Products", "My Orders"].map(x => <Link key={x} href="/shop" className="block py-1 hover:text-white">{x}</Link>)}</div>
        <div><h4 className="font-bold text-white mb-2">Customer Service</h4><p className="py-1">Track Order</p><p className="py-1">Returns & Refunds</p><p className="py-1">Delivery Info</p><p className="py-1">Privacy Policy</p></div>
        <div>
          <h4 className="font-bold text-white mb-2">Newsletter</h4>
          <p className="mb-2">Flash sales & new arrivals first.</p>
          <form onSubmit={e => { e.preventDefault(); alert("Subscribed!"); }} className="flex rounded-full overflow-hidden bg-white">
            <input required type="email" placeholder="Your email" className="flex-1 px-3 py-2 text-slate-800 outline-none min-w-0" />
            <button className="grad text-white px-4">Join</button>
          </form>
        </div>
      </div>
      <div className="border-t border-white/10 text-center text-xs py-3">© {new Date().getFullYear()} Firoza Super Shop. All rights reserved.</div>
    </footer>
  );
}

export function ProductCard({ p, delay = 0 }: { p: any; delay?: number }) {
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const out = p.availableStock === 0;
  return (
    <Reveal delay={delay}>
      <motion.div whileHover={{ y: -5 }} className="bg-white rounded-2xl shadow-sm hover:shadow-xl transition overflow-hidden h-full flex flex-col">
        <Link href={`/product/${p._id}`} className="relative block aspect-square bg-gradient-to-br from-purple-50 via-pink-50 to-cyan-50">
          {p.images?.[0]
            ? <img src={p.images[0]} alt={p.name} className="w-full h-full object-cover" loading="lazy" />
            : <div className="w-full h-full grid place-items-center text-6xl">🛍️</div>}
          {p.discountPercent > 0 && <span className="absolute top-2 left-2 grad text-white text-xs font-bold px-2 py-1 rounded-full">-{p.discountPercent}%</span>}
          {out && <span className="absolute inset-0 bg-white/70 grid place-items-center font-bold text-red-600">Out of Stock</span>}
        </Link>
        <div className="p-3 flex flex-col gap-1 flex-1">
          <span className="text-[11px] uppercase tracking-wide text-purple-600 font-bold">{p.brand?.name || "Firoza"}</span>
          <Link href={`/product/${p._id}`} className="font-semibold leading-snug line-clamp-2 hover:text-purple-700">{p.name}</Link>
          <span className="text-xs text-slate-500">{p.packageSize} {out ? "" : `• ${p.availableStock} in stock`}</span>
          <span className="flex items-center gap-1 text-xs text-amber-500"><Star size={13} fill="currentColor" /> {Number(p.rating || 0).toFixed(1)} <span className="text-slate-400">({p.reviewCount || 0})</span></span>
          <div className="mt-auto pt-1">
            <span className="text-lg font-black text-purple-700">{taka(p.effectivePrice ?? p.price)}</span>{" "}
            {p.discountPrice && p.discountPrice < p.price && <span className="text-sm text-slate-400 line-through">{taka(p.price)}</span>}
          </div>
          <div className="flex gap-2 mt-2">
            <div className="flex items-center border rounded-full">
              <button className="px-2 py-1" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Decrease"><Minus size={14} /></button>
              <span className="w-6 text-center text-sm">{qty}</span>
              <button className="px-2 py-1" onClick={() => setQty(qty + 1)} aria-label="Increase"><Plus size={14} /></button>
            </div>
            <button disabled={out} onClick={() => { addToLocalCart(p, qty); setAdded(true); setTimeout(() => setAdded(false), 1200); }}
              className="flex-1 grad text-white rounded-full py-2 text-sm font-bold disabled:opacity-40">
              {added ? "✓ Added" : "Add to Cart"}
            </button>
          </div>
        </div>
      </motion.div>
    </Reveal>
  );
}

export const SectionTitle = ({ title, sub, href }: any) => (
  <Reveal><div className="flex items-end justify-between mb-4">
    <div><h2 className="text-xl sm:text-2xl lg:text-3xl font-black">{title}</h2>{sub && <p className="text-sm text-slate-500">{sub}</p>}</div>
    {href && <Link href={href} className="text-purple-700 font-bold text-sm whitespace-nowrap">View All →</Link>}
  </div></Reveal>
);
