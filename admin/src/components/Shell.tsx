"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { LayoutDashboard, Package, ShoppingBag, Layers, LogOut, Menu, X } from "lucide-react";

export const Reveal = ({ children, delay = 0, className }: any) => (
  <motion.div className={className} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.5, delay }}>{children}</motion.div>
);
const NAV = [["Dashboard", "/", LayoutDashboard], ["Products", "/products", Package], ["Orders", "/orders", ShoppingBag], ["Categories", "/categories", Layers]] as const;
export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (path !== "/login" && !localStorage.getItem("firoza-admin-token")) router.push("/login"); }, [path, router]);
  if (path === "/login") return <>{children}</>;
  const side = (
    <div className="p-4">
      <div className="leading-none mb-6"><span className="text-2xl font-black grad-text">FIROZA</span><span className="block text-[10px] tracking-[0.3em] font-bold text-slate-500">SUPER SHOP • ADMIN</span></div>
      <nav className="space-y-1">
        {NAV.map(([label, href, Icon]: any) => (
          <Link key={href} href={href} onClick={() => setOpen(false)}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium ${path === href ? "grad text-white shadow" : "hover:bg-purple-50"}`}>
            <Icon size={18} /> {label}
          </Link>
        ))}
        <button onClick={() => { localStorage.removeItem("firoza-admin-token"); router.push("/login"); }}
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium text-red-600 hover:bg-red-50 w-full"><LogOut size={18} /> Logout</button>
      </nav>
    </div>
  );
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="hidden lg:block bg-white shadow-sm sticky top-0 h-screen">{side}</aside>
      <div className="min-w-0">
        <header className="lg:hidden sticky top-0 z-40 bg-white shadow-sm px-4 py-3 flex items-center gap-3">
          <button onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X /> : <Menu />}</button>
          <b className="grad-text text-xl">FIROZA ADMIN</b>
        </header>
        {open && <div className="lg:hidden bg-white shadow">{side}</div>}
        <main className="p-3 sm:p-5 lg:p-7 max-w-[1400px] mx-auto w-full">{children}</main>
      </div>
    </div>
  );
}
