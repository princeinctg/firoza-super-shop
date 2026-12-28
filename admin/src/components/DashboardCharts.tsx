"use client";
// Recharts lives here so the dashboard page can dynamic-import it only
// when the owner opens "Detailed graphs" (speed: smaller first load).
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, AreaChart, Area,
  PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { taka, fmtGraphDate } from "@/lib/api";

const truncLabel = (v: any, n = 14) => { const s = String(v ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const COLORS = ["#6d28d9", "#ec4899", "#06b6d4", "#2563eb", "#f59e0b", "#10b981"];
const yTick = (v: any) => v >= 1000 ? `${Math.round(v / 100) / 10}k` : v;


// Screen-reader data table for each chart (visual chart is aria-hidden).
function SrTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  if (!rows.length) return <p className="sr-only">{caption}: no data.</p>;
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => j === 0
        ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

export function SalesChart({ sales, chart }: { sales: any[]; chart: string }) {
  const el = chart === "bar" ? (
    <BarChart data={sales}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={10} minTickGap={28} tickFormatter={(v: any) => fmtGraphDate(v)} /><YAxis fontSize={10} width={42} tickFormatter={yTick} /><Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} formatter={(v: any) => taka(v)} /><Bar dataKey="sales" fill="#6d28d9" radius={[6, 6, 0, 0]} /></BarChart>
  ) : chart === "area" ? (
    <AreaChart data={sales}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={10} minTickGap={28} tickFormatter={(v: any) => fmtGraphDate(v)} /><YAxis fontSize={10} width={42} tickFormatter={yTick} /><Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} formatter={(v: any) => taka(v)} /><Area dataKey="sales" stroke="#ec4899" fill="#ec489955" /></AreaChart>
  ) : (
    <LineChart data={sales}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={10} minTickGap={28} tickFormatter={(v: any) => fmtGraphDate(v)} /><YAxis fontSize={10} width={42} tickFormatter={yTick} /><Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} formatter={(v: any) => taka(v)} /><Line type="monotone" dataKey="sales" stroke="#6d28d9" strokeWidth={3} dot={{ r: 3 }} /></LineChart>
  );
  return (<>
    <SrTable caption="Sales by date" head={["Date", "Sales"]}
      rows={(sales || []).map((x: any) => [fmtGraphDate(x.date), taka(x.sales)])} />
    <div aria-hidden="true" className="h-72 w-full min-w-0"><ResponsiveContainer width="100%" height="100%">{el}</ResponsiveContainer></div>
  </>);
}

export function CategoryChart({ data }: { data: any[] }) {
  return (
    <><SrTable caption="Sales by category" head={["Category", "Sales"]}
      rows={(data || []).map((x: any) => [x.name, taka(x.sales)])} />
    <div aria-hidden="true" className="h-64"><ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical"><XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={92} fontSize={10} interval={0} tickFormatter={(v: any) => truncLabel(v, 14)} /><Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} formatter={(v: any) => taka(v)} /><Bar dataKey="sales" fill="#ec4899" radius={[0, 6, 6, 0]} /></BarChart>
    </ResponsiveContainer></div></>
  );
}

export function PaymentChart({ data }: { data: any[] }) {
  return (
    <div className="h-64"><SrTable caption="Sales by payment method" head={["Payment method", "Sales"]}
      rows={(data || []).map((x: any) => [x.name, taka(x.value)])} />
    <div aria-hidden="true" className="h-full"><ResponsiveContainer width="100%" height="100%">
      <PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={76} label={({ percent }: any) => percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : ""} labelLine={false}>
        {data.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
      </Pie><Tooltip formatter={(v: any) => taka(v)} /></PieChart>
    </ResponsiveContainer></div>
    <div className="flex flex-wrap gap-2 justify-center">{data.map((x: any, i: number) => <span key={x.name} className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 border border-slate-200 px-3 py-1 text-xs font-black text-slate-700"><span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COLORS[i % COLORS.length] }} />{x.name} • {taka(x.value)}</span>)}</div></div>
  );
}

export function InventoryChart({ data, availableLabel, reservedLabel }:
  { data: any[]; availableLabel: string; reservedLabel: string }) {
  return (
    <><SrTable caption="Inventory by product" head={["Product", availableLabel, reservedLabel]}
      rows={(data || []).map((x: any) => [x.name, x.available ?? 0, x.reserved ?? 0])} />
    <div aria-hidden="true" className="h-80"><ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical">
        <XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={104} fontSize={10} interval={0} tickFormatter={(v: any) => truncLabel(v, 16)} />
        <Tooltip formatter={(v: any, name: any) => [v, name]} />
        <Bar dataKey="available" stackId="a" fill="#10b981" name={availableLabel} />
        <Bar dataKey="reserved" stackId="a" fill="#f59e0b" name={reservedLabel} radius={[0, 6, 6, 0]} />
      </BarChart>
    </ResponsiveContainer></div></>
  );
}

export function StockFlowChart({ data, labels }:
  { data: any[]; labels: { stockIn: string; stockOut: string; sold: string } }) {
  return (
    <><SrTable caption="Stock flow by date" head={["Date", labels.stockIn, labels.stockOut, labels.sold]}
      rows={(data || []).map((x: any) => [fmtGraphDate(x.date), x.stockIn ?? 0, x.stockOut ?? 0, x.sold ?? 0])} />
    <div aria-hidden="true" className="h-80"><ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" fontSize={10} minTickGap={28} tickFormatter={(v: any) => fmtGraphDate(v)} /><YAxis fontSize={10} width={36} />
        <Tooltip labelFormatter={(v: any) => fmtGraphDate(v)} />
        <Bar dataKey="stockIn" fill="#10b981" name={labels.stockIn} radius={[6, 6, 0, 0]} />
        <Bar dataKey="stockOut" fill="#dc2626" name={labels.stockOut} radius={[6, 6, 0, 0]} />
        <Bar dataKey="sold" fill="#6d28d9" name={labels.sold} radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer></div></>
  );
}
