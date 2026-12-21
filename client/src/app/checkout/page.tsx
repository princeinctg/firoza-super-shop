"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/ui";
import { api, taka, token } from "@/lib/api";

const PAYMENTS = [["COD", "💵 Cash on Delivery"], ["bKash", "📱 bKash"], ["Nagad", "📱 Nagad"], ["Rocket", "📱 Rocket"], ["Upay", "📱 Upay"], ["Bank", "🏦 Bank Payment"]];
export default function Checkout() {
  const [cart, setCart] = useState<any[]>([]);
  const [form, setForm] = useState({ fullName: "", phone: "", division: "Dhaka", district: "Dhaka", area: "", details: "", instructions: "" });
  const [payment, setPayment] = useState("COD");
  const [coupon, setCoupon] = useState("");
  const [discount, setDiscount] = useState(0);
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setCart(JSON.parse(localStorage.getItem("firoza-cart") || "[]")), []);
  const subtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);
  const delivery = subtotal - discount >= 1500 ? 0 : 60;
  const total = subtotal - discount + delivery;
  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  async function applyCoupon() {
    try { const d = await api("/api/coupons/validate", { method: "POST", body: JSON.stringify({ code: coupon }) }); setDiscount(d.discount); setMsg(`Coupon applied: -${taka(d.discount)}`); }
    catch (e: any) { setDiscount(0); setMsg(e.message + " (login + server cart needed for coupon)"); }
  }
  async function placeOrder(e: any) {
    e.preventDefault();
    if (!token()) { setMsg("Please login first to place order."); return; }
    setBusy(true); setMsg("");
    try {
      // sync local cart to server cart
      for (const i of cart) if (!String(i._id).startsWith("sample"))
        await api("/api/cart", { method: "POST", body: JSON.stringify({ productId: i._id, quantity: i.quantity }) }).catch(() => {});
      const d = await api("/api/orders", { method: "POST", body: JSON.stringify({ address: form, paymentMethod: payment, couponCode: discount ? coupon : undefined }) });
      localStorage.removeItem("firoza-cart"); window.dispatchEvent(new Event("firoza-cart"));
      setDone(d.data);
    } catch (err: any) { setMsg(err.message); }
    setBusy(false);
  }
  if (done) return (
    <div className="pt-10 max-w-xl mx-auto text-center">
      <Reveal><div className="bg-white rounded-3xl shadow p-8">
        <p className="text-6xl">🎉</p><h1 className="text-2xl font-black mt-3">Order Placed!</h1>
        <p className="text-slate-500 mt-2">Order <b>{done.orderNumber}</b> • Total <b>{taka(done.total)}</b> • {done.paymentMethod}</p>
        <Link href="/orders" className="grad text-white font-bold px-6 py-3 rounded-full inline-block mt-5">Track My Order</Link>
      </div></Reveal>
    </div>
  );
  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white";
  return (
    <div className="pt-6 max-w-5xl mx-auto">
      <h1 className="text-3xl font-black mb-5">Checkout</h1>
      <form onSubmit={placeOrder} className="grid lg:grid-cols-[1fr_340px] gap-5 items-start">
        <Reveal>
          <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
            <h2 className="font-black text-lg">Delivery Address</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <input required placeholder="Full name" value={form.fullName} onChange={set("fullName")} className={input} />
              <input required placeholder="Mobile number" value={form.phone} onChange={set("phone")} className={input} />
              <input placeholder="Division" value={form.division} onChange={set("division")} className={input} />
              <input required placeholder="District" value={form.district} onChange={set("district")} className={input} />
              <input placeholder="Area / Thana" value={form.area} onChange={set("area")} className={input} />
              <input placeholder="Delivery instructions (optional)" value={form.instructions} onChange={set("instructions")} className={input} />
            </div>
            <textarea required placeholder="House, road, flat — full address" value={form.details} onChange={set("details")} className={input} rows={2} />
            <h2 className="font-black text-lg pt-2">Payment Method</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PAYMENTS.map(([v, label]) => (
                <button type="button" key={v} onClick={() => setPayment(v)}
                  className={`border-2 rounded-2xl py-3 font-bold text-sm ${payment === v ? "border-purple-600 bg-purple-50 text-purple-700" : "border-slate-200"}`}>{label}</button>
              ))}
            </div>
            {payment !== "COD" && <p className="text-sm text-amber-600 bg-amber-50 rounded-xl p-3">Online payment gateway activation pending merchant credentials — order will be placed as Pending payment, our team will confirm. COD is fully active.</p>}
          </div>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="bg-white rounded-3xl shadow-sm p-5 lg:sticky lg:top-36">
            <h2 className="font-black text-lg mb-3">Summary ({cart.length} items)</h2>
            {cart.map(i => <p key={i._id} className="flex justify-between text-sm py-1"><span className="truncate mr-2">{i.name} ×{i.quantity}</span><b>{taka(i.price * i.quantity)}</b></p>)}
            <div className="flex gap-2 mt-3">
              <input value={coupon} onChange={e => setCoupon(e.target.value)} placeholder="Coupon (FIROZA200)" className="border rounded-full px-3 py-2 flex-1 min-w-0 outline-none" />
              <button type="button" onClick={applyCoupon} className="bg-purple-100 text-purple-700 font-bold px-4 rounded-full">Apply</button>
            </div>
            <div className="space-y-2 text-sm mt-4 border-t pt-3">
              <p className="flex justify-between"><span>Subtotal</span><b>{taka(subtotal)}</b></p>
              {discount > 0 && <p className="flex justify-between text-green-600"><span>Discount</span><b>-{taka(discount)}</b></p>}
              <p className="flex justify-between"><span>Delivery</span><b>{delivery === 0 ? "FREE" : taka(delivery)}</b></p>
              <p className="flex justify-between text-lg"><span>Total</span><b className="text-purple-700">{taka(total)}</b></p>
            </div>
            {msg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3 mt-3">{msg}</p>}
            <button disabled={busy || cart.length === 0} className="grad text-white font-black w-full py-3.5 rounded-full mt-4 disabled:opacity-40">
              {busy ? "Placing order…" : `Place Order • ${taka(total)}`}
            </button>
            {!token() && <p className="text-center text-sm mt-2">Already have account? <Link href="/login" className="text-purple-700 font-bold">Login</Link></p>}
          </div>
        </Reveal>
      </form>
    </div>
  );
}
