"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/ui";
import { taka } from "@/lib/api";

export default function CartPage() {
  const [cart, setCart] = useState<any[]>([]);
  const load = () => setCart(JSON.parse(localStorage.getItem("firoza-cart") || "[]"));
  useEffect(load, []);
  const save = (c: any[]) => { setCart(c); localStorage.setItem("firoza-cart", JSON.stringify(c)); window.dispatchEvent(new Event("firoza-cart")); };
  const subtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);
  const delivery = subtotal >= 1500 || subtotal === 0 ? 0 : 60;
  return (
    <div className="pt-6 max-w-4xl mx-auto">
      <h1 className="text-3xl font-black mb-5">Shopping Cart 🛒</h1>
      {cart.length === 0 ? (
        <Reveal><div className="bg-white rounded-3xl p-10 text-center"><p className="text-6xl mb-3">🛒</p><p className="text-slate-500 mb-4">Your cart is empty.</p><Link href="/shop" className="grad text-white font-bold px-6 py-3 rounded-full inline-block">Start Shopping</Link></div></Reveal>
      ) : (
        <div className="grid lg:grid-cols-[1fr_320px] gap-5 items-start">
          <div className="space-y-3">
            {cart.map((i, idx) => (
              <Reveal key={i._id} delay={idx * 0.05}>
                <div className="bg-white rounded-2xl shadow-sm p-4 flex gap-4 items-center">
                  <div className="w-16 h-16 rounded-xl bg-purple-50 grid place-items-center text-3xl shrink-0 overflow-hidden">{i.image ? <img src={i.image} alt="" className="w-full h-full object-cover" /> : "🛍️"}</div>
                  <div className="flex-1 min-w-0"><b className="block truncate">{i.name}</b><span className="text-purple-700 font-bold">{taka(i.price)}</span></div>
                  <div className="flex items-center border rounded-full">
                    <button className="px-3 py-1" onClick={() => save(cart.map(x => x._id === i._id ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x))}>−</button>
                    <span className="w-6 text-center">{i.quantity}</span>
                    <button className="px-3 py-1" onClick={() => save(cart.map(x => x._id === i._id ? { ...x, quantity: x.quantity + 1 } : x))}>+</button>
                  </div>
                  <b className="w-20 text-right hidden sm:block">{taka(i.price * i.quantity)}</b>
                  <button className="text-red-500 font-bold" onClick={() => save(cart.filter(x => x._id !== i._id))} aria-label="Remove">✕</button>
                </div>
              </Reveal>
            ))}
          </div>
          <Reveal delay={0.1}>
            <div className="bg-white rounded-3xl shadow-sm p-5 lg:sticky lg:top-36">
              <h2 className="font-black text-lg mb-3">Order Summary</h2>
              <div className="space-y-2 text-sm">
                <p className="flex justify-between"><span>Subtotal</span><b>{taka(subtotal)}</b></p>
                <p className="flex justify-between"><span>Delivery</span><b>{delivery === 0 ? "FREE" : taka(delivery)}</b></p>
                <p className="flex justify-between text-lg border-t pt-2"><span>Total</span><b className="text-purple-700">{taka(subtotal + delivery)}</b></p>
              </div>
              <Link href="/checkout" className="grad text-white font-bold block text-center py-3 rounded-full mt-4">Checkout →</Link>
              <Link href="/shop" className="block text-center text-purple-700 font-bold py-2 text-sm">Continue Shopping</Link>
            </div>
          </Reveal>
        </div>
      )}
    </div>
  );
}
