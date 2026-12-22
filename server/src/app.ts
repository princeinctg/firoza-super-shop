import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import mongoose from "mongoose";
import { User, Otp, Category, Brand, Product, Cart, Coupon, Order, InventoryTx, Review, Notification, Reminder, Supplier, ReturnRequest, Setting, slugify, availableStock, effectivePrice, publicProduct, ORDER_STATUSES } from "./models";
import { agentReply, sendWhatsApp } from "./whatsapp-agent";
import { emailCustomerSlip, emailAdminOrder, alertOwnerNewOrder, emailStatement, buildStatement, adminEmails, sendMail, esc } from "./email";
import { EmailLog, PushSubscription, ActivityLog } from "./models";
import { getVapid, sendAdminPush, alertAdminEverywhere } from "./push";
import { publicMarketing, adminMarketing, saveMarketing, sendCapiEvent, marketingAudience, audienceCsv } from "./marketing";

const secret = () => {
  if (!process.env.JWT_SECRET && (process.env.NODE_ENV === "production" || process.env.RENDER))
    throw new Error("JWT_SECRET is required in production");
  return new TextEncoder().encode(process.env.JWT_SECRET || "dev-only-change-me");
};
export const normalizePhone = (raw: any) => { let d = String(raw || "").replace(/[^\d]/g, ""); if (d.startsWith("880") && d.length === 13) d = "0" + d.slice(3); else if (d.startsWith("1") && d.length === 10) d = "0" + d; return /^01[3-9]\d{8}$/.test(d) ? d : String(raw || "").trim(); };
export const escapeRegex = (v: any) => String(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export async function signToken(user: any) {
  // Staff sessions are short (12h); customers 7d. tv = tokenVersion: bumping
  // it on the user revokes every token issued before (password change,
  // block, logout-everywhere) even though JWTs are otherwise stateless.
  const staff = user.role !== "customer";
  return new SignJWT({ sub: String(user._id), role: user.role, email: user.email, name: user.name, tv: user.tokenVersion || 0 })
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt()
    .setExpirationTime(user.role === "operator" ? "8h" : staff ? "12h" : "7d").sign(secret());
}
// Fire-and-forget audit write; never blocks or fails the real request.
export function logActivity(req: Request, action: string, detail = "", actorOverride?: any) {
  try {
    const u = actorOverride || req.user;
    if (!u) return;
    void ActivityLog.create({
      actor: u._id, actorName: u.name || "", actorEmail: u.email || "", role: u.role || "",
      action, detail: String(detail || "").slice(0, 500),
      ip: String(req.ip || req.headers["x-forwarded-for"] || "").slice(0, 80),
      userAgent: String(req.headers["user-agent"] || "").slice(0, 200),
    }).catch(() => {});
  } catch {}
}
declare global { namespace Express { interface Request { user?: any } } }

async function auth(req: Request, res: Response, next: NextFunction) {
  const h = req.headers.authorization || "";
  if (!h.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Login required" });
  try {
    const { payload } = await jwtVerify(h.slice(7), secret());
    const user = await User.findById(payload.sub);
    if (!user || user.isBlocked) return res.status(401).json({ success: false, message: "Invalid session" });
    // Session revocation: tokens issued before a tokenVersion bump are dead.
    // Legacy tokens without tv count as version 0 (no mass logout on deploy).
    if ((Number(payload.tv) || 0) !== (user.tokenVersion || 0))
      return res.status(401).json({ success: false, message: "Session expired — please login again" });
    req.user = user; next();
  } catch { return res.status(401).json({ success: false, message: "Invalid or expired token" }); }
}
const adminOnly = (req: Request, res: Response, next: NextFunction) =>
  ["admin", "manager", "operator", "inventory", "order", "support"].includes(req.user?.role) ? next() : res.status(403).json({ success: false, message: "Admin access required" });
const superAdmin = (req: Request, res: Response, next: NextFunction) =>
  req.user?.role === "admin" ? next() : res.status(403).json({ success: false, message: "Super admin required" });
// Sensitive money/PII/settings: admin+manager only, not every staff role.
const managerOnly = (req: Request, res: Response, next: NextFunction) =>
  ["admin", "manager"].includes(req.user?.role) ? next() : res.status(403).json({ success: false, message: "Admin/manager access required" });
// King (2026-12-21): operator power = everything EXCEPT Dashboard, Statement,
// Settings and Coupons. So Ledger, Customers, Marketing and order Paid/Due are open
// to operators; statements/settings writes below stay managerOnly.
const operatorAllowed = (req: Request, res: Response, next: NextFunction) =>
  ["admin", "manager", "operator"].includes(req.user?.role) ? next() : res.status(403).json({ success: false, message: "Admin/manager/operator access required" });
// Deletes in Products/Categories are part of operator power (not Coupons).
const adminOrOperator = (req: Request, res: Response, next: NextFunction) =>
  ["admin", "operator"].includes(req.user?.role) ? next() : res.status(403).json({ success: false, message: "Admin/operator access required" });
const blockOperator = (label: string) => (req: Request, res: Response, next: NextFunction) =>
  req.user?.role === "operator" ? res.status(403).json({ success: false, message: `${label} access required` }) : next();

// King (2026-12-21): operator must not download customer info/ledger or
// screenshot it. A web page cannot truly stop a phone screenshot or a photo
// from another phone — the admin UI adds watermark + blur deterrents, and
// every detected attempt is reported here: admin-only web notification +
// push + email to the admin-set address. Throttled so it cannot spam.
const securityAlertAt = new Map<string, number>();
// King (2026-12-22, latest correction): watermark/black-screen/screenshot
// alert ONLY on Customers, Customer Ledger, Orders and Marketing. Every
// other operator page is free — reports from there (e.g. old queued ones)
// are ignored, no admin alert.
export const OPERATOR_PROTECTED_PATHS = ["/customers", "/ledger", "/orders", "/marketing"];
export const isOperatorProtectedPath = (rawPath: string): boolean => {
  const path = String(rawPath || "").split("?")[0];
  return OPERATOR_PROTECTED_PATHS.some(p => path === p || path.startsWith(p + "/"));
};
// King (2026-12-22): alert must name WHICH webpage the screenshot/video
// attempt happened on — page name (Bangla + English) plus the path.
export const operatorPageName = (rawPath: string): string => {
  const path = String(rawPath || "").split("?")[0];
  const names: [string, string][] = [
    ["/orders", "অর্ডার পেজ / Orders page"],
    ["/customers", "কাস্টমার পেজ / Customers page"],
    ["/ledger", "কাস্টমার হিসাব পেজ / Customer Ledger page"],
    ["/marketing", "মার্কেটিং পেজ / Marketing page"],
    ["/products", "প্রোডাক্ট পেজ / Products page"],
    ["/categories", "ক্যাটাগরি পেজ / Categories page"],
    ["/reminders", "রিমাইন্ডার পেজ / Reminders page"],
    ["/statement", "স্টেটমেন্ট পেজ / Statement page"],
    ["/settings", "সেটিংস পেজ / Settings page"],
    ["/coupons", "কুপন পেজ / Coupons page"],
    ["/operators", "অপারেটর কন্ট্রোল পেজ / Operator Control page"],
    ["/profile", "প্রোফাইল পেজ / Profile page"],
  ];
  if (path === "/" || path === "/operator") return "অপারেটর হোম পেজ / Operator Home page";
  const hit = names.find(([p]) => path === p || path.startsWith(p + "/"));
  return hit ? hit[1] : `ওয়েবপেজ / Webpage (${path || "unknown"})`;
};
export async function notifyAdminSecurityAttempt(req: Request, action: string, detail = "", eventAt?: number, queued = false) {
  try {
    const who = req.user;
    if (!who || who.role !== "operator") return false;
    logActivity(req, "security-attempt", `${action}${detail ? ` (${detail})` : ""}`);
    const key = `${who._id}:${action}:${detail}`;
    const now = Date.now();
    // 30s anti-spam (was 120s — King retested within 2 minutes and saw no
    // new alert, so it looked broken). Queued offline reports always pass:
    // they may arrive together after reconnecting and must not be dropped.
    if (!queued && now - (securityAlertAt.get(key) || 0) < 30_000) return false;
    securityAlertAt.set(key, now);
    // Offline queue: show when the attempt actually happened, not delivery.
    const atMs = eventAt && Number.isFinite(eventAt) && eventAt > 0 && eventAt <= now + 60_000 ? eventAt : now;
    const when = new Date(atMs).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })
      + (queued && now - atMs > 60_000 ? " (offline queue থেকে এসেছে / delivered from offline queue)" : "");
    const title = "🚨 ক্রিমিনাল পাওয়া গেছে! অপারেটর নিরাপত্তা সতর্কতা / Criminal found — operator security alert";
    const phones = [...new Set([who.phone, ...(who.phones || [])].filter(Boolean))].join(", ");
    const message = `অপারেটর ${who.name || ""} (${who.email || ""}${phones ? ` • 📱 ${phones}` : ""}) — ${action}${detail ? ` (${detail})` : ""} • ${when} / Operator ${who.name || ""} (${who.email || ""}${phones ? ` • 📱 ${phones}` : ""}) — ${action}${detail ? ` (${detail})` : ""} • ${when}`;
    await Notification.create({ audience: "admin", adminOnly: true, title, message, type: "security" });
    await sendAdminPush({ title, body: message, url: "/operators", tag: "firoza-security" }).catch(() => {});
    const recipients = await adminEmails().catch(() => [] as string[]);
    await Promise.allSettled(recipients.map(to => sendMail(to,
      "🚨 ক্রিমিনাল পাওয়া গেছে! Firoza Super Shop — Operator security alert",
      `<div style="font-family:Arial,sans-serif;padding:20px"><h2>🚨 ক্রিমিনাল পাওয়া গেছে! Operator security alert</h2><p>${esc(message)}</p><p>Admin panel: https://firoza-super-shop-admin.onrender.com/customers</p></div>`,
      `${title}\n${message}\nAdmin: https://firoza-super-shop-admin.onrender.com/customers`,
      { type: "security-alert" })));
    return true;
  } catch { return false; }
}
// Download/export routes: admin+manager only. An operator attempt is
// blocked AND reported to admin (web + push + email).
const blockOperatorDownload = (label: string) => (req: Request, res: Response, next: NextFunction) => {
  if (req.user?.role === "operator") {
    void notifyAdminSecurityAttempt(req, `ডাউনলোডের চেষ্টা বন্ধ করা হয়েছে: ${label} / Blocked download attempt: ${label}`, req.path);
    return res.status(403).json({ success: false, message: "ডাউনলোড শুধু অ্যাডমিনের জন্য — এই চেষ্টা অ্যাডমিনকে জানানো হয়েছে / Downloads are admin-only — this attempt has been reported to admin" });
  }
  return ["admin", "manager"].includes(req.user?.role) ? next()
    : res.status(403).json({ success: false, message: "Admin/manager access required" });
};

// King (2026-12-22): operator sees customer NAME + ORDER ID clear, but the
// customer phone/email middle is masked (017****789 / ab****@gmail.com).
// Masking happens server-side on every customer-bearing response, so the
// full number never reaches the operator browser/app at all. Admin/manager
// responses are untouched.
export const maskPhone = (raw: any) => {
  const d = String(raw || "").replace(/[^\d]/g, "");
  if (!d) return raw ? "****" : "";
  const local = d.startsWith("880") && d.length === 13 ? "0" + d.slice(3) : d;
  if (local.length >= 7) return `${local.slice(0, 3)}****${local.slice(-3)}`;
  if (local.length >= 5) return `${local.slice(0, 2)}****${local.slice(-2)}`;
  return "****";
};
export const maskEmail = (raw: any) => {
  const v = String(raw || "").trim();
  const at = v.indexOf("@");
  if (at < 1) return v ? "****" : "";
  const local = v.slice(0, at), domain = v.slice(at + 1);
  return `${local.slice(0, local.length <= 2 ? 1 : 2)}****@${domain}`;
};
export const maskPiiText = (raw: any) => String(raw ?? "")
  .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, m => maskEmail(m))
  .replace(/(?:\+?880|0)[\s\-().]*1[\s\-().]*[3-9](?:[\s\-().]*[0-9\u09E6-\u09EF]){8}/g, m => maskPhone(m.replace(/[\u09E6-\u09EF]/g, d => String(d.charCodeAt(0) - 0x09E6))));
const PHONE_KEYS = new Set(["phone", "guestPhone", "mobile", "whatsapp", "customerPhone", "contactPhone"]);
const EMAIL_KEYS = new Set(["email", "guestEmail", "customerEmail", "contactEmail"]);
const NO_SCRUB_KEYS = new Set(["_id", "id", "key", "customerKey", "orderNumber", "avatar", "image", "images", "url", "slug", "sku", "barcode"]);
export const maskCustomerPii = (value: any): any => {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value;
  // ObjectIds must survive masking as their hex string (order _id etc.).
  if (value instanceof mongoose.Types.ObjectId || value?._bsontype === "ObjectId") return String(value);
  if (Array.isArray(value)) return value.map(maskCustomerPii);
  if (typeof value === "object") {
    const obj = value.toObject ? value.toObject() : value;
    if (obj instanceof Date) return obj;
    const out: any = {};
    for (const [k, v] of Object.entries(obj)) {
      if (PHONE_KEYS.has(k) && typeof v === "string") out[k] = maskPhone(v);
      else if (EMAIL_KEYS.has(k) && typeof v === "string") out[k] = maskEmail(v);
      else if ((k === "phones" || k === "usedByPhones") && Array.isArray(v)) out[k] = v.map(maskPhone);
      else if (typeof v === "string" && !NO_SCRUB_KEYS.has(k)) out[k] = maskPiiText(v);
      else out[k] = maskCustomerPii(v);
    }
    return out;
  }
  return value;
};
const forOperator = (req: Request, data: any) =>
  req.user?.role === "operator" ? maskCustomerPii(data) : data;

const hashCode = (c: string) => crypto.createHash("sha256").update(c).digest("hex");

// King (2026-12-22): OTP validity is 1 minute (not 5). The expiry text in
// the email and on the website must always match this constant.
export const OTP_EXPIRY_MS = 60_000;

async function sendEmailOtp(email: string, code: string, purpose: "verify" | "reset" = "verify"): Promise<boolean> {
  const key = process.env.BREVO_API_KEY, from = process.env.EMAIL_FROM;
  const logOtp = (status: string, error?: string) =>
    EmailLog.create({ to: email, subject: "Firoza Super Shop verification code", type: "otp-email", status, error }).catch(() => {});
  if (!key || !from) { await logOtp("not-configured", "BREVO_API_KEY + EMAIL_FROM not set"); return false; }
  // Tolerant: bare email, "Name <email>", or "Name email" all work.
  const senderEmail = (from.match(/[^\s<>]+@[^\s<>]+\.[^\s<>]+/)?.[0] || from).trim();
  // Beautiful, mobile-responsive OTP mail (King, 2026-12-22). The template
  // lives in this code, NOT in Brevo — switching the Brevo account/sender
  // (e.g. to the shop Gmail) will not delete or change this design; only
  // BREVO_API_KEY + EMAIL_FROM env values change.
  const titleBn = purpose === "reset" ? "পাসওয়ার্ড ফিরে পাওয়ার কোড" : "আপনার যাচাই কোড";
  const titleEn = purpose === "reset" ? "Your password reset code" : "Your verification code";
  // King (2026-12-22): code FIRST in subject + preheader + plain-text first
  // line, so the Gmail notification preview itself shows the code and it can
  // be long-pressed/copied without opening the mail. (Gmail app controls the
  // actual notification copy action; this makes the code visible there.)
  const subject = `${code} — Firoza Super Shop ${purpose === "reset" ? "পাসওয়ার্ড কোড" : "যাচাই কোড"} (১ মিনিট)`;
  const preheader = `${code} — ${titleBn} / ${titleEn}. মাত্র ১ মিনিটের মধ্যে ব্যবহার করুন।`;
  const html = `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;padding:0;background:#f1f0fb;font-family:Arial,'Noto Sans Bengali',sans-serif">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f1f0fb">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f0fb;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:22px;overflow:hidden;box-shadow:0 10px 34px rgba(76,29,149,.16)">
<tr><td style="background:linear-gradient(120deg,#6d28d9,#2563eb 55%,#db2777);background-color:#6d28d9;padding:28px 26px;text-align:center">
<div style="font-size:30px;font-weight:900;letter-spacing:2px;color:#ffffff">FIROZA</div>
<div style="font-size:13px;font-weight:700;letter-spacing:6px;color:#e0e7ff;margin-top:2px">SUPER SHOP</div>
<div style="font-size:15px;color:#ffffff;margin-top:14px">🛍️ আসসালামু আলাইকুম!</div>
</td></tr>
<tr><td style="padding:28px 26px 8px;text-align:center">
<div style="font-size:21px;font-weight:900;color:#1e1b4b">${titleBn}</div>
<div style="font-size:14px;color:#64748b;margin-top:4px">${titleEn}</div>
<div style="font-size:13px;color:#64748b;margin-top:22px">📋 কপি করতে নিচের কোডে চেপে ধরুন / Long-press the code below to copy</div>
<div style="display:inline-block;margin-top:8px;padding:14px 28px;background:#f5f3ff;border:2px dashed #c4b5fd;border-radius:14px;font-size:36px;font-weight:900;letter-spacing:6px;color:#4c1d95;font-family:Arial,sans-serif;user-select:all;-webkit-user-select:all">${code}</div>
<div style="display:inline-block;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;font-size:15px;font-weight:900;border-radius:999px;padding:8px 18px;margin-top:14px">⏱ মাত্র ১ মিনিটের মধ্যে ব্যবহার করুন</div>
<div style="font-size:13px;color:#b91c1c;font-weight:700;margin-top:8px">Use within 1 minute only</div>
<p style="font-size:14px;line-height:1.7;color:#475569;margin:18px 0 0">কোডটি কারো সাথে শেয়ার করবেন না। দোকানের কেউ ফোনে কোড চাইবে না।<br>Do not share this code with anyone.</p>
<p style="font-size:13px;line-height:1.7;color:#94a3b8;margin:12px 0 0">সময় শেষ হয়ে গেলে ওয়েবসাইটে “আবার ওটিপি পাঠান” চাপলেই নতুন কোড আসবে।<br>If it expires, tap “Resend OTP” on the website for a new code.</p>
</td></tr>
<tr><td style="padding:18px 26px 26px;text-align:center">
<div style="border-top:1px dashed #e2e8f0;padding-top:16px;font-size:13px;color:#94a3b8;line-height:1.7">
আপনি এই কোড না চাইলে এই ইমেইল উপেক্ষা করুন। / If you did not request this code, ignore this email.<br>
<a href="https://firoza-super-shop.onrender.com" style="color:#6d28d9;font-weight:900;text-decoration:none">Firoza Super Shop</a> — হালিশহর এল ব্লকে ডেলিভারি ফ্রি 🎉
</div></td></tr>
</table>
<div style="font-size:12px;color:#a5b4fc;margin-top:14px">Firoza Super Shop • এই মেইলটি স্বয়ংক্রিয়ভাবে পাঠানো হয়েছে</div>
</td></tr></table></body></html>`;
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "Firoza Super Shop", email: senderEmail },
        replyTo: { name: "Firoza Super Shop", email: senderEmail },
        to: [{ email }],
        subject,
        htmlContent: html,
        textContent: `${code} — ${titleBn} / ${titleEn} (Firoza Super Shop)\nআসসালামু আলাইকুম!\n⏱ কোডটি মাত্র ১ মিনিটের মধ্যে ব্যবহার করুন। কারো সাথে শেয়ার করবেন না।\nUse within 1 minute only. Do not share.\nসময় শেষ হলে ওয়েবসাইটে আবার ওটিপি পাঠান চাপুন। / If it expires, tap Resend OTP.`,
        tags: ["otp", "firoza"],
      }),
    });
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      await logOtp("failed", `Brevo ${r.status}: ${body.slice(0, 200)}`);
      return false;
    }
    await logOtp("sent");
    return true;
  } catch (e: any) {
    await logOtp("failed", e?.message || "OTP email send error");
    return false;
  }
}

async function issueOtp(target: string, channel: "email" | "sms", purpose: "verify" | "reset" = "verify") {
  const existing = await Otp.findOne({ target, channel, purpose }).sort({ createdAt: -1 });
  if (existing && Date.now() - new Date(existing.lastSentAt).getTime() < 60_000)
    return { error: "Please wait 60 seconds before resending", status: 429 as const };
  await Otp.deleteMany({ target, channel, purpose });
  const code = String(crypto.randomInt(100000, 1000000));
  await Otp.create({ target, channel, purpose, codeHash: hashCode(code), expiresAt: new Date(Date.now() + OTP_EXPIRY_MS), lastSentAt: new Date() });
  let delivered = false;
  if (channel === "email") delivered = await sendEmailOtp(target, code, purpose).catch(() => false);
  // SMS: provider not configured in Phase 1 — never fake delivery.
  if (!delivered && (process.env.NODE_ENV === "production" || process.env.RENDER)) {
    // Drop the undelivered code so the customer can retry immediately
    // instead of being blocked by the 60s resend cooldown.
    await Otp.deleteMany({ target, channel, purpose });
    const emailConfigured = !!(process.env.BREVO_API_KEY && process.env.EMAIL_FROM);
    return { error: channel === "email"
      ? (emailConfigured
          ? "OTP email could not be delivered right now. Please try again in a few minutes or contact the shop on WhatsApp."
          : "Email OTP is not configured yet (BREVO_API_KEY + EMAIL_FROM needed). Please contact the shop on WhatsApp to recover your account.")
      : "SMS OTP is not configured yet. Please use email or contact the shop on WhatsApp.", status: 503 as const };
  }
  return { delivered, devCode: (process.env.ALLOW_DEV_OTP === "true" || process.env.NODE_ENV === "test") && !delivered ? code : undefined };
}

async function verifyOtp(target: string, channel: string, code: string, purpose = "verify") {
  const otp: any = await Otp.findOne({ target, channel, purpose }).sort({ createdAt: -1 });
  if (!otp) return "No OTP requested";
  if (otp.expiresAt < new Date()) return "OTP expired";
  if (otp.attempts >= 5) return "Too many incorrect attempts";
  if (otp.codeHash !== hashCode(code)) { otp.attempts++; await otp.save(); return "Incorrect OTP"; }
  await Otp.deleteMany({ target, channel, purpose });
  return null;
}

const publicUser = (u: any) => ({ id: u._id, name: u.name, email: u.email, phone: u.phone, phones: [...new Set([u.phone, ...(u.phones || [])].filter(Boolean))], avatar: u.avatar || "", title: u.title || "", bio: u.bio || "", whatsapp: u.whatsapp || "", profileAddress: u.profileAddress || "", customFields: (u.customFields || []).map((f: any) => ({ label: f.label || "", value: f.value || "" })), role: u.role, emailVerified: u.emailVerified, phoneVerified: u.phoneVerified, addresses: u.addresses, wishlist: u.wishlist });

export function createApp() {
  // King: existing special codes become lifetime-unlimited (idempotent).
  Coupon.updateMany({ code: { $in: ["WELCOME10", "FIROZASTR"] }, isSpecial: { $ne: true } },
    { $set: { isSpecial: true } }).catch(() => {});
  const app = express();
  app.set("trust proxy", 1); // Render proxy: rate-limit per real client IP
  // Express 4 does not catch async handler rejections: wrap every route
  // handler so DB/Cast errors reach the error middleware instead of
  // hanging the request / crashing the process (search "[" DoS).
  for (const m of ["get", "post", "patch", "put", "delete"] as const) {
    const orig = (app as any)[m].bind(app);
    (app as any)[m] = (path: any, ...handlers: any[]) => orig(path, ...handlers.map(h =>
      typeof h === "function" && h.length < 4
        ? (req: Request, res: Response, next: NextFunction) => Promise.resolve(h(req, res, next)).catch(next)
        : h));
  }
  app.use(helmet());
  // Known Firoza frontends are always allowed, even when CLIENT_URL overrides the defaults.
  const KNOWN_FIROZA_ORIGINS = [
    "https://firoza-super-shop.onrender.com",
    "https://firoza-super-shop-admin.onrender.com",
    "https://firoza-super-shop-guest.onrender.com",
    "https://firoza-super-shop-operator.onrender.com",
    // Owner's Vercel customer deployments (King) — signup/login/checkout
    // from Vercel must reach this API, CORS blocked them before.
    "https://firoza-super-shop-wv57.vercel.app",
    "https://firoza-super-shop-ezj6.vercel.app",
    // Owner's Vercel admin deployment (King screenshot 2026-12-22):
    // login showed "server unreachable" because this origin was missing.
    "https://firoza-super-shop.vercel.app",
    // Owner's Vercel operator deployment (King screenshot 2026-12-22):
    // same "server unreachable" login error, origin was missing.
    "https://firoza-super-shop-1j8x.vercel.app",
  ];
  const origins = [...new Set([
    ...(process.env.CLIENT_URL || "http://localhost:3000,http://localhost:3001").split(",").map(s => s.trim()).filter(Boolean),
    ...KNOWN_FIROZA_ORIGINS,
  ])];
  app.use(cors({ origin: (o, cb) => cb(null, !o || origins.includes(o)), credentials: true }));
  app.use(express.json({ limit: "8mb" }));
  // Payment status must never be stale: slip/history/ledger always from DB.
  app.use("/api", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); }); // headroom for base64 image uploads (<=~4MB decoded)
  app.use("/api/auth", rateLimit({ windowMs: 15 * 60_000, max: 100 }));

  // Admin stock alert after any stock-changing event. Deduped: skip if an unread
  // notification with the same title was created within the last hour.
  async function notifyStockLevel(productId: any) {
    try {
      const p: any = await Product.findById(productId);
      if (!p) return;
      const available = availableStock(p);
      const threshold = p.lowStockThreshold ?? 5;
      let title = "", type = "";
      if (available === 0) { title = `🔴 Stock শেষ: ${p.name}`; type = "stock-out"; }
      else if (available <= threshold) { title = `🟠 Low stock: ${p.name} (${available} বাকি)`; type = "low-stock"; }
      else return;
      const dupe = await Notification.findOne({
        audience: "admin", title, isRead: false,
        createdAt: { $gte: new Date(Date.now() - 60 * 60_000) },
      });
      if (dupe) return;
      await Notification.create({
        audience: "admin", title, type,
        message: available === 0
          ? `${p.name} এর stock শেষ হয়ে গেছে। নতুন stock আনুন।`
          : `${p.name} এর মাত্র ${available}টি বাকি আছে।`,
      });
      // King: stock-out/low also on WhatsApp + push (outside website).
      await alertAdminEverywhere(available === 0 ? "stock-out" : "low-stock", title,
        available === 0 ? `${p.name} — প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন।` : `${p.name} — মাত্র ${available}টি বাকি, প্রোডাক্ট যোগ করুন।`,
        "/products");
    } catch (e: any) { console.error("Stock notification failed:", e?.message); }
  }

  // Broadcast notification for all customers/guests (no user attached).
  // Served publicly via GET /api/notifications/public for guest-panel polling.
  async function notifyCustomers(title: string, message: string, type: string) {
    try {
      await Notification.create({ audience: "customer", title, message, type });
    } catch (e: any) { console.error("Customer notification failed:", e?.message); }
  }

  app.get("/api/health", (_req, res) => res.json({ success: true, service: "firoza-super-shop", db: mongoose.connection.readyState === 1 ? "connected" : "disconnected" }));

  // ---------- AUTH ----------
  const registerSchema = z.object({
    name: z.string().min(2), email: z.string().email().optional(), phone: z.string().min(10).optional(),
    password: z.string().min(6), confirmPassword: z.string().optional(),
    area: z.string().trim().max(120).optional(), address: z.string().trim().max(500).optional(),
    updateConsent: z.literal(true, { message: "সাইন আপ করতে অ্যাকাউন্ট আপডেট ও শর্তের বক্সে টিক দিন / Please tick the account updates and terms box to sign up" }),
    marketingConsent: z.boolean().optional(),
  }).refine(d => d.email || d.phone, { message: "Email or phone required" })
    .refine(d => !d.confirmPassword || d.confirmPassword === d.password, { message: "Passwords do not match" });

  app.post("/api/auth/register", async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0].message });
    const { name, password, marketingConsent, updateConsent, area, address } = parsed.data; const email = parsed.data.email?.trim().toLowerCase(); const phone = parsed.data.phone ? normalizePhone(parsed.data.phone) : undefined;
    if (email && await User.findOne({ email })) return res.status(409).json({ success: false, message: "Email already registered" });
    if (phone && await User.findOne({ phone })) return res.status(409).json({ success: false, message: "Phone already registered" });
    const user = await User.create({ name, email, phone, passwordHash: await bcrypt.hash(password, 10), role: "customer",
      addresses: (area || address) ? [{ label: "Home", fullName: name, phone, area: area || "", details: address || "", isDefault: true }] : [],
      marketingConsent: !!marketingConsent, marketingConsentAt: marketingConsent ? new Date() : undefined,
      updateConsent: !!updateConsent, updateConsentAt: new Date() });
    // Meta Conversions API (only with consent + configured pixel/token).
    void sendCapiEvent({ eventName: "CompleteRegistration", email, phone, name, consented: !!marketingConsent });
    let otpInfo: any = null;
    if (email) otpInfo = await issueOtp(email, "email");
    else if (phone) otpInfo = await issueOtp(phone, "sms");
    res.status(201).json({ success: true, message: "Registered. Verify OTP to activate verification.", user: publicUser(user), otpDelivered: !!otpInfo?.delivered, ...(otpInfo?.devCode ? { devOtp: otpInfo.devCode } : {}), ...(otpInfo?.error ? { otpWarning: otpInfo.error } : {}) });
  });

  app.post("/api/auth/verify-otp", async (req, res) => {
    const { email, phone, code } = req.body || {};
    const target = email ? String(email).trim().toLowerCase() : normalizePhone(phone), channel = email ? "email" : "sms";
    if (!target || !code) return res.status(400).json({ success: false, message: "Email/phone and code required" });
    const err = await verifyOtp(target, channel, String(code));
    if (err) return res.status(400).json({ success: false, message: err });
    const user = await User.findOne(email ? { email: String(email).trim().toLowerCase() } : { phone: normalizePhone(phone) });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (email) user.emailVerified = true; else user.phoneVerified = true;
    await user.save();
    res.json({ success: true, message: "Verified", user: publicUser(user), token: await signToken(user) });
  });

  app.post("/api/auth/resend-otp", async (req, res) => {
    const { email, phone } = req.body || {};
    const target = email ? String(email).trim().toLowerCase() : normalizePhone(phone);
    if (!target) return res.status(400).json({ success: false, message: "Email or phone required" });
    const r: any = await issueOtp(target, email ? "email" : "sms");
    if (r.error) return res.status(r.status || 400).json({ success: false, message: r.error });
    res.json({ success: true, message: "OTP sent", otpDelivered: r.delivered, ...(r.devCode ? { devOtp: r.devCode } : {}) });
  });

  app.post("/api/auth/login", async (req, res) => {
    const { email, phone, password } = req.body || {};
    const user: any = await User.findOne(email ? { email: String(email).trim().toLowerCase() } : { phone: normalizePhone(phone) });
    if (!user || !user.passwordHash || !(await bcrypt.compare(password || "", user.passwordHash))) {
      if (user && user.role !== "customer") logActivity(req, "login-failed", user.email || "", user);
      return res.status(401).json({ success: false, message: "Invalid credentials" });
    }
    if (user.isBlocked) {
      if (user.role !== "customer") logActivity(req, "login-blocked", user.email || "", user);
      return res.status(403).json({ success: false, message: "Account blocked" });
    }
    if (user.role !== "customer") logActivity(req, "login", user.email || "", user);
    // Operator single-session (King security brief): a new operator login
    // revokes every earlier operator token, so the account cannot be used
    // concurrently on another phone/browser. Admin/customer unaffected.
    if (user.role === "operator") { user.tokenVersion = (user.tokenVersion || 0) + 1; await user.save(); }
    res.json({ success: true, user: publicUser(user), token: await signToken(user) });
  });

  // ---------- Google sign-in (customer only) ----------
  // King approved 2026-12-22. Flow: customer site -> /api/auth/google ->
  // Google -> callback here -> back to the customer site with our normal
  // JWT in the URL fragment (never sent to a server / logged). Return
  // origins are an allowlist (no open redirect); state is a signed,
  // short-lived token tied to an httpOnly cookie (CSRF protection).
  const GOOGLE_RETURN_ORIGINS = [
    "https://firoza-super-shop.onrender.com",
    "https://firoza-super-shop-wv57.vercel.app",
    "http://localhost:3000",
  ];
  const googleRedirectUri = () =>
    `${(process.env.API_URL || "http://localhost:4000").replace(/\/+$/, "")}/api/auth/google/callback`;
  const safeNextPath = (v: any) => {
    const n = String(v || "");
    return n.startsWith("/") && !n.startsWith("//") && !n.includes("\\") ? n.slice(0, 200) : "/orders";
  };
  const safeReturnOrigin = (v: any) => {
    try { const o = new URL(String(v || "")).origin; return GOOGLE_RETURN_ORIGINS.includes(o) ? o : GOOGLE_RETURN_ORIGINS[0]; }
    catch { return GOOGLE_RETURN_ORIGINS[0]; }
  };
  const googleErrorRedirect = (res: Response, origin: string, code: string) =>
    res.redirect(`${origin}/login?error=${encodeURIComponent(code)}`);
  const cookieValue = (req: Request, name: string) => {
    for (const part of String(req.headers.cookie || "").split(";")) {
      const i = part.indexOf("=");
      if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
    }
    return "";
  };

  app.get("/api/auth/google", async (req, res) => {
    const origin = safeReturnOrigin(req.query.return_to);
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET)
      return googleErrorRedirect(res, origin, "google_not_configured");
    const nonce = crypto.randomBytes(24).toString("base64url");
    const state = await new SignJWT({ origin, next: safeNextPath(req.query.next), nonce })
      .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(secret());
    const secure = process.env.NODE_ENV === "production" || !!process.env.RENDER;
    res.setHeader("Set-Cookie",
      `firoza_oauth_state=${encodeURIComponent(nonce)}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=600${secure ? "; Secure" : ""}`);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID);
    url.searchParams.set("redirect_uri", googleRedirectUri());
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("prompt", "select_account");
    res.redirect(url.toString());
  });

  app.get("/api/auth/google/callback", async (req, res) => {
    let origin = GOOGLE_RETURN_ORIGINS[0], next = "/orders";
    // Clear the one-time state cookie whatever happens.
    const secure = process.env.NODE_ENV === "production" || !!process.env.RENDER;
    res.setHeader("Set-Cookie",
      `firoza_oauth_state=; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`);
    try {
      const { payload }: any = await jwtVerify(String(req.query.state || ""), secret());
      origin = safeReturnOrigin(payload.origin);
      next = safeNextPath(payload.next);
      if (!payload.nonce || cookieValue(req, "firoza_oauth_state") !== payload.nonce)
        return googleErrorRedirect(res, origin, "google_failed");
    } catch { return googleErrorRedirect(res, origin, "google_failed"); }
    if (req.query.error || !req.query.code)
      return googleErrorRedirect(res, origin, "google_cancelled");
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET)
      return googleErrorRedirect(res, origin, "google_not_configured");
    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: String(req.query.code),
          client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET,
          redirect_uri: googleRedirectUri(),
          grant_type: "authorization_code",
        }),
        signal: AbortSignal.timeout(10000),
      });
      const tokenData: any = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenData.access_token) {
        // Log Google's error code only (never code/secret) so a mismatched
        // client ID/secret pair (invalid_client) is distinguishable from an
        // expired/reused code (invalid_grant) in server logs.
        const gErr = String(tokenData.error || "unknown").replace(/[^\w.-]/g, "").slice(0, 60);
        throw new Error(`token exchange failed: ${gErr} (HTTP ${tokenRes.status})`);
      }
      const profileRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(10000),
      });
      const profile: any = await profileRes.json().catch(() => ({}));
      const email = String(profile.email || "").trim().toLowerCase();
      if (!profileRes.ok || !profile.sub || !email || profile.email_verified !== true)
        return googleErrorRedirect(res, origin, "google_failed");

      let user: any = await User.findOne({ googleId: String(profile.sub) })
        || await User.findOne({ email });
      // Google sign-in is for customers only — never staff/admin/operator,
      // and never take over a staff account that shares the email.
      if (user && user.role !== "customer")
        return googleErrorRedirect(res, origin, "google_failed");
      if (user?.isBlocked) return googleErrorRedirect(res, origin, "google_blocked");
      if (!user) {
        user = await User.create({
          name: String(profile.name || email.split("@")[0]).slice(0, 80),
          email, googleId: String(profile.sub),
          avatar: profile.picture || "", role: "customer", emailVerified: true,
        });
      } else {
        let changed = false;
        if (!user.googleId) { user.googleId = String(profile.sub); changed = true; }
        if (!user.emailVerified) { user.emailVerified = true; changed = true; }
        if (!user.avatar && profile.picture) { user.avatar = profile.picture; changed = true; }
        if (changed) await user.save();
      }
      const token = await signToken(user);
      const frag = new URLSearchParams({ token, next });
      return res.redirect(`${origin}/auth/google/callback#${frag.toString()}`);
    } catch (e: any) {
      console.error("Google sign-in failed:", e?.message || e);
      return googleErrorRedirect(res, origin, "google_failed");
    }
  });

  app.post("/api/auth/forgot-password", async (req, res) => {
    const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : undefined;
    const { phone } = req.body || {};
    const target = email || phone;
    if (!target) return res.status(400).json({ success: false, message: "Email or phone required" });
    const user = await User.findOne(email ? { email: String(email).trim().toLowerCase() } : { phone: normalizePhone(phone) });
    // King: operator cannot change own email/password — admin controls it.
    // Generic reply (no OTP issued) so account existence is not revealed.
    if (!user || user.role === "operator") return res.json({ success: true, message: "If account exists, OTP sent" });
    const r: any = await issueOtp(target, email ? "email" : "sms", "reset");
    if (r.error) return res.status(r.status || 400).json({ success: false, message: r.error });
    res.json({ success: true, message: "OTP sent", ...(r.devCode ? { devOtp: r.devCode } : {}) });
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : undefined;
    const { phone, code, newPassword } = req.body || {};
    if (!newPassword || newPassword.length < 6) return res.status(400).json({ success: false, message: "Password min 6 characters" });
    const err = await verifyOtp(email || normalizePhone(phone), email ? "email" : "sms", String(code || ""), "reset");
    if (err) return res.status(400).json({ success: false, message: err });
    const user: any = await User.findOne(email ? { email } : { phone });
    if (!user || user.role === "operator") return res.status(404).json({ success: false, message: "User not found" });
    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.tokenVersion = (user.tokenVersion || 0) + 1; // old sessions die
    if (email) user.emailVerified = true; else if (phone) user.phoneVerified = true;
    await user.save();
    logActivity(req, "password-reset", user.email || "", user);
    res.json({ success: true, message: "Password reset. Please login with your new password." });
  });

  app.get("/api/auth/me", auth, (req, res) => res.json({ success: true, user: publicUser(req.user) }));
  // Logout everywhere: revoke every existing session for this account.
  app.post("/api/auth/logout-all", auth, async (req, res) => {
    req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
    await req.user.save();
    logActivity(req, "logout-all", req.user.email || "");
    res.json({ success: true, message: "All sessions logged out" });
  });
  app.patch("/api/auth/profile", auth, async (req, res) => {
    // King: operator cannot change own name/email/password (admin controls
    // them) — only profile picture + adding a number. Enforced server-side.
    if (req.user.role === "operator" && (req.body.name || req.body.phone || req.body.phones || req.body.newPassword || req.body.password || req.body.email
      || req.body.title !== undefined || req.body.bio !== undefined || req.body.whatsapp !== undefined
      || req.body.profileAddress !== undefined || req.body.customFields !== undefined))
      return res.status(403).json({ success: false, message: "অপারেটর নিজের নাম/ইমেইল/পাসওয়ার্ড বদলাতে পারবে না — অ্যাডমিন বদলাবে / Operators cannot change their own name, email or password — admin controls them" });
    // King: admin custom profile — own title/bio/contact + custom fields.
    const bad = (m: string) => res.status(400).json({ success: false, message: m });
    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim();
      if (!name || name.length > 80) return bad("নাম ১–৮০ অক্ষর হতে হবে / Name must be 1-80 characters");
      req.user.name = name;
    }
    for (const [key, max] of [["title", 80], ["bio", 500], ["profileAddress", 300]] as const) {
      if (req.body[key] !== undefined) {
        const v = String(req.body[key] ?? "").trim();
        if (v.length > max) return bad(`লেখা বেশি বড় (সর্বোচ্চ ${max} অক্ষর) / Text too long (max ${max} characters)`);
        req.user[key] = v;
      }
    }
    if (req.body.whatsapp !== undefined) {
      const raw = String(req.body.whatsapp ?? "").trim();
      const wa = raw ? normalizePhone(raw) : "";
      if (raw && !/^01[3-9]\d{8}$/.test(wa)) return bad("সঠিক WhatsApp নম্বর দিন (01 দিয়ে ১১ সংখ্যা) / Valid WhatsApp number required (11 digits starting 01)");
      req.user.whatsapp = wa;
    }
    if (req.body.customFields !== undefined) {
      if (!Array.isArray(req.body.customFields) || req.body.customFields.length > 10)
        return bad("সর্বোচ্চ ১০টা নিজের তথ্য যোগ করা যাবে / At most 10 custom fields");
      const fields: { label: string; value: string }[] = [];
      for (const f of req.body.customFields) {
        const label = String(f?.label ?? "").trim(), value = String(f?.value ?? "").trim();
        if (!label && !value) continue;
        if (!label || !value || label.length > 40 || value.length > 200)
          return bad("প্রতিটা নিজের তথ্যে নাম ও মান দুটোই লাগবে (নাম সর্বোচ্চ ৪০, মান ২০০ অক্ষর) / Each custom field needs a label (max 40) and a value (max 200)");
        fields.push({ label, value });
      }
      req.user.customFields = fields;
    }
    if (req.body.phone !== undefined && String(req.body.phone ?? "").trim() === "") {
      req.user.phone = undefined; req.user.phoneVerified = false;
    } else if (req.body.phone && normalizePhone(req.body.phone) !== req.user.phone) {
      const np = normalizePhone(req.body.phone);
      if (!/^01[3-9]\d{8}$/.test(np)) return bad("সঠিক মোবাইল নম্বর দিন (01 দিয়ে ১১ সংখ্যা) / Valid mobile number required (11 digits starting 01)");
      if (await User.findOne({ phone: np, _id: { $ne: req.user._id } })) return res.status(409).json({ success: false, message: "এই মোবাইল নম্বর অন্য অ্যাকাউন্টে আছে / Phone already registered" });
      req.user.phone = np; req.user.phoneVerified = false;
    }
    // Login email change: current password required, other sessions revoked.
    let emailChanged = false;
    if (req.body.email !== undefined) {
      const email = String(req.body.email ?? "").trim().toLowerCase();
      if (email !== (req.user.email || "")) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad("সঠিক ইমেইল দিন / Valid email required");
        if (!(await bcrypt.compare(req.body.currentPassword || "", req.user.passwordHash || "")))
          return bad("ইমেইল বদলাতে বর্তমান পাসওয়ার্ড ঠিক করে দিন / Enter your current password to change email");
        if (await User.findOne({ email, _id: { $ne: req.user._id } }))
          return res.status(409).json({ success: false, message: "এই ইমেইল অন্য অ্যাকাউন্টে আছে / Email already registered" });
        req.user.email = email; req.user.emailVerified = false; emailChanged = true;
      }
    }
    if (req.body.newPassword) {
      if (String(req.body.newPassword).length < 6) return res.status(400).json({ success: false, message: "Password min 6 characters" });
      if (!(await bcrypt.compare(req.body.currentPassword || "", req.user.passwordHash || "")))
        return res.status(400).json({ success: false, message: "Current password incorrect" });
      req.user.passwordHash = await bcrypt.hash(req.body.newPassword, 10);
      req.user.tokenVersion = (req.user.tokenVersion || 0) + 1; // revoke other sessions
      await req.user.save();
      logActivity(req, "password-change", req.user.email || "");
      return res.json({ success: true, user: publicUser(req.user), token: await signToken(req.user) });
    }
    if (emailChanged) {
      req.user.tokenVersion = (req.user.tokenVersion || 0) + 1; // revoke other sessions
      await req.user.save();
      logActivity(req, "email-change", req.user.email || "");
      return res.json({ success: true, user: publicUser(req.user), token: await signToken(req.user) });
    }
    await req.user.save();
    logActivity(req, "profile-update", req.user.email || "");
    res.json({ success: true, user: publicUser(req.user) });
  });

  // King: saved delivery addresses — multiple per customer, user-scoped CRUD.
  // Order time info save thakbe; abar order dile select/update/delete/default.
  const MAX_SAVED_ADDRESSES = 10;
  const normalizeSavedPhone = (raw: any) => {
    let d = String(raw || "").replace(/[^\d]/g, "");
    if (d.startsWith("880") && d.length === 13) d = "0" + d.slice(3);
    else if (d.startsWith("1") && d.length === 10) d = "0" + d;
    return /^01[3-9]\d{8}$/.test(d) ? d : "";
  };
  const sanitizeSavedAddress = (body: any, base: any = {}) => {
    const pick = (k: string, max: number) => String(body?.[k] ?? base?.[k] ?? "").trim().slice(0, max);
    const a: any = {
      label: pick("label", 40) || "Home",
      fullName: pick("fullName", 80),
      phone: normalizeSavedPhone(body?.phone ?? base?.phone),
      email: pick("email", 120).toLowerCase(),
      area: pick("area", 80),
      details: String(body?.details ?? body?.address ?? base?.details ?? base?.address ?? "").trim().slice(0, 300),
      instructions: pick("instructions", 200),
      isDefault: body?.isDefault !== undefined ? body.isDefault === true : !!base?.isDefault,
    };
    if (a.fullName.length < 2) return { error: "আপনার পুরো নাম দিন / Please enter your full name" };
    if (!a.phone) return { error: "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX) / Please enter a valid Bangladeshi mobile number (01XXXXXXXXX)" };
    if (a.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email)) return { error: "সঠিক ইমেইল দিন / Please enter a valid email" };
    if (a.area.length < 2) return { error: "আপনার এলাকা দিন / Please enter your area" };
    if (a.details.length < 5) return { error: "পুরো ঠিকানা দিন (বাসা, রোড, ফ্ল্যাট) / Please enter your full address (house, road, flat)" };
    return { address: a };
  };
  const savedAddressKey = (a: any) => [normalizeSavedPhone(a?.phone), String(a?.area || "").trim().toLowerCase(),
    String(a?.details || a?.address || "").trim().toLowerCase()].join("|");
  const applySavedAddress = (user: any, clean: any, existing?: any) => {
    if (clean.isDefault || !user.addresses.length) {
      user.addresses.forEach((x: any) => { x.isDefault = false; });
      clean.isDefault = true;
    }
    if (existing) { Object.assign(existing, clean); return existing; }
    user.addresses.push(clean);
    return user.addresses[user.addresses.length - 1];
  };
  app.get("/api/addresses", auth, async (req, res) => {
    res.json({ success: true, addresses: req.user.addresses });
  });
  app.post("/api/addresses", auth, async (req, res) => {
    const { address: clean, error } = sanitizeSavedAddress(req.body || {});
    if (error) return res.status(400).json({ success: false, message: error });
    const dup = req.user.addresses.find((x: any) => savedAddressKey(x) === savedAddressKey(clean));
    if (dup && req.body?.isDefault === undefined) clean.isDefault = !!dup.isDefault;
    if (!dup && req.user.addresses.length >= MAX_SAVED_ADDRESSES)
      return res.status(400).json({ success: false, message: `সর্বোচ্চ ${MAX_SAVED_ADDRESSES}টি ঠিকানা save করা যাবে / You can save up to ${MAX_SAVED_ADDRESSES} addresses` });
    const saved = applySavedAddress(req.user, clean, dup);
    await req.user.save();
    res.status(dup ? 200 : 201).json({ success: true, address: saved, addresses: req.user.addresses });
  });
  app.patch("/api/addresses/:id", auth, async (req, res) => {
    const a = req.user.addresses.id(req.params.id);
    if (!a) return res.status(404).json({ success: false, message: "Address not found" });
    const { address: clean, error } = sanitizeSavedAddress(req.body || {}, a.toObject ? a.toObject() : a);
    if (error) return res.status(400).json({ success: false, message: error });
    applySavedAddress(req.user, clean, a);
    await req.user.save();
    res.json({ success: true, address: a, addresses: req.user.addresses });
  });
  app.delete("/api/addresses/:id", auth, async (req, res) => {
    const target = req.user.addresses.id(req.params.id);
    if (!target) return res.status(404).json({ success: false, message: "Address not found" });
    const wasDefault = !!target.isDefault;
    req.user.addresses.pull(req.params.id);
    if (wasDefault && req.user.addresses.length) req.user.addresses[0].isDefault = true;
    await req.user.save(); res.json({ success: true, addresses: req.user.addresses });
  });

  // Wishlist
  app.post("/api/wishlist/:productId", auth, async (req, res) => {
    const id = req.params.productId;
    const has = req.user.wishlist.some((w: any) => String(w) === id);
    req.user.wishlist = has ? req.user.wishlist.filter((w: any) => String(w) !== id) : [...req.user.wishlist, id];
    await req.user.save();
    res.json({ success: true, wishlist: req.user.wishlist, added: !has });
  });
  app.get("/api/wishlist", auth, async (req, res) => {
    const items = await Product.find({ _id: { $in: req.user.wishlist }, isActive: true }).populate("category brand", "name slug");
    res.json({ success: true, data: items.map(publicProduct) });
  });

  // ---------- CATALOG ----------
  app.get("/api/categories", async (_req, res) => {
    const data = await Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 });
    res.json({ success: true, data });
  });
  app.get("/api/brands", async (_req, res) => res.json({ success: true, data: await Brand.find({ isActive: true }).sort({ name: 1 }) }));

  app.get("/api/products", async (req, res) => {
    const { search, category, brand, sort, flash, best, imported, minPrice, maxPrice } = req.query as any;
    const page = Math.max(1, Number(req.query.page) || 1), limit = Math.min(60, Number(req.query.limit) || 24);
    const q: any = { isActive: true };
    if (search) q.name = { $regex: escapeRegex(search), $options: "i" };
    if (category) { const c = await Category.findOne({ $or: [{ slug: category }, ...(mongoose.isValidObjectId(category) ? [{ _id: category }] : [])] }); q.category = c?._id || null; }
    if (brand) { const b = await Brand.findOne({ $or: [{ slug: brand }, ...(mongoose.isValidObjectId(brand) ? [{ _id: brand }] : [])] }); q.brand = b?._id || null; }
    if (flash) q.isFlashSale = true;
    if (best) q.isBestSeller = true;
    if (imported) q.isImported = true;
    if (minPrice || maxPrice) q.price = { ...(minPrice ? { $gte: Number(minPrice) } : {}), ...(maxPrice ? { $lte: Number(maxPrice) } : {}) };
    const sortMap: any = { newest: { createdAt: -1 }, priceAsc: { price: 1 }, priceDesc: { price: -1 }, popular: { soldCount: -1 }, rating: { rating: -1 } };
    const total = await Product.countDocuments(q);
    const data = await Product.find(q).populate("category brand", "name slug").sort(sortMap[sort] || { createdAt: -1 }).skip((page - 1) * limit).limit(limit);
    res.json({ success: true, data: data.map(publicProduct), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  });

  // King: hero section first slide = product with the BIGGEST discount.
  // Admin changes discount/name/pic -> this returns the new winner automatically.
  app.get("/api/products/biggest-discount", async (_req, res) => {
    const rows: any[] = await Product.find({ isActive: true, discountPrice: { $gt: 0 } })
      .populate("category brand", "name slug").lean();
    const discounted = rows.filter(x => x.discountPrice < x.price && availableStock(x) > 0)
      .map(x => ({ ...x, _pct: (1 - x.discountPrice / x.price) * 100, _save: x.price - x.discountPrice }))
      .sort((a, b) => b._pct - a._pct || b._save - a._save
        || new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
    const top = discounted[0];
    if (top) { delete top._pct; delete top._save; }
    res.json({ success: true, data: top ? publicProduct(top) : null });
  });

  app.get("/api/products/:id", async (req, res) => {
    const p = await Product.findOne(mongoose.isValidObjectId(req.params.id) ? { _id: req.params.id } : { slug: req.params.id }).populate("category brand", "name slug");
    if (!p || !p.isActive) return res.status(404).json({ success: false, message: "Product not found" });
    const related = await Product.find({ category: (p as any).category?._id || (p as any).category, _id: { $ne: p._id }, isActive: true }).limit(8).populate("category brand", "name slug");
    const reviews = await Review.find({ product: p._id, status: { $ne: "hidden" } }).populate("user", "name avatar").sort({ createdAt: -1 }).limit(20);
    const reviewSummary = await reviewSummaryFor(p._id);
    // King: already-discounted product shows NO coupon; max 1 coupon per product.
    const coupons = (p.discountPrice && p.discountPrice < p.price) ? []
      : await Coupon.find({ isActive: true, isVisible: true, products: p._id })
          .select("code discountType discountValue minOrder products").sort({ createdAt: -1 }).limit(1).lean();
    res.json({ success: true, data: publicProduct(p), related: related.map(publicProduct), reviews, reviewSummary, coupons });
  });

  // ---------- VERIFIED REVIEWS (King) ----------
  // Only an authenticated customer who actually bought the product in a
  // PAID order can review; one review per order item; own edit/delete;
  // report + admin moderation. No mock/fake reviews.
  async function reviewSummaryFor(productId: any) {
    const all: any[] = await Review.find({ product: productId, status: { $ne: "hidden" } }).select("rating").lean();
    const distribution: any = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    for (const r of all) if (distribution[r.rating] !== undefined) distribution[r.rating]++;
    const total = all.length;
    const average = total ? Math.round((all.reduce((a, r) => a + r.rating, 0) / total) * 10) / 10 : 0;
    return { average, total, distribution };
  }
  async function recomputeProductRating(productId: any) {
    const sum = await reviewSummaryFor(productId);
    await Product.findByIdAndUpdate(productId, { rating: sum.average, reviewCount: sum.total });
    return sum;
  }
  const cleanReviewImages = (raw: any): string[] | null => {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > 3) return null;
    for (const img of raw) {
      if (typeof img !== "string" || img.length > 1_600_000 ||
        !/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) return null;
    }
    return raw;
  };
  const findProductBySlugOrId = async (id: string) =>
    Product.findOne(mongoose.isValidObjectId(id) ? { _id: id } : { slug: id });

  app.get("/api/products/:id/reviews", async (req, res) => {
    const p: any = await findProductBySlugOrId(req.params.id);
    if (!p || !p.isActive) return res.status(404).json({ success: false, message: "Product not found" });
    const sortMap: any = { latest: { createdAt: -1 }, highest: { rating: -1, createdAt: -1 }, lowest: { rating: 1, createdAt: -1 } };
    const reviews = await Review.find({ product: p._id, status: { $ne: "hidden" } })
      .populate("user", "name avatar").sort(sortMap[String(req.query.sort)] || sortMap.latest).limit(100);
    res.json({ success: true, data: reviews, reviewSummary: await reviewSummaryFor(p._id) });
  });

  // Which PAID order items of mine can still be reviewed + my own reviews.
  app.get("/api/products/:id/reviews/eligibility", auth, async (req, res) => {
    const p: any = await findProductBySlugOrId(req.params.id);
    if (!p) return res.status(404).json({ success: false, message: "Product not found" });
    if (req.user.role !== "customer") return res.json({ success: true, eligible: [], myReviews: [] });
    const orders: any[] = await Order.find({ user: req.user._id, paymentStatus: "Paid", "items.product": p._id })
      .sort({ createdAt: -1 }).lean();
    const mine: any[] = await Review.find({ product: p._id, user: req.user._id }).lean();
    const reviewed = new Set(mine.map(r => `${r.order}:${r.orderItemId}`));
    const eligible: any[] = [];
    for (const o of orders) for (const it of o.items || [])
      if (String(it.product) === String(p._id) && !reviewed.has(`${o._id}:${it._id}`))
        eligible.push({ orderId: String(o._id), orderNumber: o.orderNumber, orderItemId: String(it._id), purchasedAt: o.createdAt });
    res.json({ success: true, eligible, myReviews: mine });
  });

  app.post("/api/products/:id/reviews", auth, async (req, res) => {
    if (req.user.role !== "customer")
      return res.status(403).json({ success: false, message: "শুধু কাস্টমার রিভিউ দিতে পারবে / Only customers can review" });
    const p: any = await findProductBySlugOrId(req.params.id);
    if (!p || !p.isActive) return res.status(404).json({ success: false, message: "Product not found" });
    const rating = Number(req.body?.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5)
      return res.status(400).json({ success: false, message: "Rating 1-5" });
    const comment = String(req.body?.comment || "").trim().slice(0, 1000);
    const images = cleanReviewImages(req.body?.images);
    if (!images) return res.status(400).json({ success: false, message: "ছবি ঠিক নেই (সর্বোচ্চ ৩টি) / Invalid images (max 3)" });
    const { orderId, orderItemId } = req.body || {};
    if (!mongoose.isValidObjectId(orderId) || !orderItemId)
      return res.status(400).json({ success: false, message: "কেনা অর্ডার বাছুন / Choose your purchased order" });
    const order: any = await Order.findOne({ _id: orderId, user: req.user._id });
    if (!order) return res.status(403).json({ success: false, message: "এই অর্ডার আপনার নয় / This order is not yours" });
    if (order.paymentStatus !== "Paid")
      return res.status(403).json({ success: false, message: "পেমেন্ট Paid হলেই রিভিউ দেওয়া যাবে / Review allowed only after payment is Paid" });
    const item = (order.items || []).find((it: any) => String(it._id) === String(orderItemId) && String(it.product) === String(p._id));
    if (!item) return res.status(403).json({ success: false, message: "এই পণ্য ওই অর্ডারে নেই / Product not in that order" });
    if (await Review.exists({ order: order._id, orderItemId: String(orderItemId) }))
      return res.status(409).json({ success: false, message: "এই কেনাকাটার রিভিউ আগেই দেওয়া হয়েছে / Already reviewed this purchase" });
    try {
      const review = await Review.create({ product: p._id, user: req.user._id, order: order._id,
        orderItemId: String(orderItemId), rating, comment, images, verifiedPurchase: true });
      const reviewSummary = await recomputeProductRating(p._id);
      const data = await Review.findById(review._id).populate("user", "name avatar");
      res.status(201).json({ success: true, data, reviewSummary });
    } catch (e: any) {
      if (e?.code === 11000) return res.status(409).json({ success: false, message: "এই কেনাকাটার রিভিউ আগেই দেওয়া হয়েছে / Already reviewed this purchase" });
      throw e;
    }
  });

  app.patch("/api/reviews/:id", auth, async (req, res) => {
    const review: any = await Review.findOne({ _id: req.params.id, user: req.user._id });
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    if (req.body?.rating !== undefined) {
      const rating = Number(req.body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ success: false, message: "Rating 1-5" });
      review.rating = rating;
    }
    if (req.body?.comment !== undefined) review.comment = String(req.body.comment || "").trim().slice(0, 1000);
    if (req.body?.images !== undefined) {
      const images = cleanReviewImages(req.body.images);
      if (!images) return res.status(400).json({ success: false, message: "ছবি ঠিক নেই (সর্বোচ্চ ৩টি) / Invalid images (max 3)" });
      review.images = images;
    }
    review.editedAt = new Date();
    await review.save();
    const reviewSummary = await recomputeProductRating(review.product);
    res.json({ success: true, data: await Review.findById(review._id).populate("user", "name avatar"), reviewSummary });
  });

  app.delete("/api/reviews/:id", auth, async (req, res) => {
    const review: any = await Review.findOne({ _id: req.params.id, user: req.user._id });
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    const productId = review.product;
    await review.deleteOne();
    res.json({ success: true, reviewSummary: await recomputeProductRating(productId) });
  });

  app.post("/api/reviews/:id/report", auth, async (req, res) => {
    const review: any = await Review.findById(req.params.id);
    if (!review || review.status === "hidden") return res.status(404).json({ success: false, message: "Review not found" });
    if (String(review.user) === String(req.user._id))
      return res.status(400).json({ success: false, message: "নিজের রিভিউ রিপোর্ট করা যাবে না / Cannot report your own review" });
    if ((review.reports || []).some((r: any) => String(r.user) === String(req.user._id)))
      return res.json({ success: true, alreadyReported: true });
    review.reports.push({ user: req.user._id, reason: String(req.body?.reason || "").trim().slice(0, 300), at: new Date() });
    await review.save();
    try { await Notification.create({ audience: "admin", adminOnly: true, type: "review-report",
      title: "রিভিউ রিপোর্ট / Review reported", message: `একটি রিভিউ রিপোর্ট হয়েছে (${review.reports.length})। Admin Reviews পেজে দেখুন।` }); } catch {}
    res.json({ success: true, reported: true });
  });

  // Admin moderation (admin/manager only — operator cannot moderate).
  app.get("/api/admin/reviews", auth, managerOnly, async (req, res) => {
    const q: any = {};
    if (req.query.reported === "1") q["reports.0"] = { $exists: true };
    if (req.query.status === "hidden" || req.query.status === "visible") q.status = req.query.status;
    const data = await Review.find(q).populate("user", "name email").populate("product", "name slug images")
      .sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, data });
  });
  app.patch("/api/admin/reviews/:id", auth, managerOnly, async (req, res) => {
    const status = req.body?.status;
    if (!["visible", "hidden"].includes(status)) return res.status(400).json({ success: false, message: "status visible/hidden" });
    const review: any = await Review.findByIdAndUpdate(req.params.id, { status }, { new: true });
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    await recomputeProductRating(review.product);
    logActivity(req, "review-moderate", `${status} review ${review._id}`);
    res.json({ success: true, data: review });
  });
  app.delete("/api/admin/reviews/:id", auth, managerOnly, async (req, res) => {
    const review: any = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    const productId = review.product;
    await review.deleteOne();
    await recomputeProductRating(productId);
    logActivity(req, "review-delete", `review ${req.params.id}`);
    res.json({ success: true });
  });

  // ---------- CART ----------
  async function cartView(userId: any) {
    let cart: any = await Cart.findOne({ user: userId }).populate({ path: "items.product", populate: { path: "category brand", select: "name slug" } });
    if (!cart) cart = await Cart.create({ user: userId, items: [] });
    const items = cart.items.filter((i: any) => i.product).map((i: any) => ({ product: publicProduct(i.product), quantity: i.quantity, lineTotal: effectivePrice(i.product) * i.quantity }));
    return { items, subtotal: items.reduce((s: number, i: any) => s + i.lineTotal, 0) };
  }
  app.get("/api/cart", auth, async (req, res) => res.json({ success: true, data: await cartView(req.user._id) }));
  app.post("/api/cart", auth, async (req, res) => {
    const { productId } = req.body || {}; const quantity = Number(req.body?.quantity ?? 1);
    if (!mongoose.isValidObjectId(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 999)
      return res.status(400).json({ success: false, message: "Invalid item or quantity" });
    const p: any = await Product.findById(productId);
    if (!p || !p.isActive) return res.status(404).json({ success: false, message: "Product not found" });
    if (availableStock(p) < quantity) return res.status(400).json({ success: false, message: "Insufficient stock" });
    let cart: any = await Cart.findOne({ user: req.user._id }) || await Cart.create({ user: req.user._id, items: [] });
    const item = cart.items.find((i: any) => String(i.product) === String(productId));
    if (item) { if (availableStock(p) < item.quantity + quantity) return res.status(400).json({ success: false, message: "Insufficient stock" }); item.quantity += quantity; }
    else cart.items.push({ product: productId, quantity });
    await cart.save();
    res.json({ success: true, data: await cartView(req.user._id) });
  });
  app.patch("/api/cart/:productId", auth, async (req, res) => {
    const cart: any = await Cart.findOne({ user: req.user._id });
    if (!cart) return res.status(404).json({ success: false, message: "Cart empty" });
    const item = cart.items.find((i: any) => String(i.product) === req.params.productId);
    if (!item) return res.status(404).json({ success: false, message: "Item not in cart" });
    const qty = Number(req.body.quantity);
    if (!Number.isInteger(qty) || qty > 999) return res.status(400).json({ success: false, message: "Invalid quantity" });
    if (qty <= 0) cart.items = cart.items.filter((i: any) => String(i.product) !== req.params.productId);
    else { const p: any = await Product.findById(req.params.productId); if (!p || availableStock(p) < qty) return res.status(400).json({ success: false, message: "Insufficient stock" }); item.quantity = qty; }
    await cart.save();
    res.json({ success: true, data: await cartView(req.user._id) });
  });
  app.delete("/api/cart/:productId", auth, async (req, res) => {
    await Cart.updateOne({ user: req.user._id }, { $pull: { items: { product: req.params.productId } } });
    res.json({ success: true, data: await cartView(req.user._id) });
  });

  // ---------- COUPONS + CHECKOUT ----------
  // BD mobile: accepts 01XXXXXXXXX, +8801..., 8801... -> normalized 01XXXXXXXXX ("" if invalid)
  const normalizeBdPhone = (raw: any) => {
    let d = String(raw || "").replace(/[^\d]/g, "");
    if (d.startsWith("880") && d.length === 13) d = "0" + d.slice(3);
    else if (d.startsWith("1") && d.length === 10) d = "0" + d;
    return /^01[3-9]\d{8}$/.test(d) ? d : "";
  };

  // King: customer MUST give name, mobile number, area and full address —
  // no order without them (logged-in + guest, server enforced).
  const validateDeliveryAddress = (addr: any): string => {
    if (!addr || String(addr.fullName || "").trim().length < 2)
      return "আপনার পুরো নাম দিন / Please enter your full name";
    if (!normalizeBdPhone(addr.phone))
      return "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX) / Please enter a valid Bangladeshi mobile number (01XXXXXXXXX)";
    if (String(addr.area || "").trim().length < 2)
      return "আপনার এলাকা দিন / Please enter your area";
    if (String(addr.details || addr.address || "").trim().length < 5)
      return "পুরো ঠিকানা দিন (বাসা, রোড, ফ্ল্যাট) / Please enter your full address (house, road, flat)";
    return "";
  };
  // Guest customer link key must never carry the phone/email itself (the
  // operator would read the full number from the URL/key). Opaque HMAC key;
  // the detail route resolves it back by scanning guest orders.
  const guestCustomerKey = (phone: any, email: any, orderNumber: any) => {
    const identity = normalizeBdPhone(phone) || String(email || "").trim().toLowerCase();
    if (!identity) return `guest-${orderNumber}`;
    const h = crypto.createHmac("sha256", process.env.JWT_SECRET || "dev-only-change-me")
      .update(identity).digest("hex").slice(0, 20);
    return `guest-${h}`;
  };
  const paymentAmounts = (o: any) => {
    const total = Number(o.total || 0);
    let paid = Number(o.paidAmount || 0);
    if (o.paymentStatus === "Paid") paid = total;
    if (["Unpaid", "Pending", "Failed"].includes(o.paymentStatus) && !o.paidAmount) paid = 0;
    paid = Math.max(0, Math.min(total, paid));
    return { paidAmount: paid, dueAmount: Math.max(0, total - paid) };
  };
  const publicOrder = (o: any) => {
    const obj = o.toObject ? o.toObject() : { ...o };
    if (obj.user) obj.user = String(obj.user._id || obj.user); else delete obj.user;
    obj.items = (obj.items || []).map((i: any) => { const { purchasePrice, ...rest } = i; return rest; });
    Object.assign(obj, paymentAmounts(obj));
    return obj;
  };
  const slipData = (o: any) => {
    const obj = publicOrder(o);
    return { shop: "Firoza Super Shop", owner: "Zakaria Islam Farhan", slipType: obj.paymentStatus === "Paid" ? "PAID" : obj.paymentStatus === "Due" ? "DUE" : obj.paymentStatus.toUpperCase(), ...obj };
  };
  const costSummary = (orders: any[]) => {
    const all = orders.map(publicOrder);
    const rows = all.filter(o => o.status !== "Cancelled"); // cancelled never counts as cost/due
    const sum = (f: (o: any) => boolean, k: string) => rows.filter(f).reduce((a, o) => a + Number(o[k] || 0), 0);
    return {
      orders: all,
      summary: {
        totalOrders: rows.length,
        totalCost: sum(() => true, "total"),
        paidAmount: sum(() => true, "paidAmount"),
        dueAmount: sum(o => ["Due", "Unpaid", "Pending"].includes(o.paymentStatus), "dueAmount"),
        unpaidAmount: sum(o => ["Unpaid", "Pending"].includes(o.paymentStatus), "dueAmount"),
        paidOrders: rows.filter(o => o.paymentStatus === "Paid").length,
        dueOrders: rows.filter(o => o.paymentStatus === "Due").length,
        unpaidOrders: rows.filter(o => ["Unpaid", "Pending"].includes(o.paymentStatus)).length,
      },
    };
  };
  // King rule: coupon applies ONLY to products without an existing discount.
  const isDiscounted = (p: any) => !!(p.discountPrice && p.discountPrice < p.price);
  type CouponLine = { productId: string; price: number; quantity: number; alreadyDiscounted?: boolean };
  async function couponDiscount(code: string, subtotal: number, userId: any, guestPhone?: string, lines?: CouponLine[]) {
    const c: any = await Coupon.findOne({ code: String(code || "").toUpperCase(), isActive: true });
    if (!c) throw new Error("Invalid coupon");
    if (c.expiresAt && c.expiresAt < new Date()) throw new Error("Coupon expired");
    if (subtotal < c.minOrder) throw new Error(`Minimum order ৳${c.minOrder}`);
    // King: special code = special customer lifetime unlimited use.
    // Normal coupon = one customer once in life (account, or guest phone).
    if (!c.isSpecial) {
      if (c.usageLimit && c.usedCount >= c.usageLimit) throw new Error("Coupon usage limit reached");
      const onceMsg = "এই কুপনটি আপনি আগেই ব্যবহার করেছেন — এক কাস্টমার জীবনে একবারই পাবেন / Coupon already used — one customer can use it once in life";
      if (userId && (c.usedBy.some((u: any) => String(u) === String(userId))
        || await Order.findOne({ couponCode: c.code, user: userId, status: { $ne: "Cancelled" } })))
        throw new Error(onceMsg);
      if (!userId && guestPhone && ((c.usedByPhones || []).includes(guestPhone)
        || await Order.findOne({ couponCode: c.code, status: { $ne: "Cancelled" }, $or: [{ guestPhone }, { "address.phone": guestPhone }] })))
        throw new Error(onceMsg);
    }
    // Product-specific coupon: discount only on admin-chosen products.
    // General/special coupon (no products): all non-discounted items.
    const productIds = (c.products || []).map((x: any) => String(x));
    const eligible = lines
      ? lines.filter(l => !l.alreadyDiscounted && (!productIds.length || productIds.includes(String(l.productId))))
          .reduce((a, l) => a + l.price * l.quantity, 0)
      : subtotal;
    if (productIds.length && eligible <= 0) {
      // King: product already has a discount -> coupon does not apply/show.
      if (lines?.some(l => productIds.includes(String(l.productId)) && l.alreadyDiscounted))
        throw new Error("এই পণ্যে ইতিমধ্যে ছাড় আছে — কুপন আর প্রযোজ্য নয় / This product is already discounted — coupon does not apply");
      throw new Error("এই কুপনটি কার্টের নির্দিষ্ট পণ্যের জন্য — সেই পণ্যটি কার্টে যোগ করুন / This coupon is for a specific product — add that product to your cart");
    }
    if (eligible <= 0) throw new Error("কুপন শুধু ছাড়বিহীন পণ্যে প্রযোজ্য — এই কার্টের সব পণ্যে ইতিমধ্যে ছাড় আছে / Coupon applies only to non-discounted products");
    let d = c.discountType === "percent" ? Math.round(eligible * c.discountValue / 100) : c.discountValue;
    if (c.maxDiscount) d = Math.min(d, c.maxDiscount);
    return { coupon: c, discount: Math.min(d, eligible), eligibleSubtotal: eligible, excludedSubtotal: subtotal - eligible };
  }
  app.get("/api/coupons/visible", async (_req, res) => {
    // King: no default coupon shown (seeded coupons are hidden). Only
    // coupons admin explicitly Shows appear: product coupons on their
    // product + checkout, general coupons at checkout for everyone.
    // Hidden coupons stay code-only for special customers.
    const rows: any[] = await Coupon.find({ isActive: true, isVisible: true })
      .select("code discountType discountValue minOrder products")
      .populate("products", "name price discountPrice").sort({ createdAt: -1 }).lean();
    // King: (a) already-discounted product -> its coupon is not shown;
    // (b) same product -> maximum 1 coupon shown (newest wins, legacy-safe).
    const seenProduct = new Set<string>();
    const data: any[] = [];
    for (const c of rows) {
      const prods = (c.products || []).filter((p: any) => p && p.name && !isDiscounted(p)
        && !seenProduct.has(String(p._id)));
      prods.forEach((p: any) => seenProduct.add(String(p._id)));
      if ((c.products || []).length && !prods.length) continue; // product coupon, all discounted/taken
      data.push({ ...c, products: prods.map((p: any) => String(p._id)),
        productIds: prods.map((p: any) => String(p._id)),
        productNames: prods.map((p: any) => p.name) });
    }
    res.json({ success: true, data });
  });
  app.post("/api/coupons/validate", auth, async (req, res) => {
    try {
      let subtotal: number; const lines: CouponLine[] = [];
      if (Array.isArray(req.body.items) && req.body.items.length) {
        subtotal = 0;
        for (const i of req.body.items) {
          const p: any = mongoose.isValidObjectId(i.productId) ? await Product.findOne({ _id: i.productId, isActive: true }) : null;
          const qty = Number(i.quantity);
          if (!p || !Number.isInteger(qty) || qty < 1) throw new Error("An item in your cart is unavailable");
          subtotal += effectivePrice(p) * qty;
          lines.push({ productId: String(p._id), price: effectivePrice(p), quantity: qty, alreadyDiscounted: isDiscounted(p) });
        }
      } else {
        const view = await cartView(req.user._id); subtotal = view.subtotal;
        for (const i of view.items) lines.push({ productId: String(i.product._id), price: i.product.effectivePrice ?? i.product.price, quantity: i.quantity, alreadyDiscounted: !!i.product.discountPercent });
      }
      const r = await couponDiscount(req.body.code || "", subtotal, req.user._id, undefined, lines);
      res.json({ success: true, discount: r.discount, subtotal, eligibleSubtotal: r.eligibleSubtotal, excludedSubtotal: r.excludedSubtotal });
    } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
  });

  const PAYMENT_METHODS = ["COD", "bKash", "BanglaQR", "Nagad", "Rocket", "Upay", "Bank", "Visa", "Mastercard", "OKWallet"];
  // Delivery areas: Halishahar L Block free (King rule), admin-editable charges.
  const DEFAULT_DELIVERY_AREAS = [
    { name: "Halishahar L Block", charge: 0 },
    { name: "Halishahar", charge: 40 },
    { name: "Other Area", charge: 60 },
  ];
  const normText = (v: any) => String(v || "").toLowerCase().replace(/[-_.,/]/g, " ").replace(/\s+/g, " ").trim();
  const isHalishaharLBlock = (text: string) => {
    const t = normText(text);
    const hal = t.includes("halishahar") || t.includes("halisahar") || t.includes("হালিশহর");
    const lblock = /(^| )l block( |$)/.test(t) || t.includes("lblock") || t.includes("এল ব্লক") || t.includes("এলব্লক");
    return hal && lblock;
  };
  async function deliveryAreas() {
    const s: any = await Setting.findOne({ key: "deliveryAreas" });
    return Array.isArray(s?.deliveryAreas) && s.deliveryAreas.length ? s.deliveryAreas : DEFAULT_DELIVERY_AREAS;
  }
  async function deliveryChargeFor(addr: any, netSubtotal: number) {
    if (netSubtotal >= 1500) return 0;
    const text = [addr?.area, addr?.details, addr?.district, addr?.instructions].filter(Boolean).join(" ");
    const areas = await deliveryAreas();
    if (isHalishaharLBlock(text)) {
      const a = areas.find((x: any) => isHalishaharLBlock(x.name));
      return Number(a?.charge ?? 0);
    }
    const t = normText(text);
    const match = areas.filter((x: any) => x.name && normText(x.name) !== "other area" && t.includes(normText(x.name)))
      .sort((a: any, b: any) => b.name.length - a.name.length)[0];
    if (match) return Number(match.charge) || 0;
    const other = areas.find((x: any) => normText(x.name) === "other area");
    return Number(other?.charge ?? 60);
  }
  app.get("/api/settings/delivery-areas", async (_req, res) => res.json({ success: true, data: await deliveryAreas() }));
  app.get("/api/admin/settings/delivery-areas", auth, adminOnly, async (_req, res) => res.json({ success: true, data: await deliveryAreas() }));
  app.post("/api/admin/settings/delivery-areas", auth, managerOnly, async (req, res) => {
    const areas = (Array.isArray(req.body?.areas) ? req.body.areas : [])
      .map((a: any) => ({ name: String(a.name || "").trim().slice(0, 80), charge: Math.max(0, Number(a.charge) || 0) }))
      .filter((a: any) => a.name).slice(0, 50);
    if (!areas.length) return res.status(400).json({ success: false, message: "At least one area required" });
    const s: any = await Setting.findOneAndUpdate({ key: "deliveryAreas" },
      { $set: { deliveryAreas: areas, updatedBy: req.user._id } }, { new: true, upsert: true });
    res.json({ success: true, data: s.deliveryAreas });
  });
  // Shared order core for logged-in AND guest checkout: same Order collection/DB,
  // prices + stock always from DB (client price never trusted), atomic stock reservation.
  async function createOrder(opts: { userId: any; guestName?: string; guestPhone?: string; lines: { productId: string; quantity: number }[]; addr: any; paymentMethod: string; couponCode?: string; marketingConsent?: boolean; updateConsent?: boolean }) {
    const fail = (message: string) => Object.assign(new Error(message), { status: 400 });
    if (!PAYMENT_METHODS.includes(opts.paymentMethod)) throw fail("Invalid payment method");
    const pmSetting: any = await Setting.findOne({ key: "paymentMethods" });
    if (pmSetting?.paymentMethods?.[opts.paymentMethod] === false)
      throw fail("This payment method is currently unavailable");
    // Merge duplicate lines so each product is reserved once, atomically.
    const merged = new Map<string, number>();
    for (const l of opts.lines || []) {
      const qty = Number(l?.quantity);
      if (!mongoose.isValidObjectId(l?.productId) || !Number.isInteger(qty) || qty < 1 || qty > 999) throw fail("Invalid item or quantity");
      merged.set(String(l.productId), (merged.get(String(l.productId)) || 0) + qty);
    }
    const lines = [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity }));
    if (!lines.length) throw fail("Cart is empty");
    if (lines.some(l => l.quantity > 999)) throw fail("Quantity too large for an item");

    const reserved: { p: any; quantity: number }[] = [];
    const rollback = async () => { for (const r of reserved) await Product.findByIdAndUpdate(r.p._id, { $inc: { reservedStock: -r.quantity } }); };
    const orderItems: any[] = [];
    let subtotal = 0;
    for (const line of lines) {
      const p: any = await Product.findOneAndUpdate(
        { _id: line.productId, isActive: true, $expr: { $gte: [{ $subtract: ["$physicalStock", "$reservedStock"] }, line.quantity] } },
        { $inc: { reservedStock: line.quantity } }, { new: true });
      if (!p) { await rollback(); const cur: any = await Product.findById(line.productId); const avail = cur ? Math.max(0, (cur.physicalStock||0) - (cur.reservedStock||0)) : 0; throw fail(cur ? `দুঃখিত, "${cur.name}" মজুদে মাত্র ${avail}টি আছে — পরিমাণ কমিয়ে আবার অর্ডার করুন / Only ${avail} in stock` : "Insufficient stock for an item"); }
      reserved.push({ p, quantity: line.quantity });
      const price = effectivePrice(p);
      subtotal += price * line.quantity;
      orderItems.push({ product: p._id, name: p.name, image: p.images?.[0], unit: p.unit, packageSize: p.packageSize, price, regularPrice: p.price, alreadyDiscounted: isDiscounted(p), purchasePrice: p.purchasePrice, quantity: line.quantity });
    }
    let discount = 0, coupon: any = null;
    let couponEligibleSubtotal = orderItems.filter((i: any) => !i.alreadyDiscounted).reduce((a: number, i: any) => a + i.price * i.quantity, 0);
    if (opts.couponCode) {
      try { const r = await couponDiscount(opts.couponCode, subtotal, opts.userId, opts.guestPhone,
        orderItems.map((i: any) => ({ productId: String(i.product), price: i.price, quantity: i.quantity, alreadyDiscounted: i.alreadyDiscounted })));
        discount = r.discount; coupon = r.coupon; couponEligibleSubtotal = r.eligibleSubtotal; }
      catch (e: any) { await rollback(); throw fail(e.message); }
    }
    const deliveryCharge = await deliveryChargeFor(opts.addr, subtotal - discount);
    const orderNumber = "FSS-" + Date.now().toString(36).toUpperCase() + crypto.randomInt(100, 999);
    const isGuest = !opts.userId;
    let order: any;
    try { order = await Order.create({
      orderNumber, user: opts.userId || null, isGuest,
      guestName: isGuest ? opts.guestName : undefined, guestPhone: isGuest ? opts.guestPhone : undefined,
      items: orderItems, subtotal, discount, couponEligibleSubtotal, deliveryCharge,
      total: subtotal - discount + deliveryCharge, couponCode: coupon?.code, address: opts.addr,
      // COD is active (Unpaid until delivery); online methods stay Pending — never fake success.
      paymentMethod: opts.paymentMethod, paymentStatus: opts.paymentMethod === "COD" ? "Unpaid" : "Pending",
      paidAmount: 0, dueAmount: subtotal - discount + deliveryCharge,
      paymentHistory: [{ status: opts.paymentMethod === "COD" ? "Unpaid" : "Pending", paidAmount: 0, dueAmount: subtotal - discount + deliveryCharge }],
      marketingConsent: !!opts.marketingConsent,
      updateConsent: !!opts.updateConsent,
      status: "Pending", statusHistory: [{ status: "Pending" }], stockReserved: true,
    }); } catch (e) { await rollback(); throw e; }
    for (const r of reserved) await InventoryTx.create({ product: r.p._id, type: "Reservation", quantity: r.quantity, orderNumber, by: opts.userId || undefined });
    if (coupon) {
      coupon.usedCount++;
      if (opts.userId && !coupon.usedBy.some((u: any) => String(u) === String(opts.userId))) coupon.usedBy.push(opts.userId);
      if (!opts.userId && opts.guestPhone && !(coupon.usedByPhones || []).includes(opts.guestPhone)) coupon.usedByPhones.push(opts.guestPhone);
      await coupon.save();
    }
    const notifs: any[] = [{ audience: "admin", title: "নতুন অর্ডার / New order", message: `অর্ডার ${orderNumber} ৳${order.total}${isGuest ? ` (অতিথি: ${opts.guestName} ${opts.guestPhone})` : ""} / Order ${orderNumber} ৳${order.total}${isGuest ? ` (Guest: ${opts.guestName} ${opts.guestPhone})` : ""}`, type: "order" }];
    if (opts.userId) notifs.push({ user: opts.userId, audience: "customer", title: "অর্ডার দেওয়া হয়েছে / Order placed", message: `অর্ডার ${orderNumber} সফলভাবে দেওয়া হয়েছে / Order ${orderNumber} placed successfully`, type: "order" });
    await Notification.create(notifs);
    for (const r of reserved) await notifyStockLevel(r.p._id);
    // King: customer slip email + admin email + owner WhatsApp/call alert.
    // Awaited (with timeouts inside) but never blocks/fails the order itself.
    if (opts.userId)
      await User.findByIdAndUpdate(opts.userId, { updateConsent: true, updateConsentAt: new Date(),
        ...(opts.marketingConsent ? { marketingConsent: true, marketingConsentAt: new Date() } : {}) }).catch(() => {});
    await Promise.allSettled([
      sendCapiEvent({ eventName: "Purchase", eventId: orderNumber, value: order.total ?? undefined,
        email: opts.addr?.email, phone: opts.guestPhone || opts.addr?.phone,
        name: opts.guestName || opts.addr?.fullName, consented: !!opts.marketingConsent }),
      emailCustomerSlip(order, "placed"),
      emailAdminOrder(order, "new order placed"),
      alertOwnerNewOrder(order),
      sendAdminPush({ title: "🔔 নতুন অর্ডার / New order", body: `${orderNumber} • ৳${order.total}${isGuest ? ` • Guest ${opts.guestName}` : ""}`, url: "/orders", tag: "firoza-order" }),
    ]);
    return order;
  }

  app.post("/api/orders", auth, async (req, res) => {
    const { address, addressId, paymentMethod = "COD", couponCode, items: directItems, marketingConsent, updateConsent,
      saveAddress, addressLabel, addressIsDefault } = req.body || {};
    let addr = address;
    if (!addr && addressId) addr = req.user.addresses.id(addressId)?.toObject();
    if (!addr && req.user.addresses.length) addr = (req.user.addresses.find((a: any) => a.isDefault) || req.user.addresses[0]).toObject();
    if (!addr) return res.status(400).json({ success: false, message: "ডেলিভারির ঠিকানা দিন / Delivery address required" });
    const addrError = validateDeliveryAddress(addr);
    if (addrError) return res.status(400).json({ success: false, message: addrError });
    addr = { ...addr, label: String(addressLabel || addr.label || "Home").trim().slice(0, 40) || "Home",
      phone: normalizeBdPhone(addr.phone), details: addr.details || addr.address };
    let lines: { productId: string; quantity: number }[] = directItems || [];
    if (!lines.length) {
      const cart: any = await Cart.findOne({ user: req.user._id });
      lines = (cart?.items || []).map((i: any) => ({ productId: String(i.product), quantity: i.quantity }));
    }
    if (!lines.length) return res.status(400).json({ success: false, message: "Cart is empty" });
    if (updateConsent !== true)
      return res.status(400).json({ success: false, message: "অর্ডার করতে অর্ডার আপডেট ও শর্তের বক্সে টিক দিন / Please tick the order updates and terms box to place your order" });
    try {
      const order = await createOrder({ userId: req.user._id, lines, addr, paymentMethod, couponCode,
        marketingConsent: marketingConsent === true, updateConsent: true });
      await Cart.updateOne({ user: req.user._id }, { items: [] });
      // King: order-time info save thakbe — next order e select korei hobe.
      // Selected saved address edit kore order dile setai update hoy; notun
      // info hole multiple list-e add hoy (same info duplicate hoy na).
      let savedAddress: any = null;
      if (saveAddress !== false) {
        try {
          const { address: clean } = sanitizeSavedAddress(
            { ...addr, label: addr.label, isDefault: addressIsDefault === true });
          if (clean) {
            const existing = (addressId && req.user.addresses.id(addressId)) ||
              req.user.addresses.find((x: any) => savedAddressKey(x) === savedAddressKey(clean));
            if (existing || req.user.addresses.length < MAX_SAVED_ADDRESSES) {
              if (addressIsDefault === undefined && existing?.isDefault) clean.isDefault = true;
              savedAddress = applySavedAddress(req.user, clean, existing || undefined);
              await req.user.save();
            }
          }
        } catch { /* address save must never fail a placed order */ }
      }
      res.status(201).json({ success: true, data: publicOrder(order), slip: slipData(order),
        savedAddress, addresses: req.user.addresses });
    } catch (e: any) { res.status(e.status || 500).json({ success: false, message: e.message || "Server error" }); }
  });

  // ---------- BANGLA QR PAYMENT (manual verify, never auto-Paid) ----------
  // Admin uploads the shop Bangla QR image; checkout shows it for bKash/BanglaQR.
  // Customer scans & pays outside the site; order stays Pending/Unpaid until
  // admin checks the money arrived and marks Paid. No gateway, no fake success.
  const qrView = (s: any) => ({
    configured: !!(s?.imageUrl),
    imageUrl: s?.imageUrl || "",
    instructions: s?.instructions || "",
    accountName: s?.accountName || "",
    updatedAt: s?.updatedAt || null,
  });
  app.get("/api/settings/payment-qr", async (_req, res) => {
    const s: any = await Setting.findOne({ key: "banglaQr" });
    res.json({ success: true, data: qrView(s) });
  });
  // Payment method active/inactive toggles (admin Settings). Inactive methods
  // are hidden from client+guest checkout and rejected by order creation.
  const paymentMethodsView = (s: any) => Object.fromEntries(
    PAYMENT_METHODS.map(m => [m, s?.paymentMethods?.[m] !== false]));
  app.get("/api/settings/payment-methods", async (_req, res) => {
    const s: any = await Setting.findOne({ key: "paymentMethods" });
    res.json({ success: true, data: paymentMethodsView(s) });
  });

  // ---------- GUEST CUSTOMER PANEL (no account / no password) ----------
  // Same website + same database: guest orders land in the same Order collection,
  // so the admin panel sees and manages them exactly like logged-in orders.
  const guestOrderLimiter = rateLimit({ windowMs: 15 * 60_000, max: 30, standardHeaders: true, legacyHeaders: false });
  const guestTrackLimiter = rateLimit({ windowMs: 15 * 60_000, max: 30, standardHeaders: true, legacyHeaders: false });
  const guestItemSchema = z.object({ productId: z.string().min(1), quantity: z.number().int().min(1).max(999) });
  const guestOrderSchema = z.object({
    address: z.object({
      fullName: z.string({ required_error: "আপনার পুরো নাম দিন / Please enter your full name" }).trim().min(2, "আপনার পুরো নাম দিন / Please enter your full name").max(80),
      phone: z.string({ required_error: "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX) / Please enter a valid Bangladeshi mobile number (01XXXXXXXXX)" }).trim().min(6, "সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX) / Please enter a valid Bangladeshi mobile number (01XXXXXXXXX)").max(20),
      division: z.string().trim().max(60).optional(),
      district: z.string().trim().max(60).optional(), // local-area shop: no division/district/thana needed
      area: z.string({ required_error: "আপনার এলাকা দিন / Please enter your area" }).trim().min(2, "আপনার এলাকা দিন / Please enter your area").max(80),
      details: z.string({ required_error: "পুরো ঠিকানা দিন (বাসা, রোড, ফ্ল্যাট) / Please enter your full address (house, road, flat)" }).trim().min(5, "পুরো ঠিকানা দিন (বাসা, রোড, ফ্ল্যাট) / Please enter your full address (house, road, flat)").max(300),
      instructions: z.string().trim().max(200).optional(),
      email: z.string().trim().email("Please enter a valid email for your slip").max(120).optional().or(z.literal("")),
    }),
    items: z.array(guestItemSchema).min(1, "Cart is empty").max(50),
    paymentMethod: z.enum(["COD", "bKash", "BanglaQR", "Nagad", "Rocket", "Upay", "Bank", "Visa", "Mastercard", "OKWallet"]).default("COD"),
    couponCode: z.string().trim().max(30).optional(),
    updateConsent: z.literal(true, { errorMap: () => ({ message: "অর্ডার করতে অর্ডার আপডেট ও শর্তের বক্সে টিক দিন / Please tick the order updates and terms box to place your order" }) }),
    marketingConsent: z.boolean().optional(),
  });

  // Main customer site requires signup/signin to buy (King): guest ordering is
  // only for the guest panel. A browser on the main site sends its Origin, so
  // reject guest checkout/coupon calls coming from there. /api/orders already
  // requires auth. Guest panel origin (and no-origin API tests) pass through.
  const MAIN_SITE_HOSTS = new Set(["firoza-super-shop.onrender.com",
    ...(process.env.MAIN_SITE_ORIGIN ? [(() => { try { return new URL(process.env.MAIN_SITE_ORIGIN!).host; } catch { return ""; } })()] : [])]);
  const rejectMainSiteGuest = (req: any, res: any, next: any) => {
    let host = "";
    try { host = new URL(req.get("origin") || req.get("referer") || "").host; } catch {}
    if (MAIN_SITE_HOSTS.has(host))
      return res.status(401).json({ success: false, message: "প্রোডাক্ট কিনতে সাইন আপ / সাইন ইন করুন। / Please sign up or sign in to buy." });
    next();
  };
  app.post("/api/guest/coupons/validate", rejectMainSiteGuest, guestOrderLimiter, async (req, res) => {
    try {
      const items = z.array(guestItemSchema).min(1).max(50).parse(req.body?.items);
      let subtotal = 0; const lines: CouponLine[] = [];
      for (const i of items) {
        const p: any = mongoose.isValidObjectId(i.productId) ? await Product.findOne({ _id: i.productId, isActive: true }) : null;
        if (!p) return res.status(400).json({ success: false, message: "An item in your cart is unavailable" });
        subtotal += effectivePrice(p) * i.quantity;
        lines.push({ productId: String(p._id), price: effectivePrice(p), quantity: i.quantity, alreadyDiscounted: isDiscounted(p) });
      }
      const r = await couponDiscount(req.body.code || "", subtotal, null, normalizeBdPhone(req.body.phone) || undefined, lines);
      res.json({ success: true, discount: r.discount, subtotal, eligibleSubtotal: r.eligibleSubtotal, excludedSubtotal: r.excludedSubtotal });
    } catch (e: any) { res.status(400).json({ success: false, message: e.issues?.[0]?.message || e.message }); }
  });

  app.post("/api/guest/orders", rejectMainSiteGuest, guestOrderLimiter, async (req, res) => {
    const parsed = guestOrderSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0].message });
    const { address, items, paymentMethod, couponCode, marketingConsent, updateConsent } = parsed.data;
    const phone = normalizeBdPhone(address.phone);
    if (!phone) return res.status(400).json({ success: false, message: "Please enter a valid Bangladeshi mobile number (01XXXXXXXXX)" });
    try {
      const order = await createOrder({
        userId: null, guestName: address.fullName, guestPhone: phone,
        lines: items, addr: { ...address, phone }, paymentMethod, couponCode: couponCode || undefined,
        marketingConsent: !!marketingConsent, updateConsent: !!updateConsent,
      });
      res.status(201).json({ success: true, data: publicOrder(order), slip: slipData(order) });
    } catch (e: any) { res.status(e.status || 500).json({ success: false, message: e.message || "Server error" }); }
  });

  // Guest tracking: order number + the phone used at checkout. No password.
  // Generic 404 for any mismatch so other orders are never leaked.
  app.post("/api/guest/orders/track", guestTrackLimiter, async (req, res) => {
    const orderNumber = String(req.body?.orderNumber || "").trim().toUpperCase();
    const phone = normalizeBdPhone(req.body?.phone);
    if (!orderNumber || !phone) return res.status(400).json({ success: false, message: "Enter your order number and mobile number" });
    const o: any = await Order.findOne({ orderNumber });
    const orderPhone = o ? (normalizeBdPhone(o.guestPhone) || normalizeBdPhone(o.address?.phone)) : "";
    if (!o || orderPhone !== phone)
      return res.status(404).json({ success: false, message: "Order not found. Check the order number and mobile number." });
    res.json({ success: true, data: publicOrder(o) });
  });

  // Guest slip + cost history: phone-verified like tracking, same DB.
  app.post("/api/guest/orders/slip", guestTrackLimiter, async (req, res) => {
    const orderNumber = String(req.body?.orderNumber || "").trim().toUpperCase();
    const phone = normalizeBdPhone(req.body?.phone);
    if (!orderNumber || !phone) return res.status(400).json({ success: false, message: "Enter your order number and mobile number" });
    const o: any = await Order.findOne({ orderNumber });
    const orderPhone = o ? (normalizeBdPhone(o.guestPhone) || normalizeBdPhone(o.address?.phone)) : "";
    if (!o || orderPhone !== phone) return res.status(404).json({ success: false, message: "Order not found. Check the order number and mobile number." });
    res.json({ success: true, data: slipData(o) });
  });
  // Guest cancel: order number + checkout phone, Pending/Confirmed only.
  // Releases reserved stock, emails admin + customer slip (King).
  app.post("/api/guest/orders/cancel", guestTrackLimiter, async (req, res) => {
    const orderNumber = String(req.body?.orderNumber || "").trim().toUpperCase();
    const phone = normalizeBdPhone(req.body?.phone);
    if (!orderNumber || !phone) return res.status(400).json({ success: false, message: "Enter your order number and mobile number" });
    const o: any = await Order.findOne({ orderNumber });
    const orderPhone = o ? (normalizeBdPhone(o.guestPhone) || normalizeBdPhone(o.address?.phone)) : "";
    if (!o || orderPhone !== phone) return res.status(404).json({ success: false, message: "Order not found. Check the order number and mobile number." });
    if (!["Pending", "Confirmed"].includes(o.status))
      return res.status(400).json({ success: false, message: "এই অর্ডার এখন বাতিল করা যাবে না / Order cannot be cancelled now" });
    await releaseOrderStock(o); await releaseCoupon(o);
    o.status = "Cancelled"; o.statusHistory.push({ status: "Cancelled", note: "Cancelled by customer (guest)" }); await o.save();
    await Notification.create({ audience: "admin", title: "কাস্টমার অর্ডার বাতিল করেছেন / Order cancelled by customer", message: `${o.orderNumber} বাতিল হয়েছে / ${o.orderNumber} has been cancelled`, type: "order" });
    await Promise.allSettled([emailAdminOrder(o, "cancelled by customer", null), emailCustomerSlip(o, "cancelled"),
      alertAdminEverywhere("cancelled", "অর্ডার বাতিল / Order cancelled", `${o.orderNumber} কাস্টমার বাতিল করেছে`, "/orders")]);
    res.json({ success: true, data: publicOrder(o) });
  });
  app.post("/api/guest/orders/history", guestTrackLimiter, async (req, res) => {
    const phone = normalizeBdPhone(req.body?.phone);
    const orderNumber = String(req.body?.orderNumber || "").trim().toUpperCase();
    if (!phone || !orderNumber) return res.status(400).json({ success: false, message: "Enter your order number and mobile number" });
    const proof: any = await Order.findOne({ orderNumber });
    const proofPhone = proof ? (normalizeBdPhone(proof.guestPhone) || normalizeBdPhone(proof.address?.phone)) : "";
    // King privacy: guest history = guest orders only. A registered
    // customer's orders (same phone) never appear here; they need login.
    if (!proof || proof.user || proofPhone !== phone) return res.status(404).json({ success: false, message: "Order not found. Check the order number and mobile number." });
    const orders = await Order.find({ user: null, $or: [{ guestPhone: phone }, { "address.phone": phone }, { "address.phone": "+88" + phone }] }).sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, data: costSummary(orders) });
  });

  app.get("/api/orders/history", auth, async (req, res) => {
    const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, data: costSummary(orders) });
  });
  app.get("/api/orders", auth, async (req, res) => {
    const data = await Order.find({ user: req.user._id }).sort({ createdAt: -1 });
    res.json({ success: true, data: data.map(publicOrder) });
  });
  app.get("/api/orders/:id", auth, async (req, res) => {
    const o = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    res.json({ success: true, data: publicOrder(o) });
  });
  app.get("/api/orders/:id/slip", auth, async (req, res) => {
    const o = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    res.json({ success: true, data: slipData(o) });
  });
  async function releaseCoupon(order: any) {
    if (!order.couponCode || order.couponReleased) return;
    await Coupon.updateOne({ code: order.couponCode }, { $inc: { usedCount: -1 },
      $pull: { ...(order.user ? { usedBy: order.user } : {}), ...(order.guestPhone ? { usedByPhones: order.guestPhone } : {}) } });
    await Coupon.updateMany({ code: order.couponCode, usedCount: { $lt: 0 } }, { $set: { usedCount: 0 } });
    order.couponReleased = true;
  }
  async function releaseOrderStock(order: any) {
    if (!order.stockReserved) return;
    for (const i of order.items) {
      await Product.findByIdAndUpdate(i.product, { $inc: { reservedStock: -i.quantity } });
      await InventoryTx.create({ product: i.product, type: "Release", quantity: i.quantity, orderNumber: order.orderNumber });
    }
    order.stockReserved = false;
  }
  app.post("/api/orders/:id/cancel", auth, async (req, res) => {
    const o: any = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    if (!["Pending", "Confirmed"].includes(o.status)) return res.status(400).json({ success: false, message: "Order cannot be cancelled now" });
    await releaseOrderStock(o); await releaseCoupon(o);
    o.status = "Cancelled"; o.statusHistory.push({ status: "Cancelled" }); await o.save();
    await Promise.allSettled([emailAdminOrder(o, "cancelled by customer", req.user), emailCustomerSlip(o, "cancelled")]);
    res.json({ success: true, data: publicOrder(o) });
  });
  app.post("/api/orders/:id/return", auth, async (req, res) => {
    const o: any = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    if (o.status !== "Delivered") return res.status(400).json({ success: false, message: "Only delivered orders can be returned" });
    const line = o.items.find((i: any) => String(i.product) === String(req.body.productId));
    const qty = Number(req.body.quantity || 1);
    if (!line || !Number.isInteger(qty) || qty < 1 || qty > line.quantity)
      return res.status(400).json({ success: false, message: "Return item/quantity does not match this order" });
    const existingQty = (await ReturnRequest.find({ order: o._id, product: line.product, status: { $ne: "Rejected" } })).reduce((a: number, x: any) => a + (x.quantity || 0), 0);
    if (existingQty + qty > line.quantity) return res.status(400).json({ success: false, message: "Return quantity exceeds ordered quantity" });
    const r = await ReturnRequest.create({ order: o._id, user: req.user._id, product: line.product, quantity: qty, reason: String(req.body.reason || "").slice(0, 200), description: String(req.body.description || "").slice(0, 1000), images: Array.isArray(req.body.images) ? req.body.images.slice(0, 5) : [] });
    o.status = "ReturnRequested"; o.statusHistory.push({ status: "ReturnRequested" }); await o.save();
    await Notification.create({ audience: "admin", title: "রিটার্নের অনুরোধ / Return request", message: `অর্ডার ${o.orderNumber} / Order ${o.orderNumber}`, type: "return" });
    res.status(201).json({ success: true, data: r });
  });
  // Public customer broadcast feed (new product / offer) for guest polling.
  // Only notifications with no user attached: a customer's own order
  // notifications (audience "customer" + user) must never leak here.
  app.get("/api/notifications/public", async (req, res) => {
    const q: any = { audience: "customer", $or: [{ user: null }, { user: { $exists: false } }] };
    if (req.query.since) {
      const since = new Date(String(req.query.since));
      if (isNaN(since.getTime())) return res.status(400).json({ success: false, message: "Invalid since timestamp" });
      q.createdAt = { $gt: since };
    }
    res.json({ success: true, data: await Notification.find(q).sort({ createdAt: -1 }).limit(30) });
  });
  const notificationScope = (req: Request) =>
    req.user.role === "customer" ? { user: req.user._id }
    // Security alerts about an operator must never show to that operator.
    : req.user.role === "operator" ? { audience: "admin", adminOnly: { $ne: true } }
    : { audience: "admin" };
  app.get("/api/notifications", auth, async (req, res) => {
    const data = await Notification.find(notificationScope(req)).sort({ createdAt: -1 }).limit(50);
    res.json({ success: true, data: forOperator(req, data) });
  });
  app.patch("/api/notifications/:id/read", auth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Notification not found" });
    const n = await Notification.findOneAndUpdate(
      { _id: req.params.id, ...notificationScope(req) }, { isRead: true }, { new: true });
    if (!n) return res.status(404).json({ success: false, message: "Notification not found" });
    res.json({ success: true, data: forOperator(req, n) });
  });
  app.post("/api/notifications/read-all", auth, async (req, res) => {
    const r = await Notification.updateMany({ ...notificationScope(req), isRead: false }, { isRead: true });
    res.json({ success: true, modifiedCount: r.modifiedCount });
  });
  // Operator screenshot/print attempt detected by admin UI (PrintScreen,
  // Ctrl+P/S, beforeprint, window blur on customer/ledger pages).
  app.post("/api/admin/security/screenshot-attempt", auth, operatorAllowed, async (req, res) => {
    const event = ["printscreen", "print", "save", "blur", "contextmenu", "copy", "devtools"].includes(String(req.body?.event))
      ? String(req.body.event) : "screenshot";
    const path = String(req.body?.path || "").replace(/[^\w\/-]/g, "").slice(0, 80);
    // King: only Customers/Ledger/Orders/Marketing are protected — a
    // screenshot on any other page is free, never alerts admin.
    if (!isOperatorProtectedPath(path)) return res.json({ success: true, data: { reported: false } });
    const eventLabel = event === "blur"
      ? "স্ক্রিনশট/ভিডিও রেকর্ডের সম্ভাব্য চেষ্টা / Possible screenshot-video capture"
      : `স্ক্রিনশট/প্রিন্টের চেষ্টা (${event}) / Screenshot-print attempt (${event})`;
    const reported = await notifyAdminSecurityAttempt(req,
      eventLabel, `📄 ${operatorPageName(path)} • পথ/Path: ${path || "/"}`,
      Number(req.body?.at) || undefined, req.body?.queued === true);
    res.json({ success: true, data: { reported } });
  });

  // ---------- ADMIN ----------
  const A = [auth, adminOnly];

  // ---------- ADMIN IMAGE UPLOAD ----------
  // JSON { dataUrl } base64 image. Tries Cloudinary unsigned upload first
  // (preset EcoCollect / cloud vaaejjvb, env-overridable); on any Cloudinary
  // failure falls back to returning the dataUrl itself so the admin UI still works.
  const IMAGE_MAGIC: Record<string, (b: Buffer) => boolean> = {
    png: b => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
    jpeg: b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    gif: b => b.length > 6 && b.toString("ascii", 0, 4) === "GIF8",
    webp: b => b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP",
  };
  async function uploadImage(dataUrl: any): Promise<{ status: number; body: any }> {
    const reply = (status: number, body: any) => ({ status, body });
    const m = typeof dataUrl === "string"
      ? dataUrl.match(/^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/) : null;
    if (!m) return reply(400, { success: false, message: "dataUrl must be a base64 png/jpg/webp/gif image" });
    const kind = m[1] === "jpg" ? "jpeg" : m[1];
    const decoded = Buffer.from(m[2], "base64");
    if (decoded.length > 4 * 1024 * 1024)
      return reply(413, { success: false, message: "Image too large (max ~4MB)" });
    if (!IMAGE_MAGIC[kind](decoded))
      return reply(400, { success: false, message: "Image data does not match its declared type" });
    const cloud = process.env.CLOUDINARY_CLOUD_NAME || "vaaejjvb";
    const preset = process.env.CLOUDINARY_UPLOAD_PRESET || "EcoCollect";
    try {
      const form = new FormData();
      form.append("file", dataUrl);
      form.append("upload_preset", preset);
      const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, {
        method: "POST", body: form, signal: AbortSignal.timeout(20_000),
      });
      const j: any = await r.json().catch(() => null);
      const url = j?.secure_url || j?.url;
      if (r.ok && url) return reply(200, { success: true, url, provider: "cloudinary" });
      console.error("Cloudinary upload failed, falling back to base64:", r.status, j?.error?.message || "");
    } catch (e: any) {
      console.error("Cloudinary upload error, falling back to base64:", e?.message);
    }
    return reply(200, { success: true, url: dataUrl, provider: "base64" });
  }
  app.post("/api/admin/upload/image", ...A, async (req, res) => {
    const r = await uploadImage(req.body?.dataUrl); res.status(r.status).json(r.body);
  });
  // Customer profile picture: Cloudinary upload, saved on user, shown in header/profile.
  app.post("/api/auth/profile/picture", auth, rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
    const r = await uploadImage(req.body?.dataUrl);
    if (r.status !== 200) return res.status(r.status).json(r.body);
    req.user.avatar = r.body.url; await req.user.save();
    res.json({ success: true, avatar: r.body.url, provider: r.body.provider, user: publicUser(req.user) });
  });
  app.delete("/api/auth/profile/picture", auth, async (req, res) => {
    req.user.avatar = ""; await req.user.save();
    res.json({ success: true, user: publicUser(req.user) });
  });
  // Admin: Bangla QR setting — upload image (Cloudinary, base64 fallback),
  // edit instructions/account name, or remove. Public checkout reads it above.
  app.get("/api/admin/settings/payment-qr", ...A, async (_req, res) => {
    const s: any = await Setting.findOne({ key: "banglaQr" });
    res.json({ success: true, data: qrView(s) });
  });
  app.post("/api/admin/settings/payment-qr", auth, managerOnly, async (req, res) => {
    const instructions = String(req.body?.instructions ?? "").trim().slice(0, 500);
    const accountName = String(req.body?.accountName ?? "").trim().slice(0, 120);
    let imageUrl: string | undefined;
    let provider: string | undefined;
    if (req.body?.dataUrl) {
      const r = await uploadImage(req.body.dataUrl);
      if (r.status !== 200) return res.status(r.status).json(r.body);
      imageUrl = r.body.url; provider = r.body.provider;
    }
    const s: any = await Setting.findOneAndUpdate(
      { key: "banglaQr" },
      { $set: { instructions, accountName, updatedBy: req.user._id, ...(imageUrl ? { imageUrl } : {}) } },
      { new: true, upsert: true });
    res.json({ success: true, data: qrView(s), provider });
  });
  app.delete("/api/admin/settings/payment-qr", auth, managerOnly, async (req, res) => {
    const s: any = await Setting.findOneAndUpdate(
      { key: "banglaQr" },
      { $set: { imageUrl: "", instructions: "", accountName: "", updatedBy: req.user._id } },
      { new: true, upsert: true });
    res.json({ success: true, data: qrView(s) });
  });
  app.get("/api/admin/settings/payment-methods", ...A, async (_req, res) => {
    const s: any = await Setting.findOne({ key: "paymentMethods" });
    res.json({ success: true, data: paymentMethodsView(s) });
  });
  app.post("/api/admin/settings/payment-methods", auth, managerOnly, async (req, res) => {
    const incoming = req.body?.methods || req.body || {};
    const methods: Record<string, boolean> = {};
    for (const m of PAYMENT_METHODS) methods[m] = incoming[m] !== false;
    if (!Object.values(methods).some(Boolean))
      return res.status(400).json({ success: false, message: "At least one payment method must stay active" });
    const s: any = await Setting.findOneAndUpdate(
      { key: "paymentMethods" },
      { $set: { paymentMethods: methods, updatedBy: req.user._id } },
      { new: true, upsert: true });
    res.json({ success: true, data: paymentMethodsView(s) });
  });

  // ---------- CUSTOM ADMIN ALARM SOUND (King) ----------
  // Admin uploads own alarm sound from outside; the built-in default alarm
  // ALWAYS remains as fallback (mode "default", or custom file fails to play).
  // Stored in DB Setting key "alarmSound" so every admin device uses it.
  const alarmView = (s: any) => ({
    mode: s?.alarm?.mode === "custom" && s?.alarm?.url ? "custom" : "default",
    customUrl: s?.alarm?.url || "",
    customName: s?.alarm?.name || "",
    hasCustom: !!(s?.alarm?.url),
    updatedAt: s?.updatedAt || null,
  });
  const AUDIO_MAGIC: Record<string, (b: Buffer) => boolean> = {
    mpeg: b => b.length > 3 && (b.toString("ascii", 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)),
    wav: b => b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WAVE",
    ogg: b => b.length > 4 && b.toString("ascii", 0, 4) === "OggS",
    mp4: b => b.length > 8 && b.toString("ascii", 4, 8) === "ftyp", // m4a/aac container
    webm: b => b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  };
  async function uploadAudio(dataUrl: any): Promise<{ status: number; body: any }> {
    const reply = (status: number, body: any) => ({ status, body });
    const m = typeof dataUrl === "string"
      ? dataUrl.match(/^data:audio\/(mpeg|mp3|wav|x-wav|ogg|mp4|x-m4a|webm|aac);base64,([A-Za-z0-9+/=\s]+)$/) : null;
    if (!m) return reply(400, { success: false, message: "dataUrl must be a base64 mp3/wav/ogg/m4a audio file" });
    const kind = ({ mp3: "mpeg", "x-wav": "wav", "x-m4a": "mp4", aac: "mp4" } as any)[m[1]] || m[1];
    const decoded = Buffer.from(m[2], "base64");
    if (decoded.length > 5 * 1024 * 1024)
      return reply(413, { success: false, message: "Alarm sound too large (max ~5MB)" });
    if (!AUDIO_MAGIC[kind]?.(decoded))
      return reply(400, { success: false, message: "Audio data does not match its declared type" });
    const cloud = process.env.CLOUDINARY_CLOUD_NAME || "vaaejjvb";
    const preset = process.env.CLOUDINARY_UPLOAD_PRESET || "EcoCollect";
    try {
      const form = new FormData();
      form.append("file", dataUrl);
      form.append("upload_preset", preset);
      // Cloudinary stores audio under the video resource type.
      const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/video/upload`, {
        method: "POST", body: form, signal: AbortSignal.timeout(30_000),
      });
      const j: any = await r.json().catch(() => null);
      const url = j?.secure_url || j?.url;
      if (r.ok && url) return reply(200, { success: true, url, provider: "cloudinary" });
      console.error("Cloudinary audio upload failed, falling back to base64:", r.status, j?.error?.message || "");
    } catch (e: any) {
      console.error("Cloudinary audio upload error, falling back to base64:", e?.message);
    }
    return reply(200, { success: true, url: dataUrl, provider: "base64" });
  }
  app.get("/api/admin/settings/alarm-sound", ...A, async (_req, res) => {
    const s: any = await Setting.findOne({ key: "alarmSound" });
    res.json({ success: true, data: alarmView(s) });
  });
  app.post("/api/admin/settings/alarm-sound", ...A, async (req, res) => {
    const existing: any = await Setting.findOne({ key: "alarmSound" });
    let url = existing?.alarm?.url || "";
    let name = existing?.alarm?.name || "";
    let provider: string | undefined;
    if (req.body?.dataUrl) {
      const r = await uploadAudio(req.body.dataUrl);
      if (r.status !== 200) return res.status(r.status).json(r.body);
      url = r.body.url; provider = r.body.provider;
      name = String(req.body?.name || "custom-alarm").trim().slice(0, 120);
    }
    // Mode: explicit in body, else uploading selects custom automatically.
    let mode = req.body?.mode === "default" ? "default"
      : req.body?.mode === "custom" || req.body?.dataUrl ? "custom" : (existing?.alarm?.mode || "default");
    if (mode === "custom" && !url)
      return res.status(400).json({ success: false, message: "Upload a custom alarm sound first" });
    const s: any = await Setting.findOneAndUpdate(
      { key: "alarmSound" },
      { $set: { alarm: { mode, url, name }, updatedBy: req.user._id } },
      { new: true, upsert: true });
    res.json({ success: true, data: alarmView(s), provider });
  });
  app.delete("/api/admin/settings/alarm-sound", ...A, async (req, res) => {
    // Removing custom sound returns to the built-in default alarm.
    const s: any = await Setting.findOneAndUpdate(
      { key: "alarmSound" },
      { $set: { alarm: { mode: "default", url: "", name: "" }, updatedBy: req.user._id } },
      { new: true, upsert: true });
    res.json({ success: true, data: alarmView(s) });
  });

  // ---------- ADMIN BACKUP EXPORT ----------
  // One-file JSON backup of all business data, super-admin only. Password
  // hashes, Google IDs and OTPs are never exported. Hosting/database loss
  // then means re-importing this file, not losing the shop's records.
  app.get("/api/admin/backup", auth, superAdmin, async (_req, res) => {
    const [users, categories, brands, products, orders, coupons, suppliers, inventory, reviews, returns, settings] =
      await Promise.all([
        User.find().select("-passwordHash -googleId").lean(),
        Category.find().lean(), Brand.find().lean(), Product.find().lean(),
        Order.find().lean(), Coupon.find().lean(), Supplier.find().lean(),
        InventoryTx.find().lean(), Review.find().lean(), ReturnRequest.find().lean(),
        Setting.find().select("-vapidPrivateKey").lean(),
      ]);
    const data = { users, categories, brands, products, orders, coupons, suppliers, inventory, reviews, returns, settings };
    const counts = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, (v as any[]).length]));
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    res.setHeader("Content-Disposition", `attachment; filename="firoza-backup-${stamp}.json"`);
    res.json({ success: true, backup: { version: 1, shop: "Firoza Super Shop", generatedAt: new Date().toISOString(), counts, data } });
  });

  // ---------- ADMIN REMINDERS ----------
  const reminderSchema = z.object({
    title: z.string().trim().min(1, "Title required").max(120),
    message: z.string().trim().max(500).optional().default(""),
    intervalMinutes: z.number().int().min(1).max(525600),
    nextAt: z.coerce.date().optional(),
    isActive: z.boolean().optional().default(true),
  });
  const reminderPatchSchema = reminderSchema.partial().extend({
    message: z.string().trim().max(500).optional(),
    isActive: z.boolean().optional(),
  });
  app.get("/api/admin/reminders", ...A, async (_req, res) =>
    res.json({ success: true, data: await Reminder.find().sort({ nextAt: 1 }) }));
  app.post("/api/admin/reminders", ...A, async (req, res) => {
    const parsed = reminderSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0].message });
    const d = parsed.data;
    const reminder = await Reminder.create({
      ...d, nextAt: d.nextAt || new Date(Date.now() + d.intervalMinutes * 60_000),
    });
    res.status(201).json({ success: true, data: reminder });
  });
  app.patch("/api/admin/reminders/:id", ...A, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Reminder not found" });
    const parsed = reminderPatchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0].message });
    const reminder = await Reminder.findByIdAndUpdate(req.params.id, parsed.data, { new: true, runValidators: true });
    if (!reminder) return res.status(404).json({ success: false, message: "Reminder not found" });
    res.json({ success: true, data: reminder });
  });
  app.delete("/api/admin/reminders/:id", ...A, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Reminder not found" });
    const reminder = await Reminder.findByIdAndDelete(req.params.id);
    if (!reminder) return res.status(404).json({ success: false, message: "Reminder not found" });
    res.json({ success: true, message: "Reminder deleted" });
  });
  // Fire now: creates an admin Notification and advances nextAt by the interval.
  app.post("/api/admin/reminders/:id/fire", ...A, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Reminder not found" });
    const reminder: any = await Reminder.findById(req.params.id);
    if (!reminder) return res.status(404).json({ success: false, message: "Reminder not found" });
    const now = new Date();
    const notification = await Notification.create({
      audience: "admin", title: reminder.title, message: reminder.message, type: "reminder",
    });
    // King: reminder also on WhatsApp + push.
    await alertAdminEverywhere("reminder", `⏰ ${reminder.title}`, reminder.message || "রিমাইন্ডার", "/reminders");
    reminder.lastFiredAt = now;
    reminder.nextAt = new Date(now.getTime() + reminder.intervalMinutes * 60_000);
    await reminder.save();
    res.json({ success: true, data: reminder, notification });
  });
  app.get("/api/admin/stats", auth, adminOnly, blockOperator("Dashboard"), async (req, res) => {
    const days = Number(req.query.days) || 30;
    const since = new Date(Date.now() - days * 86400_000);
    const orders: any[] = await Order.find({ createdAt: { $gte: since }, status: { $ne: "Cancelled" } });
    const revenue = orders.reduce((s, o) => s + o.total, 0);
    const cogs = orders.reduce((s, o) => s + o.items.reduce((x: number, i: any) => x + (i.purchasePrice || 0) * i.quantity, 0), 0);
    const refunds = orders.filter(o => o.status === "Refunded").reduce((s, o) => s + o.total, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayOrders = orders.filter(o => o.createdAt >= today);
    const products: any[] = await Product.find();
    const salesByDay: Record<string, number> = {};
    orders.forEach(o => { const d = o.createdAt.toISOString().slice(0, 10); salesByDay[d] = (salesByDay[d] || 0) + o.total; });
    const categorySales = await Order.aggregate([
      { $match: { createdAt: { $gte: since }, status: { $ne: "Cancelled" } } },
      { $unwind: "$items" },
      { $lookup: { from: "products", localField: "items.product", foreignField: "_id", as: "p" } },
      { $unwind: "$p" },
      { $lookup: { from: "categories", localField: "p.category", foreignField: "_id", as: "c" } },
      { $unwind: "$c" },
      { $group: { _id: "$c.name", sales: { $sum: { $multiply: ["$items.price", "$items.quantity"] } }, qty: { $sum: "$items.quantity" } } },
      { $sort: { sales: -1 } },
    ]);
    const paymentDist = await Order.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: "$paymentMethod", value: { $sum: "$total" }, count: { $sum: 1 } } },
    ]);
    const isOperator = req.user?.role === "operator";
    res.json({
      success: true, data: {
        // Operator is blocked above (no Dashboard); keep figures guarded anyway.
        totalSales: isOperator ? 0 : revenue, todaySales: isOperator ? 0 : todayOrders.reduce((s, o) => s + o.total, 0),
        totalOrders: orders.length, pendingOrders: orders.filter(o => o.status === "Pending").length,
        completedOrders: orders.filter(o => o.status === "Delivered").length,
        productsSold: orders.reduce((s, o) => s + o.items.reduce((x: number, i: any) => x + i.quantity, 0), 0),
        totalProducts: products.length,
        lowStock: products.filter(p => availableStock(p) > 0 && availableStock(p) <= p.lowStockThreshold).length,
        outOfStock: products.filter(p => availableStock(p) === 0).length,
        grossProfit: isOperator ? 0 : revenue - cogs, refundAmount: isOperator ? 0 : refunds,
        salesChart: isOperator ? [] : Object.entries(salesByDay).sort().map(([date, sales]) => ({ date, sales })),
        categorySales: isOperator ? [] : categorySales.map((c: any) => ({ name: c._id, sales: c.sales, qty: c.qty })),
        paymentDist: isOperator ? [] : paymentDist.map((p: any) => ({ name: p._id, value: p.value, count: p.count })),
        topProducts: [...products].sort((a, b) => b.soldCount - a.soldCount).slice(0, 10).map(p => ({ name: p.name, sold: p.soldCount, stock: availableStock(p) })),
        inventoryChart: [...products].sort((a, b) => availableStock(a) - availableStock(b)).slice(0, 12).map(p => ({
          name: p.name.length > 22 ? p.name.slice(0, 22) + "…" : p.name,
          available: availableStock(p), reserved: p.reservedStock || 0, physical: p.physicalStock || 0,
          sold: p.soldCount || 0,
          stockPercent: p.physicalStock ? Math.round(availableStock(p) / p.physicalStock * 1000) / 10 : 0,
          low: availableStock(p) <= (p.lowStockThreshold || 5),
        })),
        stockFlowChart: await (async () => {
          const txs: any[] = await InventoryTx.find({ createdAt: { $gte: since } }).sort({ createdAt: 1 });
          const byDay: Record<string, any> = {};
          for (const tx of txs) {
            const d = tx.createdAt.toISOString().slice(0, 10);
            byDay[d] = byDay[d] || { date: d, stockIn: 0, stockOut: 0, sold: 0 };
            if (["StockIn", "Return"].includes(tx.type)) byDay[d].stockIn += tx.quantity || 0;
            else if (tx.type === "Sale") byDay[d].sold += tx.quantity || 0;
            else if (["StockOut", "Damaged"].includes(tx.type)) byDay[d].stockOut += tx.quantity || 0;
          }
          return Object.values(byDay);
        })(),
        paymentSummary: isOperator
          ? { total: 0, paid: 0, due: 0, unpaid: 0, paidPercent: 0, duePercent: 0, unpaidPercent: 0, paidOrders: 0, dueOrders: 0, unpaidOrders: 0 }
          : (() => {
          const paid = orders.reduce((a, o) => a + paymentAmounts(o).paidAmount, 0);
          const due = orders.filter(o => o.paymentStatus === "Due").reduce((a, o) => a + paymentAmounts(o).dueAmount, 0);
          const unpaid = orders.filter(o => ["Unpaid", "Pending"].includes(o.paymentStatus)).reduce((a, o) => a + paymentAmounts(o).dueAmount, 0);
          const total = paid + due + unpaid;
          const pct = (v: number) => total ? Math.round(v / total * 1000) / 10 : 0;
          return { total, paid, due, unpaid, paidPercent: pct(paid), duePercent: pct(due), unpaidPercent: pct(unpaid),
            paidOrders: orders.filter(o => o.paymentStatus === "Paid").length,
            dueOrders: orders.filter(o => o.paymentStatus === "Due").length,
            unpaidOrders: orders.filter(o => ["Unpaid", "Pending"].includes(o.paymentStatus)).length };
        })(),
      },
    });
  });

  app.get("/api/admin/products", ...A, async (req, res) => {
    const q: any = {};
    if (req.query.search) q.name = { $regex: escapeRegex(req.query.search), $options: "i" };
    const data = await Product.find(q).populate("category brand", "name slug").sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, data: data.map((p: any) => ({ ...p.toObject(), availableStock: availableStock(p) })) });
  });
  app.post("/api/admin/products", ...A, async (req, res) => {
    const b = { ...req.body }; delete b.reservedStock; delete b.soldCount; delete b.rating; delete b.reviewCount;
    if (!b.name || !(Number(b.price) > 0)) return res.status(400).json({ success: false, message: "Name and valid price required" });
    b.slug = slugify(b.name) + "-" + crypto.randomInt(1000, 9999);
    const p: any = await Product.create(b);
    logActivity(req, "product-create", p.name);
    if (b.physicalStock) await InventoryTx.create({ product: p._id, type: "StockIn", quantity: b.physicalStock, by: req.user._id });
    if (p.isActive !== false)
      await notifyCustomers(
        `🆕 নতুন প্রোডাক্ট: ${p.name} / 🆕 New product: ${p.name}`,
        `${p.name} এখন Firoza Super Shop-এ পাওয়া যাচ্ছে মাত্র ৳${effectivePrice(p)} দামে! / ${p.name} is now available at Firoza Super Shop for only ৳${effectivePrice(p)}!`,
        "new-product");
    res.status(201).json({ success: true, data: p });
  });
  app.patch("/api/admin/products/:id", ...A, async (req, res) => {
    const before: any = mongoose.isValidObjectId(req.params.id) ? await Product.findById(req.params.id) : null;
    if (!before) return res.status(404).json({ success: false, message: "Product not found" });
    const allowed = ["name","description","category","brand","images","unit","packageSize","purchasePrice","price","discountPrice","physicalStock","lowStockThreshold","sku","barcode","tags","isImported","isFlashSale","isBestSeller","isActive"];
    const patch: any = {}; for (const k of allowed) if (k in (req.body || {})) patch[k] = req.body[k];
    if (patch.physicalStock !== undefined) patch.physicalStock = Math.max(Number(before.reservedStock || 0), Number(patch.physicalStock) || 0);
    const p: any = await Product.findByIdAndUpdate(req.params.id, patch, { new: true, runValidators: true });
    logActivity(req, "product-update", `${before.name}: ${Object.keys(patch).join(",")}`);
    if (p && p.isActive !== false) {
      const oldPrice = before.price, newPrice = p.price;
      const oldDiscount = before.discountPrice || 0, newDiscount = p.discountPrice || 0;
      const hasDiscount = newDiscount > 0 && newDiscount < newPrice;
      const discountNewOrLowered = hasDiscount && (oldDiscount <= 0 || newDiscount < oldDiscount);
      const priceLowered = newPrice < oldPrice;
      if (discountNewOrLowered || priceLowered) {
        const nowPrice = hasDiscount ? newDiscount : newPrice;
        const beforePrice = discountNewOrLowered ? newPrice : oldPrice;
        await notifyCustomers(
          `🔥 অফার: ${p.name} এখন ৳${nowPrice} (আগে ৳${beforePrice}) / 🔥 Offer: ${p.name} now ৳${nowPrice} (was ৳${beforePrice})`,
          `${p.name} এখন মাত্র ৳${nowPrice} (আগে ৳${beforePrice})। অফার শেষ হওয়ার আগেই অর্ডার করুন! / ${p.name} now only ৳${nowPrice} (was ৳${beforePrice}). Order before the offer ends!`,
          "offer");
      }
    }
    res.json({ success: true, data: p });
  });
  app.delete("/api/admin/products/:id", auth, adminOrOperator, async (req, res) => {
    const gone: any = await Product.findByIdAndUpdate(req.params.id, { isActive: false });
    logActivity(req, "product-deactivate", gone?.name || req.params.id);
    res.json({ success: true, message: "Product deactivated" });
  });
  app.post("/api/admin/products/:id/stock", ...A, async (req, res) => {
    const { type, quantity, note } = req.body || {};
    const qty = Math.abs(Number(quantity) || 0);
    if (!qty) return res.status(400).json({ success: false, message: "Quantity required" });
    const inc: any = {};
    if (type === "StockIn") inc.physicalStock = qty;
    else if (type === "StockOut") inc.physicalStock = -qty;
    else if (type === "Damaged") { inc.physicalStock = -qty; inc.damagedStock = qty; }
    else if (type === "Adjustment") inc.physicalStock = Number(quantity);
    else return res.status(400).json({ success: false, message: "Invalid stock type" });
    const p: any = await Product.findByIdAndUpdate(req.params.id, { $inc: inc }, { new: true });
    if (!p) return res.status(404).json({ success: false, message: "Product not found" });
    const floor = Math.max(0, Number(p.reservedStock || 0));
    if (p.physicalStock < floor) { await Product.findByIdAndUpdate(p._id, { physicalStock: floor }); p.physicalStock = floor; }
    await InventoryTx.create({ product: p._id, type, quantity: qty, note, by: req.user._id });
    logActivity(req, "stock-change", `${p.name}: ${type} ${qty}`);
    await notifyStockLevel(p._id);
    res.json({ success: true, data: { ...p.toObject(), availableStock: availableStock(p) } });
  });
  app.get("/api/admin/inventory", ...A, async (_req, res) => {
    const data = await InventoryTx.find().populate("product", "name sku").sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, data });
  });

  const sanitizeCoupon = (b: any) => {
    if (b.isSpecial !== undefined) b.isSpecial = !!b.isSpecial;
    if (b.discountValue !== undefined) b.discountValue = Math.max(0, Math.min(b.discountType === "percent" ? 100 : 1000000, Number(b.discountValue) || 0));
    if (b.minOrder !== undefined) b.minOrder = Math.max(0, Number(b.minOrder) || 0);
    if (b.usageLimit !== undefined) b.usageLimit = Math.max(0, Math.floor(Number(b.usageLimit) || 0));
    if (Array.isArray(b.products)) {
      b.products = [...new Set(b.products.map(String).filter((x: string) => mongoose.isValidObjectId(x)))].slice(0, 100);
      // King: admin adds product coupon -> customer sees it and click applies.
      // Saving with products publishes it (active+visible); the toggle
      // buttons PATCH without products, so deliberate off/hide still works.
      if (b.products.length) { b.isVisible = true; b.isActive = true; }
    } else delete b.products;
    return b;
  };
  // King: same product maximum 1 coupon; already-discounted product gets no coupon.
  async function validateCouponProducts(b: any, excludeId?: string) {
    if (!Array.isArray(b.products) || !b.products.length) return;
    const prods: any[] = await Product.find({ _id: { $in: b.products } }).select("name price discountPrice").lean();
    const discounted = prods.filter(isDiscounted);
    if (discounted.length)
      throw Object.assign(new Error(`"${discounted.map(p => p.name).join(", ")}" — এই পণ্যে ইতিমধ্যে ছাড় আছে, কুপন দেওয়া যাবে না / Already discounted — coupon cannot be added`), { status: 400 });
    const clash: any = await Coupon.findOne({ products: { $in: b.products },
      ...(excludeId ? { _id: { $ne: excludeId } } : {}) }).select("code products").lean();
    if (clash) {
      const names = prods.filter(p => (clash.products || []).map(String).includes(String(p._id))).map(p => p.name);
      throw Object.assign(new Error(`"${names.join(", ")}" — এই পণ্যে ইতিমধ্যে "${clash.code}" কুপন আছে। এক পণ্যে সর্বোচ্চ ১টি কুপন / Already has coupon "${clash.code}" — maximum 1 coupon per product`), { status: 400 });
    }
  }
  app.get("/api/admin/coupons", ...A, blockOperator("Coupon"), async (_req, res) =>
    res.json({ success: true, data: await Coupon.find().populate("products", "name price discountPrice").sort({ createdAt: -1 }) }));
  for (const [path, Model] of [["categories", Category], ["brands", Brand], ["coupons", Coupon], ["suppliers", Supplier]] as const) {
    if (path !== "coupons")
      app.get(`/api/admin/${path}`, ...A, async (_req, res) => res.json({ success: true, data: await (Model as any).find().sort({ createdAt: -1 }) }));
    app.post(`/api/admin/${path}`, ...A, ...(path === "coupons" ? [blockOperator("Coupon")] : []), async (req, res) => {
      const b = { ...req.body }; delete b.usedCount; delete b.usedBy; delete b.usedByPhones;
      if (path === "coupons") { sanitizeCoupon(b); await validateCouponProducts(b); }
      if ((path === "categories" || path === "brands") && b.name && !b.slug) b.slug = slugify(b.name);
      const created = await (Model as any).create(b);
      logActivity(req, `${path}-create`, created.name || created.code || String(created._id));
      res.status(201).json({ success: true, data: created });
    });
    app.patch(`/api/admin/${path}/:id`, ...A, ...(path === "coupons" ? [blockOperator("Coupon")] : []), async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Not found" });
      const b = { ...(req.body || {}) }; delete b.usedCount; delete b.usedBy; delete b.usedByPhones; delete b._id;
      if (path === "coupons") { sanitizeCoupon(b); await validateCouponProducts(b, req.params.id); }
      const d = await (Model as any).findByIdAndUpdate(req.params.id, b, { new: true, runValidators: true });
      if (!d) return res.status(404).json({ success: false, message: "Not found" });
      logActivity(req, `${path}-update`, d.name || d.code || String(d._id));
      res.json({ success: true, data: d });
    });
    app.delete(`/api/admin/${path}/:id`, auth, adminOrOperator, ...(path === "coupons" ? [blockOperator("Coupon")] : []), async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id))
        return res.status(404).json({ success: false, message: "Not found" });
      // King: coupon delete means permanently gone (dustbin), not just off.
      if (path === "coupons") {
        const gone = await Coupon.findByIdAndDelete(req.params.id);
        if (!gone) return res.status(404).json({ success: false, message: "Coupon not found" });
        logActivity(req, "coupons-delete", gone.code);
        return res.json({ success: true, message: "কুপন একদম মুছে ফেলা হয়েছে / Coupon permanently deleted", data: { code: gone.code } });
      }
      await (Model as any).findByIdAndUpdate(req.params.id, { isActive: false }).catch(() => null);
      res.json({ success: true, message: "Deactivated" });
    });
  }

  app.get("/api/admin/orders", ...A, async (req, res) => {
    const q: any = {};
    if (req.query.status) q.status = req.query.status;
    if (req.query.search) q.orderNumber = { $regex: escapeRegex(req.query.search), $options: "i" };
    const rows: any[] = await Order.find(q).populate("user", "name email phone").sort({ createdAt: -1 }).limit(200);
    const data = rows.map((o: any) => {
      const obj = o.toObject();
      obj.customerKey = o.user ? String(o.user._id || o.user)
        : guestCustomerKey(o.guestPhone || o.address?.phone, o.address?.email, o.orderNumber);
      return obj;
    });
    const out: any = forOperator(req, data);
    // King (2026-12-22, corrected): operator call button in ANY order
    // state — Pending/Shipped/Delivered/Cancelled, Paid/Unpaid/Due alike.
    // Displayed phone/email stay masked ****; only callPhone (used solely
    // by the tel: call button) carries the number so the SIM dialer works
    // offline once the list has loaded.
    if (req.user?.role === "operator") {
      out.forEach((row: any, i: number) => {
        const src: any = data[i];
        const phone = normalizePhone(src.address?.phone || src.guestPhone || src.user?.phone || "");
        if (/^01[3-9]\d{8}$/.test(phone)) row.callPhone = phone;
      });
    }
    res.json({ success: true, data: out });
  });
  // Operator call tap (King): audit + admin alert every time, in any
  // order/payment state. Queued offline audits are recorded too.
  // Admin/manager may call any time, no alert.
  app.post("/api/admin/orders/:id/call", auth, operatorAllowed, async (req, res) => {
    const o: any = mongoose.isValidObjectId(req.params.id)
      ? await Order.findById(req.params.id).populate("user", "name email phone") : null;
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    const phone = normalizePhone(o.address?.phone || o.guestPhone || o.user?.phone || "");
    if (!/^01[3-9]\d{8}$/.test(phone))
      return res.status(404).json({ success: false, message: "কাস্টমারের মোবাইল নম্বর নেই / Customer mobile number not available" });
    const isOperator = req.user?.role === "operator";
    const queued = req.body?.queued === true;
    if (isOperator) {
      const who = req.user;
      const atMsRaw = Number(req.body?.at) || Date.now();
      const atMs = atMsRaw > 0 && atMsRaw <= Date.now() + 60_000 ? atMsRaw : Date.now();
      const when = new Date(atMs).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })
        + (queued && Date.now() - atMs > 60_000 ? " (offline queue থেকে এসেছে / delivered from offline queue)" : "");
      const opPhones = [...new Set([who.phone, ...(who.phones || [])].filter(Boolean))].join(", ");
      const custName = o.user?.name || o.guestName || o.address?.fullName || "Customer";
      // Customer number stays masked in the alert/log; admin already has it clear.
      const message = `অপারেটর ${who.name || ""} (${who.email || ""}${opPhones ? ` • 📱 ${opPhones}` : ""}) অর্ডার ${o.orderNumber}-এর কাস্টমার ${custName} (${maskPhone(phone)})-কে কল করেছেন • ${when} / Operator ${who.name || ""} (${who.email || ""}) called customer ${custName} (${maskPhone(phone)}) for order ${o.orderNumber} • ${when}`;
      logActivity(req, "operator-call", `${o.orderNumber}: ${custName} ${maskPhone(phone)}`);
      await Notification.create({ audience: "admin", adminOnly: true,
        title: "📞 অপারেটর কাস্টমারকে কল করেছেন / Operator called customer", message, type: "operator-call" });
      await Promise.allSettled([
        sendAdminPush({ title: "📞 অপারেটর কাস্টমারকে কল করেছেন / Operator called customer", body: message, url: "/orders", tag: "firoza-operator-call" }),
        (async () => {
          const recipients = await adminEmails().catch(() => [] as string[]);
          await Promise.allSettled(recipients.map(to => sendMail(to,
            "📞 অপারেটর কাস্টমারকে কল করেছেন / Operator called customer — Firoza Super Shop",
            `<div style="font-family:Arial,sans-serif;padding:20px"><h2>📞 অপারেটর কাস্টমারকে কল করেছেন / Operator called customer</h2><p>${esc(message)}</p><p>Admin panel: https://firoza-super-shop-admin.onrender.com/orders</p></div>`,
            `${message}\nAdmin: https://firoza-super-shop-admin.onrender.com/orders`,
            { type: "operator-call", orderNumber: o.orderNumber })));
        })(),
      ]);
    }
    const reveal = true; // King: call allowed in any state
    res.json({ success: true, data: { reported: isOperator, orderNumber: o.orderNumber,
      customerName: o.user?.name || o.guestName || o.address?.fullName || "",
      phone: reveal ? phone : null } });
  });
  app.patch("/api/admin/orders/:id/status", ...A, async (req, res) => {
    const { status, note } = req.body || {};
    if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ success: false, message: "Invalid status" });
    const o: any = mongoose.isValidObjectId(req.params.id) ? await Order.findById(req.params.id) : null;
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    const CHAIN = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "Delivered"];
    const ci = CHAIN.indexOf(o.status), ni = CHAIN.indexOf(status);
    const allowed = status === o.status
      || (ci >= 0 && ni > ci) // forward along fulfilment chain (admin may skip steps)
      || (status === "Cancelled" && ci >= 0 && o.status !== "Delivered")
      || (["ReturnRequested", "Returned", "Refunded"].includes(status) && ["Delivered", "ReturnRequested", "Returned"].includes(o.status));
    if (!allowed)
      return res.status(400).json({ success: false, message: `অর্ডার ${o.status} থেকে ${status} করা যাবে না / Invalid status change ${o.status} -> ${status}` });
    if (status === "Cancelled") { await releaseOrderStock(o); await releaseCoupon(o); }
    if (status === "Delivered" && o.stockReserved) {
      for (const i of o.items) {
        await Product.findByIdAndUpdate(i.product, { $inc: { physicalStock: -i.quantity, reservedStock: -i.quantity, soldCount: i.quantity } });
        await InventoryTx.create({ product: i.product, type: "Sale", quantity: i.quantity, orderNumber: o.orderNumber, by: req.user._id });
      }
      o.stockReserved = false;
      if (o.paymentMethod === "COD" && o.paymentStatus !== "Due") { o.paymentStatus = "Paid"; o.paidAmount = o.total; o.dueAmount = 0; o.paymentHistory.push({ status: "Paid", paidAmount: o.total, dueAmount: 0, note: "COD delivered" }); }
      for (const i of o.items) await notifyStockLevel(i.product);
    }
    if (status === "Refunded") o.paymentStatus = "Refunded";
    const prevStatus = o.status;
    o.status = status; o.statusHistory.push({ status, note }); await o.save();
    if (status !== prevStatus) logActivity(req, "order-status", `${o.orderNumber}: ${prevStatus} -> ${status}`);
    if (o.user) await Notification.create({ user: o.user, audience: "customer", title: "অর্ডারের খবর / Order update", message: `${o.orderNumber}: ${status}`, type: "order" });
    // King anti-theft: delivered/cancelled -> automatic admin email (+ customer slip).
    if (status !== prevStatus && ["Delivered", "Cancelled"].includes(status))
      await Promise.allSettled([
        emailAdminOrder(o, status.toLowerCase(), req.user),
        emailCustomerSlip(o, status === "Delivered" ? "delivered" : "cancelled"),
      ]);
    res.json({ success: true, data: forOperator(req, o) });
  });
  app.patch("/api/admin/orders/:id/payment", auth, operatorAllowed, async (req, res) => {
    const status = String(req.body?.paymentStatus || "");
    if (!["Unpaid", "Due", "Pending", "Paid", "Failed", "Refunded"].includes(status))
      return res.status(400).json({ success: false, message: "Select Due or Paid" });
    const o: any = await Order.findById(req.params.id);
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    const total = Number(o.total || 0);
    let paid = status === "Paid" ? total : Number(req.body?.paidAmount ?? o.paidAmount ?? 0);
    if (!Number.isFinite(paid) || paid < 0 || paid > total) return res.status(400).json({ success: false, message: "Paid amount must be between 0 and order total" });
    if (status === "Unpaid" || status === "Pending") paid = 0;
    o.paymentStatus = status; o.paidAmount = paid; o.dueAmount = total - paid;
    if (req.body?.transactionId) o.transactionId = req.body.transactionId;
    o.paymentHistory.push({ status, paidAmount: paid, dueAmount: total - paid, note: req.body?.note });
    await o.save();
    logActivity(req, "order-payment", `${o.orderNumber}: ${status} paid=${paid} due=${total - paid}`);
    if (o.user) await Notification.create({ user: o.user, audience: "customer", title: status === "Paid" ? "পেমেন্ট সম্পন্ন / Paid" : status === "Due" ? "বাকি আছে / Due" : "Payment update", message: `${o.orderNumber}: ${status} — Paid ৳${paid}, Due ৳${total - paid}. Slip available in My Orders.`, type: "payment" });
    // King: paid/unpaid change -> updated slip email to customer + admin audit copy.
    await Promise.allSettled([emailCustomerSlip(o, "payment"), emailAdminOrder(o, `payment ${status}`, req.user)]);
    res.json({ success: true, data: forOperator(req, publicOrder(o)), slip: forOperator(req, slipData(o)) });
  });
  app.get("/api/admin/orders/:id/slip", ...A, async (req, res) => {
    const o = await Order.findById(req.params.id);
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    res.json({ success: true, data: forOperator(req, slipData(o)) });
  });

  // ---------- OPERATOR accounts (King) ----------
  // Operator logs in with own email, works orders/products/stock/reminders,
  // but has NO accounts/statement/ledger/customers/payment/settings access
  // (managerOnly guards above). Only super admin creates/removes operators.
  // King: operator multiple numbers. Admin can add/update/delete numbers;
  // operator can only ADD own number, never delete (no operator delete route).
  const cleanPhones = (raw: any): string[] | null => {
    const list = Array.isArray(raw) ? raw : String(raw || "").split(/[,;\s]+/);
    const out: string[] = [];
    for (const item of list) {
      if (!String(item || "").trim()) continue;
      const p = normalizePhone(item);
      if (!/^01[3-9]\d{8}$/.test(p)) return null;
      if (!out.includes(p)) out.push(p);
    }
    return out.slice(0, 5);
  };
  const operatorPhones = (u: any) => [...new Set([u.phone, ...(u.phones || [])].filter(Boolean))];
  const operatorView = (u: any) => ({ id: String(u._id), name: u.name, email: u.email || "",
    phone: operatorPhones(u)[0] || "", phones: operatorPhones(u), avatar: u.avatar || "",
    role: u.role, isBlocked: !!u.isBlocked, createdAt: u.createdAt });
  app.get("/api/admin/operators", auth, superAdmin, async (_req, res) => {
    const data = await User.find({ role: "operator" }).sort({ createdAt: -1 });
    res.json({ success: true, data: data.map(operatorView) });
  });
  app.post("/api/admin/operators", auth, superAdmin, async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (name.length < 2) return res.status(400).json({ success: false, message: "অপারেটরের নাম দিন / Operator name required" });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: "সঠিক ইমেইল দিন / Valid email required" });
    if (password.length < 6) return res.status(400).json({ success: false, message: "পাসওয়ার্ড কমপক্ষে ৬ অক্ষর / Password min 6 characters" });
    if (await User.findOne({ email })) return res.status(409).json({ success: false, message: "এই ইমেইলে অ্যাকাউন্ট আছে / Email already registered" });
    const phones = cleanPhones(req.body?.phones ?? req.body?.phone ?? []);
    if (!phones) return res.status(400).json({ success: false, message: "সঠিক মোবাইল নম্বর দিন (01 দিয়ে ১১ সংখ্যা) / Valid mobile number required (11 digits starting 01)" });
    const u = await User.create({ name, email, phones, passwordHash: await bcrypt.hash(password, 10), role: "operator", emailVerified: true });
    logActivity(req, "operator-create", `${name} (${email})`);
    res.status(201).json({ success: true, data: operatorView(u) });
  });
  app.patch("/api/admin/operators/:id/block", auth, superAdmin, async (req, res) => {
    const u: any = mongoose.isValidObjectId(req.params.id) ? await User.findOne({ _id: req.params.id, role: "operator" }) : null;
    if (!u) return res.status(404).json({ success: false, message: "Operator not found" });
    u.isBlocked = !!req.body?.blocked;
    if (u.isBlocked) u.tokenVersion = (u.tokenVersion || 0) + 1; // unblock must not revive old session
    await u.save();
    logActivity(req, u.isBlocked ? "operator-block" : "operator-unblock", `${u.name} (${u.email})`);
    res.json({ success: true, data: operatorView(u) });
  });
  // Admin updates operator numbers (add / change / delete by saving the list).
  app.patch("/api/admin/operators/:id/phones", auth, superAdmin, async (req, res) => {
    const u: any = mongoose.isValidObjectId(req.params.id) ? await User.findOne({ _id: req.params.id, role: "operator" }) : null;
    if (!u) return res.status(404).json({ success: false, message: "Operator not found" });
    const phones = cleanPhones(req.body?.phones ?? []);
    if (!phones) return res.status(400).json({ success: false, message: "সঠিক মোবাইল নম্বর দিন (01 দিয়ে ১১ সংখ্যা) / Valid mobile number required (11 digits starting 01)" });
    u.phones = phones; u.phone = undefined; await u.save();
    logActivity(req, "operator-phones", `${u.name} (${u.email}): ${phones.join(", ")}`);
    res.json({ success: true, data: operatorView(u) });
  });
  // Admin edits operator name/email/password/numbers (King: operator
  // cannot change own name/email/password — only admin can, from the
  // dedicated Operator Control page).
  app.patch("/api/admin/operators/:id", auth, superAdmin, async (req, res) => {
    const u: any = mongoose.isValidObjectId(req.params.id) ? await User.findOne({ _id: req.params.id, role: "operator" }) : null;
    if (!u) return res.status(404).json({ success: false, message: "Operator not found" });
    if (req.body?.name !== undefined) {
      const name = String(req.body.name || "").trim();
      if (name.length < 2) return res.status(400).json({ success: false, message: "অপারেটরের নাম দিন / Operator name required" });
      u.name = name;
    }
    if (req.body?.email !== undefined) {
      const email = String(req.body.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: "সঠিক ইমেইল দিন / Valid email required" });
      const clash: any = await User.findOne({ email });
      if (clash && String(clash._id) !== String(u._id))
        return res.status(409).json({ success: false, message: "এই ইমেইলে অ্যাকাউন্ট আছে / Email already registered" });
      u.email = email;
    }
    if (req.body?.password) {
      const password = String(req.body.password);
      if (password.length < 6) return res.status(400).json({ success: false, message: "পাসওয়ার্ড কমপক্ষে ৬ অক্ষর / Password min 6 characters" });
      u.passwordHash = await bcrypt.hash(password, 10);
      u.tokenVersion = (u.tokenVersion || 0) + 1; // old operator session dies
    }
    if (req.body?.phones !== undefined) {
      const phones = cleanPhones(req.body.phones);
      if (!phones) return res.status(400).json({ success: false, message: "সঠিক মোবাইল নম্বর দিন (01 দিয়ে ১১ সংখ্যা) / Valid mobile number required (11 digits starting 01)" });
      u.phones = phones; u.phone = undefined;
    }
    await u.save();
    logActivity(req, "operator-edit", `${u.name} (${u.email})`);
    res.json({ success: true, data: operatorView(u) });
  });
  // Operator adds own number only — deliberately NO operator delete/update route.
  app.post("/api/admin/operator/phones", auth, async (req, res) => {
    if (req.user.role !== "operator")
      return res.status(403).json({ success: false, message: "Operator access required" });
    const phones = cleanPhones([req.body?.phone]);
    if (!phones?.length) return res.status(400).json({ success: false, message: "সঠিক মোবাইল নম্বর দিন (01 দিয়ে ১১ সংখ্যা) / Valid mobile number required (11 digits starting 01)" });
    const current = operatorPhones(req.user);
    if (!current.includes(phones[0])) {
      if (current.length >= 5) return res.status(400).json({ success: false, message: "সর্বোচ্চ ৫টি নম্বর / Maximum 5 numbers" });
      req.user.phones = [...current, phones[0]]; req.user.phone = undefined; await req.user.save();
      logActivity(req, "operator-phone-add", phones[0]);
    }
    res.json({ success: true, data: operatorView(req.user) });
  });
  app.delete("/api/admin/operators/:id", auth, superAdmin, async (req, res) => {
    const u: any = mongoose.isValidObjectId(req.params.id) ? await User.findOne({ _id: req.params.id, role: "operator" }) : null;
    if (!u) return res.status(404).json({ success: false, message: "Operator not found" });
    logActivity(req, "operator-delete", `${u.name} (${u.email})`);
    await u.deleteOne();
    res.json({ success: true, message: "Operator removed" });
  });

  // Customer ledger (King): ALL customers — registered email customers
  // (even with no order yet) + guest customers — paid/due/unpaid + %.
  // A guest order with the same phone/email as a registered customer
  // merges into that customer instead of showing twice.
  app.get("/api/admin/ledger", auth, operatorAllowed, async (req, res) => {
    const [users, orders]: any[] = await Promise.all([
      User.find({ role: "customer" }).sort({ createdAt: -1 }).limit(1000),
      Order.find({ status: { $ne: "Cancelled" } }).populate("user", "name email phone avatar").sort({ createdAt: -1 }).limit(2000),
    ]);
    const map = new Map<string, any>();
    const byPhone = new Map<string, string>(), byEmail = new Map<string, string>();
    const blank = (base: any) => ({ orders: 0, total: 0, paid: 0, due: 0, unpaid: 0,
      paidOrders: 0, dueOrders: 0, unpaidOrders: 0, lastOrderAt: null, ...base });
    for (const u of users) {
      const phone = normalizeBdPhone(u.phone) || u.phone || "";
      const key = String(u._id);
      const profileAddr = u.addresses?.find((a: any) => a.isDefault) || u.addresses?.[0] || {};
      map.set(key, blank({ key, name: u.name || "Customer", phone, email: u.email || "",
        avatar: u.avatar || "", isGuest: false, registeredAt: u.createdAt,
        area: profileAddr.area || "", address: [profileAddr.details || profileAddr.address, profileAddr.house, profileAddr.road, profileAddr.flat].filter(Boolean).join(", ") }));
      if (phone) byPhone.set(phone, key);
      if (u.email) byEmail.set(String(u.email).toLowerCase(), key);
    }
    for (const o of orders) {
      const phone = normalizeBdPhone(o.guestPhone) || normalizeBdPhone(o.address?.phone) || normalizeBdPhone(o.user?.phone) || "";
      const email = String(o.user?.email || o.address?.email || o.guestEmail || "").toLowerCase();
      let key = o.user ? String(o.user._id)
        : (phone && byPhone.get(phone)) || (email && byEmail.get(email))
          || guestCustomerKey(phone, email, o.orderNumber);
      if (!map.has(key)) {
        map.set(key, blank({ key, name: o.guestName || o.address?.fullName || "Guest Customer",
          phone, email, avatar: "", isGuest: true, registeredAt: null,
          area: o.address?.area || "", address: [o.address?.details || o.address?.address, o.address?.house, o.address?.road, o.address?.flat].filter(Boolean).join(", ") }));
        if (phone) byPhone.set(phone, key);
        if (email) byEmail.set(email, key);
      }
      const c = map.get(key); const amt = paymentAmounts(o);
      if (!c.phone && phone) c.phone = phone;
      if (!c.email && email) c.email = email;
      if (!c.area && o.address?.area) c.area = o.address.area;
      if (!c.address) c.address = [o.address?.details || o.address?.address, o.address?.house, o.address?.road, o.address?.flat].filter(Boolean).join(", ");
      if (!c.lastOrderAt) c.lastOrderAt = o.createdAt;
      c.orders++; c.total += o.total; c.paid += amt.paidAmount;
      if (o.paymentStatus === "Due") { c.due += amt.dueAmount; c.dueOrders++; }
      else if (["Unpaid", "Pending"].includes(o.paymentStatus)) { c.unpaid += amt.dueAmount; c.unpaidOrders++; }
      if (o.paymentStatus === "Paid") c.paidOrders++;
    }
    const customers = [...map.values()].map(c => ({
      ...c,
      paidPercent: c.total ? Math.round(c.paid / c.total * 1000) / 10 : 0,
      duePercent: c.total ? Math.round((c.due + c.unpaid) / c.total * 1000) / 10 : 0,
    })).sort((a, b) => (b.due + b.unpaid) - (a.due + a.unpaid) || b.total - a.total
      || String(a.name).localeCompare(String(b.name)));
    const totals = customers.reduce((a, c) => ({ total: a.total + c.total, paid: a.paid + c.paid, due: a.due + c.due, unpaid: a.unpaid + c.unpaid, orders: a.orders + c.orders }), { total: 0, paid: 0, due: 0, unpaid: 0, orders: 0 });
    const pct = (v: number) => totals.total ? Math.round(v / totals.total * 1000) / 10 : 0;
    res.json({ success: true, data: forOperator(req, { customers, totals: { ...totals, customers: customers.length,
      registeredCustomers: customers.filter(c => !c.isGuest).length,
      guestCustomers: customers.filter(c => c.isGuest).length,
      paidPercent: pct(totals.paid), duePercent: pct(totals.due), unpaidPercent: pct(totals.unpaid) } }) });
  });

  // Admin customer directory + detail: everything the customer gave at
  // registration / checkout so admin can help them. Password hashes, Google
  // ids and OTPs are NEVER included (explicit field whitelist below).
  const adminCustomerProfile = (u: any) => ({
    id: String(u._id), key: String(u._id), isGuest: false,
    name: u.name || "", email: u.email || "", phone: u.phone || "",
    avatar: u.avatar || "", role: u.role,
    emailVerified: !!u.emailVerified, phoneVerified: !!u.phoneVerified,
    isBlocked: !!u.isBlocked,
    addresses: (u.addresses || []).map((a: any) => (a.toObject ? a.toObject() : a)),
    wishlistCount: (u.wishlist || []).length,
    registeredAt: u.createdAt, updatedAt: u.updatedAt,
  });
  const orderPhoneOf = (o: any) =>
    normalizeBdPhone(o.guestPhone) || normalizeBdPhone(o.address?.phone) || normalizeBdPhone(o.user?.phone) || "";
  const summarizeOrders = (orders: any[]) => {
    const { summary } = costSummary(orders);
    return {
      orders: summary.totalOrders, total: summary.totalCost,
      paid: summary.paidAmount, due: summary.dueAmount, unpaid: summary.unpaidAmount,
      paidOrders: summary.paidOrders, dueOrders: summary.dueOrders, unpaidOrders: summary.unpaidOrders,
      lastOrderAt: orders[0]?.createdAt || null,
    };
  };

  const buildAdminCustomers = async (searchRaw = "", operator = false) => {
    const search = String(searchRaw || "").trim().toLowerCase();
    const [users, orders]: any[] = await Promise.all([
      User.find({ role: "customer" }).sort({ createdAt: -1 }).limit(500),
      Order.find({}).populate("user", "name email phone avatar").sort({ createdAt: -1 }).limit(2000),
    ]);
    const byUser = new Map<string, any[]>(), guests = new Map<string, any[]>();
    for (const o of orders) {
      if (o.user) {
        const k = String(o.user._id || o.user);
        byUser.set(k, [...(byUser.get(k) || []), o]);
      } else {
        const phone = orderPhoneOf(o);
        const k = phone ? `guest-${phone}` : `guest-${o.orderNumber}`;
        guests.set(k, [...(guests.get(k) || []), o]);
      }
    }
    const registered = users.map((u: any) => {
      const own = byUser.get(String(u._id)) || [];
      const phone = normalizeBdPhone(u.phone);
      // Guest orders placed with the same mobile belong to the same person.
      const samePhoneGuest = phone ? (guests.get(`guest-${phone}`) || []) : [];
      if (phone) guests.delete(`guest-${phone}`);
      const all = [...own, ...samePhoneGuest].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
      const latestAddr = all[0]?.address || {};
      return {
        ...adminCustomerProfile(u),
        area: u.addresses?.find((a: any) => a.isDefault)?.area || u.addresses?.[0]?.area || latestAddr.area || "",
        address: [latestAddr.details || latestAddr.address, latestAddr.house, latestAddr.road, latestAddr.flat].filter(Boolean).join(", ")
          || [u.addresses?.find((a: any) => a.isDefault)?.details || u.addresses?.[0]?.details || u.addresses?.[0]?.address,
              u.addresses?.find((a: any) => a.isDefault)?.house || u.addresses?.[0]?.house,
              u.addresses?.find((a: any) => a.isDefault)?.road || u.addresses?.[0]?.road].filter(Boolean).join(", "),
        ...summarizeOrders(all),
      };
    });
    const guestRows = [...guests.entries()].map(([_internalKey, list]) => {
      const latest = list[0];
      const key = guestCustomerKey(orderPhoneOf(latest), latest.address?.email, latest.orderNumber);
      return {
        id: key, key, isGuest: true,
        name: latest.guestName || latest.address?.fullName || "Guest customer",
        email: latest.address?.email || "", phone: orderPhoneOf(latest),
        avatar: "", role: "customer", emailVerified: false, phoneVerified: false, isBlocked: false,
        addresses: list.map((o: any) => o.address).filter(Boolean),
        wishlistCount: 0, registeredAt: list[list.length - 1]?.createdAt, updatedAt: latest.createdAt,
        area: latest.address?.area || "", address: latest.address?.details || latest.address?.address || "",
        ...summarizeOrders(list),
      };
    });
    let data = [...registered, ...guestRows].sort((a, b) =>
      +new Date(b.lastOrderAt || b.registeredAt || 0) - +new Date(a.lastOrderAt || a.registeredAt || 0));
    if (search) data = data.filter(c =>
      // Operator: name/area only — searching by phone/email would let them
      // reconstruct the masked number digit by digit.
      (operator ? [c.name, c.area] : [c.name, c.email, c.phone, c.area])
        .join(" ").toLowerCase().includes(search));
    return data;
  };

  const buildAdminCustomerDetail = async (keyRaw: string) => {
    const key = String(keyRaw);
    let profile: any = null, orders: any[] = [], returns: any[] = [];
    if (mongoose.isValidObjectId(key)) {
      const u: any = await User.findOne({ _id: key, role: "customer" }).populate("wishlist", "name price discountPrice images");
      if (!u) return null;
      profile = { ...adminCustomerProfile(u), wishlist: (u.wishlist || []).map((w: any) => ({
        id: String(w._id), name: w.name, price: w.discountPrice && w.discountPrice < w.price ? w.discountPrice : w.price,
        image: w.images?.[0] || "",
      })) };
      const phone = normalizeBdPhone(u.phone);
      const all: any[] = await Order.find({}).sort({ createdAt: -1 }).limit(2000);
      orders = all.filter(o => String(o.user || "") === key || (phone && !o.user && orderPhoneOf(o) === phone));
      returns = await ReturnRequest.find({ user: u._id }).populate("order product", "orderNumber name").sort({ createdAt: -1 });
    } else if (key.startsWith("guest-")) {
      const legacyPhone = normalizeBdPhone(key.slice(6));
      const all: any[] = await Order.find({ user: null }).sort({ createdAt: -1 }).limit(2000);
      if (legacyPhone) {
        orders = all.filter(o => orderPhoneOf(o) === legacyPhone);
      } else {
        // Opaque key: find the identity it was minted for, then all its orders.
        const match = all.find(o => guestCustomerKey(orderPhoneOf(o), o.address?.email, o.orderNumber) === key);
        if (match) {
          const mp = orderPhoneOf(match), me = String(match.address?.email || "").toLowerCase();
          orders = all.filter(o => mp ? orderPhoneOf(o) === mp
            : me && String(o.address?.email || "").toLowerCase() === me);
        } else {
          orders = all.filter(o => o.orderNumber === key.slice(6));
        }
      }
      if (!orders.length) return null;
      const latest = orders[0];
      profile = {
        id: guestCustomerKey(orderPhoneOf(latest), latest.address?.email, latest.orderNumber),
        key: guestCustomerKey(orderPhoneOf(latest), latest.address?.email, latest.orderNumber), isGuest: true,
        name: latest.guestName || latest.address?.fullName || "Guest customer",
        email: latest.address?.email || "", phone: orderPhoneOf(latest),
        avatar: "", role: "customer", emailVerified: false, phoneVerified: false, isBlocked: false,
        addresses: [], wishlist: [], wishlistCount: 0,
        registeredAt: orders[orders.length - 1]?.createdAt, updatedAt: latest.createdAt,
      };
    } else {
      return null;
    }
    // Every delivery address they ever gave (profile + orders), de-duplicated.
    const seenAddr = new Set<string>(), addresses: any[] = [];
    for (const a of [...(profile.addresses || []), ...orders.map((o: any) => o.address)]) {
      if (!a) continue;
      const sig = [a.fullName, a.phone, a.area, a.details || a.address, a.house, a.road].join("|").toLowerCase();
      if (seenAddr.has(sig)) continue;
      seenAddr.add(sig); addresses.push(a);
    }
    const { orders: orderRows, summary } = costSummary(orders);
    return {
      customer: { ...profile, addresses, area: addresses[0]?.area || "",
        address: [addresses[0]?.details || addresses[0]?.address, addresses[0]?.house, addresses[0]?.road, addresses[0]?.flat].filter(Boolean).join(", ") },
      summary: {
        orders: summary.totalOrders, total: summary.totalCost, paid: summary.paidAmount,
        due: summary.dueAmount, unpaid: summary.unpaidAmount,
        paidOrders: summary.paidOrders, dueOrders: summary.dueOrders, unpaidOrders: summary.unpaidOrders,
        paidPercent: summary.totalCost ? Math.round(summary.paidAmount / summary.totalCost * 1000) / 10 : 0,
        duePercent: summary.totalCost ? Math.round(summary.dueAmount / summary.totalCost * 1000) / 10 : 0,
        lastOrderAt: orders[0]?.createdAt || null,
      },
      orders: orderRows,
      returns: returns.map((r: any) => ({
        id: String(r._id), orderNumber: r.order?.orderNumber || "", product: r.product?.name || "",
        quantity: r.quantity, reason: r.reason, status: r.status, condition: r.condition,
        refundAmount: r.refundAmount, createdAt: r.createdAt,
      })),
    };
  };

  // Customer info sheet download (King): CSV per customer + all customers.
  // PDF is generated in admin via print/save-as-PDF so Bangla renders correctly.
  const csvCell = (v: any) => {
    let text = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@]/.test(text)) text = "'" + text; // spreadsheet formula guard
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const csvLine = (vals: any[]) => vals.map(csvCell).join(",");
  const sheetAddress = (a: any) => [a?.details || a?.address, a?.house, a?.road, a?.flat, a?.area, a?.upazila, a?.district, a?.division, a?.postalCode].filter(Boolean).join(", ");
  const sendCsv = (res: any, filename: string, lines: string[]) => {
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="${filename}"`);
    res.send("\uFEFF" + lines.join("\r\n") + "\r\n");
  };

  app.get("/api/admin/customers", auth, operatorAllowed, async (req, res) => {
    const data = await buildAdminCustomers(String(req.query.search || ""), req.user.role === "operator");
    res.json({ success: true, data: forOperator(req, data) });
  });
  app.get("/api/admin/customers/export.csv", auth, blockOperatorDownload("সব কাস্টমার তথ্য শিট / All customers info sheet"), async (req, res) => {
    const rows = await buildAdminCustomers(String(req.query.search || ""));
    const lines = [csvLine(["Name","Type","Email","Phone","Area","Address","Email Verified","Phone Verified","Registered At","Orders","Total (BDT)","Paid (BDT)","Due (BDT)","Unpaid (BDT)","Last Order At"])];
    for (const c of rows) lines.push(csvLine([c.name, c.isGuest ? "Guest" : "Registered", c.email, c.phone, c.area, c.address,
      c.emailVerified ? "Yes" : "No", c.phoneVerified ? "Yes" : "No", c.registeredAt ? new Date(c.registeredAt).toISOString() : "",
      c.orders, c.total, c.paid, c.due, c.unpaid, c.lastOrderAt ? new Date(c.lastOrderAt).toISOString() : ""]));
    logActivity(req, "download", `all-customers (${rows.length} rows)`);
    sendCsv(res, "firoza-customers-info-sheet.csv", lines);
  });
  app.get("/api/admin/customers/:key", auth, operatorAllowed, async (req, res) => {
    const data = await buildAdminCustomerDetail(String(req.params.key));
    if (!data) return res.status(404).json({ success: false, message: "Customer not found" });
    res.json({ success: true, data: forOperator(req, data) });
  });
  app.get("/api/admin/customers/:key/export.csv", auth, blockOperatorDownload("কাস্টমার তথ্য শিট / Customer info sheet"), async (req, res) => {
    const data: any = await buildAdminCustomerDetail(String(req.params.key));
    if (!data) return res.status(404).json({ success: false, message: "Customer not found" });
    const c = data.customer, s = data.summary;
    const lines = [
      csvLine(["Firoza Super Shop - Customer Info Sheet"]),
      csvLine(["Generated At", new Date().toISOString()]),
      csvLine(["Name", c.name]), csvLine(["Type", c.isGuest ? "Guest" : "Registered"]),
      csvLine(["Email", c.email]), csvLine(["Phone", c.phone]), csvLine(["Area", c.area]),
      csvLine(["Email Verified", c.emailVerified ? "Yes" : "No"]),
      csvLine(["Phone Verified", c.phoneVerified ? "Yes" : "No"]),
      csvLine(["Registered At", c.registeredAt ? new Date(c.registeredAt).toISOString() : ""]),
      csvLine(["Orders", s.orders]), csvLine(["Total (BDT)", s.total]),
      csvLine(["Paid (BDT)", s.paid]), csvLine(["Due (BDT)", s.due]), csvLine(["Unpaid (BDT)", s.unpaid]),
      "", csvLine(["Addresses"]),
      ...(c.addresses || []).map((a: any) => csvLine([a.label || "Address", a.fullName || c.name, a.phone || c.phone, sheetAddress(a), a.instructions || ""])),
      "", csvLine(["Order Number","Date","Status","Payment Method","Payment Status","Items","Total (BDT)","Paid (BDT)","Due (BDT)","Delivery Address"]),
      ...data.orders.map((o: any) => csvLine([o.orderNumber, o.createdAt ? new Date(o.createdAt).toISOString() : "", o.status,
        o.paymentMethod, o.paymentStatus, (o.items || []).map((x: any) => `${x.name} x${x.quantity}`).join("; "),
        o.total, o.paidAmount, o.dueAmount, sheetAddress(o.address)])),
    ];
    const safe = String(c.name || "customer").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "customer";
    logActivity(req, "download", `customer-sheet ${c.name} (${c.phone || c.email || ""})`);
    sendCsv(res, `firoza-customer-${safe}-info-sheet.csv`, lines);
  });
  app.get("/api/admin/returns", ...A, async (req, res) =>
    res.json({ success: true, data: forOperator(req, await ReturnRequest.find().populate("order user product", "orderNumber name email").sort({ createdAt: -1 })) }));
  app.patch("/api/admin/returns/:id", ...A, async (req, res) => {
    const r: any = await ReturnRequest.findById(req.params.id);
    if (!r) return res.status(404).json({ success: false, message: "Return not found" });
    for (const k of ["status", "condition", "refundAmount"]) if (k in (req.body || {})) r[k] = req.body[k];
    if (r.refundAmount !== undefined && (!(Number(r.refundAmount) >= 0))) return res.status(400).json({ success: false, message: "Invalid refund amount" });
    await r.save();
    // Only inspected resalable items go back to sellable stock, exactly once.
    if (r.status === "Inspected" && r.condition === "resalable" && r.product && !r.restocked) {
      r.restocked = true; await r.save();
      await Product.findByIdAndUpdate(r.product, { $inc: { physicalStock: r.quantity } });
      await InventoryTx.create({ product: r.product, type: "Return", quantity: r.quantity, by: req.user._id });
    }
    if (r.status === "Inspected" && r.condition === "damaged" && r.product && !r.damagedCounted) {
      r.damagedCounted = true; await r.save();
      await Product.findByIdAndUpdate(r.product, { $inc: { damagedStock: r.quantity } });
    }
    res.json({ success: true, data: r });
  });


  // ---------- ADMIN GLOBAL SEARCH (King: find product fast, fix price/details) ----------
  app.get("/api/admin/search", ...A, async (req, res) => {
    const q = String(req.query.q || "").trim().slice(0, 80);
    if (q.length < 2) return res.json({ success: true, data: { products: [], orders: [], customers: [] } });
    const rx = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    const isOp = req.user?.role === "operator";
    const [products, orders, customers] = await Promise.all([
      Product.find({ $or: [{ name: rx }, { sku: rx }, { barcode: rx }, { tags: rx }] })
        .populate("category brand", "name").sort({ createdAt: -1 }).limit(10),
      // Operator search: order number + customer name only (no phone oracle).
      Order.find({ $or: isOp
          ? [{ orderNumber: rx }, { guestName: rx }, { "address.fullName": rx }]
          : [{ orderNumber: rx }, { guestName: rx }, { guestPhone: rx }, { "address.fullName": rx }, { "address.phone": rx }] })
        .populate("user", "name").sort({ createdAt: -1 }).limit(10),
      User.find({ role: "customer", $or: isOp ? [{ name: rx }] : [{ name: rx }, { email: rx }, { phone: rx }] })
        .select("name email phone avatar").limit(10),
    ]);
    res.json({ success: true, data: forOperator(req, {
      products: products.map((p: any) => ({
        id: String(p._id), name: p.name, sku: p.sku || "", price: p.price,
        discountPrice: p.discountPrice || null, effectivePrice: effectivePrice(p),
        availableStock: availableStock(p), image: p.images?.[0] || "",
        category: p.category?.name || "", brand: p.brand?.name || "", isActive: p.isActive,
      })),
      orders: orders.map((o: any) => ({
        id: String(o._id), orderNumber: o.orderNumber, total: o.total, status: o.status,
        paymentStatus: o.paymentStatus, paymentMethod: o.paymentMethod,
        customer: o.user?.name || o.guestName || o.address?.fullName || "", phone: o.guestPhone || o.address?.phone || o.user?.phone || "",
        createdAt: o.createdAt,
      })),
      customers: customers.map((u: any) => ({ id: String(u._id), name: u.name, email: u.email || "", phone: u.phone || "", avatar: u.avatar || "" })),
    }) });
  });

  // ---------- ADMIN NOTIFICATION EMAIL + STATEMENTS + EMAIL LOG ----------
  app.get("/api/admin/settings/notifications", ...A, async (_req, res) => {
    const s: any = await Setting.findOne({ key: "notificationEmail" });
    const owner = (process.env.OWNER_WHATSAPP_NUMBER || "").replace(/[^\d]/g, "");
    res.json({ success: true, data: {
      notificationEmail: s?.notificationEmail || "",
      effectiveAdminEmails: await adminEmails(),
      emailConfigured: !!(process.env.BREVO_API_KEY && process.env.EMAIL_FROM),
      whatsappConfigured: !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
      ownerNumberSet: !!owner,
      whatsappLink: owner ? `https://wa.me/${owner}` : "",
      telLink: owner ? `tel:+${owner}` : "",
      // Auto phone call needs a calling API (Twilio); not faked when unset.
      autoCallConfigured: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER),
    } });
  });
  app.post("/api/admin/settings/notifications", auth, managerOnly, async (req, res) => {
    const emails = [...new Set(String(req.body?.notificationEmail || "").split(/[,;\s]+/).map(e => e.trim().toLowerCase()).filter(Boolean))];
    if (emails.some(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))
      return res.status(400).json({ success: false, message: "সঠিক ইমেইল দিন / Valid email required" });
    const email = emails.join(", ");
    const s: any = await Setting.findOneAndUpdate({ key: "notificationEmail" },
      { $set: { notificationEmail: email, updatedBy: req.user._id } }, { new: true, upsert: true });
    res.json({ success: true, data: { notificationEmail: s.notificationEmail, effectiveAdminEmails: await adminEmails() } });
  });
  app.get("/api/admin/statements/preview", auth, managerOnly, async (req, res) => {
    const period = req.query.period === "yearly" ? "yearly" : "monthly";
    const ref = req.query.date ? new Date(String(req.query.date)) : new Date();
    if (isNaN(ref.getTime())) return res.status(400).json({ success: false, message: "Invalid date" });
    res.json({ success: true, data: await buildStatement(period, ref) });
  });
  app.post("/api/admin/statements/send", auth, managerOnly, async (req, res) => {
    const period = req.body?.period === "yearly" ? "yearly" : "monthly";
    const ref = req.body?.date ? new Date(String(req.body.date)) : new Date();
    if (isNaN(ref.getTime())) return res.status(400).json({ success: false, message: "Invalid date" });
    const { statement, results } = await emailStatement(period, ref);
    res.json({ success: true, data: { statement, results } });
  });
  app.get("/api/admin/activity-logs", auth, managerOnly, async (req, res) => {
    const q: any = {};
    if (req.query.action) q.action = String(req.query.action);
    if (req.query.role) q.role = String(req.query.role);
    const data = await ActivityLog.find(q).sort({ createdAt: -1 }).limit(200).lean();
    res.json({ success: true, data });
  });
  app.get("/api/admin/email-logs", auth, managerOnly, async (req, res) => {
    const q: any = {};
    if (req.query.type) q.type = { $regex: escapeRegex(req.query.type), $options: "i" };
    if (req.query.orderNumber) q.orderNumber = String(req.query.orderNumber).toUpperCase();
    res.json({ success: true, data: await EmailLog.find(q).sort({ createdAt: -1 }).limit(100) });
  });

  // ---------- WEB PUSH (admin alarm outside website) ----------
  app.get("/api/admin/push/public-key", ...A, async (_req, res) => {
    const v = await getVapid();
    res.json({ success: true, data: { publicKey: v.publicKey, subscriptions: await PushSubscription.countDocuments({}) } });
  });
  app.post("/api/admin/push/subscribe", ...A, async (req, res) => {
    const sub = req.body?.subscription || req.body;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth)
      return res.status(400).json({ success: false, message: "Invalid push subscription" });
    await PushSubscription.findOneAndUpdate({ endpoint: sub.endpoint },
      { $set: { keys: sub.keys, user: req.user._id, userAgent: req.headers["user-agent"] || "" } },
      { upsert: true, new: true });
    res.json({ success: true, data: { subscriptions: await PushSubscription.countDocuments({}) } });
  });
  app.post("/api/admin/push/unsubscribe", ...A, async (req, res) => {
    if (req.body?.endpoint) await PushSubscription.deleteOne({ endpoint: req.body.endpoint });
    res.json({ success: true, data: { subscriptions: await PushSubscription.countDocuments({}) } });
  });
  app.post("/api/admin/push/test", ...A, async (_req, res) => {
    const r = await alertAdminEverywhere("reminder", "🔔 টেস্ট নোটিফিকেশন", "Push + WhatsApp টেস্ট — Firoza Super Shop", "/");
    res.json({ success: true, data: { ...r,
      whatsappConfigured: !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) } });
  });

  // ---------- MARKETING: Meta Pixel / CAPI / Facebook Page / audience ----------
  // Public: pixel ID + Page/chat link for the website (no tokens, ever).
  app.get("/api/settings/marketing", async (_req, res) =>
    res.json({ success: true, data: await publicMarketing() }));
  app.get("/api/admin/settings/marketing", ...A, async (_req, res) =>
    res.json({ success: true, data: await adminMarketing() }));
  // King: operator may VIEW Marketing, but changing Pixel/Page settings is
  // admin/manager only (same as other Settings writes).
  app.post("/api/admin/settings/marketing", auth, managerOnly, async (req, res) => {
    try { res.json({ success: true, data: await saveMarketing(req.body, req.user._id) }); }
    catch (e: any) { res.status(e.status || 500).json({ success: false, message: e.message }); }
  });
  app.get("/api/admin/marketing/audience", auth, operatorAllowed, async (_req, res) => {
    const a = await marketingAudience();
    res.json({ success: true, data: { consentedCount: a.consentedCount, totalCustomers: a.totalCustomers } });
  });
  // Hashed Custom Audience CSV for Meta Ads Manager — consent-only, no raw PII.
  app.get("/api/admin/marketing/export.csv", auth, blockOperatorDownload("মার্কেটিং কাস্টমার লিস্ট / Marketing customer list"), async (req, res) => {
    const a = await marketingAudience();
    logActivity(req, "download", `marketing-audience (${a.rows.length} rows)`);
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="firoza-meta-audience-hashed.csv"');
    res.send(audienceCsv(a.rows));
  });
  // Logged-in customer can give/withdraw marketing consent anytime.
  app.post("/api/auth/marketing-consent", auth, async (req, res) => {
    const consent = req.body?.consent === true;
    req.user.marketingConsent = consent;
    req.user.marketingConsentAt = consent ? new Date() : undefined;
    await req.user.save();
    res.json({ success: true, data: { marketingConsent: consent } });
  });

  app.post("/api/newsletter", rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: "সঠিক ইমেইল দিন / Valid email required" });
    const s: any = await Setting.findOne({ key: "newsletter" });
    const emails: string[] = Array.isArray(s?.newsletterEmails) ? s.newsletterEmails : [];
    if (!emails.includes(email)) emails.push(email);
    await Setting.findOneAndUpdate({ key: "newsletter" }, { $set: { newsletterEmails: emails.slice(-5000) } }, { upsert: true });
    res.json({ success: true, message: "ধন্যবাদ! অফারের খবর পাবেন।" });
  });

  // ---------- AI AGENT (website chat + WhatsApp) ----------
  app.post("/api/agent/chat", rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
    const { message, phone } = req.body || {};
    if (!message) return res.status(400).json({ success: false, message: "Message required" });
    const r = await agentReply(String(message).slice(0, 1000), phone);
    res.json({ success: true, reply: r.reply, escalated: r.escalated, products: r.products, source: r.source });
  });

  // Meta WhatsApp Cloud API webhook verification
  app.get("/api/whatsapp/webhook", (req, res) => {
    const mode = req.query["hub.mode"], token = req.query["hub.verify_token"], challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && process.env.WHATSAPP_VERIFY_TOKEN && token === process.env.WHATSAPP_VERIFY_TOKEN)
      return res.status(200).send(challenge);
    return res.sendStatus(403);
  });
  // Incoming WhatsApp messages -> AI agent reply; escalation notifies owner
  app.post("/api/whatsapp/webhook", async (req, res) => {
    const appSecret = process.env.WHATSAPP_APP_SECRET;
    if (!appSecret) return res.status(503).json({ success: false, message: "WhatsApp webhook not configured" });
    const sig = String(req.headers["x-hub-signature-256"] || "");
    const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(JSON.stringify(req.body || {})).digest("hex");
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)))
      return res.sendStatus(403);
    res.sendStatus(200); // ack Meta immediately
    try {
      const messages = req.body?.entry?.[0]?.changes?.[0]?.value?.messages || [];
      for (const m of messages) {
        if (m.type !== "text" || !m.text?.body) continue;
        const from = m.from;
        // Ignore messages from the owner number itself to avoid loops
        if (process.env.OWNER_WHATSAPP_NUMBER && from.replace(/[^\d]/g, "") === process.env.OWNER_WHATSAPP_NUMBER.replace(/[^\d]/g, "")) continue;
        const r = await agentReply(m.text.body, from);
        await sendWhatsApp(from, r.reply);
      }
    } catch (e: any) { console.error("WhatsApp webhook error:", e.message); }
  });
  app.get("/api/whatsapp/status", (_req, res) => res.json({
    success: true,
    configured: !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
    verifyTokenSet: !!process.env.WHATSAPP_VERIFY_TOKEN,
    ownerNumberSet: !!process.env.OWNER_WHATSAPP_NUMBER,
    gemini: !!process.env.GEMINI_API_KEY,
  }));

  app.use((_req, res) => res.status(404).json({ success: false, message: "Route not found" }));
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err?.message);
    if (err?.status) return res.status(err.status).json({ success: false, message: err.message });
    if (err?.type === "entity.too.large") return res.status(413).json({ success: false, message: "Payload too large" });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ success: false, message: "Invalid JSON" });
    if (err?.name === "CastError" || err?.name === "ValidationError")
      return res.status(400).json({ success: false, message: "Invalid data" });
    res.status(err?.code === 11000 ? 409 : 500).json({ success: false, message: err?.code === 11000 ? "Duplicate value" : "Server error" });
  });
  return app;
}
