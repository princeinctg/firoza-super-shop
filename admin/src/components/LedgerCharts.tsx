"use client";
// Recharts lives here so the ledger page can dynamic-import it only when
// "Graphs & reports" is opened (speed: smaller first load).
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis } from "recharts";
import { taka } from "@/lib/api";

const truncLabel = (v: any, n = 14) => { const s = String(v ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

export default function LedgerGraphs({ d, pie, topCustomers, L }: {
  d: any; pie: any[]; topCustomers: any[];
  L: (bn: string, en: string) => string;
}) {
  return (<>
      <div className="grid lg:grid-cols-2 gap-4 mb-5">
        <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-2">{L("ক্যাশ বনাম অনলাইন পেমেন্ট", "Cash vs Online Payment")}</h2>
          {d.paymentGroups?.length ? <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <PieChart><Pie data={d.paymentGroups} dataKey="amount" nameKey="group" innerRadius={50} outerRadius={76} label={({ percent }: any) => percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : ""} labelLine={false}>
              {d.paymentGroups.map((_: any, i: number) => <Cell key={i} fill={["#16a34a", "#9333ea", "#2563eb"][i % 3]} />)}
            </Pie><Tooltip formatter={(v: any) => taka(v)} /></PieChart>
          </ResponsiveContainer></div> : <p className="text-slate-400 text-sm">{L("এখনো তথ্য নেই", "No data yet")}</p>}
          <div className="flex flex-wrap gap-2">{(d.paymentGroups || []).map((g: any) => <span key={g.group} className="rounded-full bg-purple-50 border border-purple-200 px-3 py-1 text-xs font-black text-purple-800">{g.group === "Cash" ? L("ক্যাশ", "Cash") : g.group === "Mobile Banking" ? L("মোবাইল ব্যাংকিং", "Mobile Banking") : L("ব্যাংক/কার্ড", "Bank/Card")} • {taka(g.amount)} • {g.orders} {L("অর্ডার", "orders")}</span>)}</div>
        </div>
        <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-2">{L("সবচেয়ে বেশি বিক্রিত প্রোডাক্ট (চাহিদা)", "Top Selling Products (Demand)")}</h2>
          {d.topProducts?.length ? <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <BarChart data={d.topProducts} layout="vertical" margin={{ left: 4, right: 12 }}>
              <XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={92} fontSize={10} interval={0} tick={{ fill: "#334155", fontWeight: 700 }} tickFormatter={(v: any) => truncLabel(v, 14)} />
              <Tooltip formatter={(v: any, n: any) => n === L("বিক্রি", "Revenue") ? taka(v) : v} />
              <Bar dataKey="quantity" fill="#9333ea" name={L("পরিমাণ", "Quantity")} radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer></div> : <p className="text-slate-400 text-sm">{L("এখনো তথ্য নেই", "No data yet")}</p>}
          <div className="space-y-1">{(d.topProducts || []).slice(0, 5).map((x: any, i: number) => <p key={x.name} className="text-xs font-bold text-slate-600">{i + 1}. {x.name} — {x.quantity} {L("টি", "pcs")} • {x.orders} {L("অর্ডার", "orders")} • {taka(x.revenue)}</p>)}</div>
        </div>
      </div>
      <div className="grid lg:grid-cols-2 gap-4 mb-5">
        <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-2">{L("পরিশোধিত বনাম বাকি %", "Paid vs Due %")}</h2>
          {pie.length ? <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <PieChart><Pie data={pie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={76} label={({ percent }: any) => percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : ""} labelLine={false}>
              {pie.map((_, i) => <Cell key={i} fill={["#16a34a", "#dc2626", "#f59e0b"][i]} />)}
            </Pie><Tooltip formatter={(v: any) => taka(v)} /></PieChart>
          </ResponsiveContainer>
          <div className="flex flex-wrap gap-2 justify-center">{pie.map((x: any, i: number) => <span key={x.name} className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 border border-slate-200 px-3 py-1 text-xs font-black text-slate-700"><span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: ["#16a34a", "#dc2626", "#f59e0b"][i] }} />{x.name} • {taka(x.value)}</span>)}</div></div> : <p className="text-slate-400 text-sm">{L("এখনো তথ্য নেই", "No data yet")}</p>}
        </div>
        <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-2">{L("সবচেয়ে বেশি বাকি যাদের", "Highest due customers")}</h2>
          <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <BarChart data={topCustomers} layout="vertical" margin={{ left: 4, right: 12 }}>
              <XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={84} fontSize={10} interval={0} tick={{ fill: "#334155", fontWeight: 700 }} tickFormatter={(v: any) => truncLabel(v, 12)} />
              <Tooltip formatter={(v: any) => taka(v)} />
              <Bar dataKey="paid" stackId="a" fill="#16a34a" name={L("পরিশোধিত", "Paid")} />
              <Bar dataKey="due" stackId="a" fill="#dc2626" name={L("বাকি", "Due")} />
              <Bar dataKey="unpaid" stackId="a" fill="#f59e0b" name={L("অপরিশোধিত", "Unpaid")} radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer></div>
        </div>
      </div>
  </>);
}
