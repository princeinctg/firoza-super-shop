import { EmailLog, EmailQueue, Order, Product, Setting, User } from "./models";
import { recordBrevoResult } from "./brevo-health";
import { sendWhatsApp } from "./whatsapp-agent";

/**
 * Transactional email (Brevo) + owner alerts for Firoza Super Shop.
 * King rules (2026-12-21):
 * - Delivered / cancelled (and payment change) -> automatic email to admin,
 *   so employees cannot hide orders (anti-theft audit trail, EmailLog kept).
 * - Monthly statement at month end + yearly statement -> admin email.
 * - Customer gets a nicely formatted slip email on order, delivery and
 *   paid/unpaid change (margin, name, items, unit price, date, total, discount).
 * - New order -> owner alert. WhatsApp via Meta Cloud API when configured;
 *   auto phone call only via a calling API (Twilio) when its env is set.
 *   Nothing is faked: unconfigured channels are logged as such.
 */

export const taka = (n: any) => "৳" + Number(n || 0).toLocaleString("en-IN");
export const esc = (v: any) => String(v ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
// King 2026-12-23: sob jaigai date DD-MM-YY.
export const fmtDateOnly = (d: any) => {
  const dt = new Date(d || Date.now());
  if (isNaN(dt.getTime())) return String(d ?? "");
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "2-digit", year: "2-digit" }).formatToParts(dt);
  const g = (x: string) => p.find(y => y.type === x)?.value || "";
  return `${g("day")}-${g("month")}-${g("year")}`;
};
export const dhakaDate = (d: any) => {
  const dt = new Date(d || Date.now());
  if (isNaN(dt.getTime())) return String(d ?? "");
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: true }).format(dt).toUpperCase();
  return `${fmtDateOnly(dt)}, ${time}`;
};

export interface MailResult { to: string; status: "sent" | "failed" | "not-configured" | "no-recipient" | "duplicate"; error?: string }

export async function sendMail(to: string, subject: string, html: string, text: string,
  meta: { type: string; orderNumber?: string; dedupeKey?: string; attachment?: { name: string; content: string }; queueRetry?: boolean } = { type: "general" }): Promise<MailResult> {
  const recipient = String(to || "").trim().toLowerCase();
  // Dedupe claim first (unique dedupeKey): only the claim winner may call
  // Brevo; a concurrent/repeated attempt for the same event+recipient
  // returns "duplicate" without sending or writing a second log row.
  let claim: any = null;
  if (meta.dedupeKey) {
    // Unique index must exist before the claim race, or concurrent
    // duplicates both insert (fresh DB / test DB). init() is cached.
    await EmailLog.init().catch(() => {});
    try {
      claim = await EmailLog.create({ to: recipient, subject, type: meta.type,
        orderNumber: meta.orderNumber, dedupeKey: meta.dedupeKey, status: "pending" });
    } catch (e: any) {
      if (e?.code === 11000) {
        // A prior FAILED/not-configured attempt must be retryable (operator
        // call audit queue retries until admin email really sends); only a
        // sent/pending claim is a duplicate. Atomic failed->pending claim
        // keeps concurrent retries from double-sending.
        claim = await EmailLog.findOneAndUpdate(
          { dedupeKey: meta.dedupeKey, status: { $in: ["failed", "not-configured", "no-recipient"] } },
          { $set: { status: "pending", to: recipient, subject, type: meta.type, orderNumber: meta.orderNumber, error: undefined } },
          { new: true }).catch(() => null);
        if (!claim)
          return { to: recipient, status: "duplicate", error: "Already emailed for this event" };
      } else claim = null; // DB hiccup: still try to deliver; final log below retries the record.
    }
  }
  const log = async (status: Exclude<MailResult["status"], "duplicate">, error?: string) => {
    if (claim) await EmailLog.updateOne({ _id: claim._id }, { $set: { status, error } }).catch(() => {});
    else await EmailLog.create({ to: recipient, subject, type: meta.type, orderNumber: meta.orderNumber,
      ...(meta.dedupeKey ? { dedupeKey: meta.dedupeKey } : {}), status, error }).catch(() => {});
    // King Brevo safeguard: quota/fail hole Admin in-app notification
    // (Brevo charai), ar critical bug email retry queue-te thake jate
    // Brevo fire ashle abar jai. OTP queue na, fake sent claim na.
    if (status === "sent") void recordBrevoResult({ ok: true, type: meta.type });
    else if (status === "failed" || status === "not-configured") {
      void recordBrevoResult({ ok: false, type: meta.type, error });
      if (meta.type === "bug-alert" && meta.dedupeKey && !meta.queueRetry)
        await EmailQueue.findOneAndUpdate({ dedupeKey: meta.dedupeKey },
          { $set: { to: recipient, subject, html, text, type: meta.type, status: "pending",
                    nextRetryAt: new Date(Date.now() + 15 * 60_000), lastError: error } },
          { upsert: true }).catch(() => {});
    }
    return { to: recipient, status, error };
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return log("no-recipient", "Invalid or missing email");
  const key = process.env.BREVO_API_KEY, from = process.env.EMAIL_FROM;
  if (!key || !from) return log("not-configured", "BREVO_API_KEY + EMAIL_FROM not set");
  // Tolerant: bare email, "Name <email>", or "Name email" all work.
  const senderEmail = (from.match(/[^\s<>]+@[^\s<>]+\.[^\s<>]+/)?.[0] || from).trim();
  // King 2026-12-24 admin lockout: one transient Brevo failure must not
  // lock admin out of login. Retry network/timeout/429/5xx up to 3 times
  // with backoff; a hard 4xx (bad key/sender/IP) fails fast. Final
  // failure is console-logged (type + Brevo status/body only, never the
  // code or key) so server logs show the real provider error.
  let lastError = "Email send error";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST", signal: AbortSignal.timeout(25_000),
        headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: { name: "Firoza Super Shop", email: senderEmail },
          to: [{ email: recipient, removeTrackingPixel: true }], subject, htmlContent: html, textContent: text,
          // King 2026-12-24: email button Brevo tracking domain-e atke jacchilo.
          // Tracking off headers so button link direct shop page-e jay.
          headers: { "X-Mailin-Track": "false", "X-Mailin-Track-Clicks": "false", "X-Mailin-Track-Opens": "false" },
          ...(meta.attachment ? { attachment: [meta.attachment] } : {}),
        }),
      });
      if (r.ok) return log("sent");
      const body = await r.text().catch(() => "");
      lastError = `Brevo ${r.status}: ${body.slice(0, 200)}`;
      if (r.status !== 429 && r.status < 500) break;
    } catch (e: any) {
      lastError = e?.message || "Email send error";
    }
    if (attempt < 3) await new Promise(res => setTimeout(res, attempt * 1500));
  }
  console.error(`email send failed type=${meta.type} to=${recipient} error=${lastError}`);
  return log("failed", lastError);
}

/** Retry queued critical (bug-alert) email when Brevo returns.
 *  Cron tick + opportunistic call; atomic claim per row, max 12 tries
 *  over ~days, then failed (Admin notification already went in-app). */
export async function processEmailQueue(limit = 10): Promise<{ tried: number; sent: number }> {
  let tried = 0, sent = 0;
  const due: any[] = await EmailQueue.find({ status: "pending", nextRetryAt: { $lte: new Date() } })
    .sort({ nextRetryAt: 1 }).limit(limit).catch(() => []);
  for (const row of due) {
    const claimed: any = await EmailQueue.findOneAndUpdate(
      { _id: row._id, status: "pending", nextRetryAt: { $lte: new Date() } },
      { $set: { nextRetryAt: new Date(Date.now() + 30 * 60_000) }, $inc: { attempts: 1 } },
      { new: true }).catch(() => null);
    if (!claimed) continue;
    tried++;
    const r = await sendMail(claimed.to, claimed.subject, claimed.html, claimed.text,
      { type: claimed.type, dedupeKey: claimed.dedupeKey, queueRetry: true });
    if (r.status === "sent" || r.status === "duplicate") {
      sent++;
      await EmailQueue.updateOne({ _id: claimed._id }, { $set: { status: "sent", lastError: undefined } }).catch(() => {});
    } else if ((claimed.attempts || 0) >= 12) {
      await EmailQueue.updateOne({ _id: claimed._id }, { $set: { status: "failed", lastError: r.error } }).catch(() => {});
    } else {
      await EmailQueue.updateOne({ _id: claimed._id },
        { $set: { nextRetryAt: new Date(Date.now() + Math.min(6 * 3600_000, 15 * 60_000 * 2 ** Math.min(5, claimed.attempts || 1))), lastError: r.error } }).catch(() => {});
    }
  }
  return { tried, sent };
}

/** Admin notification recipients: Settings email first, then env, then admin users. */
export async function adminEmails(): Promise<string[]> {
  const out = new Set<string>();
  const s: any = await Setting.findOne({ key: "notificationEmail" }).catch(() => null);
  // King bug (2026-12-23): operator call email never reached admin. The
  // Settings address used to REPLACE every other recipient, so one wrong /
  // stale setting silently swallowed all admin alerts. Union instead:
  // Settings + env + admin/manager account emails (deduped), so the owner
  // admin account always receives audit mail.
  if (s?.notificationEmail)
    String(s.notificationEmail).split(/[,;\s]+/).forEach(e => e.trim() && out.add(e.trim().toLowerCase()));
  for (const v of [process.env.ADMIN_EMAIL, process.env.OWNER_EMAIL])
    if (v) v.split(",").forEach(e => e.trim() && out.add(e.trim().toLowerCase()));
  const admins: any[] = await User.find({ role: { $in: ["admin", "manager"] }, isBlocked: { $ne: true }, email: { $exists: true, $ne: "" } })
    .select("email").limit(10).catch(() => []);
  admins.forEach(a => a.email && out.add(String(a.email).trim().toLowerCase()));
  return [...out].filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}

export async function customerEmailOf(order: any): Promise<string> {
  if (order?.address?.email) return String(order.address.email).trim().toLowerCase();
  if (order?.user) {
    const id = order.user._id || order.user;
    if (order.user.email) return String(order.user.email).toLowerCase();
    const u: any = await User.findById(id).select("email").catch(() => null);
    if (u?.email) return String(u.email).toLowerCase();
  }
  return "";
}

// Aligned with app.ts paymentAmounts: Refunded/Failed paid = 0 always,
// even if a stale paidAmount is left on the order.
export const amounts = (o: any) => {
  const total = Number(o.total || 0);
  if (o.paymentStatus === "Refunded" || o.status === "Refunded")
    return { paid: 0, due: 0 };
  let paid = Number(o.paidAmount || 0);
  if (o.paymentStatus === "Paid") paid = total;
  if (["Unpaid", "Pending", "Failed"].includes(o.paymentStatus)) paid = 0;
  paid = Math.max(0, Math.min(total, paid));
  return { paid, due: Math.max(0, total - paid) };
};
const customerName = (o: any) => o.user?.name || o.guestName || o.address?.fullName || "Customer";
const customerPhone = (o: any) => o.user?.phone || o.guestPhone || o.address?.phone || "";


/** Mobile-first responsive email shell. Gmail strips some CSS, so the inline
 *  base styles already fit a 320px phone; the media query only *adds* room
 *  on wider screens. Amounts must never be cut off on mobile (King, 2026-12-21). */
const emailHead = `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<style>
  *{box-sizing:border-box;}
  body{margin:0!important;padding:10px!important;}
  .fss-wrap{width:100%!important;max-width:680px!important;}
  @media only screen and (max-width:520px){.fss-card{display:block!important;width:100%!important;padding-right:0!important;}}
  .fss-pad{padding:18px 14px!important;}
  .fss-head{padding:20px 16px!important;}
  .fss-title{font-size:22px!important;}
  .fss-foot{padding:14px 16px!important;}
  table{width:100%!important;max-width:100%!important;}
  td,th{word-break:break-word;overflow-wrap:anywhere;}
  .fss-amt{white-space:nowrap!important;}
  .fss-th{white-space:nowrap!important;word-break:keep-all!important;overflow-wrap:normal!important;}
  @media only screen and (min-width:601px){
    body{padding:24px!important;}
    .fss-pad{padding:28px 36px!important;}
    .fss-head{padding:28px 36px!important;}
    .fss-title{font-size:26px!important;}
    .fss-foot{padding:16px 36px!important;}
    .fss-info,.fss-items{font-size:14px!important;}
  }
</style></head>`;


/** Shop contact for slip emails — confirmed shop number, env-overridable. */
export const shopPhone = () => {
  const raw = (process.env.OWNER_WHATSAPP_NUMBER || process.env.SHOP_PHONE || "8801580453161").replace(/[^\d]/g, "");
  return raw.startsWith("880") ? raw : "880" + raw.replace(/^0/, "");
};
export const shopContactHtml = () => {
  const n = shopPhone();
  const pretty = "+" + n.slice(0, 3) + " " + n.slice(3, 7) + "-" + n.slice(7);
  return `<p style="margin:16px 0 0;">
    <a href="tel:+${n}" style="display:inline-block;background:#7c3aed;color:#fff;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:999px;margin:0 6px 8px 0;">📞 কল করুন ${pretty}</a>
    <a href="https://wa.me/${n}" style="display:inline-block;background:#16a34a;color:#fff;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:999px;margin:0 0 8px 0;">💬 WhatsApp</a>
  </p>`;
};


/** Panel deep links for order emails (King 2026-12-23: order email-e
 *  admin panel open button). Env override allowed, but a localhost /
 *  non-https value is ignored — an email button must never point at a
 *  dev machine. Deep link: /orders?search=<orderNumber> (both panels
 *  read ?search= and filter to that order). */
const panelBase = (envVal: string | undefined, fallback: string) => {
  const v = String(envVal || "").trim().replace(/\/$/, "");
  return /^https:\/\//i.test(v) && !/localhost|127\.0\.0\.1|onrender\.com/i.test(v) ? v : fallback; // stale Render env ignored
};
export const adminPanelOrderUrl = (orderNumber: any) =>
  `${panelBase(process.env.ADMIN_PANEL_URL, "https://firoza-super-shop.vercel.app")}/orders?search=${encodeURIComponent(String(orderNumber || ""))}`;
export const customerTrackUrl = (orderNumber: any) =>
  `${panelBase(process.env.CUSTOMER_PANEL_URL, "https://firoza-super-shop-wv57.vercel.app")}/track?order=${encodeURIComponent(String(orderNumber || ""))}`;
export const operatorPanelOrderUrl = (orderNumber: any) =>
  `${panelBase(process.env.OPERATOR_PANEL_URL, "https://firoza-super-shop-1j8x.vercel.app")}/orders?search=${encodeURIComponent(String(orderNumber || ""))}`;
export const panelButtonHtml = (href: string, label: string) =>
  `<p style="margin:0 0 18px;text-align:center;"><a href="${esc(href)}" style="display:block;background:linear-gradient(135deg,#6D28D9,#DB2777);background-color:#7c3aed;color:#ffffff;text-decoration:none;font-weight:800;font-size:16px;padding:16px 20px;border-radius:12px;">${esc(label)}</a></p>`;

/** Slip email HTML — King's design (2026-12-21), email-safe inline styles:
 *  gradient header, greeting box, info-card grid, bordered item table,
 *  soft totals box, pill contact buttons, footer. Mobile-first: info cards
 *  stack on narrow screens via media query; amounts never cut off. */
export function slipHtml(order: any, heading: string, note = "", panelButton?: { href: string; label: string }): string {
  const o = order.toObject ? order.toObject() : order;
  const { paid, due } = amounts(o);
  const rows = (o.items || []).map((i: any) => `
    <tr>
      <td style="padding:11px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;">${esc(i.name)}${i.packageSize ? ` <span style="color:#888;">(${esc(i.packageSize)})</span>` : ""}</td>
      <td style="padding:11px 6px;border-bottom:1px solid #E2E8F0;font-size:13px;text-align:right;white-space:nowrap;">${esc(i.quantity)}</td>
      <td class="fss-amt" style="padding:11px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;text-align:right;white-space:nowrap;">${taka(i.price)}</td>
      <td class="fss-amt" style="padding:11px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;text-align:right;font-weight:bold;white-space:nowrap;">${taka(Number(i.price || 0) * Number(i.quantity || 0))}</td>
    </tr>`).join("");
  const badge = o.paymentStatus === "Paid"
    ? `<span style="background:#dcfce7;color:#15803d;display:inline-block;padding:3px 10px;border-radius:999px;font-weight:bold;font-size:12px;">পরিশোধিত / PAID</span>`
    : (o.paymentStatus === "Refunded" || o.status === "Refunded")
    ? `<span style="background:#fee2e2;color:#b91c1c;display:inline-block;padding:3px 10px;border-radius:999px;font-weight:bold;font-size:12px;">ফেরত / REFUNDED</span>`
    : o.paymentStatus === "Failed"
    ? `<span style="background:#fee2e2;color:#b91c1c;display:inline-block;padding:3px 10px;border-radius:999px;font-weight:bold;font-size:12px;">ব্যর্থ / FAILED</span>`
    : `<span style="background:#FEF3C7;color:#B45309;display:inline-block;padding:3px 10px;border-radius:999px;font-weight:bold;font-size:12px;">Unpaid / বাকি ${taka(due)}</span>`;
  const card = (label: string, value: string) =>
    `<td class="fss-card" width="50%" valign="top" style="padding:0 6px 12px 0;">
       <div style="background:#FAFAFA;border:1px solid #E2E8F0;border-radius:10px;padding:10px 12px;">
         <div style="font-size:11px;color:#64748B;font-weight:600;margin-bottom:4px;text-transform:uppercase;">${label}</div>
         <div style="font-size:13px;font-weight:700;color:#1E1B4B;word-break:break-word;">${value}</div>
       </div></td>`;
  const infoCards = [
    card("কাস্টমার / Customer", esc(customerName(o))),
    card("মোবাইল / Mobile", esc(customerPhone(o))),
    card("অর্ডার নম্বর / Order ID", esc(o.orderNumber)),
    card("তারিখ / Date", esc(dhakaDate(o.createdAt))),
    card("ঠিকানা / Address", esc([o.address?.area, o.address?.details].filter(Boolean).join(", "))),
    card("অবস্থা / Status", `${esc(o.status)}<br>${badge}`),
    card("পেমেন্ট / Payment", `${esc(o.paymentMethod)} • ${esc(o.paymentStatus)}`),
  ];
  const infoRows: string[] = [];
  for (let i = 0; i < infoCards.length; i += 2)
    infoRows.push(`<tr>${infoCards[i]}${infoCards[i + 1] || '<td class="fss-card" width="50%"></td>'}</tr>`);
  const totalRow = (label: string, value: string, opts: { bold?: boolean; color?: string; grand?: boolean } = {}) => `
    <tr>
      <td style="padding:6px 0;color:${opts.grand ? "#6D28D9" : "#64748B"};font-size:${opts.grand ? "16px" : "13px"};${opts.grand ? "font-weight:800;border-top:1px dashed #CBD5E1;padding-top:10px;" : ""}">${label}</td>
      <td class="fss-amt" style="padding:6px 0;text-align:right;white-space:nowrap;font-size:${opts.grand ? "16px" : "13px"};font-weight:${opts.bold || opts.grand ? "800" : "700"};color:${opts.color || (opts.grand ? "#6D28D9" : "#1E1B4B")};${opts.grand ? "border-top:1px dashed #CBD5E1;padding-top:10px;" : ""}">${value}</td>
    </tr>`;
  return `<!doctype html><html lang="bn">${emailHead}<body style="margin:0;padding:10px;background:linear-gradient(135deg,#F3E8FF 0%,#FCE7F3 100%);background-color:#F8F5FF;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Hind Siliguri',Arial,sans-serif;color:#1E1B4B;">
  <div class="fss-wrap" style="width:100%;max-width:680px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 12px 32px rgba(109,40,217,0.14);border:1px solid rgba(219,39,119,0.12);">
    <div class="fss-head" style="background:linear-gradient(135deg,#6D28D9 0%,#9333EA 50%,#DB2777 100%);background-color:#9333EA;color:#ffffff;padding:24px 20px;text-align:center;">
      <div class="fss-title" style="font-size:24px;font-weight:800;letter-spacing:.5px;">FIROZA SUPER SHOP</div>
      <div style="font-size:13px;opacity:.95;margin-top:4px;">${esc(heading)}</div>
    </div>
    <div class="fss-pad" style="padding:20px 14px;">
      ${note ? `<div style="background:#F8F5FF;border-left:4px solid #DB2777;padding:12px 14px;border-radius:8px;font-size:14px;line-height:1.5;margin-bottom:18px;">${esc(note)}</div>` : ""}
      ${panelButton ? panelButtonHtml(panelButton.href, panelButton.label) : ""}
      <table role="presentation" style="width:100%;max-width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed;margin-bottom:8px;">
        ${infoRows.join("")}
      </table>
      <table class="fss-items" style="width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed;border:1px solid #E2E8F0;border-radius:12px;margin-bottom:18px;">
        <colgroup><col style="width:36%"><col style="width:18%"><col style="width:22%"><col style="width:24%"></colgroup>
        <thead><tr style="background:#F8F5FF;">
          <th class="fss-th" style="padding:10px 6px;text-align:left;font-size:12px;color:#6D28D9;white-space:nowrap;word-break:keep-all;">পণ্য / Item</th>
          <th class="fss-th" style="padding:10px 6px;text-align:right;font-size:12px;color:#6D28D9;white-space:nowrap;word-break:keep-all;">পরিমাণ</th>
          <th class="fss-th" style="padding:10px 6px;text-align:right;font-size:12px;color:#6D28D9;white-space:nowrap;word-break:keep-all;">একক দাম</th>
          <th class="fss-th" style="padding:10px 6px;text-align:right;font-size:12px;color:#6D28D9;white-space:nowrap;word-break:keep-all;">মূল্য</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div style="background:#F8F5FF;border-radius:12px;border:1px solid rgba(109,40,217,0.15);padding:14px 16px;">
        <table role="presentation" style="width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed;">
          <colgroup><col style="width:64%"><col style="width:36%"></colgroup>
          ${totalRow("সাবটোটাল (Subtotal)", taka(o.subtotal))}
          ${Number(o.discount || 0) > 0 ? totalRow(`কুপন ছাড়${o.couponCode ? ` (${esc(o.couponCode)})` : ""}`, "-" + taka(o.discount), { color: "#15803d" }) : ""}
          ${totalRow("ডেলিভারি চার্জ (Delivery)", Number(o.deliveryCharge || 0) === 0 ? "ফ্রি / FREE" : taka(o.deliveryCharge))}
          ${totalRow("মোট প্রদেয় (Total Due)", taka(o.total), { grand: true })}
          ${totalRow("পরিশোধিত / Paid", taka(paid), { color: "#15803d", bold: true })}
          ${totalRow("বাকি / Due", taka(due), { color: due > 0 ? "#b91c1c" : "#15803d", bold: true })}
        </table>
      </div>
      <p style="margin:18px 0 0;color:#64748B;font-size:13px;line-height:1.7;">
        ধন্যবাদ Firoza Super Shop থেকে কেনাকাটা করার জন্য 🛍️ কোনো প্রশ্ন থাকলে WhatsApp / কল করুন। এই স্লিপটি আপনার অর্ডারের প্রমাণ হিসেবে রাখুন।
      </p>
      ${shopContactHtml()}
    </div>
    <div class="fss-foot" style="text-align:center;padding:14px 20px;font-size:12px;color:#64748B;background:#FAFAFA;border-top:1px solid #E2E8F0;">
      ১০০% অরিজিনাল পণ্য • দ্রুত ডেলিভারি • Firoza Super Shop-এর সাথে থাকার জন্য ধন্যবাদ!<br>
      Firoza Super Shop • Owner: Zakaria Islam Farhan • 📞 +${shopPhone()}
    </div>
  </div></body></html>`;
}

export function slipText(order: any, heading: string): string {
  const o = order.toObject ? order.toObject() : order;
  const { paid, due } = amounts(o);
  const lines = (o.items || []).map((i: any) =>
    `- ${i.name} x${i.quantity} @ ${taka(i.price)} = ${taka(Number(i.price || 0) * Number(i.quantity || 0))}`);
  return [
    `FIROZA SUPER SHOP — ${heading}`,
    `Customer: ${customerName(o)} (${customerPhone(o)})`,
    `Order: ${o.orderNumber}  Date: ${dhakaDate(o.createdAt)}`,
    `Status: ${o.status}  Payment: ${o.paymentMethod} / ${o.paymentStatus}`,
    ...lines,
    `Subtotal: ${taka(o.subtotal)}`,
    ...(Number(o.discount || 0) > 0 ? [`Discount${o.couponCode ? ` (${o.couponCode})` : ""}: -${taka(o.discount)}`] : []),
    `Delivery: ${Number(o.deliveryCharge || 0) === 0 ? "FREE" : taka(o.deliveryCharge)}`,
    `Total: ${taka(o.total)}  Paid: ${taka(paid)}  Due: ${taka(due)}`,
    `Call: +${shopPhone()}  WhatsApp: https://wa.me/${shopPhone()}`,
  ].join("\n");
}

/** Customer slip email (order placed / delivered / paid-unpaid change). */
export async function emailCustomerSlip(order: any, event: "placed" | "delivered" | "cancelled" | "payment"): Promise<MailResult> {
  const to = await customerEmailOf(order);
  const headings = {
    placed: "অর্ডার স্লিপ / Order slip",
    delivered: "ডেলিভারি সম্পন্ন — স্লিপ / Delivered slip",
    cancelled: "অর্ডার বাতিল — স্লিপ / Cancelled slip",
    payment: order.paymentStatus === "Paid" ? "পেমেন্ট সম্পন্ন — স্লিপ / Paid slip" : "বাকি আপডেট — স্লিপ / Due slip",
  } as const;
  const notes = {
    placed: `আসসালামু আলাইকুম ${customerName(order)}, আপনার অর্ডারটি পেয়েছি। নিচে আপনার স্লিপ দেওয়া হলো।`,
    delivered: `আসসালামু আলাইকুম ${customerName(order)}, আপনার অর্ডারটি ডেলিভারি সম্পন্ন হয়েছে। নিচে চূড়ান্ত স্লিপ দেওয়া হলো।`,
    cancelled: `আসসালামু আলাইকুম ${customerName(order)}, আপনার অর্ডারটি বাতিল করা হয়েছে।`,
    payment: `আসসালামু আলাইকুম ${customerName(order)}, আপনার পেমেন্টের অবস্থা আপডেট হয়েছে। নিচে হালনাগাদ স্লিপ দেওয়া হলো।`,
  } as const;
  const trackLink = customerTrackUrl(order.orderNumber);
  return sendMail(to,
    `Firoza Super Shop — ${headings[event]} ${order.orderNumber} (${taka(order.total)})`,
    slipHtml(order, headings[event], notes[event],
      { href: trackLink, label: "📦 Track Order / অর্ডার ট্র্যাক করুন" }),
    `${slipText(order, headings[event])}\n\nOrder code: ${order.orderNumber}\nTrack Order: ${trackLink} (order code + mobile number)`,
    { type: `customer-slip-${event}`, orderNumber: order.orderNumber });
}

/** Admin audit email — delivered/cancelled/payment/new order. Anti-theft trail. */
export async function emailAdminOrder(order: any, event: string, actor?: any): Promise<MailResult[]> {
  const recipients = await adminEmails();
  const { paid, due } = amounts(order);
  const actorLine = actor ? `${actor.name || ""}${actor.email ? ` (${actor.email})` : ""}${actor.role ? ` [${actor.role}]` : ""}` : "Customer / system";
  const heading = `Admin alert — ${event}`;
  const note = `Order ${order.orderNumber} ${event}. Changed by: ${actorLine}. Time: ${dhakaDate(new Date())}. ` +
    `Customer: ${customerName(order)} ${customerPhone(order)}. Total ${taka(order.total)}, Paid ${taka(paid)}, Due ${taka(due)}, ` +
    `Payment ${order.paymentMethod}/${order.paymentStatus}, Status ${order.status}.`;
  const link = adminPanelOrderUrl(order.orderNumber);
  const html = slipHtml(order, heading, note,
    { href: link, label: "👉 Open Admin Panel / View Order — অ্যাডমিন প্যানেলে অর্ডার খুলুন" });
  const text = `${note}\n\nOpen Admin Panel / View Order: ${link}\n\n${slipText(order, heading)}`;
  if (!recipients.length)
    return [await sendMail("", `Firoza Admin — ${event} ${order.orderNumber}`, html, text,
      { type: `admin-order-${event}`, orderNumber: order.orderNumber })];
  return Promise.all(recipients.map(to => sendMail(to,
    `Firoza Admin — ${event}: ${order.orderNumber} ${taka(order.total)} (${order.paymentStatus})`,
    html, text, { type: `admin-order-${event}`, orderNumber: order.orderNumber })));
}

// ---------- Operator order emails ----------
// King: operators also get EMAIL (existing Brevo infra) for new
// customer/guest orders, cancellations, due/paid/payment changes and order
// status changes — in-app/push alone is easy to miss. Recipient rule:
// the assigned operator only when one is assigned (and still active);
// otherwise every active (non-blocked) operator. An operator never emails
// themselves about their own action; other operators still hear it.
// Privacy mirrors the operator panel: customer name + order id clear,
// mobile/email masked, and NO extra PII — no delivery address/instructions,
// no transaction id, no purchase price, no actor email/phone.
export const maskPhoneForOperator = (raw: any) => {
  const d = String(raw || "").replace(/[^\d]/g, "");
  if (!d) return raw ? "****" : "";
  const local = d.startsWith("880") && d.length === 13 ? "0" + d.slice(3) : d;
  if (local.length >= 7) return `${local.slice(0, 3)}****${local.slice(-3)}`;
  if (local.length >= 5) return `${local.slice(0, 2)}****${local.slice(-2)}`;
  return "****";
};
export const maskEmailForOperator = (raw: any) => {
  const v = String(raw || "").trim();
  const at = v.indexOf("@");
  if (at < 1) return v ? "****" : "";
  const local = v.slice(0, at), domain = v.slice(at + 1);
  return `${local.slice(0, local.length <= 2 ? 1 : 2)}****@${domain}`;
};
// Free-text fields (cancellation reason, names) must not smuggle a full
// phone/email into an operator inbox.
export const scrubPiiForOperator = (raw: any) => String(raw ?? "")
  .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, m => maskEmailForOperator(m))
  .replace(/(?:\+?880|0)[\s\-().]*1[\s\-().]*[3-9](?:[\s\-().]*[0-9\u09E6-\u09EF]){8}/g,
    m => maskPhoneForOperator(m.replace(/[\u09E6-\u09EF]/g, d => String(d.charCodeAt(0) - 0x09E6))));

export type OperatorOrderEventKind = "new-order" | "accepted" | "cancelled" | "payment" | "status";
export interface OperatorOrderEvent {
  kind: OperatorOrderEventKind;
  /** Stable identity of THIS transition (caller-built, includes order id). */
  eventKey: string;
  actor?: any;
  previousStatus?: string;
  previousPaymentStatus?: string;
  previousPaidAmount?: number;
  previousDueAmount?: number;
  reason?: string;
}

const OPERATOR_EVENT_LABELS: Record<OperatorOrderEventKind, string> = {
  "new-order": "নতুন অর্ডার / New order",
  "accepted": "✅ অর্ডার গ্রহণ হয়েছে — অ্যালার্ম বন্ধ / Order accepted — alarm off",
  "cancelled": "অর্ডার বাতিল / Order cancelled",
  "payment": "পেমেন্ট আপডেট / Payment update",
  "status": "অর্ডার অবস্থা আপডেট / Order status update",
};

export function operatorOrderEmail(order: any, event: OperatorOrderEvent,
  contact: { phone?: string; email?: string; assigned?: boolean } = {}) {
  const o = order.toObject ? order.toObject() : order;
  const { paid, due } = amounts(o);
  const label = OPERATOR_EVENT_LABELS[event.kind];
  const subject = `Firoza Operator — ${label}: ${o.orderNumber} ${taka(o.total)} (${o.status} / ${o.paymentStatus})`;
  const actorName = scrubPiiForOperator(event.actor?.name || "").trim();
  const actorRole = String(event.actor?.role || (o.isGuest || !o.user ? "guest" : "customer"));
  const lines: string[] = [
    `Event: ${label}`,
    `Order: ${o.orderNumber}  Date: ${dhakaDate(o.createdAt)}  Time: ${dhakaDate(new Date())}`,
    `Customer: ${scrubPiiForOperator(customerName(o))} (${o.isGuest || !o.user ? "Guest" : "Customer"})`,
  ];
  const maskedPhone = maskPhoneForOperator(contact.phone || customerPhone(o));
  const maskedEmail = maskEmailForOperator(contact.email || o.address?.email || o.user?.email || "");
  if (maskedPhone) lines.push(`Mobile: ${maskedPhone}`);
  if (maskedEmail) lines.push(`Email: ${maskedEmail}`);
  if (event.kind === "status" || event.kind === "cancelled" || event.kind === "accepted")
    lines.push(`Status: ${event.previousStatus || "—"} -> ${o.status}`);
  else lines.push(`Status: ${o.status}`);
  if (event.kind === "payment" && event.previousPaymentStatus)
    lines.push(`Payment: ${event.previousPaymentStatus} -> ${o.paymentStatus} (${o.paymentMethod})` +
      `  Paid: ${taka(event.previousPaidAmount ?? paid)} -> ${taka(paid)}` +
      `  Due: ${taka(event.previousDueAmount ?? due)} -> ${taka(due)}`);
  else lines.push(`Payment: ${o.paymentMethod} / ${o.paymentStatus}  Paid: ${taka(paid)}  Due: ${taka(due)}`);
  lines.push(`Total: ${taka(o.total)}`);
  if (event.reason) lines.push(`Reason: ${scrubPiiForOperator(event.reason).slice(0, 300)}`);
  lines.push(`Changed by: ${actorName ? `${actorName} ` : ""}(${actorRole})`);
  lines.push(contact.assigned
    ? "Assignment: assigned operator (you)"
    : "Assignment: unassigned — all active operators notified");
  const items: string[] = (o.items || []).map((i: any) =>
    `- ${scrubPiiForOperator(i.name)} x${i.quantity} @ ${taka(i.price)} = ${taka(Number(i.price || 0) * Number(i.quantity || 0))}`);
  const link = operatorPanelOrderUrl(o.orderNumber);
  const text = [`FIROZA SUPER SHOP — Operator alert`, ...lines, "Items:", ...items,
    `Open Operator Panel / View Order: ${link}`,
    "Customer mobile/email are masked here — open the operator panel for order work."].join("\n");
  const html = `<!doctype html><html lang="bn">${emailHead}<body style="margin:0;padding:10px;background:#f8f5ff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Hind Siliguri',Arial,sans-serif;color:#1E1B4B;">
  <div class="fss-wrap" style="width:100%;max-width:680px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid rgba(219,39,119,0.12);">
    <div class="fss-head" style="background:linear-gradient(135deg,#6D28D9 0%,#9333EA 50%,#DB2777 100%);background-color:#9333EA;color:#ffffff;padding:24px 20px;text-align:center;">
      <div class="fss-title" style="font-size:24px;font-weight:800;letter-spacing:.5px;">FIROZA SUPER SHOP</div>
      <div style="font-size:13px;opacity:.95;margin-top:4px;">অপারেটর সতর্কতা / Operator alert — ${esc(label)}</div>
    </div>
    <div class="fss-pad" style="padding:20px 14px;font-size:14px;line-height:1.7;">
      ${lines.map(l => `<div>${esc(l)}</div>`).join("")}
      <div style="margin-top:12px;font-weight:700;">Items:</div>
      ${items.map(l => `<div>${esc(l)}</div>`).join("")}
      <div style="margin-top:18px;">${panelButtonHtml(link, "👉 Open Operator Panel / View Order — অপারেটর প্যানেলে অর্ডার খুলুন")}</div>
      <p style="color:#64748B;font-size:13px;">Customer mobile/email are masked in this email. No delivery address is included — open the operator panel for order work.</p>
    </div>
  </div></body></html>`;
  return { subject, html, text };
}

/** Assigned active operator only; else all active operators. Falls back to
 *  all active when the assignee was blocked/deleted/has no usable email, so
 *  an order event is never silently dropped. Actor-operator is excluded. */
export async function operatorEmailRecipients(order: any, actor?: any): Promise<{ recipients: any[]; assigned: boolean }> {
  const validEmail = (v: any) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || "").trim());
  const assignedId = String(order?.assignedOperator?._id || order?.assignedOperator || "");
  let recipients: any[] = [], assigned = false;
  if (/^[a-f\d]{24}$/i.test(assignedId)) {
    const op: any = await User.findOne({ _id: assignedId, role: "operator", isBlocked: { $ne: true } })
      .select("name email role").lean().catch(() => null);
    if (op && validEmail(op.email)) { recipients = [op]; assigned = true; }
  }
  if (!recipients.length)
    recipients = await User.find({ role: "operator", isBlocked: { $ne: true } })
      .select("name email role").sort({ createdAt: 1, _id: 1 }).lean().catch(() => []);
  const seen = new Set<string>();
  recipients = recipients.filter((u: any) => {
    const email = String(u.email || "").trim().toLowerCase();
    if (!validEmail(email) || seen.has(email)) return false;
    seen.add(email);
    return !(actor?.role === "operator" && String(actor?._id || actor?.id || "") === String(u._id));
  });
  return { recipients, assigned };
}

/** Operator email for one order event. Deduped per event + recipient via
 *  EmailLog.dedupeKey (claim-before-send in sendMail). Never throws: an
 *  email failure must not fail the order operation itself. */
export async function emailOperatorOrder(order: any, event: OperatorOrderEvent): Promise<MailResult[]> {
  try {
    const { recipients, assigned } = await operatorEmailRecipients(order, event.actor);
    let phone = customerPhone(order);
    if (!phone && order?.user) {
      const u: any = await User.findById(order.user._id || order.user).select("phone").lean().catch(() => null);
      phone = u?.phone || "";
    }
    const { subject, html, text } = operatorOrderEmail(order, event,
      { phone, email: await customerEmailOf(order), assigned });
    const type = `operator-order-${event.kind}`;
    if (!recipients.length) {
      // Assigned operator acting on their own order: intentionally no mail.
      if (assigned) return [];
      return [await sendMail("", subject, html, text,
        { type, orderNumber: order.orderNumber, dedupeKey: `operator-email:${event.eventKey}:no-operator` })];
    }
    return await Promise.all(recipients.map((u: any) => sendMail(u.email, subject, html, text,
      { type, orderNumber: order.orderNumber,
        dedupeKey: `operator-email:${event.eventKey}:${u._id}` })));
  } catch (e: any) {
    console.error("Operator order email failed:", e?.message);
    return [];
  }
}

/**
 * Owner alert on new order: WhatsApp message (Meta) + optional auto voice
 * call via Twilio when configured. Honest status — never fakes a call.
 */
export async function alertOwnerNewOrder(order: any): Promise<{
  whatsapp: "sent" | "not-configured" | "failed";
  call: "placed" | "not-configured" | "failed";
  ownerNumberSet: boolean;
  whatsappLink: string; telLink: string;
}> {
  const owner = (process.env.OWNER_WHATSAPP_NUMBER || "").replace(/[^\d]/g, "");
  const { due } = amounts(order);
  const msg = `🔔 Firoza Super Shop — নতুন অর্ডার!\n` +
    `Order: ${order.orderNumber}\nCustomer: ${customerName(order)} ${customerPhone(order)}\n` +
    `Items: ${(order.items || []).map((i: any) => `${i.name} x${i.quantity}`).join(", ")}\n` +
    `Total: ${taka(order.total)} (Due ${taka(due)}) • ${order.paymentMethod}\n` +
    `Address: ${[order.address?.area, order.address?.details].filter(Boolean).join(", ")}\n` +
    `Admin panel check korun: https://firoza-super-shop.vercel.app/orders`;
  let whatsapp: "sent" | "not-configured" | "failed" = "not-configured";
  if (owner && process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID)
    whatsapp = (await sendWhatsApp(owner, msg).catch(() => false)) ? "sent" : "failed";

  let call: "placed" | "not-configured" | "failed" = "not-configured";
  const sid = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN, from = process.env.TWILIO_FROM_NUMBER;
  if (sid && token && from && owner) {
    try {
      const twiml = `<Response><Say language="en-US">Firoza Super Shop. New order ${esc(order.orderNumber)}. ` +
        `Total ${Number(order.total || 0)} taka. Customer ${esc(customerName(order))}. Please check the admin panel.</Say></Response>`;
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
        method: "POST", signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: "+" + owner, From: from, Twiml: twiml }),
      });
      call = r.ok ? "placed" : "failed";
    } catch { call = "failed"; }
  }
  await EmailLog.create({
    to: owner ? `whatsapp:+${owner}` : "", subject: `Owner alert ${order.orderNumber}`,
    type: "owner-alert", orderNumber: order.orderNumber,
    status: whatsapp === "sent" || call === "placed" ? "sent" : whatsapp === "failed" || call === "failed" ? "failed" : "not-configured",
    error: `whatsapp=${whatsapp} call=${call}`,
  }).catch(() => {});
  return {
    whatsapp, call, ownerNumberSet: !!owner,
    whatsappLink: owner ? `https://wa.me/${owner}?text=${encodeURIComponent(msg)}` : "",
    telLink: owner ? `tel:+${owner}` : "",
  };
}

// ---------- Statements (monthly / yearly) ----------
export interface Statement {
  period: "monthly" | "yearly"; label: string; from: Date; to: Date;
  orders: number; delivered: number; cancelled: number;
  sales: number; discount: number; delivery: number; cogs: number; grossProfit: number;
  paid: number; due: number; unpaid: number; refunds: number;
  byPayment: { method: string; orders: number; total: number }[];
  topProducts: { name: string; qty: number; sales: number }[];
  lowStock: number; outOfStock: number; totalProducts: number;
  // Full order history for the period — emailed as a backup record so the
  // history survives even if the website/database is ever deleted (King).
  orderHistory: { orderNumber: string; date: string; customer: string; phone: string;
    items: string; total: number; paid: number; due: number;
    status: string; paymentMethod: string; paymentStatus: string }[];
  stockList: { name: string; available: number; reserved: number; physical: number }[];
}

export async function buildStatement(period: "monthly" | "yearly", ref = new Date()): Promise<Statement> {
  // Asia/Dhaka is UTC+6 year-round: shift, take calendar bounds, shift back.
  const dhaka = new Date(ref.getTime() + 6 * 3600_000);
  let from: Date, to: Date, label: string;
  if (period === "monthly") {
    from = new Date(Date.UTC(dhaka.getUTCFullYear(), dhaka.getUTCMonth(), 1) - 6 * 3600_000);
    to = new Date(Date.UTC(dhaka.getUTCFullYear(), dhaka.getUTCMonth() + 1, 1) - 6 * 3600_000);
    label = `${fmtDateOnly(from)} – ${fmtDateOnly(new Date(to.getTime() - 1))}`; // DD-MM-YY range (King)
  } else {
    from = new Date(Date.UTC(dhaka.getUTCFullYear(), 0, 1) - 6 * 3600_000);
    to = new Date(Date.UTC(dhaka.getUTCFullYear() + 1, 0, 1) - 6 * 3600_000);
    label = `${fmtDateOnly(from)} – ${fmtDateOnly(new Date(to.getTime() - 1))}`; // DD-MM-YY range (King)
  }
  const orders: any[] = await Order.find({ createdAt: { $gte: from, $lt: to } }).sort({ createdAt: 1 });
  // Refunded (status or payment) excluded from sales/COGS/by-payment/
// top-products; listed once separately in `refunds` below.
  const live = orders.filter(o => o.status !== "Cancelled" && o.status !== "Refunded"
    && o.paymentStatus !== "Refunded");
  const sum = (list: any[], f: (o: any) => number) => list.reduce((a, o) => a + f(o), 0);
  const cogs = sum(live, o => (o.items || []).reduce((x: number, i: any) => x + (i.purchasePrice || 0) * i.quantity, 0));
  const sales = sum(live, o => Number(o.total || 0));
  const byPay = new Map<string, { method: string; orders: number; total: number }>();
  const byProduct = new Map<string, { name: string; qty: number; sales: number }>();
  for (const o of live) {
    const p = byPay.get(o.paymentMethod) || { method: o.paymentMethod, orders: 0, total: 0 };
    p.orders++; p.total += Number(o.total || 0); byPay.set(o.paymentMethod, p);
    for (const i of o.items || []) {
      const t = byProduct.get(i.name) || { name: i.name, qty: 0, sales: 0 };
      t.qty += i.quantity; t.sales += Number(i.price || 0) * i.quantity; byProduct.set(i.name, t);
    }
  }
  const products: any[] = await Product.find({ isActive: true }).select("name physicalStock reservedStock lowStockThreshold");
  const avail = (p: any) => Math.max(0, (p.physicalStock || 0) - (p.reservedStock || 0));
  return {
    period, label, from, to,
    orders: orders.length,
    delivered: orders.filter(o => o.status === "Delivered").length,
    cancelled: orders.filter(o => o.status === "Cancelled").length,
    sales, discount: sum(live, o => Number(o.discount || 0)),
    delivery: sum(live, o => Number(o.deliveryCharge || 0)),
    cogs, grossProfit: sales - cogs,
    paid: sum(live, o => amounts(o).paid),
    due: sum(live.filter(o => o.paymentStatus === "Due"), o => amounts(o).due),
    unpaid: sum(live.filter(o => ["Unpaid", "Pending", "Failed"].includes(o.paymentStatus)), o => amounts(o).due),
    refunds: sum(orders.filter(o => o.status === "Refunded" || o.paymentStatus === "Refunded"), o => Number(o.total || 0)),
    byPayment: [...byPay.values()].sort((a, b) => b.total - a.total),
    topProducts: [...byProduct.values()].sort((a, b) => b.qty - a.qty).slice(0, 10),
    lowStock: products.filter(p => avail(p) > 0 && avail(p) <= (p.lowStockThreshold ?? 5)).length,
    outOfStock: products.filter(p => avail(p) === 0).length,
    totalProducts: products.length,
    orderHistory: orders.map(o => ({
      orderNumber: o.orderNumber, date: dhakaDate(o.createdAt),
      customer: customerName(o), phone: customerPhone(o),
      items: (o.items || []).map((i: any) => `${i.name} x${i.quantity}`).join(", "),
      total: Number(o.total || 0), paid: amounts(o).paid, due: amounts(o).due,
      status: o.status, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus,
    })),
    stockList: products.map(p => ({ name: p.name, available: avail(p),
      reserved: p.reservedStock || 0, physical: p.physicalStock || 0 }))
      .sort((a, b) => a.available - b.available),
  };
}

export function statementHtml(s: Statement): string {
  const row = (k: string, v: string, bold = false) =>
    `<tr><td style="padding:8px 6px;border-bottom:1px solid #eee;color:#555;">${k}</td>
     <td class="fss-amt" style="padding:8px 6px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;${bold ? "font-weight:bold;" : ""}">${v}</td></tr>`;
  return `<!doctype html><html>${emailHead}<body style="margin:0;padding:10px;background:#f4f0fa;font-family:Arial,'Hind Siliguri',sans-serif;color:#111;">
  <div class="fss-wrap" style="width:100%;max-width:640px;margin:0 auto;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.08);">
    <div class="fss-head" style="background:linear-gradient(90deg,#7c3aed,#db2777);color:#fff;padding:20px 16px;">
      <div class="fss-title" style="font-size:22px;font-weight:900;">FIROZA <span style="font-weight:400;">SUPER SHOP</span></div>
      <div style="opacity:.9;margin-top:4px;">${s.period === "monthly" ? "মাসিক স্টেটমেন্ট / Monthly statement" : "বার্ষিক স্টেটমেন্ট / Yearly statement"} — ${esc(s.label)}</div>
    </div>
    <div class="fss-pad" style="padding:18px 14px;">
      <table style="width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px;">
        <colgroup><col style="width:68%"><col style="width:32%"></colgroup>
        ${row("মোট অর্ডার / Total orders", String(s.orders))}
        ${row("ডেলিভারি সম্পন্ন / Delivered", String(s.delivered))}
        ${row("বাতিল / Cancelled", String(s.cancelled))}
        ${row("মোট বিক্রি / Total sales", taka(s.sales), true)}
        ${row("ছাড় / Discount given", taka(s.discount))}
        ${row("ডেলিভারি চার্জ / Delivery collected", taka(s.delivery))}
        ${row("ক্রয়মূল্য / Cost of goods", taka(s.cogs))}
        ${row("মোট লাভ / Gross profit", taka(s.grossProfit), true)}
        ${row("পরিশোধিত / Paid", taka(s.paid))}
        ${row("বাকি / Due", taka(s.due))}
        ${row("অপরিশোধিত / Unpaid", taka(s.unpaid))}
        ${row("ফেরত / Refunds", taka(s.refunds))}
        ${row("প্রোডাক্ট / Products (low / out of stock)", `${s.totalProducts} (${s.lowStock} / ${s.outOfStock})`)}
      </table>
      <h3 style="margin:24px 0 8px;">পেমেন্ট মাধ্যম / By payment method</h3>
      <table style="width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px;"><colgroup><col style="width:68%"><col style="width:32%"></colgroup>
        ${s.byPayment.map(p => row(`${esc(p.method)} (${p.orders} orders)`, taka(p.total))).join("") || row("—", "—")}
      </table>
      <h3 style="margin:24px 0 8px;">সেরা পণ্য / Top products</h3>
      <table style="width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px;"><colgroup><col style="width:68%"><col style="width:32%"></colgroup>
        ${s.topProducts.map(p => row(`${esc(p.name)} ×${p.qty}`, taka(p.sales))).join("") || row("—", "—")}
      </table>
      <h3 style="margin:24px 0 8px;">সব অর্ডারের ইতিহাস / Order history (${s.orderHistory.length})</h3>
      <table style="width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px;">
        <colgroup><col style="width:72%"><col style="width:28%"></colgroup>
        ${s.orderHistory.map(o => row(
          `<b>${esc(o.orderNumber)}</b> • ${esc(o.date)}<br>${esc(o.customer)} ${esc(o.phone)}<br>${esc(o.items)}<br>${esc(o.status)} • ${esc(o.paymentMethod)}/${esc(o.paymentStatus)} • Paid ${taka(o.paid)} • Due ${taka(o.due)}`,
          taka(o.total))).join("") || row("—", "—")}
      </table>
      <h3 style="margin:24px 0 8px;">মজুদ / Stock (${s.stockList.length})</h3>
      <table style="width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px;">
        <colgroup><col style="width:72%"><col style="width:28%"></colgroup>
        ${s.stockList.map(p => row(esc(p.name), `${p.available} / ${p.physical}`)).join("") || row("—", "—")}
      </table>
      <p style="color:#666;font-size:13px;margin-top:24px;">এই স্টেটমেন্টটি স্বয়ংক্রিয়ভাবে তৈরি — ${esc(dhakaDate(new Date()))} (Asia/Dhaka)।</p>
    </div>
  </div></body></html>`;
}

export function statementText(s: Statement): string {
  return [
    `FIROZA SUPER SHOP — ${s.period} statement ${s.label}`,
    `Orders: ${s.orders} (Delivered ${s.delivered}, Cancelled ${s.cancelled})`,
    `Sales: ${taka(s.sales)}  Discount: ${taka(s.discount)}  Delivery: ${taka(s.delivery)}`,
    `COGS: ${taka(s.cogs)}  Gross profit: ${taka(s.grossProfit)}`,
    `Paid: ${taka(s.paid)}  Due: ${taka(s.due)}  Unpaid: ${taka(s.unpaid)}  Refunds: ${taka(s.refunds)}`,
    ...s.byPayment.map(p => `${p.method}: ${p.orders} orders, ${taka(p.total)}`),
    ...s.topProducts.map(p => `Top: ${p.name} x${p.qty} ${taka(p.sales)}`),
    `--- Order history (${s.orderHistory.length}) ---`,
    ...s.orderHistory.map(o => `${o.orderNumber} ${o.date} ${o.customer} ${o.phone} [${o.items}] Total ${taka(o.total)} Paid ${taka(o.paid)} Due ${taka(o.due)} ${o.status} ${o.paymentMethod}/${o.paymentStatus}`),
    `--- Stock (${s.stockList.length}) ---`,
    ...s.stockList.map(p => `${p.name}: available ${p.available}, reserved ${p.reserved}, physical ${p.physical}`),
  ].join("\n");
}

export async function emailStatement(period: "monthly" | "yearly", ref = new Date()): Promise<{ statement: Statement; results: MailResult[] }> {
  const statement = await buildStatement(period, ref);
  const recipients = await adminEmails();
  const subject = `Firoza Super Shop — ${period === "monthly" ? "মাসিক" : "বার্ষিক"} স্টেটমেন্ট ${statement.label} (বিক্রি ${taka(statement.sales)})`;
  const results = recipients.length
    ? await Promise.all(recipients.map(to => sendMail(to, subject, statementHtml(statement), statementText(statement),
        { type: `statement-${period}` })))
    : [await sendMail("", subject, statementHtml(statement), statementText(statement), { type: `statement-${period}` })];
  return { statement, results };
}

/**
 * Scheduler tick: on/after month end (first 7 days of a new month, Dhaka)
 * email last month's statement once; in January also last year's.
 * Catch-up window handles serverless cold starts. Idempotent via Setting.
 */
export async function runStatementScheduler(now = new Date()): Promise<string[]> {
  const sent: string[] = [];
  try {
    const dhaka = new Date(now.getTime() + 6 * 3600_000);
    const day = dhaka.getUTCDate(), month = dhaka.getUTCMonth(), year = dhaka.getUTCFullYear();
    if (day > 7) return sent;
    const jobs: { key: string; period: "monthly" | "yearly"; ref: Date }[] = [
      { key: `monthly:${month === 0 ? year - 1 : year}-${String(month === 0 ? 12 : month).padStart(2, "0")}`,
        period: "monthly", ref: new Date(Date.UTC(year, month - 1, 15)) },
    ];
    if (month === 0) jobs.push({ key: `yearly:${year - 1}`, period: "yearly", ref: new Date(Date.UTC(year - 1, 6, 15)) });
    const s: any = await Setting.findOneAndUpdate({ key: "statementLog" }, { $setOnInsert: { key: "statementLog" } },
      { new: true, upsert: true });
    const done: string[] = s.sentStatements || [];
    for (const job of jobs) {
      if (done.includes(job.key)) continue;
      const { results } = await emailStatement(job.period, job.ref);
      if (results.some(r => r.status === "sent")) {
        await Setting.updateOne({ key: "statementLog" }, { $addToSet: { sentStatements: job.key } });
        sent.push(job.key);
      }
    }
  } catch (e: any) { console.error("Statement scheduler failed:", e?.message); }
  return sent;
}

export function startStatementScheduler() {
  const tick = () => runStatementScheduler().catch(() => {});
  setTimeout(tick, 30_000);
  setInterval(tick, 60 * 60_000).unref?.();
}
