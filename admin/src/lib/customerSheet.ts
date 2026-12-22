import { API, api, taka, pick, currentLang, timeoutSignal, handleUnauthorized, refreshStaffSessionDetailed } from "@/lib/api";

// Customer info sheet download (King): CSV from server, PDF via print window
// (browser "Save as PDF") so Bangla text renders with the device font.
export async function downloadCustomerCsv(path: string, filename: string, retried = false) {
  const t = localStorage.getItem("firoza-admin-token");
  const timer = timeoutSignal(60_000);
  const r = await fetch(API + path, { cache: "no-store", signal: timer.signal,
    headers: t ? { Authorization: `Bearer ${t}` } : {} }).finally(() => timer.done());
  if (r.status === 401 && !retried) {
    const s = await refreshStaffSessionDetailed().catch(() => "transient" as const);
    if (s === "ok") return downloadCustomerCsv(path, filename, true);
  }
  if (handleUnauthorized(r.status)) throw new Error(pick("সেশন শেষ — আবার লগইন করুন", "Session expired — please login again"));
  if (!r.ok) throw new Error(pick("ডাউনলোড হয়নি", "Download failed"));
  const blob = await r.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const STATUS_BN: Record<string, string> = { Pending: "অপেক্ষমাণ", Confirmed: "নিশ্চিত করা হয়েছে", Processing: "প্রক্রিয়াধীন", Packed: "প্যাক করা হয়েছে", Shipped: "পাঠানো হয়েছে", Delivered: "পৌঁছে দেওয়া হয়েছে", Cancelled: "বাতিল", ReturnRequested: "ফেরতের অনুরোধ", Returned: "ফেরত এসেছে", Refunded: "অর্থ ফেরত দেওয়া হয়েছে", Paid: "পরিশোধিত", Due: "বাকি", Unpaid: "অপরিশোধিত", Failed: "ব্যর্থ" };
const statusLabel = (v: string) => pick(STATUS_BN[v] || v, v);
const esc = (v: any) => String(v ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const date = (v: any) => v ? new Date(v).toLocaleString("en-GB") : "—";
const addr = (a: any) => [a?.details || a?.address, a?.house, a?.road, a?.flat, a?.area, a?.upazila, a?.district, a?.division, a?.postalCode].filter(Boolean).join(", ");

function openPrint(title: string, body: string) {
  const w = window.open("", "_blank");
  if (!w) throw new Error(pick("পপআপ আটকানো হয়েছে — ব্রাউজারে পপআপের অনুমতি দিন", "Popup blocked — allow popups in the browser"));
  w.document.write(`<!doctype html><html lang="${currentLang()}"><head><meta charset="utf-8">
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
  openPrint(pick(`কাস্টমার তথ্য শিট - ${c.name}`, `Customer Info Sheet - ${c.name}`), `
    <div class="head"><h1>FIROZA SUPER SHOP</h1><p class="sub">${pick("কাস্টমার তথ্য শিট", "Customer Info Sheet")} • ${esc(date(new Date()))}</p></div>
    <h1>${esc(c.name)} ${c.isGuest ? pick("(অতিথি)", "(Guest)") : ""}</h1><p class="sub">${esc(c.phone || "")} ${c.email ? "• " + esc(c.email) : ""}</p>
    <div class="cards">
      <div class="card"><small>${pick("মোট কেনাকাটা", "Total purchases")}</small><strong>${esc(taka(s.total))}</strong></div>
      <div class="card"><small>${pick("পরিশোধিত", "Paid")}</small><strong>${esc(taka(s.paid))}</strong></div>
      <div class="card"><small>${pick("বাকি", "Due")}</small><strong>${esc(taka(s.due))}</strong></div>
      <div class="card"><small>${pick("অপরিশোধিত", "Unpaid")}</small><strong>${esc(taka(s.unpaid))}</strong></div>
    </div>
    <div class="grid">
      <div><b>${pick("নাম", "Name")}</b>${esc(c.name)}</div><div><b>${pick("অ্যাকাউন্ট", "Account")}</b>${c.isGuest ? pick("অতিথি", "Guest") : pick("নিবন্ধিত", "Registered")}</div>
      <div><b>${pick("ইমেইল", "Email")}</b>${esc(c.email || pick("দেওয়া নেই", "Not given"))}</div><div><b>${pick("মোবাইল", "Mobile")}</b>${esc(c.phone || pick("দেওয়া নেই", "Not given"))}</div>
      <div><b>${pick("এলাকা", "Area")}</b>${esc(c.area || pick("দেওয়া নেই", "Not given"))}</div><div><b>${pick("যোগ দিয়েছে", "Joined")}</b>${esc(date(c.registeredAt))}</div>
      <div><b>${pick("ইমেইল যাচাই", "Email verified")}</b>${c.emailVerified ? pick("✅ হয়েছে", "✅ Yes") : pick("হয়নি", "No")}</div>
      <div><b>${pick("মোবাইল যাচাই", "Mobile verified")}</b>${c.phoneVerified ? pick("✅ হয়েছে", "✅ Yes") : pick("হয়নি", "No")}</div>
      <div><b>${pick("মোট অর্ডার", "Total orders")}</b>${esc(s.orders)}</div><div><b>${pick("সর্বশেষ অর্ডার", "Last order")}</b>${esc(date(s.lastOrderAt))}</div>
    </div>
    <h2>${pick("ঠিকানাসমূহ", "Addresses")}</h2><table><tr><th>${pick("নাম", "Name")}</th><th>${pick("মোবাইল", "Mobile")}</th><th>${pick("ঠিকানা", "Address")}</th></tr>
    ${(c.addresses || []).map((a: any) => `<tr><td>${esc(a.fullName || c.name)}</td><td>${esc(a.phone || c.phone)}</td><td>${esc(addr(a))}</td></tr>`).join("") || `<tr><td colspan="3">${pick("ঠিকানা নেই", "No address")}</td></tr>`}</table>
    <h2>${pick("অর্ডারের ইতিহাস", "Order history")}</h2><table><tr><th>${pick("অর্ডার", "Order")}</th><th>${pick("তারিখ", "Date")}</th><th>${pick("পণ্য", "Items")}</th><th>${pick("অবস্থা", "Status")}</th><th>${pick("পেমেন্ট", "Payment")}</th><th class="num">${pick("মোট", "Total")}</th><th class="num">${pick("পরিশোধিত", "Paid")}</th><th class="num">${pick("বাকি", "Due")}</th></tr>
    ${(d.orders || []).map((o: any) => `<tr><td>${esc(o.orderNumber)}</td><td>${esc(date(o.createdAt))}</td>
      <td>${esc((o.items || []).map((x: any) => `${x.name} ×${x.quantity}`).join(", "))}</td>
      <td>${esc(statusLabel(o.status))}</td><td>${esc(o.paymentMethod)} • ${esc(statusLabel(o.paymentStatus))}</td>
      <td class="num">${esc(taka(o.total))}</td><td class="num">${esc(taka(o.paidAmount))}</td><td class="num">${esc(taka(o.dueAmount))}</td></tr>`).join("") || `<tr><td colspan="8">${pick("অর্ডার নেই", "No orders")}</td></tr>`}</table>`);
}

export async function printAllCustomersPdf(search = "") {
  const rows = (await api("/api/admin/customers" + (search ? "?search=" + encodeURIComponent(search) : ""))).data;
  openPrint(pick("সব কাস্টমারের তথ্য শিট", "All Customers Info Sheet"), `
    <div class="head"><h1>FIROZA SUPER SHOP</h1><p class="sub">${pick("সব কাস্টমারের তথ্য শিট", "All Customers Info Sheet")} • ${rows.length} ${pick("জন", "customers")} • ${esc(date(new Date()))}</p></div>
    <table><tr><th>${pick("নাম", "Name")}</th><th>${pick("ধরন", "Type")}</th><th>${pick("মোবাইল", "Mobile")}</th><th>${pick("ইমেইল", "Email")}</th><th>${pick("এলাকা / ঠিকানা", "Area / Address")}</th><th class="num">${pick("অর্ডার", "Orders")}</th><th class="num">${pick("মোট", "Total")}</th><th class="num">${pick("পরিশোধিত", "Paid")}</th><th class="num">${pick("বাকি", "Due")}</th></tr>
    ${rows.map((c: any) => `<tr><td><b>${esc(c.name)}</b></td><td>${c.isGuest ? pick("অতিথি", "Guest") : pick("নিবন্ধিত", "Registered")}</td>
      <td>${esc(c.phone || "—")}</td><td>${esc(c.email || "—")}</td><td>${esc([c.area, c.address].filter(Boolean).join(", ") || "—")}</td>
      <td class="num">${esc(c.orders)}</td><td class="num">${esc(taka(c.total))}</td>
      <td class="num">${esc(taka(c.paid))}</td><td class="num">${esc(taka((c.due || 0) + (c.unpaid || 0)))}</td></tr>`).join("")}</table>`);
}
