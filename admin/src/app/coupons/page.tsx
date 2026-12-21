"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
export default function AdminCoupons() {
  const [list, setList] = useState<any[]>([]);
  const [form, setForm] = useState<any>({ code: "", discountType: "percent", discountValue: 10, minOrder: 0, isActive: true, isVisible: false });
  const [msg, setMsg] = useState("");
  const load = () => api("/api/admin/coupons").then(d => setList(d.data)).catch(e => setMsg(e.message));
  useEffect(() => { load(); }, []);
  const save = async (e: any) => { e.preventDefault(); try {
    await api("/api/admin/coupons", { method: "POST", body: JSON.stringify({ ...form, code: String(form.code).toUpperCase(), discountValue: Number(form.discountValue), minOrder: Number(form.minOrder || 0) }) });
    setMsg("✅ কুপন যোগ হয়েছে"); setForm({ code: "", discountType: "percent", discountValue: 10, minOrder: 0, isActive: true, isVisible: false }); load();
  } catch (err: any) { setMsg(err.message); } };
  const toggleVisible = (c: any) => api(`/api/admin/coupons/${c._id}`, { method: "PATCH", body: JSON.stringify({ isVisible: !c.isVisible }) }).then(load).catch(e => setMsg(e.message));
  const toggle = (c: any) => api(`/api/admin/coupons/${c._id}`, { method: "PATCH", body: JSON.stringify({ isActive: !c.isActive }) }).then(load).catch(e => setMsg(e.message));
  return (<div>
    <h1 className="text-2xl sm:text-3xl font-black mb-4">🎟️ কুপনসমূহ / Coupons</h1>
    {msg && <p className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm font-bold">{msg}</p>}
    <form onSubmit={save} className="bg-white rounded-3xl shadow-sm p-4 mb-4 flex flex-wrap gap-2 items-center">
      <input required value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="কোড যেমন FIROZA15" className="border rounded-full px-3 py-2 font-bold uppercase" />
      <select value={form.discountType} onChange={e => setForm({ ...form, discountType: e.target.value })} className="border rounded-full px-3 py-2 bg-white">
        <option value="percent">শতাংশ %</option><option value="fixed">টাকা ৳</option></select>
      <input required type="number" min="1" value={form.discountValue} onChange={e => setForm({ ...form, discountValue: e.target.value })} className="border rounded-full px-3 py-2 w-24" />
      <input type="number" min="0" value={form.minOrder} onChange={e => setForm({ ...form, minOrder: e.target.value })} placeholder="সর্বনিম্ন অর্ডার" className="border rounded-full px-3 py-2 w-32" />
      <label className="flex items-center gap-1 text-sm font-bold"><input type="checkbox" checked={!!form.isVisible} onChange={e => setForm({ ...form, isVisible: e.target.checked })} /> কাস্টমার দেখবে</label>
      <button className="grad text-white font-black px-5 py-2 rounded-full">যোগ করুন</button>
    </form>
    <div className="space-y-2">{list.map(c => (
      <div key={c._id} className="bg-white rounded-2xl shadow-sm p-4 flex flex-wrap gap-2 items-center">
        <b className="text-purple-700 text-lg">{c.code}</b>
        <span className="font-black">{c.discountType === "percent" ? `${c.discountValue}% ছাড়` : `৳${c.discountValue} ছাড়`}</span>
        <span className="text-sm text-slate-500">সর্বনিম্ন ৳{c.minOrder || 0} • ব্যবহৃত {c.usedCount || 0} বার</span>
        <button onClick={() => toggleVisible(c)} className={`ml-auto font-black text-sm px-4 py-1.5 rounded-full ${c.isVisible ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-600"}`}>{c.isVisible ? "👁️ কাস্টমার দেখবে" : "🙈 লুকানো (special)"}</button>
        <button onClick={() => toggle(c)} className={`font-black text-sm px-4 py-1.5 rounded-full ${c.isActive ? "bg-green-100 text-green-700" : "bg-red-50 text-red-600"}`}>{c.isActive ? "✅ চালু" : "❌ বন্ধ"}</button>
      </div>))}
      {list.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">কোনো কুপন নেই</p>}
    </div></div>);
}
