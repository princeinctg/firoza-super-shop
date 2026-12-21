"use client";
import { useEffect, useState } from "react";
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { Reveal } from "@/components/Shell";
import { api, taka } from "@/lib/api";

const COLORS = ["#6d28d9", "#ec4899", "#06b6d4", "#2563eb", "#f59e0b", "#10b981"];
export default function Dashboard() {
  const [s, setS] = useState<any>(null);
  const [days, setDays] = useState(30);
  const [chart, setChart] = useState("line");
  const [msg, setMsg] = useState("");
  useEffect(() => { api(`/api/admin/stats?days=${days}`).then(d => setS(d.data)).catch(e => setMsg(e.message)); }, [days]);
  if (msg) return <div className="bg-white rounded-3xl p-8 text-center text-red-600">{msg} — backend running? (npm run dev in server)</div>;
  if (!s) return <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">{[...Array(8)].map((_, i) => <div key={i} className="bg-white rounded-3xl h-28 animate-pulse" />)}</div>;
  const kpis = [
    ["💰 Total Sales", taka(s.totalSales)], ["📅 Today's Sales", taka(s.todaySales)],
    ["🧾 Total Orders", s.totalOrders], ["⏳ Pending Orders", s.pendingOrders],
    ["✅ Completed", s.completedOrders], ["📦 Products Sold", s.productsSold],
    ["🛍️ Total Products", s.totalProducts], ["📈 Gross Profit", taka(s.grossProfit)],
    ["⚠️ Low Stock", s.lowStock], ["🚫 Out of Stock", s.outOfStock],
  ];
  const sales = s.salesChart?.length ? s.salesChart : [{ date: "No data yet", sales: 0 }];
  const ChartEl = chart === "bar" ? (
    <BarChart data={sales}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={11} /><YAxis fontSize={11} /><Tooltip formatter={(v: any) => taka(v)} /><Bar dataKey="sales" fill="#6d28d9" radius={[6, 6, 0, 0]} /></BarChart>
  ) : chart === "area" ? (
    <AreaChart data={sales}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={11} /><YAxis fontSize={11} /><Tooltip formatter={(v: any) => taka(v)} /><Area dataKey="sales" stroke="#ec4899" fill="#ec489955" /></AreaChart>
  ) : (
    <LineChart data={sales}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={11} /><YAxis fontSize={11} /><Tooltip formatter={(v: any) => taka(v)} /><Line type="monotone" dataKey="sales" stroke="#6d28d9" strokeWidth={3} dot={{ r: 3 }} /></LineChart>
  );
  return (
    <div>
      <div className="flex flex-wrap gap-3 items-center mb-5">
        <h1 className="text-2xl sm:text-3xl font-black">Dashboard 📊</h1>
        <select value={days} onChange={e => setDays(Number(e.target.value))} className="ml-auto border rounded-full px-3 py-2 bg-white">
          <option value={1}>Today</option><option value={7}>Last 7 Days</option><option value={30}>Last 30 Days</option><option value={365}>This Year</option>
        </select>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        {kpis.map(([label, value], i) => (
          <Reveal key={label as string} delay={(i % 5) * 0.05}>
            <div className="bg-white rounded-3xl shadow-sm p-4 h-full"><p className="text-xs sm:text-sm text-slate-500 font-medium">{label}</p><p className="text-xl sm:text-2xl font-black mt-1">{value}</p></div>
          </Reveal>
        ))}
      </div>

      <Reveal className="mt-5">
        <div className="bg-white rounded-3xl shadow-sm p-4 sm:p-5">
          <div className="flex flex-wrap gap-2 items-center mb-3">
            <h2 className="font-black text-lg">Sales Analytics</h2>
            <div className="ml-auto flex gap-1">
              {["line", "bar", "area"].map(t => (
                <button key={t} onClick={() => setChart(t)} className={`px-3 py-1.5 rounded-full text-sm font-bold capitalize ${chart === t ? "grad text-white" : "bg-purple-50"}`}>{t}</button>
              ))}
            </div>
          </div>
          <div className="h-72"><ResponsiveContainer width="100%" height="100%">{ChartEl}</ResponsiveContainer></div>
          {!s.salesChart?.length && <p className="text-center text-sm text-slate-400">No sales data yet — chart will fill with real orders.</p>}
        </div>
      </Reveal>

      <div className="grid lg:grid-cols-2 gap-4 mt-4">
        <Reveal>
          <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
            <h2 className="font-black text-lg mb-3">Category Sales</h2>
            {s.categorySales?.length ? (
              <div className="h-64"><ResponsiveContainer width="100%" height="100%">
                <BarChart data={s.categorySales} layout="vertical"><XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={130} fontSize={11} /><Tooltip formatter={(v: any) => taka(v)} /><Bar dataKey="sales" fill="#ec4899" radius={[0, 6, 6, 0]} /></BarChart>
              </ResponsiveContainer></div>
            ) : <p className="text-slate-400 text-sm">No category sales yet.</p>}
          </div>
        </Reveal>
        <Reveal delay={0.08}>
          <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
            <h2 className="font-black text-lg mb-3">Payment Methods</h2>
            {s.paymentDist?.length ? (
              <div className="h-64"><ResponsiveContainer width="100%" height="100%">
                <PieChart><Pie data={s.paymentDist} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} label>
                  {s.paymentDist.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie><Tooltip formatter={(v: any) => taka(v)} /></PieChart>
              </ResponsiveContainer></div>
            ) : <p className="text-slate-400 text-sm">No payments yet.</p>}
          </div>
        </Reveal>
      </div>

      <Reveal className="mt-4">
        <div className="bg-white rounded-3xl shadow-sm p-5 overflow-x-auto">
          <h2 className="font-black text-lg mb-3">Top Products</h2>
          <table className="w-full text-sm min-w-[420px]"><thead><tr className="text-left text-slate-500"><th className="py-2">Product</th><th>Sold</th><th>Stock</th></tr></thead>
            <tbody>{(s.topProducts || []).map((p: any) => <tr key={p.name} className="border-t"><td className="py-2 font-medium">{p.name}</td><td>{p.sold}</td><td>{p.stock}</td></tr>)}</tbody></table>
        </div>
      </Reveal>
    </div>
  );
}
