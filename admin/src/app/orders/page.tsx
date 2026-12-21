"use client";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/Shell";
import { api, taka } from "@/lib/api";
const STATUSES = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "Delivered", "Cancelled", "ReturnRequested", "Returned", "Refunded"];
export default function AdminOrders() {
  const [orders, setOrders] = useState<any[]>([]);
  const [filter, setFilter] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => api("/api/admin/orders" + (filter ? "?status=" + filter : "")).then(d => setOrders(d.data)).catch(e => setMsg(e.message));
  useEffect(() => { load(); }, [filter]);
  return (
    <div>
      <div className="flex flex-wrap gap-3 items-center mb-4">
        <h1 className="text-2xl sm:text-3xl font-black">Orders 🧾</h1>
        <select value={filter} onChange={e => setFilter(e.target.value)} className="ml-auto border rounded-full px-3 py-2 bg-white">
          <option value="">All Statuses</option>{STATUSES.map(s => <option key={s}>{s}</option>)}
        </select>
      </div>
      {msg && <p className="bg-red-50 text-red-600 rounded-xl p-3 mb-3 text-sm">{msg}</p>}
      <div className="space-y-3">
        {orders.map((o, i) => (
          <Reveal key={o._id} delay={(i % 5) * 0.04}>
            <div className="bg-white rounded-3xl shadow-sm p-4">
              <div className="flex flex-wrap gap-2 items-center">
                <b>{o.orderNumber}</b>
                <span className="text-sm text-slate-500">{o.user?.name} • {o.user?.phone || o.user?.email}</span>
                <span className="text-xs bg-purple-50 text-purple-700 font-bold px-2 py-1 rounded-full">{o.paymentMethod} • {o.paymentStatus}</span>
                <b className="ml-auto text-purple-700">{taka(o.total)}</b>
              </div>
              <p className="text-sm text-slate-600 mt-1">{o.items.map((x: any) => `${x.name} ×${x.quantity}`).join(", ")}</p>
              <p className="text-xs text-slate-400">{o.address?.details}, {o.address?.district} • {new Date(o.createdAt).toLocaleString()}</p>
              <div className="flex flex-wrap gap-2 mt-3 items-center">
                <span className="text-sm font-medium">Status:</span>
                <select value={o.status} onChange={e => api(`/api/admin/orders/${o._id}/status`, { method: "PATCH", body: JSON.stringify({ status: e.target.value }) }).then(load).catch(err => setMsg(err.message))}
                  className="border-2 border-purple-200 rounded-full px-3 py-1.5 font-bold text-sm bg-white">
                  {STATUSES.map(s => <option key={s}>{s}</option>)}
                </select>
                {o.paymentStatus !== "Paid" && (
                  <button onClick={() => api(`/api/admin/orders/${o._id}/payment`, { method: "PATCH", body: JSON.stringify({ paymentStatus: "Paid" }) }).then(load)}
                    className="bg-green-100 text-green-700 font-bold text-sm px-4 py-1.5 rounded-full">Mark Paid</button>
                )}
              </div>
            </div>
          </Reveal>
        ))}
        {orders.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">No orders yet.</p>}
      </div>
    </div>
  );
}
