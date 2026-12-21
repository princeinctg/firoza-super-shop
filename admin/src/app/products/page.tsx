"use client";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/Shell";
import { api, taka } from "@/lib/api";
export default function AdminProducts() {
  const [items, setItems] = useState<any[]>([]);
  const [cats, setCats] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState({ name: "", category: "", price: "", discountPrice: "", physicalStock: "20", packageSize: "", description: "" });
  const load = () => api("/api/admin/products?search=" + encodeURIComponent(search)).then(d => setItems(d.data)).catch(e => setMsg(e.message));
  useEffect(() => { load(); api("/api/categories").then(d => { setCats(d.data); if (d.data[0]) setForm(f => ({ ...f, category: d.data[0]._id })); }).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t); }, [search]);
  async function add(e: any) {
    e.preventDefault();
    try {
      await api("/api/admin/products", { method: "POST", body: JSON.stringify({ ...form, price: Number(form.price), discountPrice: Number(form.discountPrice) || undefined, physicalStock: Number(form.physicalStock) }) });
      setForm({ ...form, name: "", price: "", discountPrice: "" }); setMsg("Product added ✅"); load();
    } catch (err: any) { setMsg(err.message); }
  }
  async function stock(id: string, type: string) {
    const q = prompt(type + " quantity?");
    if (!q) return;
    await api(`/api/admin/products/${id}/stock`, { method: "POST", body: JSON.stringify({ type, quantity: Number(q) }) }).then(load).catch(e => setMsg(e.message));
  }
  const input = "border rounded-xl px-3 py-2.5 outline-none focus:border-purple-500 bg-white w-full";
  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-black mb-4">Products 📦</h1>
      {msg && <p className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm">{msg}</p>}
      <Reveal>
        <form onSubmit={add} className="bg-white rounded-3xl shadow-sm p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <input required placeholder="Product name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className={input} />
          <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className={input}>
            {cats.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
          </select>
          <input required type="number" placeholder="Price ৳" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} className={input} />
          <input type="number" placeholder="Discount price ৳" value={form.discountPrice} onChange={e => setForm({ ...form, discountPrice: e.target.value })} className={input} />
          <input type="number" placeholder="Stock" value={form.physicalStock} onChange={e => setForm({ ...form, physicalStock: e.target.value })} className={input} />
          <input placeholder="Package size (200g)" value={form.packageSize} onChange={e => setForm({ ...form, packageSize: e.target.value })} className={input} />
          <input placeholder="Description" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className={input} />
          <button className="grad text-white font-black rounded-xl py-2.5">+ Add Product</button>
        </form>
      </Reveal>
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search products…" className={input + " mb-3 max-w-md"} />
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead><tr className="text-left text-slate-500 border-b"><th className="p-3">Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Reserved</th><th>Sold</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {items.map(p => (
                <tr key={p._id} className="border-b last:border-0 hover:bg-purple-50/50">
                  <td className="p-3 font-medium">{p.name}<span className="block text-xs text-slate-400">{p.sku}</span></td>
                  <td>{p.category?.name}</td>
                  <td>{taka(p.discountPrice || p.price)}{p.discountPrice ? <span className="text-slate-400 line-through ml-1">{taka(p.price)}</span> : ""}</td>
                  <td><b className={p.availableStock === 0 ? "text-red-600" : p.availableStock <= 5 ? "text-amber-600" : ""}>{p.availableStock}</b></td>
                  <td>{p.reservedStock}</td><td>{p.soldCount}</td>
                  <td>{p.isActive ? "🟢 Active" : "⚪ Inactive"}</td>
                  <td className="whitespace-nowrap">
                    <button onClick={() => stock(p._id, "StockIn")} className="text-green-700 font-bold px-2">Stock In</button>
                    <button onClick={() => stock(p._id, "StockOut")} className="text-red-600 font-bold px-2">Out</button>
                    <button onClick={() => api(`/api/admin/products/${p._id}`, { method: "PATCH", body: JSON.stringify({ isActive: !p.isActive }) }).then(load)} className="text-purple-700 font-bold px-2">{p.isActive ? "Deactivate" : "Activate"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {items.length === 0 && <p className="p-6 text-center text-slate-400">No products. Seed the backend first.</p>}
        </div>
      </Reveal>
    </div>
  );
}
