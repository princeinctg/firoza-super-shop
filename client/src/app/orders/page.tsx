"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/ui";
import { api, taka, token } from "@/lib/api";
export default function Orders() {
  const [orders, setOrders] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const load = () => api("/api/orders").then(d => setOrders(d.data)).catch(e => setMsg(e.message));
  useEffect(() => { if (token()) load(); else setMsg("Please login to see your orders."); }, []);
  const color: any = { Pending: "bg-amber-100 text-amber-700", Confirmed: "bg-blue-100 text-blue-700", Delivered: "bg-green-100 text-green-700", Cancelled: "bg-red-100 text-red-600", Shipped: "bg-purple-100 text-purple-700" };
  return (
    <div className="pt-6 max-w-4xl mx-auto">
      <h1 className="text-3xl font-black mb-5">My Orders 📦</h1>
      {msg && <Reveal><div className="bg-white rounded-3xl p-8 text-center"><p className="text-slate-500 mb-4">{msg}</p><Link href="/login" className="grad text-white font-bold px-6 py-3 rounded-full inline-block">Login</Link></div></Reveal>}
      <div className="space-y-3">
        {orders.map((o, i) => (
          <Reveal key={o._id} delay={i * 0.05}>
            <div className="bg-white rounded-3xl shadow-sm p-5">
              <div className="flex flex-wrap gap-2 items-center">
                <b>{o.orderNumber}</b>
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${color[o.status] || "bg-slate-100"}`}>{o.status}</span>
                <span className="text-xs text-slate-500">{new Date(o.createdAt).toLocaleString()}</span>
                <b className="ml-auto text-purple-700">{taka(o.total)}</b>
              </div>
              <p className="text-sm text-slate-600 mt-2">{o.items.map((x: any) => `${x.name} ×${x.quantity}`).join(", ")}</p>
              <p className="text-sm text-slate-500 mt-1">{o.paymentMethod} • {o.paymentStatus} • {o.address?.district}</p>
              <div className="flex gap-2 mt-3">
                {["Pending", "Confirmed"].includes(o.status) && (
                  <button onClick={() => api(`/api/orders/${o._id}/cancel`, { method: "POST" }).then(load)} className="text-red-600 border border-red-200 font-bold text-sm px-4 py-1.5 rounded-full">Cancel Order</button>
                )}
                <button onClick={() => window.print()} className="text-purple-700 border border-purple-200 font-bold text-sm px-4 py-1.5 rounded-full">Invoice / Print</button>
              </div>
            </div>
          </Reveal>
        ))}
      </div>
    </div>
  );
}
