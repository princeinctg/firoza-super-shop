import { API, api, taka } from "@/lib/api";

// Customer info sheet download (King): CSV from server, PDF via print window
// (browser "Save as PDF") so Bangla text renders with the device font.
export async function downloadCustomerCsv(path: string, filename: string) {
  const t = localStorage.getItem("firoza-admin-token");
  const r = await fetch(API + path, { cache: "no-store", headers: t ? { Authorization: `Bearer ${t}` } : {} });
  if (!r.ok) throw new Error("Download failed / ডাউনলোড হয়নি");
  const blob = await r.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const esc = (v: any) => String(v ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const date = (v: any) => v ? new Date(v).toLocaleString("en-GB") : "—";
const addr = (a: any) => [a?.details || a?.address, a?.house, a?.road, a?.flat, a?.area, a?.upazila, a?.district, a?.division, a?.postalCode].filter(Boolean).join(", ");

function openPrint(title: string, body: string) {
  const w = window.open("", "_blank");
  if (!w) throw new Error("Popup blocked — browser-এ popup allow করুন");
  w.document.write(`<!doctype html><html lang="bn"><head><meta charset="utf-8">
  <title>${esc(title)}</title><style>
  body{font-family:system-ui,'Hind Siliguri','Noto Sans Bengali',sans-serif;color:#1e1b4b;margin:32px}
  h1{font-size:24px;margin:0}.sub{color:#64748b;margin:4px 0 20px}
  .head{background:linear-gradient(135deg,#6d28d9,#db2777);color:#fff;border-radius:16px;padding:20px;margin-bottom:18px}
  .head h1{color:#fff}.head .sub{color:#f5d0fe}
  table{width:100%;border-collapse:collapse;margin:12px 0 22px;font-size:13px}
  th,td{border:1px solid #e2e8f0;padding:8px;text-align:left;vertical-align:top;word-break:break-word}
  th{background:#f8f5ff;color:#6d28d9}.num{text-align:right;white-space:nowrap}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px;margin-bottom:18px}
  .grid div{border-bottom:1px solid #e2e8f0;padding:7px 0}.grid b{color:#64748b;display:inline-block;min-width:150px}
  .cards{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}
  .card{background:#f8f5ff;border-radius:14px;padding:14px}.card small{color:#64748b;font-weight:700}
  .card strong{display:block;font-size:20px;margin-top:4px}
  @media print{body{margin:14mm}.card,.head{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
  </style></head><body>${body}
  <script>window.onload=()=>setTimeout(()=>window.print(),350)<\/script></body></html>`);
  w.document.close();
}

export async function printCustomerPdf(key: string, detail?: any) {
  const d = detail || (await api(`/api/admin/customers/${encodeURIComponent(key)}`)).data;
  const c = d.customer, s = d.summary;
  openPrint(`Customer Info Sheet - ${c.name}`, `
    <div class="head"><h1>FIROZA SUPER SHOP</h1><p class="sub">কাস্টমার তথ্য শিট / Customer Info Sheet • ${esc(date(new Date()))}</p></div>
    <h1>${esc(c.name)} ${c.isGuest ? "(Guest)" : ""}</h1><p class="sub">${esc(c.phone || "")} ${c.email ? "• " + esc(c.email) : ""}</p>
    <div class="cards">
      <div class="card"><small>মোট কেনাকাটা</small><strong>${esc(taka(s.total))}</strong></div>
      <div class="card"><small>Paid</small><strong>${esc(taka(s.paid))}</strong></div>
      <div class="card"><small>Due</small><strong>${esc(taka(s.due))}</strong></div>
      <div class="card"><small>Unpaid</small><strong>${esc(taka(s.unpaid))}</strong></div>
    </div>
    <div class="grid">
      <div><b>নাম / Name</b>${esc(c.name)}</div><div><b>অ্যাকাউন্ট</b>${c.isGuest ? "Guest" : "Registered"}</div>
      <div><b>ইমেইল</b>${esc(c.email || "দেওয়া নেই")}</div><div><b>মোবাইল</b>${esc(c.phone || "দেওয়া নেই")}</div>
      <div><b>এলাকা</b>${esc(c.area || "দেওয়া নেই")}</div><div><b>যোগ দিয়েছে</b>${esc(date(c.registeredAt))}</div>
      <div><b>ইমেইল যাচাই</b>${c.emailVerified ? "✅ হয়েছে" : "হয়নি"}</div>
      <div><b>মোবাইল যাচাই</b>${c.phoneVerified ? "✅ হয়েছে" : "হয়নি"}</div>
      <div><b>মোট অর্ডার</b>${esc(s.orders)}</div><div><b>সর্বশেষ অর্ডার</b>${esc(date(s.lastOrderAt))}</div>
    </div>
    <h2>ঠিকানাসমূহ</h2><table><tr><th>নাম</th><th>মোবাইল</th><th>ঠিকানা</th></tr>
    ${(c.addresses || []).map((a: any) => `<tr><td>${esc(a.fullName || c.name)}</td><td>${esc(a.phone || c.phone)}</td><td>${esc(addr(a))}</td></tr>`).join("") || '<tr><td colspan="3">ঠিকানা নেই</td></tr>'}</table>
    <h2>অর্ডারের ইতিহাস</h2><table><tr><th>অর্ডার</th><th>তারিখ</th><th>পণ্য</th><th>Status</th><th>Payment</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Due</th></tr>
    ${(d.orders || []).map((o: any) => `<tr><td>${esc(o.orderNumber)}</td><td>${esc(date(o.createdAt))}</td>
      <td>${esc((o.items || []).map((x: any) => `${x.name} ×${x.quantity}`).join(", "))}</td>
      <td>${esc(o.status)}</td><td>${esc(o.paymentMethod)} • ${esc(o.paymentStatus)}</td>
      <td class="num">${esc(taka(o.total))}</td><td class="num">${esc(taka(o.paidAmount))}</td><td class="num">${esc(taka(o.dueAmount))}</td></tr>`).join("") || '<tr><td colspan="8">অর্ডার নেই</td></tr>'}</table>`);
}

export async function printAllCustomersPdf(search = "") {
  const rows = (await api("/api/admin/customers" + (search ? "?search=" + encodeURIComponent(search) : ""))).data;
  openPrint("All Customers Info Sheet", `
    <div class="head"><h1>FIROZA SUPER SHOP</h1><p class="sub">সব কাস্টমারের তথ্য শিট / All Customers Info Sheet • ${rows.length} জন • ${esc(date(new Date()))}</p></div>
    <table><tr><th>নাম</th><th>ধরন</th><th>মোবাইল</th><th>ইমেইল</th><th>এলাকা / ঠিকানা</th><th class="num">অর্ডার</th><th class="num">মোট</th><th class="num">Paid</th><th class="num">Due</th></tr>
    ${rows.map((c: any) => `<tr><td><b>${esc(c.name)}</b></td><td>${c.isGuest ? "Guest" : "Registered"}</td>
      <td>${esc(c.phone || "—")}</td><td>${esc(c.email || "—")}</td><td>${esc([c.area, c.address].filter(Boolean).join(", ") || "—")}</td>
      <td class="num">${esc(c.orders)}</td><td class="num">${esc(taka(c.total))}</td>
      <td class="num">${esc(taka(c.paid))}</td><td class="num">${esc(taka((c.due || 0) + (c.unpaid || 0)))}</td></tr>`).join("")}</table>`);
}
