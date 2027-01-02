import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { loadJose } from "./jose";
import { z } from "zod";
import mongoose from "mongoose";
import { User, Otp, Category, Brand, Product, StoredImage, Cart, Coupon, Order, InventoryTx, Review, Notification, Reminder, Supplier, ReturnRequest, Setting, SupportRequest, slugify, availableStock, effectivePrice, publicProduct, ORDER_STATUSES } from "./models";
import { agentReply, sendWhatsApp } from "./whatsapp-agent";
import { emailCustomerSlip, emailAdminOrder, emailOperatorOrder, alertOwnerNewOrder, emailStatement, buildStatement, adminEmails, sendMail, esc, dhakaDate, fmtDateOnly, adminPanelOrderUrl, panelButtonHtml } from "./email";
import { EmailLog, PushSubscription, ActivityLog, AuthSession, DeviceToken, NOTIFICATION_CATEGORIES } from "./models";
import { getVapid, sendAdminPush, alertAdminEverywhere, sendPushToUsers } from "./push";
import { sendFcmToUsers, sendFcmToRoles, fcmConfigured } from "./fcm";
import { publicMarketing, adminMarketing, saveMarketing, sendCapiEvent, marketingAudience, audienceCsv } from "./marketing";
import { analyzeImage, rankProducts } from "./visual-search";
import { enhanceProductImage, extractProductDetails } from "./product-image-ai";
import { whiteBgWithModel, warmWhiteBgModel, type WhiteBgResult } from "./white-bg-model";
import { notifyStaff, orderSummary } from "./staff-notifications";
import { reportBug, bugAlertSettings } from "./bug-alerts";
import { nextClockAt } from "./reminder-scheduler";
import { recordBrevoResult, brevoStatus } from "./brevo-health";
import { SecurityEvent, PasswordResetRequest, LoginConfirmRequest, OperatorInvite, TwoFactorChallenge, FaceTemplate, FaceChallenge, FaceAttempt } from "./models";
import { hashPassword, verifyPassword, isLegacyHash } from "./passwords";
import {
  isSecurityRole, requestContext, dhakaTime, hashSecurityToken, newSecurityToken,
  encryptSecret, decryptSecret, encryptBackup, generateTotpSecret, verifyTotp, totpAuthUrl,
  generateRecoveryCodes, hashRecoveryCode, isRecoveryCodeShape,
  safeInternalPath, safeAllowlistedOrigin, googleStaffMatch, deviceInfoLines, faceProvider, faceStatus, validFaceDescriptor, faceDistance, FACE_MATCH_THRESHOLD,
  type RequestContext,
} from "./security";
import QRCode from "qrcode";
import { isReservedName, normalizeReservedName, RESERVED_NAME_MESSAGE } from "./reserved-name";
import { catalogSearchMatch, catalogSearchScore, expandedSearchPhrase } from "./catalog-search";

const secret = () => {
  if (!process.env.JWT_SECRET && process.env.NODE_ENV === "production")
    throw new Error("JWT_SECRET is required in production");
  return new TextEncoder().encode(process.env.JWT_SECRET || "dev-only-change-me");
};
export const normalizePhone = (raw: any) => { let d = String(raw || "").replace(/[^\d]/g, ""); if (d.startsWith("880") && d.length === 13) d = "0" + d.slice(3); else if (d.startsWith("1") && d.length === 10) d = "0" + d; return /^01[3-9]\d{8}$/.test(d) ? d : String(raw || "").trim(); };
export const escapeRegex = (v: any) => String(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export async function signToken(user: any, sessionId?: string) {
  // Short-lived access token; the persistent login lives in a rotating,
  // hashed refresh session (below), so admin/operator stay signed in
  // across app/device restarts without a long-lived bearer token.
  // tv = tokenVersion: bumping it revokes every token issued before
  // (password change, block, logout-everywhere).
  const { SignJWT } = await loadJose();
  return new SignJWT({ sub: String(user._id), role: user.role, email: user.email, name: user.name,
      tv: user.tokenVersion || 0, typ: "access", ...(sessionId ? { sid: sessionId } : {}) })
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt()
    .setExpirationTime("1h").sign(secret());
}
const refreshHash = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const refreshTtlMs = (role: string) => (role === "customer" ? 90 : 365) * 24 * 3600_000;
export async function issueSession(user: any, req?: Request, familyId?: string, forcedId?: any) {
  const raw = crypto.randomBytes(48).toString("base64url");
  const ctx = req ? requestContext(req) : null;
  const session: any = await AuthSession.create({
    ...(forcedId ? { _id: forcedId } : {}),
    user: user._id, familyId: familyId || crypto.randomUUID(),
    refreshHash: refreshHash(raw), tokenVersion: user.tokenVersion || 0,
    deviceName: String(req?.body?.deviceName || req?.headers?.["x-device-name"]
      || ctx?.deviceModel || ctx?.device || "").slice(0, 120),
    browser: String(ctx?.browser || "").slice(0, 120),
    location: String(ctx?.location || "").slice(0, 160),
    userAgent: String(req?.headers?.["user-agent"] || "").slice(0, 300),
    ip: String(ctx?.ip || req?.ip || req?.headers?.["x-forwarded-for"] || "").slice(0, 80),
    expiresAt: new Date(Date.now() + refreshTtlMs(user.role)),
  });
  return { token: await signToken(user, String(session._id)),
    refreshToken: `${session._id}.${raw}`, sessionId: String(session._id) };
}
export async function revokeUserSessions(userId: any) {
  await AuthSession.updateMany({ user: userId, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } }).catch(() => {});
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
declare global { namespace Express { interface Request { user?: any; sessionId?: string } } }

async function auth(req: Request, res: Response, next: NextFunction) {
  const h = req.headers.authorization || "";
  if (!h.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Login required" });
  try {
    const { jwtVerify } = await loadJose();
    const { payload } = await jwtVerify(h.slice(7), secret());
    if (payload.typ && payload.typ !== "access")
      return res.status(401).json({ success: false, message: "Invalid session" });
    // King search-speed: user + session checks in ONE parallel round-trip
    // (they used to run sequentially on every admin/operator search).
    const [user, session]: any[] = await Promise.all([
      User.findById(payload.sub),
      payload.sid
        ? AuthSession.findById(String(payload.sid)).select("user revokedAt replacedBy expiresAt lastUsedAt").lean()
        : Promise.resolve(null),
    ]);
    if (!user || user.isBlocked) return res.status(401).json({ success: false, message: "Invalid session" });
    // Session revocation: tokens issued before a tokenVersion bump are dead.
    // Legacy tokens without tv count as version 0 (no mass logout on deploy).
    if ((Number(payload.tv) || 0) !== (user.tokenVersion || 0))
      return res.status(401).json({ success: false, message: "Session expired — please login again" });
    if (payload.sid) {
      // King 2026-12-28 bar-bar logout: rotation revokes the OLD session
      // row, but the access token minted for it is still inside its 1h
      // life. Native background refresh rotating first must not 401 the
      // web panel (and vice versa). A session revoked BY ROTATION
      // (replacedBy set) stays valid until the JWT itself expires;
      // explicit logout / revoke / password change (no replacedBy, or
      // tokenVersion bump above) still dies immediately.
      if (!session || String(session.user) !== String(user._id)
          || (session.revokedAt && !session.replacedBy)
          || session.expiresAt <= new Date())
        return res.status(401).json({ success: false, message: "Session expired — please login again" });
      req.sessionId = String(payload.sid);
      if (!session.revokedAt && Date.now() - new Date(session.lastUsedAt || 0).getTime() > 5 * 60_000)
        void AuthSession.updateOne({ _id: session._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
    }
    req.user = user; next();
  } catch { return res.status(401).json({ success: false, message: "Invalid or expired token" }); }
}
// Admin-panel staff. Legacy inventory/order/support roles exist in the
// schema but have no creation UI or defined powers: they must not silently
// inherit full orders/PII/settings access, so they are excluded here.
const adminOnly = (req: Request, res: Response, next: NextFunction) =>
  ["admin", "manager", "operator"].includes(req.user?.role) ? next() : res.status(403).json({ success: false, message: "Admin access required" });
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
  ["admin", "manager", "operator"].includes(req.user?.role) ? next() : res.status(403).json({ success: false, message: "Admin/manager/operator access required" });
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
    // King (2026-12-23, latest): admin/manager screenshot is NORMAL — never
    // recorded, never alerted. Security alerts are operator-role ONLY.
    if (!who || who.role !== "operator") return false;
    logActivity(req, "security-attempt", `${action}${detail ? ` (${detail})` : ""}`);
    const key = `${who._id}:${action}:${detail}:${queued ? Math.floor((eventAt || Date.now()) / 60_000) : ""}`;
    const now = Date.now();
    // 30s anti-spam (was 120s — King retested within 2 minutes and saw no
    // new alert, so it looked broken). Queued offline reports always pass:
    // they may arrive together after reconnecting and must not be dropped.
    if (now - (securityAlertAt.get(key) || 0) < 30_000) return false;
    securityAlertAt.set(key, now);
    // Offline queue: show when the attempt actually happened, not delivery.
    const atMs = eventAt && Number.isFinite(eventAt) && eventAt > 0 && eventAt <= now + 60_000 ? eventAt : now;
    const when = dhakaDate(atMs)
      + (queued && now - atMs > 60_000 ? " (offline queue থেকে এসেছে / delivered from offline queue)" : "");
    const title = "🚨 ক্রিমিনাল পাওয়া গেছে! অপারেটর নিরাপত্তা সতর্কতা / Criminal found — operator security alert";
    const phones = [...new Set([who.phone, ...(who.phones || [])].filter(Boolean))].join(", ");
    const message = `অপারেটর ${who.name || ""} (${who.email || ""}${phones ? ` • 📱 ${phones}` : ""}) — ${action}${detail ? ` (${detail})` : ""} • ${when} / Operator ${who.name || ""} (${who.email || ""}${phones ? ` • 📱 ${phones}` : ""}) — ${action}${detail ? ` (${detail})` : ""} • ${when}`;
    await Notification.create({ audience: "admin", adminOnly: true, title, message, type: "security", category: "security", recipientRoles: ["admin", "manager"] });
    await Promise.allSettled([
      sendAdminPush({ title, body: message, url: "/operators", tag: "firoza-security", category: "security", type: "security" }, { adminOnly: true }),
      sendFcmToRoles(["admin", "manager"], { title, body: message, url: "/operators", tag: "firoza-security", category: "security", type: "security" }),
    ]);
    const recipients = await adminEmails().catch(() => [] as string[]);
    await Promise.allSettled(recipients.map(to => sendMail(to,
      "🚨 ক্রিমিনাল পাওয়া গেছে! Firoza Super Shop — Operator security alert",
      `<div style="font-family:Arial,sans-serif;padding:20px"><h2>🚨 ক্রিমিনাল পাওয়া গেছে! Operator security alert</h2><p>${esc(message)}</p><p>Admin panel: https://firoza-super-shop.vercel.app/customers</p></div>`,
      `${title}\n${message}\nAdmin: https://firoza-super-shop.vercel.app/customers`,
      { type: "security-alert" })));
    return true;
  } catch { return false; }
}
// King (2026-12-24): "Admin & operator unknown mail e dukte gele mail
// ashbe" — an unknown/non-matching Gmail trying the Admin or Operator
// panel (Google or password) alerts admin by email + bell. Anti-spam:
// one alert per attempted email+panel per 15 minutes (in-memory claim +
// DB dedupeKey bucket, so restarts/concurrent requests cannot flood).
// Fire-and-forget: Brevo being down never delays the rejection response;
// the bell row is created regardless and the email attempt is logged.
export const UNKNOWN_STAFF_LOGIN_ALERT_WINDOW_MS = 15 * 60_000;
const unknownStaffLoginAlertAt = new Map<string, number>();
export function claimUnknownStaffLoginAlert(key: string, now = Date.now()): boolean {
  for (const [k, at] of unknownStaffLoginAlertAt)
    if (now - at >= UNKNOWN_STAFF_LOGIN_ALERT_WINDOW_MS) unknownStaffLoginAlertAt.delete(k);
  if (now - (unknownStaffLoginAlertAt.get(key) || 0) < UNKNOWN_STAFF_LOGIN_ALERT_WINDOW_MS)
    return false;
  unknownStaffLoginAlertAt.set(key, now);
  return true;
}
export async function alertUnknownStaffLogin(req: Request, input: {
  panel: "admin" | "operator"; attemptedEmail: string;
  method: "Google" | "password"; targeted?: any;
}): Promise<{ alerted: boolean; deduped?: boolean }> {
  try {
    const panelLabel = input.panel === "admin" ? "Admin" : "Operator";
    const attempted = String(input.attemptedEmail || "").trim().toLowerCase().slice(0, 120);
    if (!attempted) return { alerted: false };
    const ctx = requestContext(req);
    const targeted = input.targeted;
    const targetedText = targeted
      ? `${targeted.name || ""} (${targeted.email || attempted}, role: ${targeted.role || "unknown"})`
      : "no matching staff account";
    // Audit every attempt, even deduped ones.
    await ActivityLog.create({
      actor: targeted?._id, actorName: "Unknown login attempt",
      actorEmail: attempted, role: input.panel,
      action: "unknown-staff-login-attempt",
      detail: `${input.method} login to ${panelLabel} panel rejected; attempted ${attempted}; targeted ${targetedText}`.slice(0, 500),
      ip: ctx.ip, userAgent: ctx.userAgent.slice(0, 200),
    }).catch(() => {});
    const bucket = Math.floor(Date.now() / UNKNOWN_STAFF_LOGIN_ALERT_WINDOW_MS);
    const dedupeKey = `unknown-staff-login:${input.panel}:${attempted}:${bucket}`;
    if (!claimUnknownStaffLoginAlert(`${input.panel}:${attempted}`))
      return { alerted: false, deduped: true };
    const title = `⚠️ অজানা Gmail দিয়ে ${panelLabel} লগইনের চেষ্টা / Unknown Gmail tried ${panelLabel} login`;
    const lines = [
      `অজানা Gmail দিয়ে ${panelLabel} প্যানেলে ঢোকার চেষ্টা হয়েছে, লগইন বন্ধ করা হয়েছে।`,
      `An unknown Gmail tried to sign in to the ${panelLabel} panel and was rejected.`,
      "",
      `Attempted Gmail: ${attempted}`,
      `Panel: ${panelLabel}`,
      `Method: ${input.method}`,
      `Targeted account: ${targetedText}`,
      `Time: ${dhakaTime(ctx.at)}`,
      ...deviceInfoLines(ctx),
      "",
      "If this was not you/your staff, check Admin → Security and change the admin/operator password.",
      "Firoza Super Shop will never ask for your password or verification code.",
    ];
    const message = lines.slice(3, 16).join(" • ");
    await notifyStaff({ title, message, type: "unknown-staff-login",
      category: "security", link: input.panel === "admin" ? "/security" : "/operators",
      roles: ["admin", "manager"], dedupeKey }).catch(() => {});
    const recipients = [...new Set([
      ...(await adminEmails().catch(() => [] as string[])),
      "firozasuparshop@gmail.com",
    ])];
    const html = `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">`
      + `<h2 style="color:#dc2626">⚠️ Unknown Gmail tried ${panelLabel} login</h2>`
      + lines.map(l => l ? `<p style="margin:6px 0">${esc(l)}</p>` : "").join("") + `</div>`;
    await Promise.allSettled(recipients.map(to => sendMail(to,
      `⚠️ Unknown Gmail tried ${panelLabel} login — Firoza Super Shop`,
      html, lines.join("\n"),
      { type: "unknown-staff-login-alert", dedupeKey: `${dedupeKey}:${to}` })));
    return { alerted: true };
  } catch { return { alerted: false }; }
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
// Purchase/cost price is admin+manager money data: an operator must never
// receive it in ANY response (product list/detail writes, order items on a
// status change, ...), not only the routes that remembered to delete it.
export const stripPurchasePrice = (value: any): any => {
  if (value === null || value === undefined || value instanceof Date) return value;
  if (value instanceof mongoose.Types.ObjectId || value?._bsontype === "ObjectId") return String(value);
  if (Array.isArray(value)) return value.map(stripPurchasePrice);
  if (typeof value === "object") {
    const obj = value.toObject ? value.toObject() : value;
    if (obj instanceof Date) return obj;
    const out: any = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === "purchasePrice") continue;
      out[k] = stripPurchasePrice(v);
    }
    return out;
  }
  return value;
};
const forOperator = (req: Request, data: any) =>
  req.user?.role === "operator" ? stripPurchasePrice(maskCustomerPii(data)) : data;

// Shared pagination parsing (public catalog + admin orders/products).
// Defaults preserve each route's historic behaviour (public 24/page max 60;
// admin lists latest 200 max 200), so existing clients that send no
// page/limit get exactly the same first page as before — only the
// pagination metadata is new. Invalid/zero values fall back to the route
// default, negatives clamp to 1, oversize limits clamp to the route max,
// and repeated/array query params use the first scalar value.
export const parsePagination = (query: any, defaultLimit: number, maxLimit: number) => {
  const scalar = (v: any) => (Array.isArray(v) ? v[0] : v);
  const pageNum = Math.floor(Number(scalar(query?.page)));
  const limitNum = Math.floor(Number(scalar(query?.limit)));
  return {
    page: Math.min(10_000, Math.max(1, pageNum || 1)),
    limit: Math.min(maxLimit, Math.max(1, limitNum || defaultLimit)),
  };
};
export const paginationMeta = (page: number, limit: number, total: number) => {
  const pages = Math.ceil(total / limit);
  const hasMore = page * limit < total;
  return { page, limit, total, pages, totalPages: pages, hasMore, hasNextPage: hasMore };
};

// HMAC with the server secret: a leaked OTP table cannot be brute-forced
// offline (only 10^6 codes). Legacy plain-sha256 hashes are still accepted
// at verify time so codes issued just before a deploy keep working (1 min).
const otpSecret = () => process.env.JWT_SECRET || "dev-only-change-me";
const hashCode = (c: string) => crypto.createHmac("sha256", otpSecret()).update(c).digest("hex");
const legacyHashCode = (c: string) => crypto.createHash("sha256").update(c).digest("hex");

// King (2026-12-22): OTP validity was 1 minute; 2026-12-28 raised to
// 5 minutes (email copy-paste took longer than 1 minute, verify/reset
// kept expiring). The expiry text in
// the email and on the website must always match this constant.
export const OTP_EXPIRY_MS = 5 * 60_000;
// King 2026-12-26: customer cancellation window = 24h from creation
// (server clock). Staff (admin/operator) may cancel anytime before
// delivery. Prepaid cancellations open a refund request, never an
// instant fake Refunded.
export const CANCEL_WINDOW_MS = 24 * 60 * 60_000;
export const CUSTOMER_CANCELLABLE = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "OutForDelivery"];
export const cancelDeadline = (o: any) => new Date(new Date(o.createdAt).getTime() + CANCEL_WINDOW_MS);
export const customerCanCancel = (o: any, now = Date.now()) =>
  CUSTOMER_CANCELLABLE.includes(o.status) && now <= cancelDeadline(o).getTime();
export const cancellationRefund = (o: any) => {
  const paid = o.paymentStatus === "Paid" ? Number(o.total || 0) : Number(o.paidAmount || 0);
  return paid > 0 ? { refundStatus: "Pending", refundAmount: paid } : { refundStatus: "None", refundAmount: 0 };
};

async function sendEmailOtp(email: string, code: string, purpose: "verify" | "reset" = "verify",
  extra?: { html: string; text: string }): Promise<boolean> {
  const key = process.env.BREVO_API_KEY, from = process.env.EMAIL_FROM;
  const logOtp = (status: string, error?: string) =>
    EmailLog.create({ to: email, subject: "Firoza Super Shop verification code", type: "otp-email", status, error }).catch(() => {});
  if (!key || !from) { await logOtp("not-configured", "BREVO_API_KEY + EMAIL_FROM not set"); void recordBrevoResult({ ok: false, type: "otp-email", error: "BREVO_API_KEY + EMAIL_FROM not set" }); return false; }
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
  const subject = `${code} — Firoza Super Shop ${purpose === "reset" ? "পাসওয়ার্ড কোড" : "যাচাই কোড"} (৫ মিনিট)`;
  const preheader = `${code} — ${titleBn} / ${titleEn}. ৫ মিনিটের মধ্যে ব্যবহার করুন।`;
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
<div style="display:inline-block;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;font-size:15px;font-weight:900;border-radius:999px;padding:8px 18px;margin-top:14px">⏱ ৫ মিনিটের মধ্যে ব্যবহার করুন</div>
<div style="font-size:13px;color:#b91c1c;font-weight:700;margin-top:8px">Use within 5 minutes only</div>
<p style="font-size:14px;line-height:1.7;color:#475569;margin:18px 0 0">কোডটি কারো সাথে শেয়ার করবেন না। দোকানের কেউ ফোনে কোড চাইবে না।<br>Do not share this code with anyone.</p>
<p style="font-size:13px;line-height:1.7;color:#94a3b8;margin:12px 0 0">সময় শেষ হয়ে গেলে ওয়েবসাইটে “আবার ওটিপি পাঠান” চাপলেই নতুন কোড আসবে।<br>If it expires, tap “Resend OTP” on the website for a new code.</p>
${extra?.html || ""}
</td></tr>
<tr><td style="padding:18px 26px 26px;text-align:center">
<div style="border-top:1px dashed #e2e8f0;padding-top:16px;font-size:13px;color:#94a3b8;line-height:1.7">
আপনি এই কোড না চাইলে এই ইমেইল উপেক্ষা করুন। / If you did not request this code, ignore this email.<br>
<a href="https://firoza-super-shop-wv57.vercel.app" style="color:#6d28d9;font-weight:900;text-decoration:none">Firoza Super Shop</a> — হালিশহর এল ব্লকে ডেলিভারি ফ্রি 🎉
</div></td></tr>
</table>
<div style="font-size:12px;color:#a5b4fc;margin-top:14px">Firoza Super Shop • এই মেইলটি স্বয়ংক্রিয়ভাবে পাঠানো হয়েছে</div>
</td></tr></table></body></html>`;
  // King 2026-12-24: same retry + console-log rule as sendMail — a
  // transient Brevo failure retries, and the final provider error is
  // visible in server logs (status/body only, never the code or key).
  let lastError = "OTP email send error";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST", signal: AbortSignal.timeout(25_000),
        headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: { name: "Firoza Super Shop", email: senderEmail },
          replyTo: { name: "Firoza Super Shop", email: senderEmail },
          to: [{ email, removeTrackingPixel: true }],
          headers: { "X-Mailin-Track": "false", "X-Mailin-Track-Clicks": "false", "X-Mailin-Track-Opens": "false" },
          subject,
          htmlContent: html,
          textContent: `${code} — ${titleBn} / ${titleEn} (Firoza Super Shop)\nআসসালামু আলাইকুম!\n⏱ কোডটি ৫ মিনিটের মধ্যে ব্যবহার করুন। কারো সাথে শেয়ার করবেন না।\nUse within 5 minutes only. Do not share.\nসময় শেষ হলে ওয়েবসাইটে আবার ওটিপি পাঠান চাপুন। / If it expires, tap Resend OTP.${extra?.text ? `\n\n${extra.text}` : ""}`,
          tags: ["otp", "firoza"],
        }),
      });
      if (r.ok) { await logOtp("sent"); void recordBrevoResult({ ok: true, type: "otp-email" }); return true; }
      const body = await r.text().catch(() => "");
      lastError = `Brevo ${r.status}: ${body.slice(0, 200)}`;
      if (r.status !== 429 && r.status < 500) break;
    } catch (e: any) {
      lastError = e?.message || "OTP email send error";
    }
    if (attempt < 3) await new Promise(res => setTimeout(res, attempt * 1500));
  }
  console.error(`otp email send failed purpose=${purpose} error=${lastError}`);
  void recordBrevoResult({ ok: false, type: "otp-email", error: lastError });
  void reportBug({ source: "server", kind: "provider", message: `OTP email pathano jacche na (${purpose})`, detail: lastError });
  await logOtp("failed", lastError);
  return false;
}

async function issueOtp(target: string, channel: "email" | "sms", purpose: "verify" | "reset" = "verify",
  extra?: { html: string; text: string }) {
  const code = String(crypto.randomInt(100000, 1000000));
  const now = new Date();
  // Atomic claim on the unique (target, channel, purpose) doc: only a doc
  // whose cooldown has elapsed (or no doc, via upsert) can be replaced.
  // Concurrent resends therefore mint exactly one code; losers get 429.
  try {
    const claimedOtp: any = await Otp.findOneAndUpdate(
      { target, channel, purpose, lastSentAt: { $lte: new Date(now.getTime() - 60_000) } },
      { $set: { codeHash: hashCode(code), attempts: 0, expiresAt: new Date(now.getTime() + OTP_EXPIRY_MS), lastSentAt: now } },
      { new: true, upsert: true });
    // Legacy duplicates (minted before the unique index) must not stay valid.
    if (claimedOtp) await Otp.deleteMany({ target, channel, purpose, _id: { $ne: claimedOtp._id } });
  } catch (e: any) {
    if (e?.code === 11000)
      return { error: "Please wait 60 seconds before resending", status: 429 as const };
    throw e;
  }
  let delivered = false;
  if (channel === "email") delivered = await sendEmailOtp(target, code, purpose, extra).catch(() => false);
  // SMS: provider not configured in Phase 1 — never fake delivery.
  if (!delivered && process.env.NODE_ENV === "production") {
    // Drop the undelivered code so the customer can retry immediately
    // instead of being blocked by the 60s resend cooldown.
    // Delete only OUR undelivered code, never a newer one minted meanwhile.
    await Otp.deleteOne({ target, channel, purpose, codeHash: hashCode(code) });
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
  const now = new Date();
  // Single-use under concurrency: exactly one caller can delete the doc
  // with the correct code; a parallel replay finds nothing.
  const claimed: any = await Otp.findOneAndDelete({
    target, channel, purpose,
    codeHash: { $in: [hashCode(code), legacyHashCode(code)] },
    expiresAt: { $gt: now }, attempts: { $lt: 5 },
  });
  if (claimed) {
    await Otp.deleteMany({ target, channel, purpose }); // legacy duplicates die too
    return null;
  }
  const otp: any = await Otp.findOne({ target, channel, purpose });
  if (!otp) return "No OTP requested";
  if (otp.expiresAt < now) return "OTP expired";
  if (otp.attempts >= 5) return "Too many incorrect attempts";
  // Atomic attempt counter: parallel guesses cannot exceed the cap.
  await Otp.updateOne(
    { _id: otp._id, attempts: { $lt: 5 }, expiresAt: { $gt: now } },
    { $inc: { attempts: 1 } });
  return "Incorrect OTP";
}

const publicUser = (u: any) => ({ id: u._id, name: u.name, email: u.email, phone: u.phone, phones: [...new Set([u.phone, ...(u.phones || [])].filter(Boolean))], avatar: u.avatar || "", title: u.title || "", bio: u.bio || "", whatsapp: u.whatsapp || "", profileAddress: u.profileAddress || "", customFields: (u.customFields || []).map((f: any) => ({ label: f.label || "", value: f.value || "" })), role: u.role, emailVerified: u.emailVerified, phoneVerified: u.phoneVerified, addresses: u.addresses, wishlist: u.wishlist,
  // Safe flags only — never secrets/hashes. Operator/manager always false.
  security: isSecurityRole(u.role)
    ? { email2faEnabled: !!u.security?.email2faEnabled, totpEnabled: !!u.security?.totpEnabled, faceEnabled: !!u.security?.faceEnabled,
        highSecurityRequired: u.role === "admin",
        // Face alone never challenges at login, so it cannot satisfy
        // high security by itself — email 2FA or TOTP must also be on.
        highSecurityMet: !!(u.security?.email2faEnabled || u.security?.totpEnabled) }
    : { email2faEnabled: false, totpEnabled: false, faceEnabled: false, highSecurityRequired: false, highSecurityMet: false } });


// King 2026-12-23: Cloudinary bad — pics stored in MongoDB, served by
// our API with immutable cache. Absolute URL so every panel/app can
// render it directly; Next image optimizer resizes it per display size.
// King 2026-12-27: Vercel only. A stale API_URL/PUBLIC_API_URL copied
// from the old host is ignored; the base is derived from the request
// host when it is our known Vercel API host (allowlist only — never
// trust an arbitrary Host header). Google callback + image URLs
// therefore always stay on Vercel with no env edit needed.
const KNOWN_API_HOSTS = new Set(["firoza-api-backup.vercel.app"]);
export const cleanConfiguredUrl = (v: any): string => {
  const s = String(v || "").trim().replace(/\/+$/, "");
  return /onrender\.com/i.test(s) ? "" : s;
};
// Legacy rows in MongoDB still carry old-host image/panel URLs. Rewrite
// them to Vercel in every JSON response so no panel/app ever requests
// the suspended host (product pics were invisible for exactly this).
const LEGACY_HOST_MAP: [RegExp, string][] = [
  [/https:\/\/firoza-super-shop-server\.onrender\.com/gi, "https://firoza-api-backup.vercel.app"],
  [/https:\/\/firoza-super-shop-admin\.onrender\.com/gi, "https://firoza-super-shop.vercel.app"],
  [/https:\/\/firoza-super-shop-operator\.onrender\.com/gi, "https://firoza-super-shop-1j8x.vercel.app"],
  [/https:\/\/firoza-super-shop-guest\.onrender\.com/gi, "https://firoza-super-shop-wv57.vercel.app"],
  [/https:\/\/firoza-super-shop\.onrender\.com/gi, "https://firoza-super-shop-wv57.vercel.app"],
];
export const rewriteLegacyHosts = (v: any): any => {
  if (typeof v === "string") {
    let out = v;
    for (const [re, to] of LEGACY_HOST_MAP) out = out.replace(re, to);
    return out;
  }
  if (Array.isArray(v)) return v.map(rewriteLegacyHosts);
  if (v && typeof v === "object" && v.constructor === Object) {
    const out: any = {};
    for (const [k, val] of Object.entries(v)) out[k] = rewriteLegacyHosts(val);
    return out;
  }
  return v;
};
export const knownApiBase = (req?: any): string => {
  const host = String(req?.get?.("host") || req?.headers?.host || "").toLowerCase();
  if (KNOWN_API_HOSTS.has(host)) return `https://${host}`;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return `http://${host}`;
  return "";
};
export const publicApiBase = (req?: any) => {
  const configured = cleanConfiguredUrl(process.env.PUBLIC_API_URL) || cleanConfiguredUrl(process.env.API_URL);
  const usable = configured && !(process.env.NODE_ENV === "production" && /localhost|127\.0\.0\.1/i.test(configured))
    ? configured : "";
  return usable || knownApiBase(req) ||
    (process.env.NODE_ENV === "production" ? "https://firoza-api-backup.vercel.app" : "http://localhost:4000");
};
export async function storeImageInMongo(data: Buffer, contentType: string, req?: any, userId?: any): Promise<string> {
  const sha256 = crypto.createHash("sha256").update(data).digest("hex");
  let doc: any = await StoredImage.findOne({ sha256 }).select("_id").lean();
  if (!doc) {
    try { doc = await StoredImage.create({ data, contentType, size: data.length, sha256, createdBy: userId || undefined }); }
    catch { doc = await StoredImage.findOne({ sha256 }).select("_id").lean(); }
  }
  return `${publicApiBase(req)}/api/images/${doc._id}`;
}
// One-time/idempotent: move existing Cloudinary pic URLs into MongoDB.
export async function migrateCloudinaryImagesToMongo() {
  const isCloud = (u: any) => typeof u === "string" && u.includes("res.cloudinary.com");
  const cache = new Map<string, string>();
  const convert = async (url: string): Promise<string> => {
    if (cache.has(url)) return cache.get(url)!;
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`fetch ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 8 * 1024 * 1024) throw new Error("bad size");
    const ct = (r.headers.get("content-type") || "image/jpeg").split(";")[0];
    const out = await storeImageInMongo(buf, ct);
    cache.set(url, out);
    return out;
  };
  let moved = 0;
  const products: any[] = await Product.find({ images: /res\.cloudinary\.com/ });
  for (const prod of products) {
    prod.images = await Promise.all(prod.images.map(async (u: string) => isCloud(u) ? convert(u).catch(() => u) : u));
    await prod.save(); moved++;
  }
  const users: any[] = await User.find({ avatar: /res\.cloudinary\.com/ });
  for (const u of users) { u.avatar = await convert(u.avatar).catch(() => u.avatar); await u.save(); moved++; }
  const reviews: any[] = await Review.find({ images: /res\.cloudinary\.com/ });
  for (const rev of reviews) {
    rev.images = await Promise.all((rev.images || []).map(async (u: string) => isCloud(u) ? convert(u).catch(() => u) : u));
    await rev.save(); moved++;
  }
  const settings: any[] = await Setting.find({ $or: [{ imageUrl: /res\.cloudinary\.com/ }, { "alarm.url": /res\.cloudinary\.com/ }] });
  for (const st of settings) {
    if (isCloud(st.imageUrl)) st.imageUrl = await convert(st.imageUrl).catch(() => st.imageUrl);
    if (isCloud(st.alarm?.url)) st.alarm = { ...st.alarm, url: await convert(st.alarm.url).catch(() => st.alarm.url) };
    await st.save(); moved++;
  }
  if (moved) console.log(`Mongo pic migration: ${moved} doc(s), ${cache.size} image(s) moved from Cloudinary`);
  return { docs: moved, images: cache.size };
}

export function createApp() {
  // King: existing special codes become lifetime-unlimited (idempotent).
  Coupon.updateMany({ code: { $in: ["WELCOME10", "FIROZASTR"] }, isSpecial: { $ne: true } },
    { $set: { isSpecial: true } }).catch(() => {});
  const app = express();
  app.set("trust proxy", 1); // Vercel proxy: rate-limit per real client IP
  // King 2026-12-23: search slow on every web. Root cause: each search ran
  // 4-6 SEQUENTIAL MongoDB round-trips (category/brand regex -> count ->
  // find+populate -> live-rating aggregate) against a far Atlas cluster,
  // ~1.6s even for 40 products. Fix: one short-lived in-memory catalog
  // snapshot (products+categories+brands+live ratings loaded in ONE
  // parallel round-trip), then search/filter/sort/paginate in memory —
  // repeat searches answer in milliseconds. Stale-while-revalidate after
  // 15s; ANY successful write invalidates immediately (below), so price/
  // stock/rating edits are never served stale after a mutation.
  const SEARCH_CACHE_TTL_MS = 15_000;
  let searchCacheGen = 0;
  let catalogCache: { at: number; products: any[]; categories: any[]; brands: any[] } | null = null;
  let catalogLoading: Promise<any> | null = null;
  let customersCache: { at: number; rows: any[] } | null = null;
  const invalidateSearchCaches = () => { searchCacheGen++; catalogCache = null; customersCache = null; };
  const loadCatalogFresh = (): Promise<any> => {
    if (catalogLoading) return catalogLoading;
    const gen = searchCacheGen;
    catalogLoading = (async () => {
      const [products, categories, brands, ratings]: any[] = await Promise.all([
        Product.find({ isActive: true }).select("-purchasePrice").lean(),
        Category.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
        Brand.find({}).sort({ name: 1 }).lean(),
        Review.aggregate([
          { $match: { status: { $ne: "hidden" } } },
          { $group: { _id: "$product", total: { $sum: 1 }, avg: { $avg: "$rating" } } },
        ]),
      ]);
      const catById = new Map<string, any>(categories.map((c: any) => [String(c._id), c]));
      const brandById = new Map<string, any>(brands.map((b: any) => [String(b._id), b]));
      const live = new Map<string, any>(ratings.map((r: any) => [String(r._id),
        { total: r.total, average: Math.round(r.avg * 10) / 10 }]));
      const heal: any[] = [];
      for (const prod of products) {
        const c = catById.get(String(prod.category));
        prod.category = c ? { _id: c._id, name: c.name, slug: c.slug } : prod.category;
        const b = prod.brand ? brandById.get(String(prod.brand)) : null;
        prod.brand = b ? { _id: b._id, name: b.name, slug: b.slug, logo: b.logo || "" } : null;
        // Live rating from visible reviews only — deleted/hidden review
        // drops the rating on the next snapshot (writes invalidate).
        const v = live.get(String(prod._id)) || { total: 0, average: 0 };
        if (Number(prod.rating || 0) !== v.average || Number(prod.reviewCount || 0) !== v.total)
          heal.push({ updateOne: { filter: { _id: prod._id },
            update: { $set: { rating: v.average, reviewCount: v.total } } } });
        prod.rating = v.average; prod.reviewCount = v.total;
      }
      // Legacy/drifted stored ratings are healed in DB (only when drift
      // exists, so the normal snapshot load stays one round-trip).
      if (heal.length) await Product.bulkWrite(heal).catch(() => {});
      const snap = { at: Date.now(), products, categories, brands };
      if (gen === searchCacheGen) catalogCache = snap;
      return snap;
    })().finally(() => { catalogLoading = null; });
    return catalogLoading;
  };
  const getCatalog = async () => {
    if (catalogCache) {
      if (Date.now() - catalogCache.at > SEARCH_CACHE_TTL_MS)
        void loadCatalogFresh().catch(() => {});
      return catalogCache;
    }
    return loadCatalogFresh();
  };
  // Typed search match/ranking live in catalog-search.ts: Bangla/Roman
  // synonym expansion (dim/ডিম -> egg) + relevance, shared by the public
  // catalog, suggest dropdown and admin/operator product search.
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
  // API hardening (anti-XSS/clickjacking/phishing): this service returns
  // JSON (plus one no-script confirmation page for reset decisions), so a
  // deny-by-default CSP costs nothing and neutralises content sniffing.
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'none'"], scriptSrc: ["'none'"],
      styleSrc: ["'unsafe-inline'"], imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'"], fontSrc: ["'self'"], objectSrc: ["'none'"],
      baseUri: ["'none'"], formAction: ["'self'"], frameAncestors: ["'none'"],
    } },
    frameguard: { action: "deny" },
    referrerPolicy: { policy: "no-referrer" },
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }));
  // Known Firoza frontends are always allowed, even when CLIENT_URL overrides the defaults.
  const KNOWN_FIROZA_ORIGINS = [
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
    ...(process.env.CLIENT_URL || "http://localhost:3000,http://localhost:3001").split(",").map(s => s.trim()).filter((s) => s && !/onrender\.com/i.test(s)),
    ...KNOWN_FIROZA_ORIGINS,
  ])];
  app.use(cors({ origin: (o, cb) => cb(null, !o || origins.includes(o)), credentials: true }));
  // verify() keeps the exact raw bytes: Meta's webhook HMAC is over the raw
  // body, and re-serializing parsed JSON does not reproduce it.
  app.use(express.json({ limit: "8mb", verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
  // Payment status must never be stale: slip/history/ledger always from DB.
  app.use("/api", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); }); // headroom for base64 image uploads (<=~4MB decoded)
  app.use("/api", (_req, res, next) => {
    const origJson = res.json.bind(res);
    res.json = ((body: any) => origJson(rewriteLegacyHosts(body))) as any;
    next();
  });
  // Any successful write (product/price/stock/review/order/customer...)
  // drops the search snapshots so the next search reloads fresh data.
  app.use("/api", (req, res, next) => {
    if (req.method !== "GET") // audit: order status/payment, review moderation, returns restock also change catalog/customer totals
      res.on("finish", () => { if (res.statusCode < 400) invalidateSearchCaches(); });
    next();
  });
  // CSRF defence-in-depth: auth is Bearer-token based (no ambient cookie),
  // but state-changing calls must still be JSON (a cross-site HTML form
  // cannot send application/json without a CORS preflight this API denies
  // to unknown origins), and any request carrying cookies from a
  // non-allowlisted Origin is refused. The reset-decision form is the one
  // urlencoded exception — its single-use secret token is the CSRF token.
  app.use("/api/auth/password-reset/decision", express.urlencoded({ extended: false, limit: "4kb" }));
  app.use("/api/auth/login-confirm", express.urlencoded({ extended: false, limit: "4kb" }));
  app.use("/api/auth/operator-invite", express.urlencoded({ extended: false, limit: "4kb" }));
  app.use("/api", (req, res, next) => {
    if (!["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) return next();
    const origin = String(req.headers.origin || "");
    if (origin && req.headers.cookie && !origins.includes(origin)
      && req.path !== "/auth/password-reset/decision"
      && !req.path.startsWith("/auth/login-confirm")
      && !req.path.startsWith("/auth/operator-invite"))
      return res.status(403).json({ success: false, message: "Cross-site request blocked" });
    const hasBody = Number(req.headers["content-length"] || 0) > 0;
    const ct = String(req.headers["content-type"] || "").toLowerCase();
    if (hasBody && !ct.includes("application/json")
      && req.path !== "/auth/password-reset/decision" && req.path !== "/whatsapp/webhook"
      && !req.path.startsWith("/auth/login-confirm")
      && !req.path.startsWith("/auth/operator-invite"))
      return res.status(415).json({ success: false, message: "JSON body required" });
    next();
  });
  app.use("/api/auth", rateLimit({ windowMs: 15 * 60_000, max: 100, standardHeaders: true, legacyHeaders: false }));
  // Stricter per-surface limits (failed logins only, so real users and the
  // test suites are never throttled for succeeding).
  const loginLimiter = rateLimit({ windowMs: 15 * 60_000, max: 30, skipSuccessfulRequests: true,
    // A 2FA challenge is not a completed login: counting it stops an
    // attacker minting fresh challenges to bypass the per-challenge cap.
    requestWasSuccessful: (_req: any, res: any) => res.statusCode < 400 && !res.locals.twoFactorChallenge,
    standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `${req.ip}:${String(req.body?.email || req.body?.phone || "").toLowerCase().slice(0, 80)}`,
    message: { success: false, message: "Too many failed login attempts — please wait 15 minutes / অনেকবার ভুল লগইন — ১৫ মিনিট অপেক্ষা করুন" } });
  const forgotLimiter = rateLimit({ windowMs: 15 * 60_000, max: 10, standardHeaders: true, legacyHeaders: false,
    message: { success: false, message: "Too many password-reset requests — please wait / অনেকবার রিসেট চাওয়া হয়েছে — একটু অপেক্ষা করুন" } });
  const twoFactorLimiter = rateLimit({ windowMs: 10 * 60_000, max: 20, skipSuccessfulRequests: true,
    standardHeaders: true, legacyHeaders: false,
    message: { success: false, message: "Too many verification attempts — please wait / অনেকবার যাচাই চেষ্টা — একটু অপেক্ষা করুন" } });
  const decisionLimiter = rateLimit({ windowMs: 15 * 60_000, max: 30, standardHeaders: true, legacyHeaders: false });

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
      await notifyStaff({ title, type, category: "stock", link: "/products",
        roles: ["admin", "manager", "operator"],
        message: available === 0
          ? `${p.name} এর stock শেষ হয়ে গেছে। নতুন stock আনুন। / ${p.name} is out of stock.`
          : `${p.name} এর মাত্র ${available}টি বাকি আছে। / Only ${available} left of ${p.name}.` });
    } catch (e: any) { console.error("Stock notification failed:", e?.message); }
  }

  // Broadcast notification for eligible customers (no user attached).
  // Eligibility (registration timestamp vs publishAt) is enforced in the
  // GET routes below — never by frontend filtering. dedupeKey makes each
  // real event (new product, price drop, visible coupon) notify once.
  async function notifyCustomers(title: string, message: string, type: string, opts: any = {}) {
    try {
      const doc = { audience: "customer", title, message, type,
        category: opts.category || (type === "offer" ? "offers" : "products"),
        link: opts.link, image: opts.image, price: opts.price,
        oldPrice: opts.oldPrice, discountPercent: opts.discountPercent,
        publishAt: opts.publishAt || new Date(), expiresAt: opts.expiresAt,
        activeCampaign: !!opts.activeCampaign, dedupeKey: opts.dedupeKey };
      if (opts.dedupeKey)
        await Notification.updateOne({ dedupeKey: opts.dedupeKey }, { $setOnInsert: doc }, { upsert: true });
      else await Notification.create(doc);
    } catch (e: any) { console.error("Customer notification failed:", e?.message); }
  }
  // Personal order/delivery notification: only the order owner, deduped
  // per order+status so retries/double taps never duplicate it.
  async function notifyOrderOwner(o: any, status: string) {
    if (!o?.user) return;
    const labels: Record<string, [string, string]> = {
      Confirmed: ["✅ অর্ডার নিশ্চিত হয়েছে", "Order confirmed"],
      Processing: ["📦 অর্ডার প্রস্তুত হচ্ছে", "Order processing started"],
      Packed: ["📦 অর্ডার প্যাক করা হয়েছে", "Order packed"],
      Shipped: ["🚚 অর্ডার পাঠানো হয়েছে", "Order shipped"],
      OutForDelivery: ["🛵 ডেলিভারির পথে", "Out for delivery"],
      Delivered: ["🎉 অর্ডার ডেলিভারি সম্পন্ন", "Order delivered successfully"],
      Cancelled: ["❌ অর্ডার বাতিল হয়েছে", "Order cancelled"],
      Refunded: ["💸 টাকা ফেরত দেওয়া হয়েছে", "Order refunded"],
      ReturnRequested: ["↩️ রিটার্নের অনুরোধ পেয়েছি", "Return requested"],
      Returned: ["↩️ পণ্য ফেরত পেয়েছি", "Return received"],
    };
    const [bn, en] = labels[status] || ["অর্ডারের খবর", "Order update"];
    // Separate categories (audit): cancel/return/payment must not ride
    // the orders category into the Royal channel + new-order voice.
    const category = status === "Cancelled" ? "cancellations"
      : ["ReturnRequested", "Returned"].includes(status) ? "returns"
      : status === "Refunded" ? "payments"
      : ["Shipped", "OutForDelivery", "Delivered"].includes(status) ? "delivery" : "orders";
    const type = status === "Cancelled" ? "order-cancelled"
      : status === "ReturnRequested" ? "return-requested"
      : status === "Returned" ? "return-received"
      : status === "Refunded" ? "payment-refunded" : "order-status";
    try {
      const already = await Notification.exists({ dedupeKey: `order:${o._id}:${status}` });
      await Notification.updateOne(
        { dedupeKey: `order:${o._id}:${status}` },
        { $setOnInsert: { user: o.user, audience: "customer",
          title: `${bn} / ${en}`,
          message: `অর্ডার ${o.orderNumber} • ${status} / Order ${o.orderNumber} • ${status}`,
          type, category,
          link: "/orders", publishAt: new Date(), dedupeKey: `order:${o._id}:${status}` } },
        { upsert: true });
      if (!already) {
        const payload = { title: `${bn} / ${en}`,
          body: `অর্ডার ${o.orderNumber} • ${status} / Order ${o.orderNumber} • ${status}`,
          url: "/orders", tag: `firoza-order-${o.orderNumber}`, category, type, orderNumber: o.orderNumber };
        await Promise.allSettled([
          sendPushToUsers([String(o.user)], payload),
          sendFcmToUsers([String(o.user)], payload),
        ]);
      }
    } catch (e: any) { console.error("Order notification failed:", e?.message); }
  }

  // King 2026-12-23: Paid alone unlocks a verified review (Confirmed /
  // Processing / Shipped included); Cancelled/Refunded never do.
  const reviewEligibleOrder = (o: any) => !!o && o.paymentStatus === "Paid"
    && !["Cancelled", "Refunded"].includes(o.status);

  // King: verified-review request — auto, once per order item, only when
  // the order is Paid and not Cancelled/Refunded (same backend rule).
  // Title is exactly "Write a Review"; deep link lands on the product
  // page review section (#ratings). dedupeKey + unique index make repeat
  // status/payment taps idempotent; already-reviewed items are skipped.
  async function notifyReviewRequests(o: any) {
    if (!o?.user || !reviewEligibleOrder(o)) return;
    try {
      for (const it of o.items || []) {
        if (!it?.product || !it?._id) continue;
        if (await Review.exists({ order: o._id, orderItemId: String(it._id) })) continue;
        const prod: any = await Product.findById(it.product).select("name slug images").lean();
        if (!prod) continue;
        const dedupeKey = `review-request:${o._id}:${it._id}`;
        const already = await Notification.exists({ dedupeKey });
        const link = `/product/${prod.slug || prod._id}?reviewOrder=${o._id}&reviewItem=${it._id}#review-form`;
        await Notification.updateOne({ dedupeKey },
          { $setOnInsert: { user: o.user, audience: "customer",
            title: "Write a Review",
            message: `${prod.name} — অর্ডার ${o.orderNumber} Paid হয়েছে। আপনার মতামত দিন। / ${prod.name} from order ${o.orderNumber} is Paid. Share your review.`,
            type: "review-request", category: "support", link,
            image: prod.images?.[0] || undefined,
            order: o._id, orderNumber: o.orderNumber,
            meta: { product: String(prod._id), orderItemId: String(it._id) },
            publishAt: new Date(), dedupeKey } },
          { upsert: true });
        if (!already) {
          const payload = { title: "Write a Review",
            body: `${prod.name} — order ${o.orderNumber} is Paid. Share your review.`,
            url: link, tag: `firoza-review-${o._id}-${it._id}`, category: "support", type: "review-request", orderNumber: o.orderNumber };
          await Promise.allSettled([
            sendPushToUsers([String(o.user)], payload),
            sendFcmToUsers([String(o.user)], payload),
          ]);
        }
      }
    } catch (e: any) { console.error("Review request notification failed:", e?.message); }
  }

  // Cancellation: customer -> admin+operator, operator -> admin,
  // admin -> operator. Full detail, deduped, audit-logged, deep-linked.
  async function notifyCancellation(o: any, actor: any, previousStatus: string, reason = "") {
    const byRole = actor?.role || "customer";
    const byName = actor?.name || o.guestName || o.address?.fullName || "Customer";
    const roles = byRole === "operator" ? ["admin", "manager"]
      : ["admin", "manager"].includes(byRole) ? ["operator"]
      : ["admin", "manager", "operator"];
    const sum = orderSummary(o);
    const when = dhakaDate(new Date());
    const message = `${sum.text} • আগের অবস্থা ${previousStatus} → Cancelled • বাতিল করেছেন ${byName} (${byRole})${reason ? ` • কারণ: ${reason}` : ""} • ${when} / ${sum.text} • ${previousStatus} -> Cancelled • Cancelled by ${byName} (${byRole})${reason ? ` • Reason: ${reason}` : ""} • ${when}`;
    await notifyStaff({ title: "❌ অর্ডার বাতিল / Order cancelled", message,
      type: "order-cancelled", category: "cancellations",
      link: `/orders?search=${encodeURIComponent(o.orderNumber)}`,
      roles: roles as any, actor, order: o,
      dedupeKey: `cancel:${o._id}`,
      meta: { customer: sum.customer, items: sum.items, amount: o.total,
        previousStatus, status: "Cancelled", cancelledBy: byName, cancelledByRole: byRole, reason } });
    // Assigned operator always hears it (unless they cancelled it).
    if (o.assignedOperator && byRole !== "operator")
      await notifyStaff({ title: "❌ Assigned order cancelled", message, type: "order-cancelled",
        category: "cancellations", link: `/orders?search=${encodeURIComponent(o.orderNumber)}`,
        roles: [], userIds: [String(o.assignedOperator)], actor, order: o,
        dedupeKey: `cancel-assigned:${o._id}` });
  }
  // King: customer order -> admin + operator alarm. The FIRST staff member
  // to accept claims the order (atomic status CAS in the status route);
  // this resolves the shared new-order alarm for everyone else: bell row
  // becomes read/accepted, a silent same-tag push replaces the ringing
  // push, and status emails go out (operator copy in the status route,
  // admin copy for accept). Email already delivered cannot be unsent —
  // the accepted email is the status update that supersedes it.
  async function resolveNewOrderAlarm(o: any, actor: any, resolution: "accepted" | "cancelled") {
    try {
      const staff: any[] = await User.find({ role: { $in: ["admin", "manager", "operator"] },
        isBlocked: { $ne: true } }).select("_id").lean();
      const staffIds = staff.map(u => u._id);
      const by = `${actor?.name || actor?.role || "Staff"} (${actor?.role || "staff"})`;
      const title = resolution === "accepted"
        ? "✅ অর্ডার গ্রহণ হয়েছে — অ্যালার্ম বন্ধ / Order accepted — alarm off"
        : "❌ অর্ডার বাতিল — অ্যালার্ম বন্ধ / Order cancelled — alarm off";
      const message = `${o.orderNumber} • ${resolution === "accepted" ? "Accepted" : "Cancelled"} by ${by} • Status ${o.status}`;
      await Notification.updateOne(
        { dedupeKey: `new-order:${o._id}` },
        { $set: { title, message, isRead: true, resolvedAt: new Date(),
            resolvedBy: actor?._id, resolvedByName: actor?.name || "",
            resolvedByRole: actor?.role || "", resolution,
            meta: { alarm: false, alarmState: resolution, orderId: String(o._id),
              status: o.status, acceptedBy: actor?.name || "", acceptedByRole: actor?.role || "" } },
          $addToSet: { readBy: { $each: staffIds } } });
      const payload = { title, body: message,
        url: `/orders?search=${encodeURIComponent(o.orderNumber)}`,
        tag: `new-order:${o._id}`.slice(0, 64), category: "orders",
        orderNumber: o.orderNumber, type: `order-${resolution}`,
        alarmState: resolution, silent: true } as const;
      const ids = staffIds.map(String);
      if (ids.length) await Promise.allSettled([
        sendPushToUsers(ids, payload), sendFcmToUsers(ids, payload)]);
    } catch (e: any) { console.error("Resolve order alarm failed:", e?.message); }
  }
  async function notifyOperatorActivity(req: Request, action: string, detail: string, link = "/orders", dedupeKey?: string) {
    if (req.user?.role !== "operator") return;
    await notifyStaff({ title: `👷 অপারেটর কাজ / Operator activity: ${action}`,
      message: `${req.user.name || "Operator"} (${req.user.email || ""}): ${detail}`,
      type: "operator-activity", category: "admin", link,
      roles: ["admin", "manager"], actor: req.user, dedupeKey });
  }
  // ---------- MASTER SECURITY (customer + admin only) ----------
  // Operator/manager keep their existing flows exactly; every new surface
  // below refuses non customer/admin roles server-side.
  const secOf = (user: any) => {
    if (!user.security || typeof user.security !== "object") user.security = {};
    const s = user.security;
    if (s.newDeviceAlertsEnabled === undefined) s.newDeviceAlertsEnabled = true;
    if (!Array.isArray(s.knownDevices)) s.knownDevices = [];
    if (!Array.isArray(s.recoveryCodeHashes)) s.recoveryCodeHashes = [];
    return s;
  };
  // King: admin MUST keep at least one high-security method on.
  // Audit fix: only Email 2FA / Authenticator TOTP count — face is an
  // extra check (password change / reset) but does not challenge at
  // login, so face-only admin was not actually gated. A face-only admin
  // now sees the panel gate prompting email/TOTP (never locked out:
  // login still works, setup page stays reachable).
  const highSecurityMethods = (user: any) => {
    const s = secOf(user);
    return [s.email2faEnabled && "email2fa", s.totpEnabled && "totp"]
      .filter(Boolean) as string[];
  };
  const lastHighSecurityBlock = (user: any, removing: string) =>
    user.role === "admin"
    && highSecurityMethods(user).length === 1
    && highSecurityMethods(user)[0] === removing;
  const lastHighSecurityError = (res: any) => res.status(400).json({ success: false,
    code: "ADMIN_HIGH_SECURITY_REQUIRED",
    message: "Admin must keep at least one login high security ON (Email 2FA / Authenticator) — Face alone does not count, turn another one on first / অ্যাডমিনের অন্তত একটি লগইন হাই সিকিউরিটি চালু রাখতে হবে (ইমেইল টু-স্টেপ / অথেনটিকেটর) — শুধু Face যথেষ্ট নয়, আগে আরেকটি চালু করুন" });
  const securitySummary = (user: any) => {
    const s = secOf(user);
    return {
      highSecurity: { required: user.role === "admin",
        met: highSecurityMethods(user).length > 0,
        methods: highSecurityMethods(user) },
      email2faEnabled: !!s.email2faEnabled, totpEnabled: !!s.totpEnabled,
      recoveryCodesRemaining: (s.recoveryCodeHashes || []).length,
      loginAlertsEnabled: !!s.loginAlertsEnabled,
      newDeviceAlertsEnabled: s.newDeviceAlertsEnabled !== false,
      faceEnabled: !!s.faceEnabled, faceConsentAt: s.faceConsentAt || null,
      faceEnrolled: !!(s.faceProvider || s.faceEnrollmentId), face: faceStatus(),
      hasEmail: !!user.email, hasPassword: !!user.passwordHash,
      knownDevices: (s.knownDevices || []).map((d: any) => ({
        id: String(d.fingerprintHash || "").slice(0, 16), label: d.label || "",
        ip: d.ip || "", location: d.location || "",
        firstSeenAt: d.firstSeenAt, lastSeenAt: d.lastSeenAt,
      })),
      lastLoginAt: s.lastLoginAt || null,
    };
  };
  const contextLines = (ctx: RequestContext) => [
    `Time: ${dhakaTime(ctx.at)}`,
    ...deviceInfoLines(ctx),
  ];
  async function recordSecurityEvent(user: any, type: string,
    severity: "info" | "low" | "medium" | "high" | "critical",
    ctx: RequestContext, detail = "") {
    if (!user || !(isSecurityRole(user.role) || user.role === "operator")) return null;
    return SecurityEvent.create({
      user: user._id, role: user.role, type, severity, detail: detail.slice(0, 500),
      ip: ctx.ip, device: ctx.device, browser: ctx.browser, location: ctx.location,
    }).catch(() => null);
  }
  function securityEmail(user: any, subject: string, intro: string, ctx?: RequestContext, extraLines: string[] = []) {
    if (!user?.email || !isSecurityRole(user.role)) return;
    const lines = [intro, "", ...(ctx ? contextLines(ctx) : []), ...extraLines, "",
      "If this was not you, change your password immediately and contact Firoza Super Shop.",
      "Firoza Super Shop will never ask for your password or verification code by phone or message."];
    const html = `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">
      <h2 style="color:#6d28d9">🔐 Firoza Super Shop — Security alert</h2>
      ${lines.map(l => l ? `<p style="margin:6px 0">${esc(l)}</p>` : "").join("")}</div>`;
    void sendMail(user.email, subject, html, lines.join("\n"), { type: "security-alert" }).catch(() => {});
  }
  // Face verification shared by verify / password-change / forgot-password.
  // Server decides identity from the encrypted template; the browser only
  // supplies a live descriptor + blink/head-turn liveness challenge proof.
  const livenessOk = (b: any) => b?.liveness?.blink === true && b?.liveness?.headTurn === true
    && Number(b?.liveness?.frames) >= 5
    && Number(b?.quality?.score) >= 0.5 && Number(b?.quality?.faceRatio) >= 0.12;
  const consumeFaceChallenge = async (userId: any, purpose: string, b: any) => {
    const token = String(b?.challengeToken || "");
    if (!token || token.length > 200) return false;
    const claimed: any = await FaceChallenge.findOneAndUpdate(
      { user: userId, purpose, tokenHash: hashSecurityToken(token),
        expiresAt: { $gt: new Date() }, consumedAt: { $exists: false } },
      { $set: { consumedAt: new Date() } }, { new: true });
    return !!claimed && b?.liveness?.turnDirection === claimed.turnDirection;
  };
  const issueFaceChallenge = async (userId: any, purpose: string) => {
    const token = newSecurityToken();
    const turnDirection = Math.random() < 0.5 ? "left" : "right";
    await FaceChallenge.create({ user: userId, purpose, turnDirection,
      tokenHash: hashSecurityToken(token), expiresAt: new Date(Date.now() + 120_000) });
    return { challengeToken: token, turnDirection, expiresInSeconds: 120 };
  };
  const faceAlertEmailAt = new Map<string, number>();
  const recordFaceAttempt = async (user: any, req: Request, purpose: string,
    result: "success" | "failed", attempt: number) => {
    const ctx = requestContext(req);
    const image = String(req.body?.attemptImage || "");
    const consented = !!secOf(user).faceConsentAt;
    // Evidence pic ONLY on a failed attempt + explicit consent (King).
    // Audit fix: validate JPEG magic bytes + decoded size, not just the
    // data-URL prefix — a renamed non-image must never be stored/mailed.
    const imageBytes = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)
      && image.length <= 700_000
      ? Buffer.from(image.split(",")[1] || "", "base64") : null;
    const imageOk = !!imageBytes && imageBytes.length >= 3
      && imageBytes.length <= 520_000
      && imageBytes[0] === 0xff && imageBytes[1] === 0xd8 && imageBytes[2] === 0xff;
    const imageEnc = result === "failed" && consented && imageOk
      ? encryptSecret(image) : "";
    const doc: any = await FaceAttempt.create({
      user: user._id, role: user.role, purpose, result, attempt, imageEnc,
      ip: ctx.ip, location: ctx.location, device: ctx.device, browser: ctx.browser,
    }).catch(() => null);
    if (result === "failed" && user.email) {
      // Audit fix: alert emails throttled to 1 per 10 min per account+
      // purpose (spam / Brevo quota); every attempt is still recorded
      // with evidence and the staff bell below still fires.
      const throttleKey = `${user._id}:${purpose}`;
      const emailThrottled = Date.now() - (faceAlertEmailAt.get(throttleKey) || 0) < 10 * 60_000;
      if (!emailThrottled) faceAlertEmailAt.set(throttleKey, Date.now());
      {

        const subject = "🚨 Face verification failed — Firoza Super Shop";
        const body = [
          `Hello ${user.name || ""},`,
          "A face verification attempt on your Firoza Super Shop account failed.",
          `Event ID: ${doc?._id || "unknown"}`,
          `Time: ${dhakaTime(ctx.at)}`,
          `Account: ${user.email} (${user.role})`,
          `Purpose: ${purpose}`,
          `Attempt: ${attempt}`,
          `IP: ${ctx.ip || "unknown"}`,
          `Approximate location: ${ctx.location || "unknown"}`,
          `Device: ${ctx.device || "unknown"}`,
          `Browser: ${ctx.browser || "unknown"}`,
          doc?.imageEnc
            ? "Evidence photo: attached to this email and saved encrypted (consent given)."
            : "Evidence photo: none saved (no consent or no photo captured).",
          "If this was you, try again in good light or use email/TOTP verification.",
          "If this was not you, change your password and review Security Settings immediately.",
          "No biometric template, password, OTP or token is included in this email.",
        ].join("\n");
        // Account owner first; shop owner/admin also alerted (King:
        // fail -> owner email), deduped so admin gets one copy.
        const recipients = [...new Set([String(user.email).toLowerCase(),
          ...(await adminEmails().catch(() => [] as string[]))])];
        const results = emailThrottled ? [] : await Promise.all(recipients.map(to => sendMail(to, subject,
          `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto"><h2 style="color:#dc2626">🚨 Face verification failed</h2><pre style="white-space:pre-wrap;font-family:Arial,sans-serif">${esc(body)}</pre></div>`, body,
          { type: "face-failure-alert", ...(imageEnc && image.startsWith("data:image/jpeg;base64,") ? { attachment: { name: "face-evidence.jpg", content: image.split(",")[1] } } : {}) }).catch(() => null)));
        const sent = results.find((r: any) => r?.status === "sent") || results[0];
        if (doc) {
          doc.alertStatus = emailThrottled ? "throttled"
            : sent?.status === "sent" || process.env.NODE_ENV === "test" ? "sent" : "failed";
          if (doc.alertStatus === "sent") doc.alertSentAt = new Date();
          await doc.save().catch(() => {});
        }
        if (true)
          await notifyStaff({ title: `🚨 ${user.role === "admin" ? "Admin" : "Customer"} face verification failed`,
            message: `Failed face attempt ${attempt} from ${ctx.device} • ${ctx.location} • IP ${ctx.ip}`,
            type: "security", category: "security", link: "/security", roles: ["admin"],
            dedupeKey: `face-failed:${doc?._id}` }).catch(() => {});
      }
    }
    return doc;
  };
  type FaceCheck = { ok: true } | { ok: false; status: number; code: string; message: string };
  const verifyFaceForUser = async (user: any, req: Request, purpose: string): Promise<FaceCheck> => {
    const s = secOf(user), ctx = requestContext(req);
    const template: any = await FaceTemplate.findOne({ user: user._id });
    if (!s.faceEnabled || !template)
      return { ok: false, status: 400, code: "FACE_NOT_ENROLLED",
        message: "Face verification is off / ফেস যাচাই বন্ধ" };
    if (template.lockedUntil && template.lockedUntil > new Date())
      return { ok: false, status: 429, code: "FACE_LOCKED",
        message: "Face verification temporarily locked. Please wait 15 minutes. / ফেস যাচাই সাময়িক বন্ধ, ১৫ মিনিট অপেক্ষা করুন" };
    if (!validFaceDescriptor(req.body?.descriptor) || !livenessOk(req.body)
      || !(await consumeFaceChallenge(user._id, purpose, req.body))) {
      // Audit fix: liveness/shape failures count toward the same lockout
      // as mismatches — garbage submissions cannot probe forever.
      const bumped: any = await FaceTemplate.findOneAndUpdate({ _id: template._id },
        { $inc: { failedAttempts: 1 } }, { new: true });
      const attempts = bumped?.failedAttempts || 1;
      if (attempts >= 5)
        await FaceTemplate.updateOne({ _id: template._id },
          { $set: { lockedUntil: new Date(Date.now() + 15 * 60_000) } });
      await recordFaceAttempt(user, req, purpose, "failed", attempts);
      await recordSecurityEvent(user, "face-verify-failed", "high", ctx, `${purpose} liveness`);
      return { ok: false, status: 400, code: "FACE_LIVENESS_REQUIRED",
        message: "Live camera face with blink + directed head turn is required / লাইভ ক্যামেরায় পলক ও নির্দেশিত মাথা ঘোরানো লাগবে" };
    }
    let stored: number[] = [];
    try { stored = JSON.parse(decryptSecret(template.descriptorEnc) || "[]"); } catch { stored = []; }
    const matched = validFaceDescriptor(stored)
      && faceDistance(stored, req.body.descriptor) <= FACE_MATCH_THRESHOLD;
    if (matched) {
      await FaceTemplate.updateOne({ _id: template._id },
        { $set: { failedAttempts: 0, lastVerifiedAt: new Date() }, $unset: { lockedUntil: "" } });
      await recordFaceAttempt(user, req, purpose, "success", 1);
      await recordSecurityEvent(user, "face-verified", "low", ctx, purpose);
      return { ok: true };
    }
    // Atomic increment: parallel guesses cannot slip past the lockout cap.
    const bumped: any = await FaceTemplate.findOneAndUpdate({ _id: template._id },
      { $inc: { failedAttempts: 1 } }, { new: true });
    const attempts = bumped?.failedAttempts || 1;
    if (attempts >= 5)
      await FaceTemplate.updateOne({ _id: template._id },
        { $set: { lockedUntil: new Date(Date.now() + 15 * 60_000) } });
    await recordFaceAttempt(user, req, purpose, "failed", attempts);
    await recordSecurityEvent(user, "face-verify-failed", "high", ctx, purpose);
    return { ok: false, status: 401, code: "FACE_MISMATCH",
      message: "Face verification failed. A security alert has been sent to your email. / ফেস মেলেনি। আপনার ইমেইলে সিকিউরিটি অ্যালার্ট পাঠানো হয়েছে।" };
  };
  // New-device detection + login security email + session issue. Used by
  // password, Google, OTP-verify and 2FA-verified logins only — refresh /
  // bootstrap / profile re-issues never re-alert.
  // King (2026-12-24): every Admin/Operator login emails admin with
  // "✅ Ami login korsi / ❌ Ami kori nai" link buttons (Gmail-safe links,
  // GET changes nothing). No = revoke all sessions + password change
  // option on the secure page. Fire-and-forget: Brevo down never delays
  // login; bell is created regardless.
  async function sendLoginConfirmAlert(user: any, req: Request, via: string) {
    try {
      if (!["admin", "manager", "operator"].includes(user.role)) return;
      const panel = user.role === "operator" ? "operator" : "admin";
      const panelLabel = panel === "admin" ? "Admin" : "Operator";
      const ctx = requestContext(req);
      const yesToken = newSecurityToken(), noToken = newSecurityToken();
      const doc: any = await LoginConfirmRequest.create({
        user: user._id, role: user.role, panel, method: via,
        yesHash: hashSecurityToken(yesToken), noHash: hashSecurityToken(noToken),
        ip: ctx.ip, device: ctx.device, browser: ctx.browser, location: ctx.location,
        deviceInfo: { deviceType: ctx.deviceType, deviceModel: ctx.deviceModel,
          os: ctx.os, osVersion: ctx.osVersion, browser: ctx.browser,
          browserVersion: ctx.browserVersion, timezone: ctx.timezone,
          language: ctx.language, screen: ctx.screen },
        expiresAt: new Date(Date.now() + 24 * 3600_000),
      });
      const base = publicApiBase(req);
      const link = (token: string, decision: string) =>
        `${base}/api/auth/login-confirm?token=${encodeURIComponent(token)}&decision=${decision}`;
      const lines = [
        `${panelLabel} login hoyeche — apni login korsen kina confirm korun.`,
        `A ${panelLabel} login just happened — please confirm it was you.`,
        "",
        `Account: ${user.name || ""} (${user.email || ""})`,
        `Panel: ${panelLabel}`,
        `Login method: ${via}`,
        `Time: ${dhakaTime(ctx.at)}`,
        ...deviceInfoLines(ctx),
        "",
        "✅ Yes, it was me:",
        link(yesToken, "yes"),
        "",
        "❌ No, it wasn't me (all sessions will be logged out):",
        link(noToken, "no"),
        "",
        "Buttons work once and expire in 24 hours. Opening the link alone changes nothing.",
      ];
      const btn = (token: string, decision: string, label: string, bg: string) =>
        `<a href="${esc(link(token, decision))}" style="display:inline-block;margin:6px 4px;background:${bg};color:#fff;font-weight:bold;padding:12px 22px;border-radius:999px;text-decoration:none">${label}</a>`;
      const html = `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">`
        + `<h2 style="color:#6d28d9">🔐 ${panelLabel} login — apni login korsen?</h2>`
        + lines.slice(0, 14).map(l => l ? `<p style="margin:6px 0">${esc(l)}</p>` : "").join("")
        + `<div style="text-align:center">${btn(yesToken, "yes", "✅ Yes, it was me", "#16a34a")}${btn(noToken, "no", "❌ No, it wasn't me", "#dc2626")}</div>`
        + `<p style="color:#94a3b8;font-size:13px">Buttons work once and expire in 24 hours. Opening the link alone changes nothing. Firoza Super Shop will never ask for your password or code.</p></div>`;
      await notifyStaff({ title: `🔐 ${panelLabel} login hoyeche — apni korsen?`,
        message: `Eta apnar nijer login alert — criminal na. Apni na hole email-er "No" button chapben. • ${user.name || ""} (${user.email || ""}) • ${via} • ${deviceInfoLines(ctx).join(" • ")} • ${dhakaTime(ctx.at)}`,
        type: "login-confirm", category: "security",
        link: panel === "admin" ? "/security" : "/operators",
        roles: ["admin", "manager"], actor: user,
        dedupeKey: `login-confirm:${doc._id}` }).catch(() => {});
      const recipients = [...new Set([
        ...(await adminEmails().catch(() => [] as string[])),
        "firozasuparshop@gmail.com",
      ])];
      await Promise.allSettled(recipients.map(to => sendMail(to,
        `🔐 ${panelLabel} login hoyeche — apni korsen? Firoza Super Shop`,
        html, lines.join("\n"),
        { type: "login-confirm-alert", dedupeKey: `login-confirm:${doc._id}:${to}` })));
    } catch (e: any) { console.error("login confirm alert failed:", e?.message || e); }
  }

  // King (2026-12-24): operator create/email/password change -> invite
  // email to operator Gmail. Plain password NEVER emailed: one-time
  // set-password link (48h) + panel links + Google login note.
  async function sendOperatorInvite(operator: any, reason: string, req: Request) {
    const email = String(operator.email || "").toLowerCase();
    await OperatorInvite.updateMany({ user: operator._id, status: "pending" },
      { $set: { status: "expired" } }).catch(() => {});
    const token = newSecurityToken();
    const invite: any = await OperatorInvite.create({
      user: operator._id, email, tokenHash: hashSecurityToken(token), reason,
      expiresAt: new Date(Date.now() + 48 * 3600_000),
    });
    const base = publicApiBase(req);
    const setLink = `${base}/api/auth/operator-invite?token=${encodeURIComponent(token)}`;
    const vercelPanel = "https://firoza-super-shop-1j8x.vercel.app/login";
    const lines = [
      `Assalamu alaikum ${operator.name || ""},`,
      "Firoza Super Shop operator account ready hoyeche. / Your Firoza Super Shop operator account is ready.",
      "",
      `Login email: ${email}`,
      "",
      "Nijer password set korun (link 48 ghonta, ekbar use hobe): / Set your own password (link works once, 48 hours):",
      setLink,
      "",
      "Operator Panel login:",
      vercelPanel,
      "",
      "Ei Gmail diyei Continue with Google diyeo login korte parben. / You can also use Continue with Google with this same Gmail.",
      "Password email-e pathano hoy nai — nijer password nije set korun. / Your password is never sent by email.",
    ];
    const html = `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">`
      + `<h2 style="color:#6d28d9">👷 Firoza Super Shop — Operator account ready</h2>`
      + lines.map(l => l ? `<p style="margin:6px 0">${esc(l)}</p>` : "").join("")
      + `<div style="text-align:center"><a href="${esc(setLink)}" style="display:inline-block;margin:8px 4px;background:#6d28d9;color:#fff;font-weight:bold;padding:12px 22px;border-radius:999px;text-decoration:none">Password set koro</a>`
      + `<a href="${vercelPanel}" style="display:inline-block;margin:8px 4px;background:#16a34a;color:#fff;font-weight:bold;padding:12px 22px;border-radius:999px;text-decoration:none">Operator Panel</a></div></div>`;
    const result = await sendMail(email,
      "👷 Firoza Super Shop operator account ready — password set koro",
      html, lines.join("\n"),
      { type: "operator-invite", dedupeKey: `operator-invite:${invite._id}` })
      .catch((e: any) => ({ to: email, status: "failed" as const, error: e?.message || "send error" }));
    invite.emailStatus = result.status;
    await invite.save().catch(() => {});
    const ok = result.status === "sent";
    await notifyStaff({ title: ok ? "📧 Operator invite email geche" : "⚠️ Operator invite email jay nai",
      message: `${operator.name || ""} (${maskEmail(email)}) — ${reason} — email ${result.status}${ok ? "" : " — Operator Control theke abar pathan / resend from Operator Control"}`,
      type: "operator-invite", category: "security", link: "/operators",
      roles: ["admin", "manager"], actor: req.user,
      dedupeKey: `operator-invite-bell:${invite._id}` }).catch(() => {});
    if (!ok) {
      const recipients = [...new Set([...(await adminEmails().catch(() => [] as string[])), "firozasuparshop@gmail.com"])];
      void Promise.allSettled(recipients.map(to => sendMail(to,
        "⚠️ Operator invite email failed — Firoza Super Shop",
        `<div style="font-family:Arial,sans-serif;padding:20px"><h2 style="color:#dc2626">⚠️ Invite email failed</h2><p>${esc(operator.name || "")} (${esc(maskEmail(email))}) — ${esc(result.status)}. Operator Control theke Resend korun.</p></div>`,
        `Operator invite email failed for ${operator.name || ""} (${maskEmail(email)}): ${result.status}. Resend from Admin -> Operator Control.`,
        { type: "operator-invite-failed", dedupeKey: `operator-invite-failed:${invite._id}:${to}` })));
    }
    logActivity(req, "operator-invite", `${operator.name} (${maskEmail(email)}) ${reason} email=${result.status}`);
    return { status: result.status, email: maskEmail(email), sent: ok };
  }
  async function afterLogin(user: any, req: Request, via: string) {
    const ctx = requestContext(req);
    // King: operator different-device login -> email alert to admin AND
    // the operator (+ bell/push). First-ever device is the baseline;
    // refresh/bootstrap never reach here, so no repeat alerts.
    if (user.role === "operator") {
      const s = secOf(user);
      const known = (s.knownDevices || []).find((d: any) => d.fingerprintHash === ctx.fingerprint);
      const firstEver = !(s.knownDevices || []).length;
      if (known) {
        known.lastSeenAt = new Date(); known.ip = ctx.ip; known.location = ctx.location;
        known.label = `${ctx.device} • ${ctx.browser}`;
      } else {
        s.knownDevices = [...(s.knownDevices || []), {
          fingerprintHash: ctx.fingerprint, label: `${ctx.device} • ${ctx.browser}`,
          ip: ctx.ip, location: ctx.location, firstSeenAt: new Date(), lastSeenAt: new Date(),
        }].slice(-20);
      }
      s.lastLoginAt = new Date();
      await user.save().catch(() => {});
      if (!known && !firstEver) {
        await recordSecurityEvent(user, "operator-new-device-login", "high", ctx, `via ${via}`);
        const phones = [...new Set([user.phone, ...(user.phones || [])].filter(Boolean))].join(", ");
        const message = `Operator ${user.name || ""} (${user.email || ""}${phones ? ` • ${phones}` : ""}) signed in on a NEW device: ${ctx.device} • ${ctx.browser} • IP ${ctx.ip || "unknown"} • ${ctx.location} • ${dhakaTime(ctx.at)}`;
        await notifyStaff({ title: "🚨 Operator new device login / অপারেটর নতুন ডিভাইসে লগইন",
          message, type: "operator-new-device", category: "security", link: "/operators",
          roles: ["admin", "manager"], userIds: [String(user._id)], actor: user,
          dedupeKey: `operator-new-device:${user._id}:${ctx.fingerprint}` }).catch(() => {});
        const recipients = [...new Set([...(await adminEmails().catch(() => [] as string[])),
          ...(user.email ? [String(user.email).toLowerCase()] : [])])];
        const subject = "🚨 Operator new device login — Firoza Super Shop";
        const text = [
          `Operator name: ${user.name || ""}`,
          `Operator email: ${user.email || ""}`,
          ...(phones ? [`Operator phone: ${phones}`] : []),
          ...deviceInfoLines(ctx),
          `Time: ${dhakaTime(ctx.at)}`,
          "",
          "If this was not the operator, block the operator account and change the operator password from Admin → Operator Control immediately.",
          "Operators cannot change their own password — only admin can."].join("\n");
        const html = `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">`
          + `<h2 style="color:#dc2626">🚨 Operator new device login</h2>`
          + text.split("\n").map(l => l ? `<p style="margin:6px 0">${esc(l)}</p>` : "").join("") + `</div>`;
        await Promise.allSettled(recipients.map(to => sendMail(to, subject, html, text,
          { type: "operator-new-device-login",
            dedupeKey: `operator-new-device:${user._id}:${ctx.fingerprint}:${to}` })));
        logActivity(req, "operator-new-device-login", `${user.name} (${user.email}) ${ctx.device} ${ctx.browser}`, user);
      }
    }
    if (isSecurityRole(user.role)) {
      const s = secOf(user);
      const known = (s.knownDevices || []).find((d: any) => d.fingerprintHash === ctx.fingerprint);
      const firstEver = !(s.knownDevices || []).length;
      if (known) {
        known.lastSeenAt = new Date(); known.ip = ctx.ip; known.location = ctx.location;
        known.label = `${ctx.device} • ${ctx.browser}`;
      } else {
        s.knownDevices = [...(s.knownDevices || []), {
          fingerprintHash: ctx.fingerprint, label: `${ctx.device} • ${ctx.browser}`,
          ip: ctx.ip, location: ctx.location, firstSeenAt: new Date(), lastSeenAt: new Date(),
        }].slice(-20);
      }
      s.lastLoginAt = new Date();
      await user.save().catch(() => {});
      if (!known && !firstEver) {
        await recordSecurityEvent(user, "new-device-login", "medium", ctx, `via ${via}`);
        if (s.newDeviceAlertsEnabled !== false)
          securityEmail(user, "🔐 New device login — Firoza Super Shop",
            `Hello ${user.name || ""}, your Firoza Super Shop account was just signed in on a NEW device.`, ctx);
        await Notification.create({
          user: user.role === "customer" ? user._id : undefined,
          audience: user.role === "customer" ? "customer" : "admin",
          adminOnly: user.role !== "customer",
          recipientUsers: user.role === "customer" ? [] : [user._id],
          title: "🔐 New device login", type: "security", category: "security",
          message: `New device sign-in: ${ctx.device} • ${ctx.browser} • ${ctx.location} • ${dhakaTime(ctx.at)}`,
          publishAt: new Date(),
        }).catch(() => {});
      } else {
        await recordSecurityEvent(user, firstEver ? "first-device-login" : "login", "info", ctx, `via ${via}`);
        if (s.loginAlertsEnabled)
          securityEmail(user, "🔐 Login alert — Firoza Super Shop",
            `Hello ${user.name || ""}, your Firoza Super Shop account was just signed in.`, ctx);
      }
    }
    void sendLoginConfirmAlert(user, req, via);
    return issueSession(user, req);
  }
  const twoFactorMethods = (user: any): string[] => {
    if (!isSecurityRole(user.role)) return [];
    const s = secOf(user); const methods: string[] = [];
    if (s.email2faEnabled && user.email) methods.push("email");
    if (s.totpEnabled) methods.push("totp");
    if (s.faceEnabled && (s.faceEnrollmentId || s.faceProvider)) methods.push("face");
    if (methods.length && (s.recoveryCodeHashes || []).length) methods.push("recovery");
    return methods;
  };
  // Creates a 2FA challenge (no session yet). Email code is awaited: if it
  // cannot be delivered and email is the only method, login must fail
  // honestly (503) rather than lock the owner out or wave them through.
  async function createTwoFactorChallenge(user: any, req: Request, via: string) {
    const ctx = requestContext(req);
    const methods = twoFactorMethods(user);
    const rawToken = newSecurityToken();
    const emailCode = methods.includes("email") ? String(crypto.randomInt(100000, 1000000)) : "";
    const challenge: any = await TwoFactorChallenge.create({
      user: user._id, tokenHash: hashSecurityToken(rawToken),
      emailCodeHash: emailCode ? hashCode(emailCode) : "", methods, via,
      ip: ctx.ip, device: ctx.device, browser: ctx.browser, location: ctx.location,
      expiresAt: new Date(Date.now() + 5 * 60_000),
    });
    let emailDelivered = false;
    if (emailCode) {
      const lines = [`Your Firoza Super Shop login verification code is ${emailCode}.`,
        "It expires in 5 minutes. Do not share it with anyone.", "", ...contextLines(ctx)];
      const result = await sendMail(user.email, `${emailCode} — Firoza Super Shop login code (5 minutes)`,
        `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">
          <h2 style="color:#6d28d9">🔐 Login verification</h2>
          <p style="font-size:32px;font-weight:900;letter-spacing:6px">${emailCode}</p>
          ${lines.slice(1).map(l => l ? `<p style="margin:6px 0">${esc(l)}</p>` : "").join("")}</div>`,
        lines.join("\n"), { type: "security-2fa-email" }).catch(() => null);
      emailDelivered = result?.status === "sent"
        || (process.env.NODE_ENV === "test" && !process.env.BREVO_API_KEY);
      // King 2026-12-24: email down must not lock admin out when TOTP,
      // recovery code or Face is also enabled — offer those instead.
      if (!emailDelivered && !methods.some(m => m !== "email")) {
        await TwoFactorChallenge.deleteOne({ _id: challenge._id }).catch(() => {});
        return { error: "Verification email could not be delivered right now. Please try again shortly or contact the shop. / যাচাই ইমেইল পাঠানো যায়নি — একটু পরে চেষ্টা করুন", status: 503 as const };
      }
    }
    await recordSecurityEvent(user, "2fa-challenge", "low", ctx, `via ${via}; methods ${methods.join(",")}`);
    return { challengeToken: rawToken, methods, emailDelivered,
      ...(process.env.NODE_ENV === "test" && emailCode ? { devCode: emailCode } : {}) };
  }
  const securityRoleOnly = (req: Request, res: Response, next: NextFunction) =>
    isSecurityRole(req.user?.role) ? next()
      : res.status(403).json({ success: false, message: "Security settings are for customer, admin and manager accounts only / নিরাপত্তা সেটিংস শুধু কাস্টমার, অ্যাডমিন ও ম্যানেজারের জন্য" });
  // Sensitive change confirmation (King, 2026-12-23): turning a security
  // setting OFF, or viewing recovery codes again, needs BOTH steps —
  // current password first (verified before any code is sent), then the
  // emailed 6-digit code. The code is bound to one named action, expires
  // in 5 minutes, is single-use, and dies after 5 wrong guesses. A
  // password/TOTP/recovery code alone no longer turns anything off.
  // Phone-only accounts (no email to send to) confirm with password only,
  // so they are never locked out of their own settings.
  const SETTINGS_ACTIONS: Record<string, string> = {
    "disable-email-2fa": "turn OFF email two-step verification",
    "disable-totp": "turn OFF authenticator app (TOTP)",
    "disable-login-alerts": "turn OFF email on every login",
    "disable-new-device-alerts": "turn OFF email on new-device login",
    "disable-face": "turn OFF face verification",
    "enable-email-2fa": "turn ON email two-step verification",
    "enable-totp": "turn ON authenticator app (TOTP)",
    "face-enroll": "enroll / replace your face verification",
    "change-email": "change your login email",
    "change-email-new": "verify your NEW login email",
    "recovery-codes": "view new recovery codes (old codes will stop working)",
  };
  async function claimSettingsConfirmation(user: any, body: any, action: string,
    opts: { tokenKey?: string; codeKey?: string; targetEmail?: string } = {}): Promise<boolean> {
    if (!opts.targetEmail && !user.email && user.passwordHash && body?.currentPassword
      && await verifyPassword(String(body.currentPassword), user.passwordHash)) return true;
    const token = String(body?.[opts.tokenKey || "confirmationToken"] || "");
    const code = String(body?.[opts.codeKey || "confirmCode"] || "").trim();
    if (!token || token.length > 200 || !/^\d{6}$/.test(code)) return false;
    const claimed = await TwoFactorChallenge.findOneAndUpdate(
      { user: user._id, via: "settings", action, tokenHash: hashSecurityToken(token),
        ...(opts.targetEmail ? { targetEmail: opts.targetEmail } : {}),
        emailCodeHash: hashCode(code), expiresAt: { $gt: new Date() },
        consumedAt: { $exists: false }, attempts: { $lt: 5 } },
      { $set: { consumedAt: new Date() } }, { new: true }).catch(() => null);
    if (claimed) return true;
    // Wrong guess: count it against this challenge; 5th guess kills it.
    const bumped: any = await TwoFactorChallenge.findOneAndUpdate(
      { user: user._id, via: "settings", action, tokenHash: hashSecurityToken(token),
        expiresAt: { $gt: new Date() }, consumedAt: { $exists: false } },
      { $inc: { attempts: 1 } }, { new: true }).catch(() => null);
    if (bumped && bumped.attempts >= 5) {
      bumped.consumedAt = new Date(); await bumped.save().catch(() => {});
    }
    return false;
  }
  const settingsConfirmError = (res: Response) => res.status(400).json({ success: false,
    code: "SETTINGS_CONFIRMATION_REQUIRED",
    message: "Password + email code confirmation required — enter your current password, get the code by email, then confirm / পাসওয়ার্ড দিয়ে ইমেইলের কোড এনে নিশ্চিত করুন" });
  // Audit fix: ENABLING security also needs re-authentication — a stolen
  // session alone must not turn on attacker-controlled 2FA/face or mint
  // recovery codes. Password accounts: current password. Passwordless
  // (Google) accounts: password-verified email confirmation code bound
  // to the enable action (confirm-code endpoint above).
  async function requireEnableReauth(user: any, body: any, action: string): Promise<boolean> {
    if (user.passwordHash)
      return !!body?.currentPassword
        && await verifyPassword(String(body.currentPassword), user.passwordHash);
    if (user.email) return claimSettingsConfirmation(user, body, action);
    return false;
  }
  const enableReauthError = (res: Response) => res.status(400).json({ success: false,
    code: "REAUTH_REQUIRED",
    message: "Enter your current password to turn this on / চালু করতে বর্তমান পাসওয়ার্ড দিন" });
  const apiBase = () => publicApiBase();
  // Approve/reject block embedded in the SAME email as the reset OTP (one
  // mail, no extra Brevo send): context + two single-use POST forms.
  // POST-only means mail-scanner link prefetch can never decide for you.
  function resetDecisionExtra(ctx: RequestContext, approveToken: string, rejectToken: string) {
    const action = `${apiBase()}/api/auth/password-reset/decision`;
    // Gmail disables <form> in email ("Forms are disabled in Gmail"), so
    // buttons are plain links. The link only opens a confirm page in the
    // browser (GET consumes nothing — mail-scanner prefetch is harmless);
    // the actual decision is the POST form on that landing page.
    const link = (token: string, decision: string) =>
      `${action}?token=${encodeURIComponent(token)}&decision=${decision}`;
    const form = (token: string, decision: string, label: string, bg: string) =>
      `<a href="${esc(link(token, decision))}" style="display:inline-block;margin:6px 4px;background:${bg};color:#fff;font-weight:bold;padding:12px 22px;border-radius:999px;text-decoration:none">${label}</a>`;
    const lines = contextLines(ctx);
    return {
      html: `<div style="margin-top:20px;border-top:1px dashed #e2e8f0;padding-top:16px;text-align:left">
        <p style="font-size:15px;font-weight:900;color:#1e1b4b;margin:0 0 8px">🔐 Was this you? / এটা কি আপনি?</p>
        ${lines.map(l => `<p style="font-size:13px;color:#475569;margin:3px 0">${esc(l)}</p>`).join("")}
        <p style="font-size:13px;color:#475569;margin:10px 0 4px">If you requested this reset, approve it and use the code above within 5 minutes.
        If not, reject it — the code is cancelled at once and new reset requests pause for 15 minutes.</p>
        <div style="text-align:center">${form(approveToken, "approve", "✅ Approve / অনুমোদন", "#16a34a")}${form(rejectToken, "reject", "🚫 Reject / বাতিল", "#dc2626")}</div>
        <p style="font-size:12px;color:#94a3b8;margin:8px 0 0">These buttons work once and expire in 30 minutes. Firoza Super Shop will never ask for your code.</p>
      </div>`,
      text: ["Was this you? Password reset request details:", ...lines,
        `Approve: ${link(approveToken, "approve")}`,
        `Reject: ${link(rejectToken, "reject")}`,
        "Each link opens a confirm page — nothing changes until you press the button there (single-use, expires in 30 minutes).",
        "If this was not you, reject it — the code is cancelled immediately."].join("\n"),
    };
  }

  const healthBody = () => ({ success: true, service: "firoza-super-shop", build: "vercel-api-v4",
    db: mongoose.connection.readyState === 1 ? "connected" : "disconnected" });
  app.get("/api/health", (_req, res) => res.json(healthBody()));
  // Audit bug 7: opening the API root used to fall through with no route
  // (raw 500/404 in production). Root + /api answer a friendly health JSON
  // 200 — no DB needed, nothing sensitive exposed.
  const rootHandler = (_req: Request, res: Response) => res.json({ ...healthBody(),
    message: "Firoza Super Shop API চলছে / Firoza Super Shop API is running",
    health: "/api/health", products: "/api/products" });
  app.get("/", rootHandler);
  app.get("/api", rootHandler);
  app.get("/api/app-version", (_req,res)=>res.json({success:true,data:{
    customer:{version:"3.5",url:"https://firoza-super-shop-wv57.vercel.app/downloads/firoza-super-shop.apk"},
    admin:{version:"3.13",url:"https://firoza-super-shop-wv57.vercel.app/downloads/firoza-admin.apk"},
    operator:{version:"3.13",url:"https://firoza-super-shop-wv57.vercel.app/downloads/firoza-operator.apk"}}}));
  // Update fallback for old app WebViews without the downloadUpdate bridge:
  // plain https on the API host -> old wrapper opens system browser -> APK.
  // (intent-scheme URL failed with ERR_UNKNOWN_URL_SCHEME, King screenshot 2027-01-02.)
  app.get("/api/app-download/:app", (req,res)=>{
    const urls:Record<string,string>={customer:"https://firoza-super-shop-wv57.vercel.app/downloads/firoza-super-shop.apk",admin:"https://firoza-super-shop-wv57.vercel.app/downloads/firoza-admin.apk",operator:"https://firoza-super-shop-wv57.vercel.app/downloads/firoza-operator.apk"};
    const url=urls[String(req.params.app||"")];
    if(!url)return res.status(404).json({success:false,message:"Unknown app"});
    return res.redirect(302,url);
  });
  // King 2026-12-28: kono option bug hole Admin notification + email.
  // Public reporter (customer web too): rate-limited, sanitized+d deduped
  // server-side (1/error/hour), Admin-only notification + admin email.
  app.post("/api/bug-report", rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false }), async (req, res) => {
    const b = req.body || {};
    const source = ["customer-web", "admin-web", "operator-web"].includes(b.source) ? b.source : "customer-web";
    const kind = ["js-error", "unhandled-rejection", "react-boundary", "api-5xx", "api-network"].includes(b.kind) ? b.kind : "js-error";
    const r = await reportBug({ source, kind, message: String(b.message || "Unknown error"),
      detail: String(b.detail || ""), page: String(b.page || "/"),
      userAgent: String(req.headers["user-agent"] || b.userAgent || "") });
    res.json({ success: true, data: r });
  });
  app.get("/api/admin/bug-alert/settings", auth, managerOnly, async (_req, res) =>
    res.json({ success: true, data: { ...(await bugAlertSettings()), brevo: await brevoStatus() } }));
  app.patch("/api/admin/bug-alert/settings", auth, managerOnly, async (req, res) => {
    const cur = await bugAlertSettings();
    const next = {
      emailEnabled: req.body?.emailEnabled !== undefined ? req.body.emailEnabled === true : cur.emailEnabled,
      notificationEnabled: req.body?.notificationEnabled !== undefined ? req.body.notificationEnabled === true : cur.notificationEnabled,
    };
    await Setting.findOneAndUpdate({ key: "bugAlerts" },
      { $set: { bugAlerts: next, updatedBy: req.user._id } }, { new: true, upsert: true });
    res.json({ success: true, data: next });
  });
  app.post("/api/admin/bug-alert/test", auth, managerOnly,
    rateLimit({ windowMs: 60_000, max: 5, standardHeaders: true, legacyHeaders: false }), async (req, res) => {
    const r = await reportBug({ source: "admin-web", kind: "test",
      message: "Bug alert test — Admin notification + email kaj kortese kina",
      page: "/reminders", userAgent: String(req.headers["user-agent"] || "") });
    res.json({ success: true, data: r });
  });

  // ---------- AUTH ----------
  const registerSchema = z.object({
    name: z.string().trim().min(2).max(80),
    email: z.preprocess(v => (typeof v === "string" && !v.trim() ? undefined : v),
      z.string().trim().email().max(120).optional()),
    phone: z.preprocess(v => (typeof v === "string" && !v.trim() ? undefined : v),
      z.string().trim().max(20).optional())
      .refine(v => !v || /^01[3-9]\d{8}$/.test(normalizePhone(v)), { message: "সঠিক মোবাইল নম্বর দিন (01 দিয়ে ১১ সংখ্যা) / Valid mobile number required (11 digits starting 01)" }),
    // bcrypt silently truncates past 72 bytes; cap new passwords there so
    // two different passwords can never compare equal.
    password: z.string().min(6).max(72), confirmPassword: z.string().max(72).optional(),
    area: z.string().trim().max(120).optional(), address: z.string().trim().max(500).optional(),
    updateConsent: z.literal(true, { message: "সাইন আপ করতে অ্যাকাউন্ট আপডেট ও শর্তের বক্সে টিক দিন / Please tick the account updates and terms box to sign up" }),
    marketingConsent: z.boolean().optional(),
  }).refine(d => d.email || d.phone, { message: "Email or phone required" })
    .refine(d => !d.confirmPassword || d.confirmPassword === d.password, { message: "Passwords do not match" });
  app.get("/api/images/:id", async (req, res) => {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).end();
    const img: any = await StoredImage.findById(req.params.id).lean().catch(() => null);
    if (!img) return res.status(404).end();
    const etag = `"${img.sha256}"`;
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    res.set({ "Content-Type": img.contentType, "Content-Length": String(img.size),
      "Cache-Control": "public, max-age=31536000, immutable", ETag: etag,
      "X-Content-Type-Options": "nosniff" });
    res.send(Buffer.from(img.data.buffer || img.data));
  });

  app.post("/api/auth/register", async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0].message });
    const { name, password, marketingConsent, updateConsent, area, address } = parsed.data;
    // King: nobody signs up as the shop/staff (Verified Shop, Admin, ...).
    if (isReservedName(name))
      return res.status(400).json({ success: false, code: "RESERVED_NAME", message: RESERVED_NAME_MESSAGE }); const email = parsed.data.email?.trim().toLowerCase(); const phone = parsed.data.phone ? normalizePhone(parsed.data.phone) : undefined;
    if (email && await User.findOne({ email })) return res.status(409).json({ success: false, message: "Email already registered" });
    if (phone && await User.findOne({ phone })) return res.status(409).json({ success: false, message: "Phone already registered" });
    const user = await User.create({ name, email, phone, passwordHash: await hashPassword(password), role: "customer",
      addresses: (area || address) ? [{ label: "Home", fullName: name, phone, area: area || "", details: address || "", isDefault: true }] : [],
      marketingConsent: !!marketingConsent, marketingConsentAt: marketingConsent ? new Date() : undefined,
      updateConsent: !!updateConsent, updateConsentAt: new Date() });
    await notifyStaff({ title: "👤 নতুন কাস্টমার / New customer registration",
      message: `${name}${email ? ` • ${email}` : ""}${phone ? ` • ${phone}` : ""}`,
      type: "registration", category: "admin", link: "/customers",
      roles: ["admin", "manager"], dedupeKey: `registration:${user._id}` }).catch(() => {});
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
    if (!target || !code || String(code).length > 10) return res.status(400).json({ success: false, message: "Email/phone and code required" });
    // Customer verification only, checked BEFORE consuming the code:
    // staff (esp. operator, whose login revokes prior sessions) must not
    // mint a session through OTP, and a blocked account gets no token.
    const user: any = await User.findOne(email ? { email: target } : { phone: target });
    if (!user || user.role !== "customer")
      return res.status(400).json({ success: false, message: "Incorrect OTP" });
    if (user.isBlocked) return res.status(403).json({ success: false, message: "Account blocked" });
    const err = await verifyOtp(target, channel, String(code));
    if (err) return res.status(400).json({ success: false, message: err });
    if (email) user.emailVerified = true; else user.phoneVerified = true;
    await user.save();
    // OTP-verify mints a session, so it must not bypass enabled 2FA.
    if (twoFactorMethods(user).length) {
      const ch: any = await createTwoFactorChallenge(user, req, "otp");
      if (ch.error) return res.status(ch.status).json({ success: false, message: ch.error });
      res.locals.twoFactorChallenge = true;
      return res.json({ success: true, message: "Verified — enter your verification code", requires2fa: true,
        challengeToken: ch.challengeToken, methods: ch.methods, ...(ch.devCode ? { devCode: ch.devCode } : {}) });
    }
    res.json({ success: true, message: "Verified", user: publicUser(user), ...(await afterLogin(user, req, "otp")) });
  });

  app.post("/api/auth/resend-otp", async (req, res) => {
    const { email, phone } = req.body || {};
    const target = email ? String(email).trim().toLowerCase() : normalizePhone(phone);
    if (!target) return res.status(400).json({ success: false, message: "Email or phone required" });
    // Only for an existing customer account: no OTP mail-bombing arbitrary
    // addresses, no staff OTP sessions. Generic reply either way.
    const user: any = await User.findOne(email ? { email: target } : { phone: target });
    if (!user || user.role !== "customer" || user.isBlocked)
      return res.json({ success: true, message: "If account exists, OTP sent", otpDelivered: false });
    const r: any = await issueOtp(target, email ? "email" : "sms");
    if (r.error) return res.status(r.status || 400).json({ success: false, message: r.error });
    res.json({ success: true, message: "OTP sent", otpDelivered: r.delivered, ...(r.devCode ? { devOtp: r.devCode } : {}) });
  });

  // Compared against when the account/hash is missing, so response timing
  // does not reveal whether an email/phone is registered.
  const DUMMY_HASH = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";
  app.post("/api/auth/login", loginLimiter, async (req, res) => {
    const { email, phone } = req.body || {};
    const password = typeof req.body?.password === "string" ? req.body.password.slice(0, 256) : "";
    if (!email && !phone) return res.status(401).json({ success: false, message: "Invalid credentials" });
    const loginEmail = email ? String(email).trim().toLowerCase() : "";
    // King (2026-12-24): staff panels tag their login so an unknown /
    // non-matching email attempt alerts admin (email + bell). The reply
    // stays generic "Invalid credentials" — existence is never revealed.
    const panel = ["admin", "operator"].includes(String(req.body?.panel || ""))
      ? String(req.body.panel) as "admin" | "operator" : null;
    const panelRoles = panel === "admin" ? ["admin", "manager", "operator"]
      : panel === "operator" ? ["operator"] : null;
    const user: any = await User.findOne(email ? { email: loginEmail } : { phone: normalizePhone(phone) });
    const passwordOk = await verifyPassword(password, user?.passwordHash || DUMMY_HASH);
    const panelMismatch = !!panel && !!loginEmail
      && (!user || !panelRoles!.includes(user.role));
    if (!user || !user.passwordHash || !passwordOk || panelMismatch) {
      if (panelMismatch)
        void alertUnknownStaffLogin(req, { panel: panel!, attemptedEmail: loginEmail,
          method: "password", targeted: user || undefined });
      if (user && user.role !== "customer") logActivity(req, "login-failed", user.email || "", user);
      if (user && isSecurityRole(user.role)) {
        const ctx = requestContext(req);
        await recordSecurityEvent(user, "login-failed", "low", ctx);
        // Burst of failures = possible guessing: one high alert per burst.
        const recent = await SecurityEvent.countDocuments({ user: user._id, type: "login-failed",
          createdAt: { $gte: new Date(Date.now() - 15 * 60_000) } }).catch(() => 0);
        if (recent === 5) {
          await recordSecurityEvent(user, "login-failure-burst", "high", ctx, "5 failed logins in 15 minutes");
          securityEmail(user, "🚨 Repeated failed logins — Firoza Super Shop",
            `Hello ${user.name || ""}, there were 5 failed login attempts on your account in 15 minutes.`, ctx);
        }
      }
      return res.status(401).json({ success: false, message: "Invalid credentials" });
    }
    if (user.isBlocked) {
      if (user.role !== "customer") logActivity(req, "login-blocked", user.email || "", user);
      return res.status(403).json({ success: false, message: "Account blocked" });
    }
    if (user.role !== "customer") logActivity(req, "login", user.email || "", user);
    // Optional 2FA (customer+admin, default off): password alone mints NO
    // session until the challenge is answered.
    if (twoFactorMethods(user).length) {
      const ch: any = await createTwoFactorChallenge(user, req, "password");
      if (ch.error) return res.status(ch.status).json({ success: false, message: ch.error });
      res.locals.twoFactorChallenge = true;
      return res.json({ success: true, requires2fa: true, challengeToken: ch.challengeToken,
        methods: ch.methods, emailDelivered: ch.emailDelivered,
        message: "Enter your verification code / যাচাই কোড দিন",
        ...(ch.devCode ? { devCode: ch.devCode } : {}) });
    }
    // King persistent login: every device gets its own refresh session;
    // a new login never kicks out admin/operator on another device.
    res.json({ success: true, user: publicUser(user), ...(await afterLogin(user, req, "password")) });
  });

  // 2FA verify/resend: single-use challenge, 5 attempts, 5-minute expiry.
  app.post("/api/auth/2fa/verify", twoFactorLimiter, async (req, res) => {
    const rawToken = String(req.body?.challengeToken || "");
    const code = String(req.body?.code || "").trim();
    if (!rawToken || rawToken.length > 200 || !code || code.length > 20)
      return res.status(400).json({ success: false, message: "Verification code required / যাচাই কোড দিন" });
    const challenge: any = await TwoFactorChallenge.findOne({ tokenHash: hashSecurityToken(rawToken) });
    if (!challenge || challenge.consumedAt || challenge.expiresAt <= new Date())
      return res.status(401).json({ success: false, message: "Verification expired — login again / যাচাইয়ের সময় শেষ — আবার লগইন করুন" });
    const user: any = await User.findById(challenge.user);
    if (!user || user.isBlocked || !isSecurityRole(user.role))
      return res.status(401).json({ success: false, message: "Invalid session" });
    const s = secOf(user);
    let ok = false, usedRecovery = false;
    if (challenge.methods.includes("email") && challenge.emailCodeHash
      && hashCode(code) === challenge.emailCodeHash) ok = true;
    if (!ok && challenge.methods.includes("totp") && s.totpSecretEnc) {
      const secret = decryptSecret(s.totpSecretEnc);
      if (secret && verifyTotp(secret, code)) ok = true;
    }
    if (!ok && challenge.methods.includes("recovery") && isRecoveryCodeShape(code)
      && (s.recoveryCodeHashes || []).includes(hashRecoveryCode(code))) { ok = true; usedRecovery = true; }
    if (!ok) {
      const updated: any = await TwoFactorChallenge.findOneAndUpdate(
        { _id: challenge._id, consumedAt: { $exists: false } },
        { $inc: { attempts: 1 } }, { new: true });
      if (updated && updated.attempts >= 5) {
        await TwoFactorChallenge.updateOne({ _id: challenge._id }, { $set: { consumedAt: new Date() } });
        await recordSecurityEvent(user, "2fa-failed", "high", requestContext(req), "challenge attempts exhausted");
      }
      return res.status(401).json({ success: false, message: "Incorrect verification code / ভুল যাচাই কোড" });
    }
    // Atomic consume: a replayed correct code can never mint a 2nd session.
    const consumed = await TwoFactorChallenge.findOneAndUpdate(
      { _id: challenge._id, consumedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
      { $set: { consumedAt: new Date() } }, { new: true });
    if (!consumed) return res.status(401).json({ success: false, message: "Verification expired — login again" });
    if (usedRecovery) {
      s.recoveryCodeHashes = s.recoveryCodeHashes.filter((h: string) => h !== hashRecoveryCode(code));
      await user.save().catch(() => {});
      await recordSecurityEvent(user, "recovery-code-used", "medium", requestContext(req),
        `${s.recoveryCodeHashes.length} recovery codes left`);
      securityEmail(user, "🔐 Recovery code used — Firoza Super Shop",
        `Hello ${user.name || ""}, a recovery code was used to sign in. ${s.recoveryCodeHashes.length} codes remain.`,
        requestContext(req));
    }
    if (user.role !== "customer") logActivity(req, "login", user.email || "", user);
    res.json({ success: true, user: publicUser(user), ...(await afterLogin(user, req, `2fa-${challenge.via}`)) });
  });
  app.post("/api/auth/2fa/resend", twoFactorLimiter, async (req, res) => {
    const rawToken = String(req.body?.challengeToken || "");
    const challenge: any = rawToken.length <= 200
      ? await TwoFactorChallenge.findOne({ tokenHash: hashSecurityToken(rawToken) }) : null;
    if (!challenge || challenge.consumedAt || challenge.expiresAt <= new Date()
      || !challenge.methods.includes("email"))
      return res.status(401).json({ success: false, message: "Verification expired — login again" });
    const user: any = await User.findById(challenge.user);
    if (!user?.email) return res.status(401).json({ success: false, message: "Invalid session" });
    // Rotate the email code + extend the challenge; old code dies.
    const code = String(crypto.randomInt(100000, 1000000));
    challenge.emailCodeHash = hashCode(code);
    challenge.expiresAt = new Date(Date.now() + 5 * 60_000);
    await challenge.save();
    const ctx = requestContext(req);
    const lines = [`Your Firoza Super Shop login verification code is ${code}.`,
      "It expires in 5 minutes. Do not share it with anyone.", "", ...contextLines(ctx)];
    const result = await sendMail(user.email, `${code} — Firoza Super Shop login code (5 minutes)`,
      `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">
        <h2 style="color:#6d28d9">🔐 Login verification</h2>
        <p style="font-size:32px;font-weight:900;letter-spacing:6px">${code}</p>
        ${lines.slice(1).map(l => l ? `<p style="margin:6px 0">${esc(l)}</p>` : "").join("")}</div>`,
      lines.join("\n"), { type: "security-2fa-email" }).catch(() => null);
    if (result?.status !== "sent" && process.env.NODE_ENV !== "test")
      return res.status(503).json({ success: false, message: "Verification email could not be delivered right now" });
    res.json({ success: true, message: "Code sent", ...(process.env.NODE_ENV === "test" ? { devCode: code } : {}) });
  });

  // Face as a login 2FA alternative (King 2026-12-24): when the email
  // code cannot be delivered, an enrolled face can answer the same
  // password-verified challenge. Challenge token proves the password
  // step already passed; face proof + lockout rules are the same as
  // every other face verify. No session is minted on failure.
  const faceTwoFactorChallenge = async (req: Request) => {
    // twoFactorToken (password-step challenge) is separate from the
    // face proof's own challengeToken field.
    const rawToken = String(req.body?.twoFactorToken || "");
    if (!rawToken || rawToken.length > 200) return null;
    const challenge: any = await TwoFactorChallenge.findOne({ tokenHash: hashSecurityToken(rawToken) });
    if (!challenge || challenge.consumedAt || challenge.expiresAt <= new Date()
      || !challenge.methods.includes("face")) return null;
    const user: any = await User.findById(challenge.user);
    if (!user || user.isBlocked || !isSecurityRole(user.role)) return null;
    return { challenge, user };
  };
  app.post("/api/auth/2fa/face/challenge", twoFactorLimiter, async (req, res) => {
    const ctx: any = await faceTwoFactorChallenge(req);
    if (!ctx) return res.status(401).json({ success: false, message: "Verification expired — login again / যাচাইয়ের সময় শেষ — আবার লগইন করুন" });
    res.json({ success: true, data: await issueFaceChallenge(ctx.user._id, "login-2fa") });
  });
  app.post("/api/auth/2fa/face/verify", twoFactorLimiter, async (req, res) => {
    const ctx: any = await faceTwoFactorChallenge(req);
    if (!ctx) return res.status(401).json({ success: false, message: "Verification expired — login again / যাচাইয়ের সময় শেষ — আবার লগইন করুন" });
    const face = await verifyFaceForUser(ctx.user, req, "login-2fa");
    if (!face.ok) return res.status(face.status).json({ success: false, code: face.code, message: face.message });
    const consumed = await TwoFactorChallenge.findOneAndUpdate(
      { _id: ctx.challenge._id, consumedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
      { $set: { consumedAt: new Date() } }, { new: true });
    if (!consumed) return res.status(401).json({ success: false, message: "Verification expired — login again" });
    if (ctx.user.role !== "customer") logActivity(req, "login", ctx.user.email || "", ctx.user);
    res.json({ success: true, user: publicUser(ctx.user), ...(await afterLogin(ctx.user, req, "2fa-face")) });
  });

  // ---------- Google sign-in (customer + admin + operator) ----------
  // King approved 2026-12-22 (customer), 2026-12-24 (admin/operator:
  // only the exact Gmail set on that staff account; no signup, no other
  // Google account, customer never gains staff access). Same OAuth
  // client + same server callback for every panel, so no new Google
  // Cloud redirect URI is needed. Flow: panel -> /api/auth/google ->
  // Google -> callback here -> back to the panel with our normal JWT in
  // the URL fragment (never sent to a server / logged). Return origins
  // are a per-panel allowlist (no open redirect); state is a signed,
  // short-lived token tied to an httpOnly cookie (CSRF protection).
  const GOOGLE_PANEL_ORIGINS: Record<string, string[]> = {
    customer: [
      "https://firoza-super-shop-wv57.vercel.app",
      "https://firoza-super-shop-wv57.vercel.app",
      "http://localhost:3000",
    ],
    admin: [
      "https://firoza-super-shop.vercel.app",
      "https://firoza-super-shop.vercel.app",
      "http://localhost:3001",
    ],
    operator: [
      "https://firoza-super-shop-1j8x.vercel.app",
      "https://firoza-super-shop-1j8x.vercel.app",
      "http://localhost:3002",
    ],
  };
  const GOOGLE_RETURN_ORIGINS = GOOGLE_PANEL_ORIGINS.customer;
  const googlePanel = (v: any) => ["admin", "operator"].includes(String(v || "")) ? String(v) : "customer";
  const googleRedirectUri = (req?: any) =>
    `${publicApiBase(req)}/api/auth/google/callback`;
  // Anti-phishing: return origin is an exact allowlist, next is an
  // internal path only (shared hardened helpers in security.ts).
  const safeNextPath = (v: any, panel = "customer") =>
    safeInternalPath(v, panel === "customer" ? "/orders" : "/");
  const safeReturnOrigin = (v: any, panel = "customer") =>
    safeAllowlistedOrigin(v, GOOGLE_PANEL_ORIGINS[panel] || GOOGLE_RETURN_ORIGINS);
  const googleErrorRedirect = (res: Response, origin: string, code: string) =>
    res.redirect(`${origin}/login?error=${encodeURIComponent(code)}`);
  // King 2026-12-24: app Google button kaj kore na. Google blocks OAuth
  // inside Android WebView (disallowed_useragent), so the APK opens this
  // flow in the system browser with ?app=<panel>; after callback we
  // redirect to the app deep link, which loads the panel callback page
  // (fragment tokens) inside the WebView. app must match panel exactly.
  const googleApp = (v: any, panel: string) =>
    String(v || "") === panel && ["customer", "admin", "operator"].includes(panel) ? panel : "";
  const googleAppError = (res: Response, app: string, code: string) =>
    res.redirect(`firoza-${app}://login?error=${encodeURIComponent(code)}`);
  const cookieValue = (req: Request, name: string) => {
    for (const part of String(req.headers.cookie || "").split(";")) {
      const i = part.indexOf("=");
      if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
    }
    return "";
  };

  app.get("/api/auth/google", async (req, res) => {
    const panel = googlePanel(req.query.panel);
    const app = googleApp(req.query.app, panel);
    const origin = safeReturnOrigin(req.query.return_to, panel);
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET)
      return app ? googleAppError(res, app, "google_not_configured")
        : googleErrorRedirect(res, origin, "google_not_configured");
    const nonce = crypto.randomBytes(24).toString("base64url");
    const { SignJWT } = await loadJose();
    const state = await new SignJWT({ origin, panel, app, next: safeNextPath(req.query.next, panel), nonce,
      tz: String(req.query.tz || "").slice(0, 60), lang: String(req.query.lang || "").slice(0, 30),
      screen: String(req.query.screen || "").slice(0, 20) })
      .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(secret());
    const secure = process.env.NODE_ENV === "production";
    res.setHeader("Set-Cookie",
      `firoza_oauth_state=${encodeURIComponent(nonce)}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=600${secure ? "; Secure" : ""}`);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID);
    url.searchParams.set("redirect_uri", googleRedirectUri(req));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("prompt", "select_account");
    res.redirect(url.toString());
  });

  app.get("/api/auth/google/callback", async (req, res) => {
    let origin = GOOGLE_RETURN_ORIGINS[0], next = "/orders", panel = "customer", appMode = "";
    const errRedirect = (code: string) => appMode
      ? googleAppError(res, appMode, code) : googleErrorRedirect(res, origin, code);
    const okRedirect = (frag: URLSearchParams) => res.redirect(appMode
      ? `firoza-${appMode}://auth/google/callback#${frag.toString()}`
      : `${origin}/auth/google/callback#${frag.toString()}`);
    // Clear the one-time state cookie whatever happens.
    const secure = process.env.NODE_ENV === "production";
    res.setHeader("Set-Cookie",
      `firoza_oauth_state=; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`);
    try {
      const { jwtVerify } = await loadJose();
      const { payload }: any = await jwtVerify(String(req.query.state || ""), secret());
      panel = googlePanel(payload.panel);
      appMode = googleApp(payload.app, panel);
      // Device info carried from the panel Google button (King: sob info).
      (req as any).body = { ...((req as any).body || {}),
        deviceInfo: { timezone: payload.tz || "", language: payload.lang || "", screen: payload.screen || "" } };
      origin = safeReturnOrigin(payload.origin, panel);
      next = safeNextPath(payload.next, panel);
      if (!payload.nonce || cookieValue(req, "firoza_oauth_state") !== payload.nonce)
        return errRedirect("google_failed");
    } catch { return errRedirect("google_failed"); }
    if (req.query.error || !req.query.code)
      return errRedirect("google_cancelled");
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET)
      return errRedirect("google_not_configured");
    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: String(req.query.code),
          client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET,
          redirect_uri: googleRedirectUri(req),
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
        return errRedirect("google_failed");

      const sub = String(profile.sub);
      const picture = typeof profile.picture === "string" && /^https:\/\//.test(profile.picture)
        ? profile.picture.slice(0, 500) : "";
      if (panel === "admin" || panel === "operator") {
        // Staff Google sign-in (King 2026-12-24): exact Gmail set on the
        // account only. Wrong Gmail / customer / other role = rejected,
        // nothing created. This is the Brevo-down alternative, so no
        // email OTP after a successful Google match; password+2FA path
        // is unchanged.
        const staff: any = await User.findOne({ email });
        if (!googleStaffMatch(panel, staff, email, profile.email_verified)
          || (staff.googleId && staff.googleId !== sub)) {
          logActivity(req, "google-staff-rejected", `${panel} panel, wrong Gmail`, staff || undefined);
          // King (2026-12-24): unknown Gmail on Admin/Operator -> admin
          // alert email + bell (deduped, fire-and-forget).
          void alertUnknownStaffLogin(req, { panel: panel as "admin" | "operator",
            attemptedEmail: email, method: "Google", targeted: staff || undefined });
          return errRedirect("google_wrong_account");
        }
        let changed = false;
        if (!staff.googleId) { staff.googleId = sub; changed = true; }
        if (!staff.emailVerified) { staff.emailVerified = true; changed = true; }
        if (!staff.avatar && picture) { staff.avatar = picture; changed = true; }
        if (changed) await staff.save();
        logActivity(req, "login", `${staff.email} via Google (${panel} panel)`, staff);
        await notifyStaff({ title: `🔐 ${panel === "admin" ? "Admin" : "Operator"} Google login`,
          message: `${staff.name || ""} • ${staff.email} signed in with Google on the ${panel} panel.`,
          type: "security", category: "security", link: panel === "admin" ? "/security" : "/operators",
          roles: ["admin", "manager"], userIds: [String(staff._id)], actor: staff,
          dedupeKey: `google-staff-login:${staff._id}:${Math.floor(Date.now() / 60000)}` }).catch(() => {});
        const issued = await afterLogin(staff, req, `google-${panel}`);
        const frag = new URLSearchParams({ token: issued.token, refreshToken: issued.refreshToken, next });
        return okRedirect(frag);
      }
      let user: any = await User.findOne({ googleId: sub })
        || await User.findOne({ email });
      const googleWasNew = !user;
      // Google sign-in is for customers only — never staff/admin/operator,
      // and never take over a staff account that shares the email.
      if (user && user.role !== "customer")
        return errRedirect("google_failed");
      // Email match but a DIFFERENT Google account is already linked:
      // do not silently log this Google identity into that account.
      if (user?.googleId && user.googleId !== sub)
        return errRedirect("google_failed");
      if (user?.isBlocked) return errRedirect("google_blocked");
      if (!user) {
        try {
          const googleName = String(profile.name || email.split("@")[0]).slice(0, 80);
          user = await User.create({
            // King: a reserved Google display name never becomes the
            // account name; the customer can set a real name later.
            name: isReservedName(googleName) ? "Customer" : googleName,
            email, googleId: sub,
            avatar: picture, role: "customer", emailVerified: true,
          });
        } catch (e: any) {
          // Concurrent first logins race the unique email/googleId index:
          // the loser re-reads the winner's account instead of failing.
          if (e?.code !== 11000) throw e;
          user = await User.findOne({ googleId: sub }) || await User.findOne({ email });
          if (!user || user.role !== "customer" || user.isBlocked || (user.googleId && user.googleId !== sub))
            return errRedirect("google_failed");
        }
      }
      if (googleWasNew && user)
        await notifyStaff({ title: "👤 নতুন কাস্টমার (Google) / New customer registration",
          message: `${user.name} • ${user.email}`, type: "registration", category: "admin",
          link: "/customers", roles: ["admin", "manager"],
          dedupeKey: `registration:${user._id}` }).catch(() => {});
      {
        let changed = false;
        if (!user.googleId) { user.googleId = sub; changed = true; }
        if (!user.emailVerified) {
          // Pre-hijack guard: an unverified password account on this email
          // may have been registered by someone else before the real owner
          // arrived via Google. Google just proved email ownership, so the
          // unproven password dies and its sessions are revoked.
          if (user.passwordHash) {
            user.passwordHash = undefined;
            user.tokenVersion = (user.tokenVersion || 0) + 1;
          }
          user.emailVerified = true; changed = true;
        }
        if (!user.avatar && picture) { user.avatar = picture; changed = true; }
        if (changed) await user.save();
      }
      // Google proves factor 1 only: enabled 2FA still gates the session.
      if (twoFactorMethods(user).length) {
        const ch: any = await createTwoFactorChallenge(user, req, "google");
        if (ch.error) return errRedirect("google_failed");
        const frag = new URLSearchParams({ requires2fa: "1", challengeToken: ch.challengeToken,
          methods: ch.methods.join(","), next });
        return okRedirect(frag);
      }
      const issued = await afterLogin(user, req, "google");
      const frag = new URLSearchParams({ token: issued.token, refreshToken: issued.refreshToken, next });
      return okRedirect(frag);
    } catch (e: any) {
      console.error("Google sign-in failed:", e?.message || e);
      void reportBug({ source: "server", kind: "provider", message: "Google sign-in fail kortese", detail: e?.message || "" });
      return errRedirect("google_failed");
    }
  });

  app.post("/api/auth/forgot-password", forgotLimiter, async (req, res) => {
    const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : undefined;
    const { phone } = req.body || {};
    // OTP target must be the normalized identity reset-password looks up,
    // or +8801... / 8801... spellings mint a code that can never verify.
    const target = email || normalizePhone(phone);
    if (!target) return res.status(400).json({ success: false, message: "Email or phone required" });
    const user: any = await User.findOne(email ? { email } : { phone: target });
    // King (2026-12-24): face step shows ONLY when face verification is
    // ON for that account. Face-OFF / unknown / operator targets go
    // straight to the generic OTP reply (identical for existing non-face
    // and non-existing accounts); only a face-ON account is asked to
    // verify face before any OTP/reset request is created. The endpoint
    // is rate-limited (forgotLimiter) against probing.
    const faceAccount = !!user && user.role !== "operator"
      && isSecurityRole(user.role) && secOf(user).faceEnabled;
    const hasFaceProof = Array.isArray(req.body?.descriptor);
    if (faceAccount && !hasFaceProof) {
      const faceChallenge = await issueFaceChallenge(user._id, "forgot-password");
      return res.json({ success: true, requiresFace: true, faceChallenge,
        message: "Face verification is on for this account — verify your face to get the OTP code / এই অ্যাকাউন্টে Face যাচাই চালু আছে — OTP কোড পেতে ফেস যাচাই করুন" });
    }
    if (faceAccount && hasFaceProof) {
      const face = await verifyFaceForUser(user, req, "forgot-password");
      if (!face.ok) {
        const faceChallenge = await issueFaceChallenge(user._id, "forgot-password");
        return res.json({ success: true, requiresFace: true, faceChallenge,
          message: "Face verification could not be completed — please try again in good light / ফেস যাচাই সম্পন্ন হয়নি — ভালো আলোতে আবার চেষ্টা করুন" });
      }
    }
    // King: operator cannot change own email/password — admin controls it.
    if (!user || user.role === "operator")
      return res.json({ success: true, message: "If account exists, OTP sent" });
    const ctx = requestContext(req);
    // Master security (customer+admin): the reset email also carries
    // single-use Approve/Reject POST tokens + request context. A reject
    // inside the last 15 minutes pauses new reset requests (generic reply).
    let extra: { html: string; text: string } | undefined;
    let resetRequest: any = null;
    if (isSecurityRole(user.role)) {
      const recentlyRejected = await PasswordResetRequest.findOne({
        user: user._id, status: "rejected",
        decidedAt: { $gte: new Date(Date.now() - 15 * 60_000) },
      }).catch(() => null);
      if (recentlyRejected)
        return res.json({ success: true, message: "If account exists, OTP sent" });
      const approveToken = newSecurityToken(), rejectToken = newSecurityToken();
      resetRequest = await PasswordResetRequest.create({
        user: user._id, role: user.role, target, channel: email ? "email" : "sms",
        approveHash: hashSecurityToken(approveToken), rejectHash: hashSecurityToken(rejectToken),
        ip: ctx.ip, device: ctx.device, browser: ctx.browser, location: ctx.location,
        expiresAt: new Date(Date.now() + 30 * 60_000),
      }).catch(() => null);
      if (resetRequest) extra = resetDecisionExtra(ctx, approveToken, rejectToken);
      await recordSecurityEvent(user, "password-reset-requested", "medium", ctx,
        `channel ${email ? "email" : "sms"}`);
    }
    const r: any = await issueOtp(target, email ? "email" : "sms", "reset", email ? extra : undefined);
    if (r.error) {
      if (resetRequest) await PasswordResetRequest.deleteOne({ _id: resetRequest._id }).catch(() => {});
      return res.status(r.status || 400).json({ success: false, message: r.error });
    }
    // Phone-target reset: OTP goes by SMS, so the approve/reject alert goes
    // to the account email separately (when the account has one).
    if (!email && extra && user.email) {
      const lines = ["A password reset was requested for your Firoza Super Shop account by phone number.",
        extra.text];
      void sendMail(user.email, "🔐 Password reset requested — was this you? Firoza Super Shop",
        `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">
          <h2 style="color:#6d28d9">🔐 Password reset requested</h2>${extra.html}</div>`,
        lines.join("\n"), { type: "security-reset-decision" }).catch(() => {});
    }
    res.json({ success: true, message: "If account exists, OTP sent", ...(r.devCode ? { devOtp: r.devCode } : {}) });
  });

  // Approve/Reject decision: POST only (mail-scanner GET prefetch can never
  // decide), single-use atomic claim, hashed tokens. Reject cancels the
  // pending reset OTP at once; approve confirms the request is genuine
  // (the 5-minute OTP in the same email is still required to reset).
  const decisionPage = (res: Response, ok: boolean, title: string, body: string) => {
    res.status(ok ? 200 : 400).set("Content-Type", "text/html; charset=utf-8").send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>` +
      `<body style="font-family:Arial,sans-serif;background:#f8f5ff;margin:0;padding:24px">` +
      `<div style="max-width:480px;margin:auto;background:#fff;border-radius:20px;padding:28px;text-align:center">` +
      `<h1 style="color:#6d28d9;font-size:22px">${esc(title)}</h1><p style="color:#475569;line-height:1.7">${esc(body)}</p>` +
      `<p style="color:#94a3b8;font-size:13px">Firoza Super Shop</p></div></body></html>`);
  };
  // Landing confirm page for the email link (Gmail blocks forms in mail).
  // GET never consumes the token; only the POST below decides.
  app.get("/api/auth/password-reset/decision", async (req, res) => {
    const token = String(req.query.token || "");
    const decision = String(req.query.decision || "");
    if (!token || token.length > 200 || !["approve", "reject"].includes(decision))
      return decisionPage(res, false, "This link has expired",
        "This approve/reject link is invalid or has already been used.");
    const hash = hashSecurityToken(token);
    const pending: any = await PasswordResetRequest.findOne(
      { status: "pending", expiresAt: { $gt: new Date() },
        ...(decision === "approve" ? { approveHash: hash } : { rejectHash: hash }) })
      .select("_id kind").lean().catch(() => null);
    if (!pending)
      return decisionPage(res, false, "This link has expired",
        "This approve/reject link is invalid, expired, or has already been used.");
    const approve = decision === "approve";
    const title = approve ? "✅ Approve / অনুমোদন" : "🚫 Reject / বাতিল";
    const body = approve
      ? "Press the button below to approve this request. / অনুমোদন করতে নিচের বাটনে চাপ দিন।"
      : "Press the button below to reject and cancel this request. / বাতিল করতে নিচের বাটনে চাপ দিন।";
    res.status(200).set("Content-Type", "text/html; charset=utf-8")
      .set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer").send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>` +
      `<body style="font-family:Arial,sans-serif;background:#f8f5ff;margin:0;padding:24px">` +
      `<div style="max-width:480px;margin:auto;background:#fff;border-radius:20px;padding:28px;text-align:center">` +
      `<h1 style="color:#6d28d9;font-size:22px">${esc(title)}</h1>` +
      `<p style="color:#475569;line-height:1.7">${esc(body)}</p>` +
      `<form method="POST" action="/api/auth/password-reset/decision">` +
      `<input type="hidden" name="token" value="${esc(token)}">` +
      `<input type="hidden" name="decision" value="${decision}">` +
      `<button type="submit" style="background:${approve ? "#16a34a" : "#dc2626"};color:#fff;border:0;font-weight:bold;font-size:17px;padding:14px 34px;border-radius:999px;cursor:pointer">${esc(title)}</button></form>` +
      `<p style="color:#94a3b8;font-size:13px">Firoza Super Shop</p></div></body></html>`);
  });
  app.post("/api/auth/password-reset/decision", decisionLimiter, async (req, res) => {
    const token = String(req.body?.token || "");
    const decision = String(req.body?.decision || "");
    const wantsJson = String(req.headers["content-type"] || "").includes("application/json");
    const fail = (message: string) => wantsJson
      ? res.status(400).json({ success: false, message })
      : decisionPage(res, false, "This button has expired", message);
    if (!token || token.length > 200 || !["approve", "reject"].includes(decision))
      return fail("This approve/reject button is invalid or has already been used.");
    const hash = hashSecurityToken(token);
    const ctx = requestContext(req);
    // One atomic transition consumes BOTH tokens: replay always fails.
    const claimed: any = await PasswordResetRequest.findOneAndUpdate(
      { status: "pending", expiresAt: { $gt: new Date() },
        ...(decision === "approve" ? { approveHash: hash } : { rejectHash: hash }) },
      { $set: { status: decision === "approve" ? "approved" : "rejected",
          decidedAt: new Date(), decidedIp: ctx.ip } },
      { new: true });
    if (!claimed) return fail("This approve/reject button is invalid, expired, or has already been used.");
    const user: any = await User.findById(claimed.user);
    if (decision === "reject") {
      // Cancel the pending reset code immediately + alert owner/admins.
      await Otp.deleteMany({ target: claimed.target, purpose: "reset" }).catch(() => {});
      if (user) {
        await recordSecurityEvent(user, "password-reset-rejected", "high", ctx,
          `requested from ${claimed.ip || "unknown"} ${claimed.device || ""}`);
        await Notification.create({
          user: user.role === "customer" ? user._id : undefined,
          audience: user.role === "customer" ? "customer" : "admin",
          adminOnly: user.role !== "customer",
          recipientUsers: user.role === "customer" ? [] : [user._id],
          title: "🚫 Password reset rejected", type: "security", category: "security",
          message: `A password reset request was rejected. Requested from ${claimed.device || "unknown device"} • ${claimed.location || ""} • IP ${claimed.ip || "unknown"}.`,
          publishAt: new Date(),
        }).catch(() => {});
        if (user.role === "admin")
          await notifyStaff({ title: "🚫 Admin password reset rejected",
            message: `Reset request for ${user.email || user.name} was rejected (requested from IP ${claimed.ip || "unknown"}).`,
            type: "security", category: "security", link: "/security",
            roles: ["admin"], dedupeKey: `reset-rejected:${claimed._id}` }).catch(() => {});
      }
      logActivity(req, "password-reset-rejected", user?.email || "", user || undefined);
      return wantsJson
        ? res.json({ success: true, decision, message: "Reset request rejected and cancelled" })
        : decisionPage(res, true, "🚫 Reset rejected",
            "The password reset code has been cancelled. New reset requests for this account pause for 15 minutes. If you did not request this, your password is unchanged — consider enabling two-step verification in Security settings.");
    }
    if (claimed.kind === "change" && user && claimed.pendingPasswordHashEnc) {
      const pendingHash = decryptSecret(claimed.pendingPasswordHashEnc);
      if (!pendingHash) return fail("This password change request is invalid.");
      user.passwordHash = pendingHash;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save(); await revokeUserSessions(user._id);
      await PasswordResetRequest.updateOne({ _id: claimed._id }, { $set: { status: "used", pendingPasswordHashEnc: "" } });
      await recordSecurityEvent(user, "password-changed", "medium", ctx);
      securityEmail(user, "🔐 Password changed — Firoza Super Shop",
        `Hello ${user.name || ""}, your password was changed after email approval. All previous sessions were signed out.`, ctx);
      return wantsJson
        ? res.json({ success: true, decision, message: "Password changed. Please login again." })
        : decisionPage(res, true, "✅ Password changed",
            "Your password has been changed and all previous sessions were signed out. Please login with the new password.");
    }
    if (user) await recordSecurityEvent(user, "password-reset-approved", "low", ctx);
    logActivity(req, "password-reset-approved", user?.email || "", user || undefined);
    return wantsJson
      ? res.json({ success: true, decision, message: "Reset request approved" })
      : decisionPage(res, true, "✅ Reset approved",
          "Thank you. Now enter the 6-digit code from the same email on the website within 5 minutes. If it expired, request a new code.");
  });

  // King (2026-12-24): login confirm page. GET never changes anything
  // (mail scanners prefetch links); only the POST button decides.
  const loginConfirmPage = (res: Response, ok: boolean, title: string, inner: string) => {
    res.status(ok ? 200 : 400).set("Content-Type", "text/html; charset=utf-8")
      .set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer").send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>` +
      `<body style="font-family:Arial,sans-serif;background:#f8f5ff;margin:0;padding:24px">` +
      `<div style="max-width:480px;margin:auto;background:#fff;border-radius:20px;padding:28px;text-align:center">` +
      `<h1 style="color:#6d28d9;font-size:22px">${esc(title)}</h1>${inner}` +
      `<p style="color:#94a3b8;font-size:13px">Firoza Super Shop</p></div></body></html>`);
  };
  app.get("/api/auth/login-confirm", async (req, res) => {
    const token = String(req.query.token || "");
    const decision = String(req.query.decision || "");
    if (!token || token.length > 200 || !["yes", "no"].includes(decision))
      return loginConfirmPage(res, false, "This link has expired",
        `<p style="color:#475569;line-height:1.7">This login-confirm link is invalid or has already been used.</p>`);
    const hash = hashSecurityToken(token);
    const pending: any = await LoginConfirmRequest.findOne(
      { status: "pending", expiresAt: { $gt: new Date() },
        ...(decision === "yes" ? { yesHash: hash } : { noHash: hash }) })
      .select("_id panel method").lean().catch(() => null);
    if (!pending)
      return loginConfirmPage(res, false, "This link has expired",
        `<p style="color:#475569;line-height:1.7">This login-confirm link is invalid, expired, or has already been used.</p>`);
    const yes = decision === "yes";
    const title = yes ? "✅ Yes, it was me" : "❌ No, it wasn't me";
    const body = yes
      ? "Press the button below to confirm this login was you. / এই লগইন আপনি করেছেন নিশ্চিত করতে বাটনে চাপ দিন।"
      : "Press the button below if this login was NOT you. All sessions will be logged out immediately and you can set a new password. / এই লগইন আপনি না করে থাকলে বাটনে চাপ দিন। সব সেশন লগআউট হয়ে যাবে, তারপর নতুন পাসওয়ার্ড দিতে পারবেন।";
    return loginConfirmPage(res, true, title,
      `<p style="color:#475569;line-height:1.7">${esc(body)}</p>` +
      `<form method="POST" action="/api/auth/login-confirm">` +
      `<input type="hidden" name="token" value="${esc(token)}">` +
      `<input type="hidden" name="decision" value="${decision}">` +
      `<button type="submit" style="background:${yes ? "#16a34a" : "#dc2626"};color:#fff;border:0;font-weight:bold;font-size:17px;padding:14px 34px;border-radius:999px;cursor:pointer">${esc(title)}</button></form>`);
  });
  app.post("/api/auth/login-confirm", decisionLimiter, async (req, res) => {
    const token = String(req.body?.token || "");
    const decision = String(req.body?.decision || "");
    const wantsJson = String(req.headers["content-type"] || "").includes("application/json");
    const fail = (message: string) => wantsJson
      ? res.status(400).json({ success: false, message })
      : loginConfirmPage(res, false, "This button has expired",
          `<p style="color:#475569;line-height:1.7">${esc(message)}</p>`);
    if (!token || token.length > 200 || !["yes", "no"].includes(decision))
      return fail("This login-confirm button is invalid or has already been used.");
    const hash = hashSecurityToken(token);
    const ctx = requestContext(req);
    const changeToken = decision === "no" ? newSecurityToken() : "";
    // One atomic transition consumes BOTH tokens: replay always fails.
    const claimed: any = await LoginConfirmRequest.findOneAndUpdate(
      { status: "pending", expiresAt: { $gt: new Date() },
        ...(decision === "yes" ? { yesHash: hash } : { noHash: hash }) },
      { $set: { status: decision === "yes" ? "confirmed" : "not-me",
          decidedAt: new Date(), decidedIp: ctx.ip,
          ...(changeToken ? { changeHash: hashSecurityToken(changeToken),
            expiresAt: new Date(Date.now() + 30 * 60_000) } : {}) } },
      { new: true });
    if (!claimed) return fail("This login-confirm button is invalid, expired, or has already been used.");
    const user: any = await User.findById(claimed.user);
    const panelLabel = claimed.panel === "admin" ? "Admin" : "Operator";
    if (decision === "yes") {
      logActivity(req, "login-confirmed", `${panelLabel} login confirmed (${claimed.method})`, user || undefined);
      return wantsJson
        ? res.json({ success: true, decision, message: "Login confirmed" })
        : loginConfirmPage(res, true, "✅ Dhonnobad / Thank you",
            `<p style="color:#475569;line-height:1.7">Login confirmed. No change made. / লগইন নিশ্চিত হয়েছে, কোনো পরিবর্তন হয়নি।</p>`);
    }
    // "Ami kori nai": kill every session NOW, then password change option.
    if (user) {
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save().catch(() => {});
      await revokeUserSessions(user._id);
      await recordSecurityEvent(user, "login-not-me", "critical", ctx,
        `${panelLabel} login via ${claimed.method} reported not-me; all sessions revoked`);
    }
    logActivity(req, "login-not-me", `${panelLabel} login reported not-me; sessions revoked`, user || undefined);
    const alertLines = [
      `❌ "Ami kori nai" — ${panelLabel} login (${user?.email || ""}) was reported NOT by the owner.`,
      "All sessions have been logged out immediately.",
      `Login method: ${claimed.method}`,
      `Time: ${dhakaTime(ctx.at)}`,
      ...deviceInfoLines(ctx),
    ];
    await notifyStaff({ title: `🚨 ${panelLabel} login ami kori nai — sob session logout`,
      message: alertLines.join(" • "), type: "login-not-me", category: "security",
      link: claimed.panel === "admin" ? "/security" : "/operators",
      roles: ["admin", "manager"], actor: user || undefined,
      dedupeKey: `login-not-me:${claimed._id}` }).catch(() => {});
    const recipients = [...new Set([
      ...(await adminEmails().catch(() => [] as string[])), "firozasuparshop@gmail.com"])];
    void Promise.allSettled(recipients.map(to => sendMail(to,
      `🚨 ${panelLabel} login ami kori nai — Firoza Super Shop`,
      `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto"><h2 style="color:#dc2626">🚨 Ami kori nai</h2>`
        + alertLines.map(l => `<p style="margin:6px 0">${esc(l)}</p>`).join("") + `</div>`,
      alertLines.join("\n"),
      { type: "login-not-me-alert", dedupeKey: `login-not-me:${claimed._id}:${to}` })));
    if (claimed.panel === "operator") {
      return wantsJson
        ? res.json({ success: true, decision, message: "Operator sessions revoked. Admin must change the operator password." })
        : loginConfirmPage(res, true, "🚨 Operator session logout hoyeche",
            `<p style="color:#475569;line-height:1.7">Sob operator session logout hoye geche. Admin panel theke operator er password change korun (operator nije password change korte pare na).<br><br>All operator sessions are logged out. Change the operator password from Admin → Operator Control.</p>`);
    }
    if (wantsJson)
      return res.json({ success: true, decision, changeToken,
        message: "All admin sessions revoked. Set a new password with the change token." });
    return loginConfirmPage(res, true, "🚨 Sob session logout hoyeche",
      `<p style="color:#475569;line-height:1.7">Sob admin session logout hoye geche. Ekhon notun strong password din (kompokkhe 8 character, letter + number).<br>All admin sessions are logged out. Set a new strong password now.</p>` +
      `<form method="POST" action="/api/auth/login-confirm/password" style="text-align:left">` +
      `<input type="hidden" name="token" value="${esc(changeToken)}">` +
      `<label style="font-size:14px;color:#475569">New password</label>` +
      `<input type="password" name="newPassword" required minlength="8" maxlength="72" autocomplete="new-password" style="width:100%;box-sizing:border-box;border:1px solid #ddd;border-radius:12px;padding:12px;margin:6px 0 12px">` +
      `<label style="font-size:14px;color:#475569">Confirm new password</label>` +
      `<input type="password" name="confirmPassword" required minlength="8" maxlength="72" autocomplete="new-password" style="width:100%;box-sizing:border-box;border:1px solid #ddd;border-radius:12px;padding:12px;margin:6px 0 16px">` +
      `<button type="submit" style="width:100%;background:#6d28d9;color:#fff;border:0;font-weight:bold;font-size:17px;padding:14px;border-radius:999px;cursor:pointer">Password change koro</button></form>`);
  });
  app.post("/api/auth/login-confirm/password", decisionLimiter, async (req, res) => {
    const token = String(req.body?.token || "");
    const newPassword = String(req.body?.newPassword || "");
    const confirmPassword = String(req.body?.confirmPassword || "");
    const wantsJson = String(req.headers["content-type"] || "").includes("application/json");
    const fail = (message: string) => wantsJson
      ? res.status(400).json({ success: false, message })
      : loginConfirmPage(res, false, "Password change hoy nai",
          `<p style="color:#475569;line-height:1.7">${esc(message)}</p>`);
    if (!token || token.length > 200)
      return fail("This password-change link is invalid or has already been used.");
    if (newPassword.length < 8 || newPassword.length > 72
      || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword))
      return fail("Password must be 8-72 characters with a letter and a number. / পাসওয়ার্ড ৮-৭২ অক্ষর, letter + number লাগবে।");
    if (confirmPassword && confirmPassword !== newPassword)
      return fail("Passwords do not match. / দুই পাসওয়ার্ড মেলেনি।");
    const claimed: any = await LoginConfirmRequest.findOneAndUpdate(
      { status: "not-me", panel: "admin", changeHash: hashSecurityToken(token),
        expiresAt: { $gt: new Date() } },
      { $set: { status: "password-changed", changeHash: "", decidedAt: new Date() } },
      { new: true });
    if (!claimed) return fail("This password-change link is invalid, expired, or has already been used.");
    const user: any = await User.findById(claimed.user);
    if (!user) return fail("Account not found.");
    user.passwordHash = await hashPassword(newPassword);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    await revokeUserSessions(user._id);
    const ctx = requestContext(req);
    await recordSecurityEvent(user, "password-changed-not-me", "critical", ctx,
      "Admin password changed via login-confirm not-me flow");
    logActivity(req, "password-changed-not-me", user.email || "", user);
    const lines = [
      "Admin password was changed via the \"Ami kori nai\" login-confirm flow.",
      "All previous sessions were signed out. Login again with the new password + 2FA/Google.",
      `Time: ${dhakaTime(ctx.at)}`, ...deviceInfoLines(ctx),
    ];
    await notifyStaff({ title: "🔐 Admin password changed (ami kori nai flow)",
      message: lines.join(" • "), type: "password-changed", category: "security",
      link: "/security", roles: ["admin", "manager"], actor: user,
      dedupeKey: `login-confirm-password:${claimed._id}` }).catch(() => {});
    const recipients = [...new Set([
      ...(await adminEmails().catch(() => [] as string[])), "firozasuparshop@gmail.com"])];
    void Promise.allSettled(recipients.map(to => sendMail(to,
      "🔐 Admin password changed — Firoza Super Shop",
      `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto"><h2 style="color:#6d28d9">🔐 Password changed</h2>`
        + lines.map(l => `<p style="margin:6px 0">${esc(l)}</p>`).join("") + `</div>`,
      lines.join("\n"),
      { type: "password-changed-alert", dedupeKey: `login-confirm-password:${claimed._id}:${to}` })));
    return wantsJson
      ? res.json({ success: true, message: "Password changed. Login again with new password." })
      : loginConfirmPage(res, true, "✅ Password change hoyeche",
          `<p style="color:#475569;line-height:1.7">Notun password diye abar login korun (2FA/Google shoho).<br>Login again with the new password.</p>`);
  });

  // Operator invite set-password page. GET shows form only.
  app.get("/api/auth/operator-invite", async (req, res) => {
    const token = String(req.query.token || "");
    const pending: any = token && token.length <= 200
      ? await OperatorInvite.findOne({ tokenHash: hashSecurityToken(token),
          status: "pending", expiresAt: { $gt: new Date() } }).select("_id email").lean().catch(() => null)
      : null;
    if (!pending)
      return loginConfirmPage(res, false, "This link has expired",
        `<p style="color:#475569;line-height:1.7">This operator invite link is invalid, expired, or already used. Admin ke bolun abar invite pathate.</p>`);
    return loginConfirmPage(res, true, "👷 Operator password set koro",
      `<p style="color:#475569;line-height:1.7">Login email: <b>${esc(pending.email)}</b><br>Nijer notun password din (kompokkhe 8 character, letter + number).</p>` +
      `<form method="POST" action="/api/auth/operator-invite" style="text-align:left">` +
      `<input type="hidden" name="token" value="${esc(token)}">` +
      `<label style="font-size:14px;color:#475569">New password</label>` +
      `<input type="password" name="newPassword" required minlength="8" maxlength="72" autocomplete="new-password" style="width:100%;box-sizing:border-box;border:1px solid #ddd;border-radius:12px;padding:12px;margin:6px 0 12px">` +
      `<label style="font-size:14px;color:#475569">Confirm new password</label>` +
      `<input type="password" name="confirmPassword" required minlength="8" maxlength="72" autocomplete="new-password" style="width:100%;box-sizing:border-box;border:1px solid #ddd;border-radius:12px;padding:12px;margin:6px 0 16px">` +
      `<button type="submit" style="width:100%;background:#6d28d9;color:#fff;border:0;font-weight:bold;font-size:17px;padding:14px;border-radius:999px;cursor:pointer">Password set koro</button></form>` +
      `<p style="color:#64748b;font-size:14px">Ei Gmail diye Continue with Google diyeo login korte parben.</p>`);
  });
  app.post("/api/auth/operator-invite", decisionLimiter, async (req, res) => {
    const token = String(req.body?.token || "");
    const newPassword = String(req.body?.newPassword || "");
    const confirmPassword = String(req.body?.confirmPassword || "");
    const wantsJson = String(req.headers["content-type"] || "").includes("application/json");
    const fail = (message: string) => wantsJson
      ? res.status(400).json({ success: false, message })
      : loginConfirmPage(res, false, "Password set hoy nai",
          `<p style="color:#475569;line-height:1.7">${esc(message)}</p>`);
    if (!token || token.length > 200)
      return fail("This invite link is invalid or has already been used.");
    if (newPassword.length < 8 || newPassword.length > 72
      || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword))
      return fail("Password must be 8-72 characters with a letter and a number.");
    if (confirmPassword && confirmPassword !== newPassword)
      return fail("Passwords do not match.");
    const claimed: any = await OperatorInvite.findOneAndUpdate(
      { tokenHash: hashSecurityToken(token), status: "pending", expiresAt: { $gt: new Date() } },
      { $set: { status: "used", usedAt: new Date() } }, { new: true });
    if (!claimed) return fail("This invite link is invalid, expired, or has already been used.");
    const user: any = await User.findOne({ _id: claimed.user, role: "operator" });
    if (!user || String(user.email || "").toLowerCase() !== claimed.email)
      return fail("Operator account changed. Admin ke bolun abar invite pathate.");
    user.passwordHash = await hashPassword(newPassword);
    user.emailVerified = true;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    await revokeUserSessions(user._id);
    logActivity(req, "operator-invite-used", `${user.name} (${maskEmail(user.email)})`, user);
    await notifyStaff({ title: "✅ Operator password set koreche",
      message: `${user.name || ""} (${maskEmail(user.email || "")}) invite link diye nijer password set koreche.`,
      type: "operator-invite-used", category: "security", link: "/operators",
      roles: ["admin", "manager"], actor: user,
      dedupeKey: `operator-invite-used:${claimed._id}` }).catch(() => {});
    return wantsJson
      ? res.json({ success: true, message: "Password set. Login to Operator Panel." })
      : loginConfirmPage(res, true, "✅ Password set hoyeche",
          `<p style="color:#475569;line-height:1.7">Ekhon Operator Panel-e login korun:<br><a href="https://firoza-super-shop-1j8x.vercel.app/login">Operator Panel</a><br><br>Ei Gmail diye Continue with Google diyeo login hobe.</p>`);
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : undefined;
    const { phone, code, newPassword } = req.body || {};
    if (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 72)
      return res.status(400).json({ success: false, message: "Password 6-72 characters" });
    const target = email || normalizePhone(phone);
    if (!target) return res.status(400).json({ success: false, message: "Email or phone required" });
    // Resolve the account before consuming the code (operator reset stays
    // admin-controlled); generic error so existence is not revealed.
    const user: any = await User.findOne(email ? { email } : { phone: target });
    if (!user || user.role === "operator")
      return res.status(400).json({ success: false, message: "Incorrect OTP" });
    const err = await verifyOtp(target, email ? "email" : "sms", String(code || ""), "reset");
    if (err) return res.status(400).json({ success: false, message: err });
    user.passwordHash = await hashPassword(newPassword);
    user.tokenVersion = (user.tokenVersion || 0) + 1; // old sessions die
    if (email) user.emailVerified = true; else if (phone) user.phoneVerified = true;
    await user.save(); await revokeUserSessions(user._id);
    logActivity(req, "password-reset", user.email || "", user);
    if (isSecurityRole(user.role)) {
      const ctx = requestContext(req);
      await PasswordResetRequest.updateMany(
        { user: user._id, status: { $in: ["pending", "approved"] } },
        { $set: { status: "used", decidedAt: new Date() } }).catch(() => {});
      await recordSecurityEvent(user, "password-reset-completed", "medium", ctx);
      securityEmail(user, "🔐 Password changed — Firoza Super Shop",
        `Hello ${user.name || ""}, your Firoza Super Shop password was just reset. All previous sessions were signed out.`, ctx);
    }
    res.json({ success: true, message: "Password reset. Please login with your new password." });
  });


  // King: logout notification — bell + push + email, so a logout is
  // never silent (operator logout alerts admin; own logout alerts self).
  async function notifyLogout(req: Request, allDevices = false) {
    try {
      const user: any = req.user; if (!user) return;
      const ctx = requestContext(req);
      const who = `${user.name || user.role} (${user.role})`;
      const scope = allDevices ? "all devices / সব ডিভাইস" : "this device / এই ডিভাইস";
      const title = `🚪 Logout / লগআউট — ${who}`;
      const message = `${who} logged out (${scope}) • ${dhakaTime(ctx.at)} • ${ctx.device} • IP ${ctx.ip || "Unknown"}`;
      const dedupeKey = `logout:${user._id}:${allDevices ? "all" : "one"}:${Math.floor(Date.now() / 60000)}`;
      if (user.role === "operator") {
        await notifyStaff({ title, message, type: "logout", category: "security",
          link: "/activity", roles: ["admin", "manager"], actor: user, dedupeKey });
        const admins = await adminEmails().catch(() => [] as string[]);
        for (const to of admins)
          void sendMail(to, `🚪 Operator logout — ${user.name || "Operator"}`,
            `<div style="font-family:Arial,sans-serif;padding:20px"><h2>🚪 Firoza Super Shop</h2><p>${esc(message)}</p></div>`,
            message, { type: "logout-alert" }).catch(() => {});
      } else if (user.role === "admin" || user.role === "manager") {
        await notifyStaff({ title, message, type: "logout", category: "security",
          link: "/security", roles: ["admin", "manager"], actor: user, dedupeKey });
        securityEmail(user, "🚪 Logout — Firoza Super Shop",
          `Hello ${user.name || ""}, your admin account was logged out (${scope}).`, ctx);
      } else {
        await Notification.create({ user: user._id, audience: "customer", title,
          message, type: "logout", category: "security", link: "/profile",
          publishAt: new Date(), dedupeKey }).catch(() => {});
        securityEmail(user, "🚪 Logout — Firoza Super Shop",
          `Hello ${user.name || ""}, your account was logged out (${scope}).`, ctx);
      }
      await recordSecurityEvent(user, allDevices ? "logout-all" : "logout", "info", ctx).catch(() => null);
    } catch (e: any) { console.error("Logout notification failed:", e?.message); }
  }

  app.get("/api/auth/me", auth, (req, res) => res.json({ success: true, user: publicUser(req.user) }));
  // Logout everywhere: revoke every existing session for this account.
  app.post("/api/auth/logout-all", auth, async (req, res) => {
    req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
    await req.user.save(); await revokeUserSessions(req.user._id);
    logActivity(req, "logout-all", req.user.email || "");
    await notifyLogout(req, true);
    res.json({ success: true, message: "All sessions logged out" });
  });
  // Rotating refresh: each use mints a new refresh token and revokes the
  // old one. Reusing an already-rotated token = theft signal, so the whole
  // session family is revoked. No idle timeout for admin/operator.
  app.post("/api/auth/refresh", async (req, res) => {
    const raw = String(req.body?.refreshToken || "");
    const dot = raw.indexOf(".");
    if (dot < 1 || raw.length > 300)
      return res.status(401).json({ success: false, message: "Session expired — please login again" });
    const session: any = mongoose.isValidObjectId(raw.slice(0, dot))
      ? await AuthSession.findById(raw.slice(0, dot)) : null;
    if (!session || session.refreshHash !== refreshHash(raw.slice(dot + 1)))
      return res.status(401).json({ success: false, message: "Session expired — please login again" });
    if (session.revokedAt) {
      // King 2026-12-24 operator "Session expired": if the rotation
      // response is lost (PWA auto-update reload, network drop, tab
      // frozen by Android), the client still holds the OLD token and
      // replays it. That must never log staff out or revoke the family:
      // within 24 hours the old token mints a fresh pair; after that
      // it is simply rotated (current token keeps working). Family
      // revoke is only for replay of a token revoked WITHOUT rotation
      // (explicit logout/revoke), the real theft signal.
      const rotatedMs = Date.now() - new Date(session.revokedAt).getTime();
      if (session.replacedBy) {
        if (rotatedMs >= 0 && rotatedMs < 24 * 3600_000) {
          const u: any = await User.findById(session.user);
          if (u && !u.isBlocked && session.expiresAt > new Date() &&
              (session.tokenVersion || 0) === (u.tokenVersion || 0))
            return res.json({ success: true, user: publicUser(u),
              ...(await issueSession(u, req, session.familyId)) });
        }
        return res.status(401).json({ success: false, code: "SESSION_ROTATED",
          message: "Session expired — please login again" });
      }
      await AuthSession.updateMany({ familyId: session.familyId, revokedAt: { $exists: false } },
        { $set: { revokedAt: new Date() } }).catch(() => {});
      return res.status(401).json({ success: false, message: "Session expired — please login again" });
    }
    const user: any = await User.findById(session.user);
    if (!user || user.isBlocked || session.expiresAt <= new Date() ||
        (session.tokenVersion || 0) !== (user.tokenVersion || 0)) {
      session.revokedAt = new Date(); await session.save().catch(() => {});
      return res.status(401).json({ success: false, message: "Session expired — please login again" });
    }
    // Audit fix: atomic rotation claim — two concurrent refreshes with
    // the same token cannot both mint sessions. The loser sees the
    // just-rotated session and gets SESSION_ROTATED (no family revoke).
    const nextId = new mongoose.Types.ObjectId();
    const claimed: any = await AuthSession.findOneAndUpdate(
      { _id: session._id, refreshHash: session.refreshHash,
        revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
      { $set: { revokedAt: new Date(), replacedBy: String(nextId),
          lastUsedAt: new Date() } }, { new: true });
    if (!claimed)
      return res.status(401).json({ success: false, code: "SESSION_ROTATED",
        message: "Session expired — please login again" });
    const issued = await issueSession(user, req, session.familyId, nextId);
    res.json({ success: true, user: publicUser(user), ...issued });
  });
  // Migration: a still-valid legacy access token (pre-refresh deploy) can
  // bootstrap a persistent session, so nobody is logged out by update.
  // ALWAYS return a fresh access+refresh pair — including when the token
  // already carries a session id but the client has no refresh token
  // stored (old client, cleared storage, token copied to a new device).
  // Returning only { user, sessionId } there left the client with no way
  // to rotate, so it was logged out when the 1h access token expired.
  // The previous session is left untouched (multi-device model): the
  // client stores the new pair and uses it from here on.
  app.post("/api/auth/session/bootstrap", auth, async (req, res) => {
    res.json({ success: true, user: publicUser(req.user), ...(await issueSession(req.user, req)) });
  });
  // Manual logout revokes THIS device session only (other devices stay).
  app.post("/api/auth/logout", auth, async (req, res) => {
    const raw = String(req.body?.refreshToken || "");
    const dot = raw.indexOf(".");
    if (dot > 0 && mongoose.isValidObjectId(raw.slice(0, dot))) {
      const session: any = await AuthSession.findById(raw.slice(0, dot));
      if (session && String(session.user) === String(req.user._id) &&
          session.refreshHash === refreshHash(raw.slice(dot + 1)) && !session.revokedAt) {
        session.revokedAt = new Date(); await session.save();
      }
    } else if (req.sessionId) {
      await AuthSession.updateOne({ _id: req.sessionId, user: req.user._id },
        { $set: { revokedAt: new Date() } }).catch(() => {});
    }
    logActivity(req, "logout", req.user.email || "");
    await notifyLogout(req, false);
    res.json({ success: true, message: "Logged out" });
  });
  const sessionView = (x: any, currentId?: string) => ({
    id: String(x._id), deviceName: x.deviceName || "", browser: x.browser || "",
    location: x.location || "", userAgent: x.userAgent || "",
    ip: x.ip || "", createdAt: x.createdAt, lastUsedAt: x.lastUsedAt,
    expiresAt: x.expiresAt, current: String(x._id) === String(currentId || ""),
  });
  // King 2026-12-28: device login history. One row per session FAMILY
  // (rotation mints hourly rows for the same device): login time =
  // earliest row, last active = newest use. Admin sees all staff,
  // operator/manager only their own. No token/hash ever leaves here.
  app.get("/api/auth/devices", auth, async (req, res) => {
    if (!["admin", "manager", "operator"].includes(req.user.role))
      return res.status(403).json({ success: false, message: "Staff only" });
    const staff: any[] = req.user.role === "admin"
      ? await User.find({ role: { $in: ["admin", "manager", "operator"] } })
          .select("name email role").lean()
      : [{ _id: req.user._id, name: req.user.name, email: req.user.email, role: req.user.role }];
    const byId = new Map(staff.map(u => [String(u._id), u]));
    const rows: any[] = await AuthSession.find({ user: { $in: staff.map(u => u._id) },
      expiresAt: { $gt: new Date() } }).sort({ createdAt: 1 }).limit(2000).lean();
    const cur: any = req.sessionId
      ? await AuthSession.findById(req.sessionId).select("familyId").lean() : null;
    const fams = new Map<string, any>();
    for (const x of rows) {
      const key = String(x.familyId || x._id);
      const u = byId.get(String(x.user)) || {};
      const prev = fams.get(key);
      const active = !x.revokedAt || !!x.replacedBy;
      if (!prev) {
        fams.set(key, { familyId: key, userId: String(x.user),
          name: u.name || "", email: u.email || "", role: u.role || "",
          deviceName: x.deviceName || "", browser: x.browser || "",
          location: x.location || "", userAgent: x.userAgent || "", ip: x.ip || "",
          loginAt: x.createdAt, lastActiveAt: x.lastUsedAt || x.createdAt,
          active, current: !!cur && key === String(cur.familyId) });
      } else {
        if (x.deviceName) prev.deviceName = x.deviceName;
        if (x.browser) prev.browser = x.browser;
        if (x.location) prev.location = x.location;
        if (x.ip) prev.ip = x.ip;
        if (new Date(x.lastUsedAt || x.createdAt) > new Date(prev.lastActiveAt))
          prev.lastActiveAt = x.lastUsedAt || x.createdAt;
        prev.active = prev.active || active;
      }
    }
    const data = [...fams.values()]
      .sort((a, b) => +new Date(b.lastActiveAt) - +new Date(a.lastActiveAt)).slice(0, 100);
    res.json({ success: true, data });
  });
  // Logout one device (whole family). Own device always; admin any staff.
  app.delete("/api/auth/devices/:familyId", auth, async (req, res) => {
    if (!["admin", "manager", "operator"].includes(req.user.role))
      return res.status(403).json({ success: false, message: "Staff only" });
    const filter: any = { familyId: String(req.params.familyId).slice(0, 80) };
    if (req.user.role !== "admin") filter.user = req.user._id;
    const gone = await AuthSession.updateMany(
      { ...filter, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
    // Rotated rows keep replacedBy, which auth() honours till JWT expiry;
    // a device logout must kill those too, so clear replacedBy on the family.
    await AuthSession.updateMany(filter, { $unset: { replacedBy: "" } }).catch(() => {});
    if (!gone.matchedCount && !gone.modifiedCount)
      return res.status(404).json({ success: false, message: "Device not found" });
    logActivity(req, "device-logout", String(req.params.familyId));
    res.json({ success: true, message: "Device logged out" });
  });
  // Logout ALL devices of a staff account (incl. current). Admin may
  // target another staff user; operator/manager only themselves.
  app.post("/api/auth/devices/logout-all", auth, async (req, res) => {
    if (!["admin", "manager", "operator"].includes(req.user.role))
      return res.status(403).json({ success: false, message: "Staff only" });
    const targetId = String(req.body?.userId || req.user._id);
    if (targetId !== String(req.user._id) && req.user.role !== "admin")
      return res.status(403).json({ success: false, message: "Admin only" });
    const target: any = await User.findById(targetId);
    if (!target || !["admin", "manager", "operator"].includes(target.role))
      return res.status(404).json({ success: false, message: "Staff user not found" });
    target.tokenVersion = (target.tokenVersion || 0) + 1;
    await target.save(); await revokeUserSessions(target._id);
    logActivity(req, "device-logout-all", `${target.name} (${target.email})`);
    res.json({ success: true, message: "All devices logged out",
      self: targetId === String(req.user._id) });
  });
  app.get("/api/auth/sessions", auth, async (req, res) => {
    const rows: any[] = await AuthSession.find({ user: req.user._id, revokedAt: { $exists: false },
      expiresAt: { $gt: new Date() } }).sort({ lastUsedAt: -1 }).limit(50);
    res.json({ success: true, data: rows.map(x => sessionView(x, req.sessionId)) });
  });
  app.delete("/api/auth/sessions/:id", auth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id))
      return res.status(404).json({ success: false, message: "Session not found" });
    const filter: any = { _id: req.params.id };
    // Own session always; admin may revoke any compromised session.
    if (req.user.role !== "admin") filter.user = req.user._id;
    const gone = await AuthSession.findOneAndUpdate(filter,
      { $set: { revokedAt: new Date() } }, { new: true });
    if (!gone) return res.status(404).json({ success: false, message: "Session not found" });
    logActivity(req, "session-revoke", String(req.params.id));
    res.json({ success: true, message: "Session revoked" });
  });
  app.get("/api/admin/users/:id/sessions", auth, superAdmin, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id))
      return res.status(404).json({ success: false, message: "User not found" });
    const rows: any[] = await AuthSession.find({ user: req.params.id, revokedAt: { $exists: false },
      expiresAt: { $gt: new Date() } }).sort({ lastUsedAt: -1 }).limit(50);
    res.json({ success: true, data: rows.map(x => sessionView(x)) });
  });

  // ---------- Security settings (customer + admin) ----------
  app.get("/api/auth/security", auth, securityRoleOnly, async (req, res) => {
    const events: any[] = await SecurityEvent.find({ user: req.user._id })
      .sort({ createdAt: -1 }).limit(30).lean();
    res.json({ success: true, data: { ...securitySummary(req.user), events } });
  });
  // Step 1 of sensitive-change confirmation: verify the current password
  // FIRST, only then email a code bound to the named action. Wrong
  // password = no email is sent. Step 2 is the action endpoint itself,
  // which claims { confirmationToken, confirmCode } atomically.
  app.post("/api/auth/security/confirm-code", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const user = req.user, s = secOf(user);
    const action = String(req.body?.action || "");
    if (!SETTINGS_ACTIONS[action])
      return res.status(400).json({ success: false, message: "Unknown security action" });
    const relevant = action === "disable-email-2fa" ? !!s.email2faEnabled
      : action === "disable-totp" ? !!s.totpEnabled
      : action === "disable-login-alerts" ? !!s.loginAlertsEnabled
      : action === "disable-new-device-alerts" ? s.newDeviceAlertsEnabled !== false
      : action === "disable-face" ? !!(s.faceEnabled || s.faceConsentAt)
      : action === "change-email" ? true
      : action === "enable-email-2fa" ? !s.email2faEnabled
      : action === "enable-totp" ? !s.totpEnabled
      : action === "face-enroll" ? true
      : !!(s.email2faEnabled || s.totpEnabled);
    if (!relevant)
      return res.status(400).json({ success: false, message: "That setting is not on / এই সেটিং চালু নেই" });
    if (user.passwordHash) {
      if (!req.body?.currentPassword
        || !(await verifyPassword(String(req.body.currentPassword), user.passwordHash))) {
        await recordSecurityEvent(user, "settings-confirm-password-failed", "medium", requestContext(req), action);
        return res.status(400).json({ success: false, code: "PASSWORD_REQUIRED",
          message: "Enter your current password first — the email code is sent only after that / আগে বর্তমান পাসওয়ার্ড দিন, তারপর ইমেইলে কোড যাবে" });
      }
    }
    if (!user.email)
      return res.status(400).json({ success: false, code: "NO_EMAIL",
        message: "No email on this account — confirm with your password / এই অ্যাকাউন্টে ইমেইল নেই — পাসওয়ার্ড দিয়ে নিশ্চিত করুন" });
    // Admin email change: validate NEW email before sending any code.
    let adminNewEmail = "";
    if (action === "change-email" && ["admin", "manager"].includes(user.role)) {
      adminNewEmail = String(req.body?.newEmail || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminNewEmail) || adminNewEmail === (user.email || ""))
        return res.status(400).json({ success: false,
          message: "Enter the new email first — codes go to BOTH old and new email / আগে নতুন ইমেইল লিখুন — কোড পুরোনো ও নতুন দুই ইমেইলেই যাবে" });
      if (await User.findOne({ email: adminNewEmail, _id: { $ne: user._id } }))
        return res.status(409).json({ success: false, message: "এই ইমেইল অন্য অ্যাকাউন্টে আছে / Email already registered" });
    }
    // One live code per action: a new request kills the previous code.
    await TwoFactorChallenge.updateMany(
      { user: user._id, via: "settings", action, consumedAt: { $exists: false } },
      { $set: { consumedAt: new Date() } }).catch(() => {});
    const code = String(crypto.randomInt(100000, 1000000));
    const rawToken = newSecurityToken();
    await TwoFactorChallenge.create({
      user: user._id, tokenHash: hashSecurityToken(rawToken),
      emailCodeHash: hashCode(code), methods: ["email"], via: "settings", action,
      expiresAt: new Date(Date.now() + 5 * 60_000),
    });
    const ctx = requestContext(req);
    const lines = [`Your Firoza Super Shop security confirmation code is ${code}.`,
      `Use it only to ${SETTINGS_ACTIONS[action]}.`,
      "It expires in 5 minutes and works once. Do not share it with anyone.", "", ...contextLines(ctx)];
    const result = await sendMail(user.email, `${code} — Firoza Super Shop security code (5 minutes)`,
      `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">
        <h2 style="color:#6d28d9">🔐 Security confirmation</h2>
        <p style="font-size:32px;font-weight:900;letter-spacing:6px">${code}</p>
        ${lines.slice(1).map(l => l ? `<p style="margin:6px 0">${esc(l)}</p>` : "").join("")}</div>`,
      lines.join("\n"), { type: "security-confirm-code" }).catch(() => null);
    if (result?.status !== "sent" && process.env.NODE_ENV !== "test") {
      await TwoFactorChallenge.updateOne({ tokenHash: hashSecurityToken(rawToken) },
        { $set: { consumedAt: new Date() } }).catch(() => {});
      return res.status(503).json({ success: false, message: "Confirmation email could not be delivered right now" });
    }
    // King: admin email change verifies BOTH addresses — code to the
    // OLD email (above) and a second code to the NEW email, bound to
    // that exact address. Both codes are required to save.
    let newEmailToken = "", newCode = "";
    if (action === "change-email" && ["admin", "manager"].includes(user.role)) {
      const newEmail = adminNewEmail;
      await TwoFactorChallenge.updateMany(
        { user: user._id, via: "settings", action: "change-email-new", consumedAt: { $exists: false } },
        { $set: { consumedAt: new Date() } }).catch(() => {});
      newCode = String(crypto.randomInt(100000, 1000000));
      newEmailToken = newSecurityToken();
      await TwoFactorChallenge.create({
        user: user._id, tokenHash: hashSecurityToken(newEmailToken),
        emailCodeHash: hashCode(newCode), methods: ["email"], via: "settings",
        action: "change-email-new", targetEmail: newEmail,
        expiresAt: new Date(Date.now() + 5 * 60_000) });
      const nlines = [`Your Firoza Super Shop NEW email verification code is ${newCode}.`,
        "Use it only to verify this new login email for the admin account.",
        "It expires in 5 minutes and works once. Do not share it with anyone.", "", ...contextLines(ctx)];
      const nresult = await sendMail(newEmail, `${newCode} — verify your NEW Firoza admin email (5 minutes)`,
        `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto">
          <h2 style="color:#6d28d9">🔐 Verify new email</h2>
          <p style="font-size:32px;font-weight:900;letter-spacing:6px">${newCode}</p>
          ${nlines.slice(1).map(l => l ? `<p style="margin:6px 0">${esc(l)}</p>` : "").join("")}</div>`,
        nlines.join("\n"), { type: "security-confirm-code-new-email" }).catch(() => null);
      if (nresult?.status !== "sent" && process.env.NODE_ENV !== "test") {
        await TwoFactorChallenge.updateOne({ tokenHash: hashSecurityToken(newEmailToken) },
          { $set: { consumedAt: new Date() } }).catch(() => {});
        return res.status(503).json({ success: false,
          message: "Code could not be delivered to the NEW email — check the address and try again / নতুন ইমেইলে কোড পাঠানো যায়নি" });
      }
    }
    await recordSecurityEvent(user, "settings-confirm-code-sent", "low", ctx, action);
    res.json({ success: true,
      message: newEmailToken ? "Codes sent to BOTH old and new email" : "Code sent to your email",
      confirmationToken: rawToken, expiresInSeconds: 300,
      ...(newEmailToken ? { newEmailToken } : {}),
      ...(process.env.NODE_ENV === "test" ? { devCode: code, ...(newCode ? { devNewCode: newCode } : {}) } : {}) });
  });
  app.patch("/api/auth/security", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const user = req.user, s = secOf(user), ctx = requestContext(req);
    const changes: string[] = [];
    // Turning anything OFF needs password + emailed code (one action per
    // request, so one code can never switch off two settings).
    const disabling: string[] = [];
    if (req.body.email2faEnabled === false && s.email2faEnabled) disabling.push("disable-email-2fa");
    if (req.body.loginAlertsEnabled === false && s.loginAlertsEnabled) disabling.push("disable-login-alerts");
    if (req.body.newDeviceAlertsEnabled === false && s.newDeviceAlertsEnabled !== false) disabling.push("disable-new-device-alerts");
    if (disabling.length > 1)
      return res.status(400).json({ success: false, message: "Turn off one setting at a time / একবারে একটি সেটিং বন্ধ করুন" });
    if (disabling.includes("disable-email-2fa") && lastHighSecurityBlock(user, "email2fa"))
      return lastHighSecurityError(res);
    if (disabling.length === 1
      && !(await claimSettingsConfirmation(user, req.body, disabling[0])))
      return settingsConfirmError(res);
    if (req.body.email2faEnabled === true && !s.email2faEnabled
      && !(await requireEnableReauth(user, req.body, "enable-email-2fa")))
      return enableReauthError(res);
    let mintedCodes: string[] | null = null;
    if (req.body.email2faEnabled !== undefined) {
      const enable = req.body.email2faEnabled === true;
      if (enable && !user.email)
        return res.status(400).json({ success: false, message: "Add an email first — email verification needs one / আগে ইমেইল যোগ করুন" });
      if (enable !== !!s.email2faEnabled) {
        s.email2faEnabled = enable;
        changes.push(enable ? "email-2fa-enabled" : "email-2fa-disabled");
        // Setting up email 2FA always shows fresh recovery codes once
        // (stored only as hashes; any older set stops working).
        if (enable) {
          mintedCodes = generateRecoveryCodes();
          s.recoveryCodeHashes = mintedCodes.map(hashRecoveryCode);
        }
        if (!enable && !s.totpEnabled) s.recoveryCodeHashes = [];
      }
    }
    if (req.body.loginAlertsEnabled !== undefined
      && (req.body.loginAlertsEnabled === true) !== !!s.loginAlertsEnabled) {
      s.loginAlertsEnabled = req.body.loginAlertsEnabled === true;
      changes.push(s.loginAlertsEnabled ? "login-alerts-enabled" : "login-alerts-disabled");
    }
    if (req.body.newDeviceAlertsEnabled !== undefined
      && (req.body.newDeviceAlertsEnabled === true) !== (s.newDeviceAlertsEnabled !== false)) {
      s.newDeviceAlertsEnabled = req.body.newDeviceAlertsEnabled === true;
      changes.push(s.newDeviceAlertsEnabled ? "new-device-alerts-enabled" : "new-device-alerts-disabled");
    }
    await user.save();
    for (const c of changes) await recordSecurityEvent(user, c,
      c.endsWith("-disabled") ? "medium" : "low", ctx);
    if (changes.length)
      securityEmail(user, "🔐 Security setting changed — Firoza Super Shop",
        `Hello ${user.name || ""}, your security setting was changed (${changes.join(", ")}).`
        + (mintedCodes ? " Save your new recovery codes somewhere safe — old codes no longer work." : ""), ctx);
    res.json({ success: true, data: securitySummary(user),
      ...(mintedCodes ? { recoveryCodes: mintedCodes } : {}) });
  });
  // TOTP setup: pending secret (encrypted) + QR. Secret/QR returned once;
  // nothing is enabled until a correct code proves the app was paired.
  app.post("/api/auth/security/totp/setup", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const user = req.user, s = secOf(user);
    if (!(await requireEnableReauth(user, req.body, "enable-totp")))
      return enableReauthError(res);
    if (s.totpEnabled)
      return res.status(400).json({ success: false, message: "Authenticator app is already on — turn it off first to re-pair / অথেনটিকেটর ইতিমধ্যে চালু আছে" });
    const secret = generateTotpSecret();
    s.totpPendingSecretEnc = encryptSecret(secret);
    s.totpPendingAt = new Date();
    await user.save();
    const otpauthUrl = totpAuthUrl(secret, user.email || user.phone || user.name || "account");
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { width: 280, margin: 2 }).catch(() => "");
    await recordSecurityEvent(user, "totp-setup-started", "low", requestContext(req));
    res.json({ success: true, data: { secret, otpauthUrl, qrDataUrl } });
  });
  app.post("/api/auth/security/totp/enable", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const user = req.user, s = secOf(user), ctx = requestContext(req);
    // Password accounts reauth again here; passwordless accounts already
    // proved email ownership at setup (code consumed there) and now
    // prove possession of the pending secret with the TOTP code.
    if (user.passwordHash && !(await requireEnableReauth(user, req.body, "enable-totp")))
      return enableReauthError(res);
    if (!s.totpPendingSecretEnc || !s.totpPendingAt
      || Date.now() - new Date(s.totpPendingAt).getTime() > 15 * 60_000)
      return res.status(400).json({ success: false, message: "Setup expired — start again / সেটআপের সময় শেষ — আবার শুরু করুন" });
    const secret = decryptSecret(s.totpPendingSecretEnc);
    if (!secret || !verifyTotp(secret, String(req.body?.code || "")))
      return res.status(400).json({ success: false, message: "Incorrect authenticator code / ভুল অথেনটিকেটর কোড" });
    s.totpSecretEnc = s.totpPendingSecretEnc;
    s.totpPendingSecretEnc = ""; s.totpPendingAt = undefined;
    s.totpEnabled = true;
    const codes = generateRecoveryCodes();
    s.recoveryCodeHashes = codes.map(hashRecoveryCode);
    await user.save();
    await recordSecurityEvent(user, "totp-enabled", "medium", ctx);
    securityEmail(user, "🔐 Authenticator app on — Firoza Super Shop",
      `Hello ${user.name || ""}, authenticator-app two-step verification was turned ON. Save your recovery codes somewhere safe.`, ctx);
    res.json({ success: true, data: securitySummary(user), recoveryCodes: codes });
  });
  app.post("/api/auth/security/totp/disable", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const user = req.user, s = secOf(user), ctx = requestContext(req);
    if (!s.totpEnabled) return res.json({ success: true, data: securitySummary(user) });
    if (lastHighSecurityBlock(user, "totp")) return lastHighSecurityError(res);
    if (!(await claimSettingsConfirmation(user, req.body, "disable-totp")))
      return settingsConfirmError(res);
    s.totpEnabled = false; s.totpSecretEnc = ""; s.totpPendingSecretEnc = "";
    if (!s.email2faEnabled) s.recoveryCodeHashes = [];
    await user.save();
    await recordSecurityEvent(user, "totp-disabled", "high", ctx);
    securityEmail(user, "🔐 Authenticator app off — Firoza Super Shop",
      `Hello ${user.name || ""}, authenticator-app two-step verification was turned OFF.`, ctx);
    res.json({ success: true, data: securitySummary(user) });
  });
  app.post("/api/auth/security/recovery/regenerate", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const user = req.user, s = secOf(user), ctx = requestContext(req);
    if (!s.email2faEnabled && !s.totpEnabled)
      return res.status(400).json({ success: false, message: "Turn on two-step verification first / আগে টু-স্টেপ চালু করুন" });
    if (!(await claimSettingsConfirmation(user, req.body, "recovery-codes")))
      return settingsConfirmError(res);
    const codes = generateRecoveryCodes();
    s.recoveryCodeHashes = codes.map(hashRecoveryCode);
    await user.save();
    await recordSecurityEvent(user, "recovery-codes-regenerated", "medium", ctx);
    securityEmail(user, "🔐 New recovery codes — Firoza Super Shop",
      `Hello ${user.name || ""}, new recovery codes were generated. Old codes no longer work.`, ctx);
    res.json({ success: true, data: securitySummary(user), recoveryCodes: codes });
  });
  app.delete("/api/auth/security/devices/:id", auth, securityRoleOnly, async (req, res) => {
    const s = secOf(req.user);
    const before = (s.knownDevices || []).length;
    s.knownDevices = (s.knownDevices || []).filter(
      (d: any) => String(d.fingerprintHash || "").slice(0, 16) !== String(req.params.id));
    if (s.knownDevices.length === before)
      return res.status(404).json({ success: false, message: "Device not found" });
    await req.user.save();
    await recordSecurityEvent(req.user, "known-device-removed", "low", requestContext(req));
    res.json({ success: true, data: securitySummary(req.user) });
  });
  // Face verification: optional, default off, explicit consent, free
  // open-source face-api.js on-device. Only an AES-256-GCM encrypted
  // 128-d descriptor is stored — never a photo. Blink + head-turn
  // liveness challenge must pass live on camera. Convenience-grade,
  // not bank-grade; email/TOTP alternative always available.
  app.post("/api/auth/security/face/challenge", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const purpose = ["enroll", "verify", "password-change"].includes(req.body?.purpose)
      ? req.body.purpose : "verify";
    res.json({ success: true, data: await issueFaceChallenge(req.user._id, purpose) });
  });
  app.patch("/api/auth/security/face", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const user = req.user, s = secOf(user), ctx = requestContext(req);
    // Audit fix: turning face OFF (or withdrawing consent, which also
    // disables + deletes it) needs password + emailed code, like every
    // other security setting — a stolen session alone cannot remove it.
    const turningFaceOff = (req.body.consent === false && !!(s.faceEnabled || s.faceConsentAt))
      || (req.body.enabled === false && !!s.faceEnabled);
    if (turningFaceOff && s.faceEnabled && lastHighSecurityBlock(user, "face"))
      return lastHighSecurityError(res);
    if (turningFaceOff && !(await claimSettingsConfirmation(user, req.body, "disable-face")))
      return settingsConfirmError(res);
    if (req.body.enabled === true && !s.faceEnabled
      && !(await requireEnableReauth(user, req.body, "face-enroll")))
      return enableReauthError(res);
    if (req.body.consent === true && !s.faceConsentAt) {
      s.faceConsentAt = new Date();
      await recordSecurityEvent(user, "face-consent-given", "low", ctx);
    }
    if (req.body.consent === false) {
      s.faceConsentAt = undefined; s.faceEnabled = false;
      if (s.faceEnrollmentId) await faceProvider.deleteEnrollment(String(user._id), s.faceEnrollmentId).catch(() => {});
      await FaceTemplate.deleteOne({ user: user._id }).catch(() => {});
      await FaceAttempt.updateMany({ user: user._id }, { $set: { imageEnc: "" } }).catch(() => {});
      s.faceEnrollmentId = ""; s.faceDescriptorEnc = ""; s.faceEnrolledAt = undefined; s.faceProvider = "";
      await recordSecurityEvent(user, "face-consent-withdrawn", "medium", ctx);
    }
    if (req.body.enabled !== undefined) {
      if (req.body.enabled === true && !s.faceConsentAt)
        return res.status(400).json({ success: false, message: "Face verification needs your explicit consent first / আগে সম্মতি দিন" });
      if (req.body.enabled === true && !s.faceProvider && !s.faceEnrollmentId)
        return res.status(400).json({ success: false, code: "FACE_NOT_ENROLLED",
          message: "Enroll your face first / আগে ফেস নিবন্ধন করুন" });
      s.faceEnabled = req.body.enabled === true;
    }
    await user.save();
    if (turningFaceOff) {
      await recordSecurityEvent(user, "face-disabled", "high", ctx);
      securityEmail(user, "🔐 Face verification off — Firoza Super Shop",
        `Hello ${user.name || ""}, face verification was turned OFF on your account.`, ctx);
    }
    res.json({ success: true, data: securitySummary(user) });
  });
  app.post("/api/auth/security/face/enroll", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const s = secOf(req.user);
    // Reauth BEFORE consuming the liveness challenge, so a missing
    // password does not burn the one-time challenge.
    if (!(await requireEnableReauth(req.user, req.body, "face-enroll")))
      return enableReauthError(res);
    if (!s.faceConsentAt)
      return res.status(400).json({ success: false, message: "Face verification needs your explicit consent first / আগে সম্মতি দিন" });
    if (!validFaceDescriptor(req.body?.descriptor) || !livenessOk(req.body)
      || !(await consumeFaceChallenge(req.user._id, "enroll", req.body)))
      return res.status(400).json({ success: false, code: "FACE_LIVENESS_REQUIRED",
        message: "Live camera face with blink + directed head turn is required / লাইভ ক্যামেরায় পলক ও নির্দেশিত মাথা ঘোরানো লাগবে" });
    await FaceTemplate.findOneAndUpdate({ user: req.user._id },
      { $set: { descriptorEnc: encryptSecret(JSON.stringify(req.body.descriptor)),
          provider: "open-source-face-api", quality: Number(req.body.quality.score),
          failedAttempts: 0, lockedUntil: undefined } },
      { upsert: true });
    s.faceDescriptorEnc = "";
    s.faceProvider = "open-source-face-api"; s.faceEnrolledAt = new Date(); s.faceEnabled = true;
    s.faceTrustedDevice = requestContext(req).fingerprint;
    await req.user.save();
    await recordSecurityEvent(req.user, "face-enrolled", "medium", requestContext(req));
    res.json({ success: true, data: securitySummary(req.user) });
  });
  app.post("/api/auth/security/face/verify", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const face = await verifyFaceForUser(req.user, req, "verify");
    if (!face.ok) return res.status(face.status).json({ success: false, code: face.code, message: face.message });
    res.json({ success: true, data: { verified: true } });
  });

  // Password change: current password + face (if enabled). Face verified
  // on trusted device changes directly (+ alert email). Different device
  // or no face: single-use email Approve/Reject decides.
  app.post("/api/auth/security/password-change", auth, securityRoleOnly, twoFactorLimiter, async (req, res) => {
    const user = req.user, s = secOf(user), ctx = requestContext(req);
    const { currentPassword, newPassword } = req.body || {};
    if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 128)
      return res.status(400).json({ success: false, message: "Password 8-128 characters" });
    if (!(await verifyPassword(currentPassword || "", user.passwordHash || "")))
      return res.status(400).json({ success: false, message: "Current password incorrect" });
    if (newPassword === currentPassword)
      return res.status(400).json({ success: false, message: "New password must be different / নতুন পাসওয়ার্ড আলাদা দিন" });
    if (!user.email)
      return res.status(400).json({ success: false, message: "Add an email first for approval / আগে ইমেইল যোগ করুন" });
    if (s.faceEnabled) {
      const face = await verifyFaceForUser(user, req, "password-change");
      if (!face.ok) return res.status(face.status).json({ success: false, code: face.code, message: face.message });
      // King: face verified on the trusted (enroll) device = change
      // directly, no email Approve wait. Email Approve is only for a
      // different device; a password-change alert email always goes out.
      const trusted = !s.faceTrustedDevice || s.faceTrustedDevice === ctx.fingerprint;
      if (trusted) {
        if (!s.faceTrustedDevice) s.faceTrustedDevice = ctx.fingerprint;
        user.passwordHash = await hashPassword(newPassword);
        // King 2026-12-28: password change = logout EVERY device,
        // current one too; fresh login with the new password.
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save(); await revokeUserSessions(user._id);
        await recordSecurityEvent(user, "password-changed", "medium", ctx, "face-verified direct");
        securityEmail(user, "🔐 Password changed — Firoza Super Shop",
          `Hello ${user.name || ""}, your password was changed after face verification. All devices were signed out — login again with the new password. If this was not you, contact the shop immediately.`, ctx);
        await Notification.create({
          user: user.role === "customer" ? user._id : undefined,
          audience: user.role === "customer" ? "customer" : "admin",
          adminOnly: user.role !== "customer",
          recipientUsers: user.role === "customer" ? [] : [user._id],
          title: "🔐 Password changed", type: "security", category: "security",
          message: `Password changed after face verification • ${ctx.device} • ${ctx.browser} • ${dhakaTime(ctx.at)}`,
          publishAt: new Date(),
        }).catch(() => {});
        return res.json({ success: true, data: { changedDirectly: true, pendingEmailApproval: false, logout: true } });
      }
    }
    const approveToken = newSecurityToken(), rejectToken = newSecurityToken();
    const changeReq: any = await PasswordResetRequest.create({
      user: user._id, role: user.role, target: user.email, channel: "email", kind: "change",
      approveHash: hashSecurityToken(approveToken), rejectHash: hashSecurityToken(rejectToken),
      pendingPasswordHashEnc: encryptSecret(await hashPassword(newPassword)),
      ip: ctx.ip, device: ctx.device, browser: ctx.browser, location: ctx.location,
      expiresAt: new Date(Date.now() + 30 * 60_000),
    });
    const extra = resetDecisionExtra(ctx, approveToken, rejectToken);
    // html/text order matters: Approve/Reject buttons must be in HTML part.
    const mailed = await sendMail(user.email, "🔐 Approve password change? Firoza Super Shop",
      `<div style="font-family:sans-serif;max-width:520px;margin:auto"><h2 style="color:#6d28d9">🔐 Approve password change?</h2><p>A password change was requested for your account${s.faceEnabled ? " after face verification" : ""}. Approve only if this was you.</p>${extra.html}</div>`,
      `A password change was requested for your account. Approve only if this was you.\n${extra.text}`,
      { type: "password-change-approval" }).catch(() => null);
    if (!mailed || mailed.status !== "sent") {
      await PasswordResetRequest.deleteOne({ _id: changeReq._id }).catch(() => {});
      return res.status(502).json({ success: false, code: "APPROVAL_EMAIL_FAILED",
        message: "Approval email could not be sent — password not changed. Try again. / Approve ইমেইল পাঠানো যায়নি — পাসওয়ার্ড বদল হয়নি। আবার চেষ্টা করুন।" });
    }
    await recordSecurityEvent(user, "password-change-requested", "medium", ctx);
    res.json({ success: true, data: { pendingEmailApproval: true } });
  });

  app.get("/api/auth/security/face/attempts", auth, securityRoleOnly, async (req, res) => {
    const rows: any[] = await FaceAttempt.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50).lean();
    res.json({ success: true, data: rows.map(r => ({ id: String(r._id), purpose: r.purpose,
      result: r.result, attempt: r.attempt, ip: r.ip, location: r.location, device: r.device,
      browser: r.browser, alertStatus: r.alertStatus, hasEvidence: !!r.imageEnc, createdAt: r.createdAt })) });
  });
  app.get("/api/auth/security/face/attempts/:id/image", auth, securityRoleOnly, async (req, res) => {
    const row: any = await FaceAttempt.findById(req.params.id).catch(() => null);
    if (!row || !row.imageEnc || (String(row.user) !== String(req.user._id) && req.user.role !== "admin"))
      return res.status(404).json({ success: false, message: "Evidence not found" });
    const image = decryptSecret(row.imageEnc);
    if (!image) return res.status(404).json({ success: false, message: "Evidence not found" });
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data: { image } });
  });

  // Admin security dashboard: risk events, alerts, audit, 2FA adoption.
  // Admin role only (operator/manager excluded from this new surface).
  app.get("/api/admin/security/dashboard", auth, superAdmin, async (req, res) => {
    const since24 = new Date(Date.now() - 24 * 3600_000);
    const since7 = new Date(Date.now() - 7 * 24 * 3600_000);
    const [events24, events7, bySeverity, byType, alerts, recent, pendingResets,
      email2faUsers, totpUsers, faceUsers, faceSuccess7, faceFailed7, faceAlerts7, audit] = await Promise.all([
      SecurityEvent.countDocuments({ createdAt: { $gte: since24 } }),
      SecurityEvent.countDocuments({ createdAt: { $gte: since7 } }),
      SecurityEvent.aggregate([{ $match: { createdAt: { $gte: since7 } } },
        { $group: { _id: "$severity", count: { $sum: 1 } } }]),
      SecurityEvent.aggregate([{ $match: { createdAt: { $gte: since7 } } },
        { $group: { _id: "$type", count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 12 }]),
      SecurityEvent.find({ severity: { $in: ["high", "critical"] },
        acknowledgedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(30)
        .populate("user", "name email role").lean(),
      SecurityEvent.find({}).sort({ createdAt: -1 }).limit(50)
        .populate("user", "name email role").lean(),
      PasswordResetRequest.find({ status: "pending", expiresAt: { $gt: new Date() } })
        .sort({ createdAt: -1 }).limit(20).populate("user", "name email role").lean(),
      User.countDocuments({ role: { $in: ["customer", "admin", "manager"] }, "security.email2faEnabled": true }),
      User.countDocuments({ role: { $in: ["customer", "admin", "manager"] }, "security.totpEnabled": true }),
      User.countDocuments({ role: { $in: ["customer", "admin", "manager"] }, "security.faceEnabled": true }),
      FaceAttempt.countDocuments({ result: "success", createdAt: { $gte: since7 } }),
      FaceAttempt.countDocuments({ result: "failed", createdAt: { $gte: since7 } }),
      FaceAttempt.countDocuments({ alertStatus: "sent", createdAt: { $gte: since7 } }),
      ActivityLog.find({ action: { $regex: "login|password|security|session|logout", $options: "i" } })
        .sort({ createdAt: -1 }).limit(30).lean(),
    ]);
    res.json({ success: true, data: {
      events24h: events24, events7d: events7,
      bySeverity: Object.fromEntries(bySeverity.map((x: any) => [x._id, x.count])),
      byType: byType.map((x: any) => ({ type: x._id, count: x.count })),
      alerts, recent, pendingResets, audit,
      adoption: { email2faUsers, totpUsers, faceUsers },
      face: { ...faceStatus(), success7: faceSuccess7, failed7: faceFailed7, alertsSent7: faceAlerts7 },
      faceAttempts: (await FaceAttempt.find({ result: "failed" }).sort({ createdAt: -1 }).limit(20)
        .populate("user", "name email role").lean()).map((r: any) => ({ id: String(r._id),
          user: r.user, role: r.role, purpose: r.purpose, attempt: r.attempt, ip: r.ip,
          location: r.location, device: r.device, browser: r.browser,
          alertStatus: r.alertStatus, hasEvidence: !!r.imageEnc, createdAt: r.createdAt })),
      emailConfigured: !!(process.env.BREVO_API_KEY && process.env.EMAIL_FROM),
    } });
  });
  app.post("/api/admin/security/events/:id/ack", auth, superAdmin, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id))
      return res.status(404).json({ success: false, message: "Event not found" });
    const ev = await SecurityEvent.findByIdAndUpdate(req.params.id,
      { $set: { acknowledgedAt: new Date(), acknowledgedBy: req.user._id } }, { new: true });
    if (!ev) return res.status(404).json({ success: false, message: "Event not found" });
    logActivity(req, "security-alert-ack", String(req.params.id));
    res.json({ success: true, message: "Alert acknowledged" });
  });

  app.patch("/api/auth/profile", auth, async (req, res) => {
    // King: operator cannot change own name/email/password (admin controls
    // them) — only profile picture + adding a number. Enforced server-side.
    if (req.user.role === "operator" && (req.body.name !== undefined || req.body.phone !== undefined || req.body.phones !== undefined || req.body.newPassword !== undefined || req.body.password !== undefined || req.body.email !== undefined
      || req.body.title !== undefined || req.body.bio !== undefined || req.body.whatsapp !== undefined
      || req.body.profileAddress !== undefined || req.body.customFields !== undefined))
      return res.status(403).json({ success: false, message: "অপারেটর নিজের নাম/ইমেইল/পাসওয়ার্ড বদলাতে পারবে না — অ্যাডমিন বদলাবে / Operators cannot change their own name, email or password — admin controls them" });
    // Audit fix: customer/admin password change must go through the
    // security flow (current password + face if on + email Approve/Reject).
    // The plain profile route used to bypass face + approval entirely
    // (admin Settings used this path).
    if (isSecurityRole(req.user.role) && req.body.newPassword)
      return res.status(403).json({ success: false, code: "USE_SECURITY_PASSWORD_CHANGE",
        message: "পাসওয়ার্ড বদলাতে নিরাপত্তা সেটিংস ব্যবহার করুন — ইমেইলে Approve লাগবে / Use Security Settings to change password — email approval is required" });
    // King: admin custom profile — own title/bio/contact + custom fields.
    const bad = (m: string) => res.status(400).json({ success: false, message: m });
    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim();
      if (!name || name.length > 80) return bad("নাম ১–৮০ অক্ষর হতে হবে / Name must be 1-80 characters");
      // King: no renaming into a reserved shop/staff name. An existing
      // account keeping its current name is untouched (admin profile
      // saves resend the name with every edit).
      if (isReservedName(name) && normalizeReservedName(name) !== normalizeReservedName(req.user.name))
        return res.status(400).json({ success: false, code: "RESERVED_NAME", message: RESERVED_NAME_MESSAGE });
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
        if (!(await verifyPassword(req.body.currentPassword || "", req.user.passwordHash || "")))
          return bad("ইমেইল বদলাতে বর্তমান পাসওয়ার্ড ঠিক করে দিন / Enter your current password to change email");
        if (await User.findOne({ email, _id: { $ne: req.user._id } }))
          return res.status(409).json({ success: false, message: "এই ইমেইল অন্য অ্যাকাউন্টে আছে / Email already registered" });
        // Audit fix: customer/admin email change needs face (if on) +
        // password-verified code emailed to the CURRENT address, so a
        // stolen session + password cannot silently take over the login.
        if (isSecurityRole(req.user.role)) {
          if (secOf(req.user).faceEnabled) {
            const face = await verifyFaceForUser(req.user, req, "password-change");
            if (!face.ok) return res.status(face.status).json({ success: false, code: face.code, message: face.message });
          }
          if (!(await claimSettingsConfirmation(req.user, req.body, "change-email")))
            return settingsConfirmError(res);
          // Admin: NEW email code too, bound to the exact new address.
          if (["admin", "manager"].includes(req.user.role)
            && !(await claimSettingsConfirmation(req.user, req.body, "change-email-new",
              { tokenKey: "newEmailToken", codeKey: "newEmailCode", targetEmail: email })))
            return res.status(400).json({ success: false, code: "NEW_EMAIL_CODE_REQUIRED",
              message: "Enter the code sent to the NEW email too — both old and new email codes are required. Get fresh codes and try again / নতুন ইমেইলের কোডও লাগবে — পুরোনো ও নতুন দুই কোডই দরকার। নতুন করে কোড পাঠান" });
        }
        req.user.email = email; req.user.emailVerified = req.user.role === "admin"; emailChanged = true;
      }
    }
    if (req.body.newPassword) {
      if (typeof req.body.newPassword !== "string" || req.body.newPassword.length < 6 || req.body.newPassword.length > 72)
        return res.status(400).json({ success: false, message: "Password 6-72 characters" });
      if (!(await verifyPassword(req.body.currentPassword || "", req.user.passwordHash || "")))
        return res.status(400).json({ success: false, message: "Current password incorrect" });
      req.user.passwordHash = await hashPassword(req.body.newPassword);
      // King 2026-12-28: password change logs out ALL devices incl. this
      // one — no fresh session is issued; login again with new password.
      req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
      await req.user.save(); await revokeUserSessions(req.user._id);
      logActivity(req, "password-change", req.user.email || "");
      if (isSecurityRole(req.user.role)) {
        const ctx = requestContext(req);
        await recordSecurityEvent(req.user, "password-changed", "medium", ctx);
        securityEmail(req.user, "🔐 Password changed — Firoza Super Shop",
          `Hello ${req.user.name || ""}, your Firoza Super Shop password was just changed. All devices were signed out — login again with the new password.`, ctx);
      }
      return res.json({ success: true, logout: true,
        message: "Password changed. All devices logged out — please login again. / পাসওয়ার্ড বদলে গেছে। সব ডিভাইস লগআউট হয়েছে — আবার লগইন করুন।" });
    }
    if (emailChanged) {
      req.user.tokenVersion = (req.user.tokenVersion || 0) + 1; // revoke other sessions
      await req.user.save(); await revokeUserSessions(req.user._id);
      logActivity(req, "email-change", req.user.email || "");
      if (isSecurityRole(req.user.role))
        await recordSecurityEvent(req.user, "email-changed", "medium", requestContext(req));
      return res.json({ success: true, user: publicUser(req.user), ...(await issueSession(req.user, req)) });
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
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ success: false, message: "Product not found" });
    const has = req.user.wishlist.some((w: any) => String(w) === id);
    if (!has) {
      if (req.user.wishlist.length >= 200)
        return res.status(400).json({ success: false, message: "Wishlist is full (max 200)" });
      if (!(await Product.exists({ _id: id, isActive: true })))
        return res.status(404).json({ success: false, message: "Product not found" });
    }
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
    const { categories } = await getCatalog();
    res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
    res.json({ success: true, data: categories.filter((c: any) => c.isActive) });
  });
  app.get("/api/brands", async (_req, res) => {
    const { brands } = await getCatalog();
    res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
    res.json({ success: true, data: brands.filter((b: any) => b.isActive) });
  });

  app.get("/api/products", async (req, res) => {
    const { category, brand, sort, flash, best, imported, minPrice, maxPrice } = req.query as any;
    const search = String(req.query.search || req.query.q || "").trim().slice(0, 120);
    const { page, limit } = parsePagination(req.query, 24, 60);
    const snap = await getCatalog();
    let rows = snap.products;
    if (search) rows = rows.filter((x: any) => catalogSearchMatch(x, search));
    if (category) {
      const c = snap.categories.find((x: any) => x.isActive &&
        (x.slug === category || String(x._id) === String(category)));
      rows = c ? rows.filter((x: any) => String(x.category?._id || x.category) === String(c._id)) : [];
    }
    if (brand) {
      const b = snap.brands.find((x: any) => x.isActive &&
        (x.slug === brand || String(x._id) === String(brand)));
      rows = b ? rows.filter((x: any) => String(x.brand?._id || "") === String(b._id)) : [];
    }
    if (flash) rows = rows.filter((x: any) => x.isFlashSale);
    if (best) rows = rows.filter((x: any) => x.isBestSeller);
    if (imported) rows = rows.filter((x: any) => x.isImported);
    const minP = Number(minPrice), maxP = Number(maxPrice);
    if (minPrice && Number.isFinite(minP)) rows = rows.filter((x: any) => x.price >= Math.max(0, minP));
    if (maxPrice && Number.isFinite(maxP)) rows = rows.filter((x: any) => x.price <= Math.max(0, maxP));
    // topRated/rating use the snapshot's LIVE ratings (visible reviews
    // only) — a deleted/hidden review drops the row immediately because
    // the review write invalidated the snapshot.
    if (req.query.topRated) rows = rows.filter((x: any) => x.reviewCount > 0 && x.rating > 0);
    const eff = (x: any) => (x.discountPrice > 0 && x.discountPrice < x.price ? x.discountPrice : x.price);
    const pct = (x: any) => (x.discountPrice > 0 && x.discountPrice < x.price ? (1 - x.discountPrice / x.price) * 100 : 0);
    const byIdDesc = (a: any, b: any) => String(b._id).localeCompare(String(a._id));
    // Typed search ranks by relevance first (audit: "chocolate" put
    // Complan/cookies above actual chocolate because rating/age decided).
    // The requested sort stays as tiebreaker; an explicit money sort
    // (price/discount, chosen in the shop UI) still decides on its own.
    const relevance = search && !["priceAsc", "priceDesc", "discount"].includes(String(sort))
      ? new Map<string, number>(rows.map((x: any) => [String(x._id), catalogSearchScore(x, search)]))
      : null;
    const sorted = [...rows].sort((a: any, b: any) => {
      if (relevance) {
        const d = (relevance.get(String(b._id)) || 0) - (relevance.get(String(a._id)) || 0);
        if (d) return d;
      }
      if (sort === "rating" || req.query.topRated)
        return b.rating - a.rating || b.reviewCount - a.reviewCount
          || (b.soldCount || 0) - (a.soldCount || 0) || byIdDesc(a, b);
      if (sort === "discount") return pct(b) - pct(a) || eff(b) - eff(a) || byIdDesc(a, b);
      if (sort === "priceAsc") return eff(a) - eff(b) || byIdDesc(a, b);
      if (sort === "priceDesc") return eff(b) - eff(a) || byIdDesc(a, b);
      if (sort === "popular") return (b.soldCount || 0) - (a.soldCount || 0) || byIdDesc(a, b);
      return +new Date(b.createdAt || 0) - +new Date(a.createdAt || 0) || byIdDesc(a, b);
    });
    const total = sorted.length;
    const data = sorted.slice((page - 1) * limit, page * limit);
    const pages = Math.ceil(total / limit);
    const hasMore = page * limit < total;
    res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
    res.json({ success: true, data: data.map(publicProduct),
      pagination: { page, limit, total, pages, totalPages: pages, hasMore, hasNextPage: hasMore } });
  });

  // King: instant search suggestions while typing (customer + guest
  // header) — minimal payload from the same snapshot, no DB hit.
  app.get("/api/products/suggest", async (req, res) => {
    const search = String(req.query.q || req.query.search || "").trim().slice(0, 80);
    if (search.length < 2) return res.json({ success: true, data: [] });
    const snap = await getCatalog();
    const data = snap.products
      .filter((x: any) => catalogSearchMatch(x, search))
      .sort((a: any, b: any) => catalogSearchScore(b, search) - catalogSearchScore(a, search)
        || (b.soldCount || 0) - (a.soldCount || 0)
        || String(a.name).localeCompare(String(b.name)))
      .slice(0, 8)
      .map((x: any) => ({ _id: x._id, slug: x.slug || "", name: x.name,
        image: x.images?.[0] || "", price: x.price, discountPrice: x.discountPrice || null,
        effectivePrice: effectivePrice(x), availableStock: availableStock(x),
        rating: x.rating || 0, reviewCount: x.reviewCount || 0,
        brand: x.brand?.name || "", category: x.category?.name || "",
        packageSize: x.packageSize || "" }));
    res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
    res.json({ success: true, data });
  });

  // King: hero section first slide = product with the BIGGEST discount.
  // Admin changes discount/name/pic -> this returns the new winner automatically.
  app.get("/api/products/biggest-discount", async (_req, res) => {
    const snap = await getCatalog();
    const discounted = snap.products
      .filter((x: any) => x.discountPrice > 0 && x.discountPrice < x.price && availableStock(x) > 0)
      .map((x: any) => ({ x, pct: (1 - x.discountPrice / x.price) * 100, save: x.price - x.discountPrice }))
      .sort((a: any, b: any) => b.pct - a.pct || b.save - a.save
        || +new Date(b.x.updatedAt || 0) - +new Date(a.x.updatedAt || 0));
    const top = discounted[0]?.x;
    res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
    res.json({ success: true, data: top ? publicProduct(top) : null });
  });

  // Daraz-style visual search: photo -> Gemini vision identification ->
  // deterministic similarity ranking over real DB products. Public
  // (customer + guest), rate-limited, image never stored.
  app.post("/api/products/visual-search",
    rateLimit({ windowMs: 60_000, max: 6, standardHeaders: true, legacyHeaders: false }),
    async (req, res) => {
      const image = String(req.body?.image || "");
      const m = image.match(/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!m || image.length > 3_500_000)
        return res.status(400).json({ success: false, message: "ছবি ঠিক নেই — JPG/PNG/WebP, সর্বোচ্চ ~2.5MB / Invalid image (JPG/PNG/WebP, max ~2.5MB)" });
      const mime = m[1] === "jpg" ? "image/jpeg" : `image/${m[1]}`;
      const localColors = Array.isArray(req.body?.colors) ? req.body.colors.slice(0, 6) : [];
      const analysis = await analyzeImage(mime, m[2], localColors);
      const snap = await getCatalog();
      const products = [...snap.products]
        .sort((a: any, b: any) => (b.soldCount || 0) - (a.soldCount || 0)
          || +new Date(b.createdAt || 0) - +new Date(a.createdAt || 0)).slice(0, 500);
      const ranked = rankProducts(products, analysis); // snapshot ratings are already live
      const { aiError: _aiError, ...safeAnalysis } = analysis as any;
      res.json({ success: true, analysis: safeAnalysis,
        aiConfigured: !!process.env.GEMINI_API_KEY,
        data: ranked.map((x) => ({ ...publicProduct(x.p), similarity: x.similarity })) });
    });

  // King 2026-12-29: barcode/QR scan -> exact product by barcode/SKU/slug/id.
  app.get("/api/products/code/:code",
    rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false }),
    async (req, res) => {
      const raw = decodeURIComponent(String(req.params.code || "")).trim().slice(0, 80);
      const stripped = raw.replace(/[\s-]+/g, "");
      if (!raw) return res.status(400).json({ success: false, message: "কোড দিন / Code required" });
      const candidates = [...new Set([raw, stripped].filter(Boolean))];
      const or: any[] = [
        { barcode: { $in: candidates } },
        { sku: { $in: candidates } },
        { slug: raw },
      ];
      if (mongoose.isValidObjectId(raw)) or.push({ _id: raw });
      const p: any = await Product.findOne({ isActive: true, $or: or })
        .populate("category brand", "name slug");
      if (!p) return res.status(404).json({ success: false, code: raw,
        message: "এই কোডের পণ্য আমাদের দোকানে পাওয়া যায়নি / No product with this code in our shop" });
      res.json({ success: true, data: publicProduct(p) });
    });

  app.get("/api/products/:id", async (req, res) => {
    const p = await Product.findOne(mongoose.isValidObjectId(req.params.id) ? { _id: req.params.id } : { slug: req.params.id }).populate("category brand", "name slug");
    if (!p || !p.isActive) return res.status(404).json({ success: false, message: "Product not found" });
    let related = await Product.find({ category: (p as any).category?._id || (p as any).category, _id: { $ne: p._id }, isActive: true }).limit(8).populate("category brand", "name slug");
    if (!related.length)
      related = await Product.find({ _id: { $ne: p._id }, isActive: true }).sort({ soldCount: -1, createdAt: -1 }).limit(8).populate("category brand", "name slug");
    const reviews = await decorateReviewNames(await Review.find({ product: p._id, status: { $ne: "hidden" } }).select("-reports -reply.by -reply.byName -reply.byRole").populate("user", "name avatar").sort({ createdAt: -1 }).limit(20));
    const reviewSummary = await recomputeProductRating(p._id);
    (p as any).rating = reviewSummary.average; (p as any).reviewCount = reviewSummary.total;
    await applyLiveRatings(related);
    // King: already-discounted product shows NO coupon; max 1 coupon per product.
    const coupons = (p.discountPrice && p.discountPrice < p.price) ? []
      : await Coupon.find({ isActive: true, isVisible: true, products: p._id })
          .select("code discountType discountValue minOrder products").sort({ createdAt: -1 }).limit(1).lean();
    // King (Daraz-style product page): flash-sale banner ONLY from a real
    // published, unexpired admin campaign — never fabricated. Delivery rows
    // use the real configured areas/charges.
    const now = new Date();
    const campaignRows = await Notification.find({
      isCampaign: true, audience: "customer", category: { $in: ["mega", "offers"] },
      $and: [
        { $or: [{ publishAt: { $exists: false } }, { publishAt: null }, { publishAt: { $lte: now } }] },
        { $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: now } }] },
      ],
    }).select("title message category discountPercent publishAt expiresAt link").sort({ createdAt: -1 }).limit(10).lean();
    // A campaign linked to a DIFFERENT product must not banner this page.
    const campaign = campaignRows.find((c: any) => {
      const link = String(c.link || "");
      const m = link.match(/^\/product\/([^/?#]+)/);
      return !m || m[1] === String((p as any).slug || "") || m[1] === String(p._id);
    }) || null;
    res.json({ success: true, data: publicProduct(p), related: related.map(publicProduct), reviews, reviewSummary, coupons, campaign: campaign || null, deliveryAreas: await deliveryAreas() });
  });

  // ---------- VERIFIED REVIEWS (King) ----------
  // Backend-only eligibility: authenticated customer + order Delivered
  // AND payment Paid + product in that order; one review per order item;
  // own edit/delete; report + admin moderation. No mock/fake reviews.
  // The frontend only mirrors this — it can never grant eligibility.
  // King 2026-12-24: review display name = order-time checkout name.
  const orderCheckoutName = (o: any) => String(o?.address?.fullName || o?.guestName || "").trim();
  async function decorateReviewNames(rowsIn: any[], staff = false) {
    const rows = (rowsIn || []).map((r: any) => (r?.toObject ? r.toObject() : { ...r }));
    const need = rows.filter((r: any) => !r.displayName && r.order);
    if (need.length) {
      const ids = [...new Set(need.map((r: any) => String(r.order?._id || r.order)))];
      const orders: any[] = await Order.find({ _id: { $in: ids } }).select("address.fullName guestName").lean();
      const byId = new Map(orders.map((o: any) => [String(o._id), orderCheckoutName(o)]));
      const heal: any[] = [];
      for (const r of need) {
        const name = byId.get(String(r.order?._id || r.order)) || "";
        if (name) { r.displayName = name; r.orderName = name;
          heal.push({ updateOne: { filter: { _id: r._id }, update: { $set: { orderName: name, ...(r.displayNameChoice === "account" ? {} : { displayName: name }) } } } }); }
      }
      if (heal.length) await Review.bulkWrite(heal).catch(() => {}); // backfill, no data loss
    }
    for (const r of rows) {
      r.accountName = r.user?.name || r.accountName || "";
      r.deliveryName = r.orderName || "";
      r.displayNameChoice = r.displayNameChoice === "account" ? "account" : "delivery";
      r.displayName = r.displayNameChoice === "account"
        ? (r.accountName || r.displayName || r.deliveryName || "")
        : (r.deliveryName || r.displayName || r.accountName || "");
      if (r.order && typeof r.order === "object") delete r.order.address;
      if (!staff) { // public: chosen name only, never both names
        delete r.accountName; delete r.orderName; delete r.deliveryName;
        if (r.user && typeof r.user === "object") r.user = { _id: r.user._id, name: r.displayName, avatar: r.user.avatar };
      }
    }
    return rows;
  }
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
  // King: no stale rating ever. Product.rating/reviewCount are a cache
  // of the visible reviews; every public read recomputes them live from
  // the Review collection (delete/hide/edit/legacy seed values can never
  // leave a stale rating or a stale Top Rated row), and drifted stored
  // values are healed in the DB at the same time.
  async function applyLiveRatings(products: any[]): Promise<any[]> {
    const list = (products || []).filter(Boolean);
    if (!list.length) return list;
    const ids = list.map((x: any) => x._id);
    const rows: any[] = await Review.aggregate([
      { $match: { product: { $in: ids }, status: { $ne: "hidden" } } },
      { $group: { _id: "$product", total: { $sum: 1 }, avg: { $avg: "$rating" } } },
    ]);
    const live = new Map(rows.map((r: any) => [String(r._id),
      { total: r.total, average: Math.round(r.avg * 10) / 10 }]));
    const heal: any[] = [];
    for (const prod of list) {
      const v = live.get(String(prod._id)) || { total: 0, average: 0 };
      if (Number(prod.rating || 0) !== v.average || Number(prod.reviewCount || 0) !== v.total)
        heal.push({ updateOne: { filter: { _id: prod._id },
          update: { $set: { rating: v.average, reviewCount: v.total } } } });
      prod.rating = v.average; prod.reviewCount = v.total;
    }
    if (heal.length) await Product.bulkWrite(heal).catch(() => {});
    return list;
  }
  // Review pics go to MongoDB image storage (not base64 in the review
  // doc): magic-byte checked, served from /api/images/:id.
  const cleanReviewImages = async (raw: any, req: any): Promise<string[] | null> => {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > 3) return null;
    const out: string[] = [];
    for (const img of raw) {
      if (typeof img === "string" && /\/api\/images\/[a-f0-9]{24}$/.test(img)) { out.push(img); continue; }
      const m = typeof img === "string" && img.length <= 1_600_000
        ? img.match(/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/) : null;
      if (!m) return null;
      const kind = m[1] === "jpg" ? "jpeg" : m[1];
      const buf = Buffer.from(m[2], "base64");
      const magic: Record<string, boolean> = {
        png: buf[0] === 0x89 && buf[1] === 0x50, jpeg: buf[0] === 0xff && buf[1] === 0xd8,
        webp: buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP" };
      if (!magic[kind]) return null;
      out.push(await storeImageInMongo(buf, `image/${kind}`, req, req?.user?._id));
    }
    return out;
  };
  const findProductBySlugOrId = async (id: string) =>
    Product.findOne(mongoose.isValidObjectId(id) ? { _id: id } : { slug: id });

  app.get("/api/products/:id/reviews", async (req, res) => {
    const p: any = await findProductBySlugOrId(req.params.id);
    if (!p || !p.isActive) return res.status(404).json({ success: false, message: "Product not found" });
    const sortMap: any = { latest: { createdAt: -1 }, highest: { rating: -1, createdAt: -1 }, lowest: { rating: 1, createdAt: -1 } };
    const reviews = await decorateReviewNames(await Review.find({ product: p._id, status: { $ne: "hidden" } }).select("-reports -reply.by -reply.byName -reply.byRole")
      .populate("user", "name avatar").sort(sortMap[String(req.query.sort)] || sortMap.latest).limit(100));
    res.json({ success: true, data: reviews, reviewSummary: await reviewSummaryFor(p._id) });
  });

  // Which Paid (not Cancelled/Refunded) order items of mine can still be reviewed + my own reviews.
  app.get("/api/products/:id/reviews/eligibility", auth, async (req, res) => {
    const p: any = await findProductBySlugOrId(req.params.id);
    if (!p) return res.status(404).json({ success: false, message: "Product not found" });
    if (req.user.role !== "customer") return res.json({ success: true, eligible: [], myReviews: [] });
    const orders: any[] = await Order.find({ user: req.user._id, status: { $nin: ["Cancelled", "Refunded"] }, paymentStatus: "Paid", "items.product": p._id })
      .sort({ createdAt: -1 }).lean();
    const mine: any[] = await Review.find({ product: p._id, user: req.user._id }).lean();
    const reviewed = new Set(mine.map(r => `${r.order}:${r.orderItemId}`));
    const eligible: any[] = [];
    for (const o of orders) for (const it of o.items || [])
      if (String(it.product) === String(p._id) && !reviewed.has(`${o._id}:${it._id}`))
        eligible.push({ orderId: String(o._id), orderNumber: o.orderNumber, orderItemId: String(it._id), purchasedAt: o.createdAt,
          accountName: req.user.name || "", deliveryName: orderCheckoutName(o) });
    res.json({ success: true, eligible, myReviews: await decorateReviewNames(mine, true) });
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
    const images = await cleanReviewImages(req.body?.images, req);
    if (!images) return res.status(400).json({ success: false, message: "ছবি ঠিক নেই (সর্বোচ্চ ৩টি) / Invalid images (max 3)" });
    const { orderId, orderItemId } = req.body || {};
    if (!mongoose.isValidObjectId(orderId) || !orderItemId)
      return res.status(400).json({ success: false, message: "কেনা অর্ডার বাছুন / Choose your purchased order" });
    const order: any = await Order.findOne({ _id: orderId, user: req.user._id });
    if (!order) return res.status(403).json({ success: false, message: "এই অর্ডার আপনার নয় / This order is not yours" });
    if (!reviewEligibleOrder(order))
      return res.status(403).json({ success: false, message: "পেমেন্ট Paid হলেই রিভিউ দেওয়া যাবে (বাতিল/ফেরত অর্ডার বাদে) / Review allowed once payment is Paid (except cancelled/refunded orders)" });
    const item = (order.items || []).find((it: any) => String(it._id) === String(orderItemId) && String(it.product) === String(p._id));
    if (!item) return res.status(403).json({ success: false, message: "এই পণ্য ওই অর্ডারে নেই / Product not in that order" });
    if (await Review.exists({ order: order._id, orderItemId: String(orderItemId) }))
      return res.status(409).json({ success: false, message: "এই কেনাকাটার রিভিউ আগেই দেওয়া হয়েছে / Already reviewed this purchase" });
    try {
      const review = await Review.create({ product: p._id, user: req.user._id, order: order._id,
        orderItemId: String(orderItemId), rating, comment, images, verifiedPurchase: true,
        displayNameChoice: req.body?.displayNameChoice === "account" ? "account" : "delivery",
        displayName: req.body?.displayNameChoice === "account" ? (req.user.name || orderCheckoutName(order))
          : (orderCheckoutName(order) || req.user.name || ""),
        orderName: orderCheckoutName(order) });
      const reviewSummary = await recomputeProductRating(p._id);
      const data = (await decorateReviewNames([await Review.findById(review._id).populate("user", "name avatar")], true))[0];
      // King: new customer review -> admin + operator bell/push/email.
      try {
        const title = `⭐ নতুন কাস্টমার রিভিউ / New customer review (${rating}★)`;
        const message = `${p.name} — ${orderCheckoutName(order) || req.user.name || "Customer"}: ${comment || "(no comment)"}`.slice(0, 500);
        await notifyStaff({ title, message, type: "review-new", category: "support",
          link: "/reviews", roles: ["admin", "manager", "operator"], actor: req.user,
          dedupeKey: `review-new:${review._id}` });
        const staff: any[] = await User.find({ role: { $in: ["admin", "manager", "operator"] },
          isBlocked: { $ne: true } }).select("email").lean();
        const recipients = [...new Set(staff.map(u => u.email).filter(Boolean))];
        await Promise.allSettled(recipients.map(to => sendMail(to, title,
          `<p>${esc(message)}</p><p>Admin/Operator panel → Reviews থেকে উত্তর দিন।</p>`,
          `${message}\nReply from Admin/Operator panel -> Reviews.`,
          { type: "review-new", dedupeKey: `review-new:${review._id}:${to}` })));
      } catch (e: any) { console.error("Review staff notification failed:", e?.message); }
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
      const images = await cleanReviewImages(req.body.images, req);
      if (!images) return res.status(400).json({ success: false, message: "ছবি ঠিক নেই (সর্বোচ্চ ৩টি) / Invalid images (max 3)" });
      review.images = images;
    }
    if (req.body?.displayNameChoice !== undefined) {
      const choice = req.body.displayNameChoice === "account" ? "account" : "delivery";
      const ord: any = review.order ? await Order.findById(review.order).select("address.fullName guestName").lean() : null;
      const delivery = orderCheckoutName(ord) || review.orderName || "";
      review.displayNameChoice = choice; review.orderName = delivery;
      review.displayName = choice === "account" ? (req.user.name || delivery) : (delivery || req.user.name || "");
    }
    review.editedAt = new Date();
    await review.save();
    const reviewSummary = await recomputeProductRating(review.product);
    res.json({ success: true, data: (await decorateReviewNames([await Review.findById(review._id).populate("user", "name avatar")], true))[0], reviewSummary });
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
    try { await notifyStaff({ type: "review-report", category: "support", link: "/reviews",
      title: "রিভিউ রিপোর্ট / Review reported", roles: ["admin", "manager"],
      message: `একটি রিভিউ রিপোর্ট হয়েছে (${review.reports.length})। Admin Reviews পেজে দেখুন।`,
      dedupeKey: `review-report:${review._id}:${review.reports.length}` }); } catch {}
    res.json({ success: true, reported: true });
  });

  // Admin moderation (admin/manager only — operator cannot moderate).
  // Filters: product (id or slug), rating 1-5, status visible/hidden,
  // reported=1. Response also carries verified-purchase info per row
  // (order number + status/Paid state), the filtered rating summary
  // and per-product averages (visible reviews) for the filter UI.
  app.get("/api/admin/reviews", auth, managerOnly, async (req, res) => {
    const q: any = {};
    if (req.query.reported === "1") q["reports.0"] = { $exists: true };
    if (req.query.status === "hidden" || req.query.status === "visible") q.status = req.query.status;
    if (req.query.rating !== undefined && req.query.rating !== "") {
      const rating = Number(req.query.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5)
        return res.status(400).json({ success: false, message: "rating filter 1-5" });
      q.rating = rating;
    }
    if (req.query.product) {
      const prod: any = await findProductBySlugOrId(String(req.query.product));
      q.product = prod ? prod._id : new mongoose.Types.ObjectId(); // unknown product = empty, never all
    }
    const data = await decorateReviewNames(await Review.find(q)
      .populate("user", "name email phone")
      .populate("product", "name slug images rating reviewCount")
      .populate("order", "orderNumber status paymentStatus createdAt")
      .sort({ createdAt: -1 }).limit(200), true);
    const summarize = (rows: any[]) => {
      const distribution: any = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
      for (const r of rows) if (distribution[r.rating] !== undefined) distribution[r.rating]++;
      const total = rows.length;
      return { total, distribution,
        average: total ? Math.round((rows.reduce((a, r) => a + r.rating, 0) / total) * 10) / 10 : 0,
        visible: rows.filter(r => r.status !== "hidden").length,
        hidden: rows.filter(r => r.status === "hidden").length,
        reported: rows.filter(r => (r.reports || []).length > 0).length,
        verified: rows.filter(r => r.verifiedPurchase).length };
    };
    const filtered: any[] = await Review.find(q).select("rating status reports verifiedPurchase").lean();
    const all: any[] = await Review.find({}).select("product rating status").lean();
    const byProduct = new Map<string, any[]>();
    for (const r of all) {
      const k = String(r.product);
      if (!byProduct.has(k)) byProduct.set(k, []);
      byProduct.get(k)!.push(r);
    }
    const prodDocs: any[] = await Product.find({ _id: { $in: [...byProduct.keys()] } })
      .select("name slug images rating reviewCount").lean();
    const productAverages = prodDocs.map((prod: any) => {
      const rows = byProduct.get(String(prod._id)) || [];
      const vis = rows.filter(r => r.status !== "hidden");
      return { product: prod, ...summarize(vis),
        hidden: rows.length - vis.length, allTotal: rows.length };
    }).sort((a, b) => b.allTotal - a.allTotal);
    res.json({ success: true, data, summary: summarize(filtered), productAverages });
  });
  app.patch("/api/admin/reviews/:id", auth, managerOnly, async (req, res) => {
    // "approved"/"approve" = approve (show publicly); "hidden" = hide.
    const raw = String(req.body?.status || req.body?.action || "");
    const status = ["visible", "approved", "approve"].includes(raw) ? "visible"
      : raw === "hidden" || raw === "hide" ? "hidden" : "";
    if (!status) return res.status(400).json({ success: false, message: "status visible/hidden (approve/hide)" });
    const review: any = await Review.findByIdAndUpdate(req.params.id, { status }, { new: true });
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    const reviewSummary = await recomputeProductRating(review.product);
    logActivity(req, "review-moderate", `${status} review ${review._id}`);
    res.json({ success: true, data: review, reviewSummary });
  });
  app.delete("/api/admin/reviews/:id", auth, managerOnly, async (req, res) => {
    const review: any = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    const productId = review.product;
    await review.deleteOne();
    const reviewSummary = await recomputeProductRating(productId);
    logActivity(req, "review-delete", `review ${req.params.id}`);
    res.json({ success: true, reviewSummary });
  });

  // King: admin + operator can reply to a customer review. The reply
  // shows under the review on customer/guest with a verified shop
  // badge; the customer gets a notification; operator reply/edit/delete
  // alerts admin (audit). Operator list never carries customer
  // email/phone (masked rule) and operator cannot moderate reviews.
  app.get("/api/staff/reviews", auth, operatorAllowed, async (req, res) => {
    const isOp = req.user.role === "operator";
    const data = await decorateReviewNames(await Review.find({})
      .populate("user", isOp ? "name" : "name email phone")
      .populate("product", "name slug images rating reviewCount")
      .populate("order", "orderNumber status paymentStatus createdAt")
      .sort({ createdAt: -1 }).limit(200).lean(), true);
    if (isOp) for (const r of data as any[]) { delete r.reports; if (r.user) { delete r.user.email; delete r.user.phone; } }
    res.json({ success: true, data });
  });
  async function notifyReviewReply(review: any, actor: any, edited: boolean) {
    try {
      const prod: any = await Product.findById(review.product).select("name slug images").lean();
      const link = `/product/${prod?.slug || review.product}#reviews`;
      const title = edited ? "💬 দোকানের উত্তর বদলেছে / Shop reply updated" : "💬 দোকান আপনার রিভিউতে উত্তর দিয়েছে / Shop replied to your review";
      const message = `${prod?.name || "Product"}: ${String(review.reply?.text || "").slice(0, 160)}`;
      await Notification.create({ user: review.user, audience: "customer", title, message,
        type: "review-reply", category: "support", link, image: prod?.images?.[0] || undefined,
        publishAt: new Date(), dedupeKey: `review-reply:${review._id}:${Date.now()}` });
      const payload = { title, body: message, url: link, tag: `firoza-review-reply-${review._id}`, category: "support", type: "review-reply" };
      await Promise.allSettled([sendPushToUsers([String(review.user)], payload), sendFcmToUsers([String(review.user)], payload)]);
    } catch (e: any) { console.error("Review reply notification failed:", e?.message); }
  }
  async function auditOperatorReply(req: any, review: any, action: string) {
    if (req.user.role !== "operator") return;
    try { await notifyStaff({ type: "review-reply", category: "support", link: "/reviews",
      title: `💬 অপারেটর রিভিউ উত্তর / Operator review reply (${action})`,
      roles: ["admin", "manager"], actor: req.user,
      message: `${req.user.name} (${req.user.email}) ${action} a reply on review ${review._id}: ${String(review.reply?.text || "").slice(0, 160)}`,
      dedupeKey: `op-review-reply:${review._id}:${action}:${Date.now()}` }); } catch {}
  }
  app.put("/api/staff/reviews/:id/reply", auth, operatorAllowed, async (req, res) => {
    const text = String(req.body?.text || "").trim().slice(0, 1000);
    if (!text) return res.status(400).json({ success: false, message: "উত্তর লিখুন / Write a reply" });
    const review: any = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });
    const existing = review.reply?.text ? review.reply : null;
    // Operator may edit only own reply; admin/manager may edit any.
    if (existing && req.user.role === "operator" && String(existing.by) !== String(req.user._id))
      return res.status(403).json({ success: false, message: "এই উত্তর অন্যের — অ্যাডমিন বদলাতে পারবে / Another staff reply — admin can edit it" });
    review.reply = { text, by: req.user._id, byName: req.user.name || "Firoza Super Shop",
      byRole: req.user.role, at: existing?.at || new Date(), editedAt: existing ? new Date() : undefined };
    await review.save();
    logActivity(req, existing ? "review-reply-edit" : "review-reply", `review ${review._id}: ${text.slice(0, 160)}`);
    await auditOperatorReply(req, review, existing ? "edited" : "posted");
    if (review.status !== "hidden") await notifyReviewReply(review, req.user, !!existing);
    res.json({ success: true, data: review });
  });
  app.delete("/api/staff/reviews/:id/reply", auth, operatorAllowed, async (req, res) => {
    const review: any = await Review.findById(req.params.id);
    if (!review || !review.reply?.text) return res.status(404).json({ success: false, message: "Reply not found" });
    if (req.user.role === "operator" && String(review.reply.by) !== String(req.user._id))
      return res.status(403).json({ success: false, message: "এই উত্তর অন্যের — অ্যাডমিন মুছতে পারবে / Another staff reply — admin can delete it" });
    const oldText = review.reply.text;
    review.reply = undefined;
    await review.save();
    logActivity(req, "review-reply-delete", `review ${review._id}: ${String(oldText).slice(0, 160)}`);
    if (req.user.role === "operator") {
      try { await notifyStaff({ type: "review-reply", category: "support", link: "/reviews",
        title: "💬 অপারেটর রিভিউ উত্তর মুছেছে / Operator deleted review reply",
        roles: ["admin", "manager"], actor: req.user,
        message: `${req.user.name} (${req.user.email}) deleted reply on review ${review._id}: ${String(oldText).slice(0, 160)}`,
        dedupeKey: `op-review-reply:${review._id}:deleted:${Date.now()}` }); } catch {}
    }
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
    if (!item && cart.items.length >= 50)
      return res.status(400).json({ success: false, message: "Cart is full (max 50 different products)" });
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
    // Audit fix: refunded money is not paid money; a failed payment paid
    // nothing even if a stale paidAmount was left on the order.
    if (o.paymentStatus === "Refunded" || o.status === "Refunded")
      return { paidAmount: 0, dueAmount: 0 };
    if (["Unpaid", "Pending", "Failed"].includes(o.paymentStatus)) paid = 0;
    paid = Math.max(0, Math.min(total, paid));
    return { paidAmount: paid, dueAmount: Math.max(0, total - paid) };
  };
  const publicOrder = (o: any) => {
    const obj = o.toObject ? o.toObject() : { ...o };
    if (obj.user) obj.user = String(obj.user._id || obj.user); else delete obj.user;
    obj.items = (obj.items || []).map((i: any) => { const { purchasePrice, ...rest } = i; return rest; });
    Object.assign(obj, paymentAmounts(obj));
    obj.orderName = obj.address?.fullName || obj.guestName || "";
    obj.cancelDeadline = cancelDeadline(obj).toISOString();
    obj.serverTime = new Date().toISOString();
    obj.canCustomerCancel = customerCanCancel(obj);
    return obj;
  };
  const slipData = (o: any) => {
    const obj = publicOrder(o);
    return { shop: "Firoza Super Shop", owner: "Zakaria Islam Farhan", slipType: obj.paymentStatus === "Paid" ? "PAID" : obj.paymentStatus === "Due" ? "DUE" : obj.paymentStatus.toUpperCase(), ...obj };
  };
  const costSummary = (orders: any[]) => {
    const all = orders.map(publicOrder);
    const rows = all.filter(o => o.status !== "Cancelled" && o.status !== "Refunded"
      && o.paymentStatus !== "Refunded"); // cancelled/refunded never count as cost/due/paid
    const sum = (f: (o: any) => boolean, k: string) => rows.filter(f).reduce((a, o) => a + Number(o[k] || 0), 0);
    return {
      orders: all,
      summary: {
        totalOrders: all.length,
        activeOrders: rows.length,
        pendingOrders: rows.filter(o => o.status === "Pending").length,
        cancelledOrders: all.filter(o => o.status === "Cancelled").length,
        totalCost: sum(() => true, "total"),
        paidAmount: sum(() => true, "paidAmount"),
        // Due = partial-payment remainder only; Unpaid = nothing paid yet.
        // (Before, dueAmount also included unpaid, so cards double-counted.)
        dueAmount: sum(o => o.paymentStatus === "Due", "dueAmount"),
        unpaidAmount: sum(o => ["Unpaid", "Pending", "Failed"].includes(o.paymentStatus), "dueAmount"),
        paidOrders: rows.filter(o => o.paymentStatus === "Paid").length,
        dueOrders: rows.filter(o => o.paymentStatus === "Due").length,
        unpaidOrders: rows.filter(o => ["Unpaid", "Pending", "Failed"].includes(o.paymentStatus)).length,
      },
    };
  };
  // King: My Orders / guest history cards must show each product picture
  // and open that product on click. Old orders may have no image snapshot
  // or slug, so enrich from the current product in one batch. Review
  // eligibility is computed here (owner + Paid, not Cancelled/Refunded, + not yet
  // reviewed + product still active); the review POST re-verifies it.
  async function decorateOrders(orders: any[], viewerId?: any) {
    const rows = orders.map(publicOrder);
    const productIds = [...new Set(rows.flatMap((o: any) =>
      (o.items || []).map((i: any) => String(i.product || "")).filter((id: string) => mongoose.isValidObjectId(id))))];
    const products: any[] = productIds.length
      ? await Product.find({ _id: { $in: productIds } }).select("name slug images isActive").lean() : [];
    const byId = new Map(products.map((p: any) => [String(p._id), p]));
    const orderIds = rows.map((o: any) => o._id).filter(Boolean);
    const reviews: any[] = viewerId && orderIds.length
      ? await Review.find({ user: viewerId, order: { $in: orderIds } }).select("_id order orderItemId").lean() : [];
    const reviewed = new Map(reviews.map((r: any) => [`${r.order}:${r.orderItemId}`, String(r._id)]));
    for (const o of rows) {
      const reviewReady = reviewEligibleOrder(o);
      o.items = (o.items || []).map((i: any) => {
        const p = byId.get(String(i.product || ""));
        const reviewId = reviewed.get(`${o._id}:${i._id}`) || null;
        return { ...i,
          productId: i.product ? String(i.product) : null,
          productSlug: p?.slug || null,
          productName: i.name || p?.name || "",
          image: i.image || p?.images?.[0] || null,
          reviewReady,
          reviewed: !!reviewId, reviewId,
          reviewEligible: !!(viewerId && o.user && String(o.user) === String(viewerId)
            && reviewReady && !reviewId && p?.isActive),
        };
      });
    }
    return rows;
  }
  async function orderHistoryData(orders: any[], viewerId?: any) {
    const data = costSummary(orders);
    data.orders = await decorateOrders(orders, viewerId);
    return data;
  }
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
      if (guestPhone && ((c.usedByPhones || []).includes(guestPhone)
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
  // Atomic coupon claim at checkout. couponDiscount() above is a read-only
  // preview (validate endpoint + price math); the claim is the single
  // conditional update that decides who actually consumed the coupon, so
  // concurrent checkouts cannot both spend a once-in-life / limited coupon
  // and usedCount cannot lose updates. Special codes stay unlimited (King)
  // but still count atomically. Returns false when the claim was lost.
  async function claimCoupon(coupon: any, userId: any, guestPhone?: string): Promise<boolean> {
    const filter: any = { _id: coupon._id, isActive: true };
    if (!coupon.isSpecial) {
      // usageLimit 0/null/absent = no global cap; otherwise usedCount < cap.
      filter.$or = [
        { usageLimit: { $exists: false } }, { usageLimit: null }, { usageLimit: 0 },
        { $expr: { $lt: ["$usedCount", "$usageLimit"] } },
      ];
      if (userId) filter.usedBy = { $ne: userId };
      if (guestPhone) filter.usedByPhones = { $ne: guestPhone };
    }
    const update: any = { $inc: { usedCount: 1 } };
    const add: any = {};
    if (userId) add.usedBy = userId;
    if (guestPhone) add.usedByPhones = guestPhone;
    if (Object.keys(add).length) update.$addToSet = add;
    const claimed: any = await Coupon.findOneAndUpdate(filter, update, { new: true });
    return !!claimed;
  }
  // Undo a claim when the order itself could not be created. Only the
  // identity this checkout added is removed; count never goes negative.
  async function unclaimCoupon(coupon: any, userId: any, guestPhone?: string) {
    const pull: any = {};
    if (userId) pull.usedBy = userId;
    if (guestPhone) pull.usedByPhones = guestPhone;
    await Coupon.updateOne({ _id: coupon._id, usedCount: { $gt: 0 } },
      { $inc: { usedCount: -1 }, ...(Object.keys(pull).length ? { $pull: pull } : {}) }).catch(() => {});
  }
  const ONCE_MSG = "এই কুপনটি আপনি আগেই ব্যবহার করেছেন — এক কাস্টমার জীবনে একবারই পাবেন / Coupon already used — one customer can use it once in life";

  app.get("/api/coupons/visible", async (_req, res) => {
    // King: no default coupon shown (seeded coupons are hidden). Only
    // coupons admin explicitly Shows appear: product coupons on their
    // product + checkout, general coupons at checkout for everyone.
    // Hidden coupons stay code-only for special customers.
    const rows: any[] = await Coupon.find({ isActive: true, isVisible: true,
        $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: new Date() } }] })
      .select("code discountType discountValue minOrder products expiresAt")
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
        if (req.body.items.length > 50) throw new Error("Too many items");
        subtotal = 0;
        for (const i of req.body.items) {
          const p: any = mongoose.isValidObjectId(i.productId) ? await Product.findOne({ _id: i.productId, isActive: true }) : null;
          const qty = Number(i.quantity);
          if (!p || !Number.isInteger(qty) || qty < 1 || qty > 999) throw new Error("An item in your cart is unavailable");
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

  const PAYMENT_METHODS = ["COD", "bKash", "BanglaQR", "Nagad", "Rocket", "Upay", "SureCash", "Bank", "Visa", "Mastercard", "OKWallet"];
  // King 2026-12-23: SureCash is bad — removed from customer+guest checkout.
  // PAYMENT_METHODS/enum stay so historical orders/ledger paidMethod=SureCash
  // still display and can be marked; only NEW checkout orders exclude it.
  const CHECKOUT_PAYMENT_METHODS = PAYMENT_METHODS.filter(m => m !== "SureCash");
  // Weekly audit 2026-12-28: checkout ON only COD + Bangla QR by default.
  // A method with no saved toggle must NOT default ON (fresh/deleted
  // setting showed bKash/Visa/etc.); admin toggle explicitly turns on.
  const paymentMethodEnabled = (s: any, m: string) =>
    s?.paymentMethods?.[m] ?? (m === "COD" || m === "BanglaQR");
  // Delivery areas: Halishahar L Block free (King rule), admin-editable charges.
  const DEFAULT_DELIVERY_AREAS = [
    { name: "Halishahar L Block", charge: 0 },
    { name: "Halishahar", charge: 40 },
    { name: "Other Area", charge: 60 },
  ];
  const normText = (v: any) => String(v || "").toLowerCase().replace(/[-_.,/]/g, " ").replace(/\s+/g, " ").trim();
  // King 2026-12-24: spelling case/size must not matter — halishahar /
  // HALISHAHAR / Halishahar, common misspellings, L Block / L-Block /
  // Block L, Bangla হালিশহর এল ব্লক. Server computes charge; client
  // cannot fake free delivery.
  const isHalishahar = (text: string) => /(halishahar|halisahar|halishar|হালিশহর)/.test(normText(text));
  const isHalishaharLBlock = (text: string) => {
    const t = normText(text);
    const lblock = /(^| )(l block|block l)( |$)/.test(t) || t.includes("lblock") || t.includes("এল ব্লক") || t.includes("এলব্লক") || t.includes("ব্লক এল");
    return isHalishahar(t) && lblock;
  };
  async function deliveryAreas() {
    const s: any = await Setting.findOne({ key: "deliveryAreas" });
    return Array.isArray(s?.deliveryAreas) && s.deliveryAreas.length ? s.deliveryAreas : DEFAULT_DELIVERY_AREAS;
  }
  async function deliveryZoneFor(addr: any, netSubtotal: number): Promise<{ charge: number; zone: string }> {
    const areas0 = await deliveryAreas();
    const zoneOf = async () => {
      const text = [addr?.details, addr?.district].filter(Boolean).join(" ");
      if (isHalishaharLBlock(text)) return areas0.find((x: any) => isHalishaharLBlock(x.name))?.name || "Halishahar L Block";
      if (isHalishahar(text)) return areas0.find((x: any) => normText(x.name) === "halishahar")?.name || "Halishahar";
      const t = normText(text);
      const m = areas0.filter((x: any) => x.name && normText(x.name) !== "other area" && t.includes(normText(x.name))).sort((a: any, b: any) => b.name.length - a.name.length)[0];
      return m?.name || areas0.find((x: any) => normText(x.name) === "other area")?.name || "Other Area";
    };
    if (netSubtotal >= 1500) return { charge: 0, zone: await zoneOf() };
    // Area + address details only (matches checkout preview): delivery
    // instructions mentioning "Halishahar L Block" must not earn free delivery.
    // King 2026-12-24: customer sees no area options — zone auto-detected
    // from the written address only; a stale/client-sent area never counts.
    const text = [addr?.details, addr?.district].filter(Boolean).join(" ");
    const areas = areas0;
    if (isHalishaharLBlock(text)) {
      const a = areas.find((x: any) => isHalishaharLBlock(x.name));
      return { charge: Number(a?.charge ?? 0), zone: a?.name || "Halishahar L Block" };
    }
    if (isHalishahar(text)) {
      const a = areas.find((x: any) => normText(x.name) === "halishahar");
      return { charge: Number(a?.charge ?? 40), zone: a?.name || "Halishahar" };
    }
    const t = normText(text);
    const match = areas.filter((x: any) => x.name && normText(x.name) !== "other area" && t.includes(normText(x.name)))
      .sort((a: any, b: any) => b.name.length - a.name.length)[0];
    if (match) return { charge: Number(match.charge) || 0, zone: match.name };
    const other = areas.find((x: any) => normText(x.name) === "other area");
    return { charge: Number(other?.charge ?? 60), zone: other?.name || "Other Area" };
  }
  async function deliveryChargeFor(addr: any, netSubtotal: number) {
    return (await deliveryZoneFor(addr, netSubtotal)).charge;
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
  async function createOrder(opts: { userId: any; guestName?: string; guestPhone?: string; lines: { productId: string; quantity: number }[]; addr: any; paymentMethod: string; couponCode?: string; marketingConsent?: boolean; updateConsent?: boolean; idempotencyKey?: string }) {
    const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
    if (!CHECKOUT_PAYMENT_METHODS.includes(opts.paymentMethod)) throw fail("Invalid payment method");
    if (!Array.isArray(opts.lines) || opts.lines.length > 50) throw fail("Invalid items");
    if (opts.couponCode !== undefined && (typeof opts.couponCode !== "string" || opts.couponCode.length > 30))
      throw fail("Invalid coupon");
    // Idempotency (double-tap / network retry): same key + same payload
    // returns the original order; same key + different payload is a 409.
    const idemKey = typeof opts.idempotencyKey === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(opts.idempotencyKey)
      ? opts.idempotencyKey : undefined;
    if (opts.idempotencyKey && !idemKey) throw fail("Invalid Idempotency-Key");
    const idemScope = idemKey ? (opts.userId ? `user:${opts.userId}` : `guest:${opts.guestPhone || ""}`) : undefined;
    const idemFingerprint = idemKey ? crypto.createHash("sha256").update(JSON.stringify({
      lines: [...(opts.lines || [])].map(l => [String(l?.productId), Number(l?.quantity)]).sort(),
      phone: opts.guestPhone || opts.addr?.phone || "", area: opts.addr?.area || "",
      details: opts.addr?.details || opts.addr?.address || "",
      paymentMethod: opts.paymentMethod, coupon: String(opts.couponCode || "").toUpperCase(),
    })).digest("hex") : undefined;
    const findIdempotent = async () => idemKey
      ? Order.findOne({ idempotencyScope: idemScope, idempotencyKey: idemKey }) : null;
    const replayOrConflict = (existing: any) => {
      if (existing.idempotencyFingerprint !== idemFingerprint)
        throw fail("Idempotency-Key already used for a different order", 409);
      existing.$locals = { ...(existing.$locals || {}), idempotentReplay: true };
      return existing;
    };
    if (idemKey) {
      const existing: any = await findIdempotent();
      if (existing) return replayOrConflict(existing);
    }
    // A concurrent duplicate may still be between coupon claim and order
    // insert when this attempt loses a race; give it a brief window.
    const waitIdempotent = async () => {
      for (let i = 0; i < 20 && idemKey; i++) {
        const existing: any = await findIdempotent();
        if (existing) return existing;
        await new Promise(r => setTimeout(r, 100));
      }
      return null;
    };
    const pmSetting: any = await Setting.findOne({ key: "paymentMethods" });
    if (!paymentMethodEnabled(pmSetting, opts.paymentMethod))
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
      const couponPhone = opts.guestPhone || normalizeBdPhone(opts.addr?.phone) || undefined;
      try { const r = await couponDiscount(opts.couponCode, subtotal, opts.userId, couponPhone,
        orderItems.map((i: any) => ({ productId: String(i.product), price: i.price, quantity: i.quantity, alreadyDiscounted: i.alreadyDiscounted })));
        discount = r.discount; coupon = r.coupon; couponEligibleSubtotal = r.eligibleSubtotal; }
      catch (e: any) {
        await rollback();
        // Concurrent duplicate with same idempotency key may have claimed
        // the coupon first: replay its order instead of erroring.
        const existing: any = await waitIdempotent();
        if (existing) return replayOrConflict(existing);
        throw fail(e.message);
      }
      if (!(await claimCoupon(coupon, opts.userId, couponPhone))) {
        await rollback();
        const existing: any = await waitIdempotent();
        if (existing) return replayOrConflict(existing);
        throw fail(coupon.isSpecial ? "Coupon is no longer available" : ONCE_MSG);
      }
    }
    const dz = await deliveryZoneFor(opts.addr, subtotal - discount);
    const deliveryCharge = dz.charge;
    // Detected zone snapshot in its own field: customer-written area
    // (e.g. Mirpur) must survive for admin/operator/customers pages;
    // charge is computed from details only, never from this area text.
    opts.addr = { ...opts.addr, area: opts.addr?.area || dz.zone, deliveryZone: dz.zone };
    // 64 bits of randomness: same-millisecond checkouts cannot collide on
    // the unique orderNumber (old suffix had only 900 values).
    const orderNumber = "FSS-" + Date.now().toString(36).toUpperCase() + "-" +
      crypto.randomBytes(4).toString("hex").toUpperCase();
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
      ...(idemKey ? { idempotencyKey: idemKey, idempotencyScope: idemScope, idempotencyFingerprint: idemFingerprint } : {}),
    }); } catch (e: any) {
      await rollback();
      if (coupon) await unclaimCoupon(coupon, opts.userId, opts.guestPhone || normalizeBdPhone(opts.addr?.phone) || undefined);
      if (idemKey && e?.code === 11000) {
        const existing: any = await waitIdempotent();
        if (existing) return replayOrConflict(existing);
      }
      throw e;
    }
    for (const r of reserved) await InventoryTx.create({ product: r.p._id, type: "Reservation", quantity: r.quantity, orderNumber, by: opts.userId || undefined });
    const sum = orderSummary(order);
    await notifyStaff({ title: "নতুন অর্ডার / New order",
      message: `${sum.text}${isGuest ? ` (অতিথি/Guest: ${opts.guestName} ${opts.guestPhone})` : ""}`,
      type: "new-order", category: "orders",
      link: `/orders?search=${encodeURIComponent(orderNumber)}`,
      roles: ["admin", "manager", "operator"], order,
      meta: { alarm: true, alarmState: "ringing", orderId: String(order._id), status: "Pending" },
      dedupeKey: `new-order:${order._id}` });
    if (opts.userId) await Notification.create({ user: opts.userId, audience: "customer", title: "অর্ডার দেওয়া হয়েছে / Order placed", message: `অর্ডার ${orderNumber} সফলভাবে দেওয়া হয়েছে / Order ${orderNumber} placed successfully`, type: "order", category: "orders", link: "/orders", publishAt: new Date() });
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
      // New customer/guest order: unassigned at birth -> all active operators.
      emailOperatorOrder(order, { kind: "new-order", eventKey: `new-order:${order._id}`,
        actor: { role: isGuest ? "guest" : "customer", name: opts.guestName || opts.addr?.fullName } }),
      alertOwnerNewOrder(order),
      ...(opts.userId ? [
        sendPushToUsers([String(opts.userId)], { title: "অর্ডার দেওয়া হয়েছে / Order placed", body: `অর্ডার ${orderNumber} সফলভাবে দেওয়া হয়েছে / Order ${orderNumber} placed successfully`, url: "/orders", tag: `firoza-order-${orderNumber}`, category: "orders", type: "order-placed", orderNumber }),
        sendFcmToUsers([String(opts.userId)], { title: "অর্ডার দেওয়া হয়েছে / Order placed", body: `অর্ডার ${orderNumber} সফলভাবে দেওয়া হয়েছে / Order ${orderNumber} placed successfully`, url: "/orders", tag: `firoza-order-${orderNumber}`, category: "orders", type: "order-placed", orderNumber }),
      ] : []),
    ]);
    return order;
  }

  // Whitelist + cap checkout address fields (guest route already zod-caps;
  // logged-in checkout stored the raw object, unbounded nested data included).
  const cleanCheckoutAddress = (addr: any, labelOverride?: any) => {
    const pick = (k: string, max: number) => String(addr?.[k] ?? "").trim().slice(0, max);
    const email = pick("email", 120).toLowerCase();
    return {
      label: String(labelOverride || addr?.label || "Home").trim().slice(0, 40) || "Home",
      fullName: pick("fullName", 80),
      phone: normalizeBdPhone(addr?.phone),
      ...(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { email } : {}),
      division: pick("division", 60), district: pick("district", 60), upazila: pick("upazila", 60),
      area: pick("area", 80), postalCode: pick("postalCode", 20),
      house: pick("house", 80), road: pick("road", 80), flat: pick("flat", 80),
      details: String(addr?.details || addr?.address || "").trim().slice(0, 300),
      instructions: pick("instructions", 200),
    };
  };

  // Audit fix: authenticated checkout was unlimited — cap per user+IP.
  const orderLimiter = rateLimit({ windowMs: 15 * 60_000, max: 30,
    standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `${req.user?._id || "anon"}:${req.ip || ""}`,
    message: { success: false, message: "Too many orders — please wait a few minutes / অনেক অর্ডার হয়েছে — কিছুক্ষণ অপেক্ষা করুন" } });
  app.post("/api/orders", auth, orderLimiter, async (req, res) => {
    const { address, addressId, paymentMethod = "COD", couponCode, items: directItems, marketingConsent, updateConsent,
      saveAddress, addressLabel, addressIsDefault } = req.body || {};
    let addr = address;
    if (!addr && addressId) addr = req.user.addresses.id(addressId)?.toObject();
    if (!addr && req.user.addresses.length) addr = (req.user.addresses.find((a: any) => a.isDefault) || req.user.addresses[0]).toObject();
    if (!addr) return res.status(400).json({ success: false, message: "ডেলিভারির ঠিকানা দিন / Delivery address required" });
    const addrError = validateDeliveryAddress(addr);
    if (addrError) return res.status(400).json({ success: false, message: addrError });
    addr = cleanCheckoutAddress(addr, addressLabel);
    if (directItems !== undefined && !Array.isArray(directItems))
      return res.status(400).json({ success: false, message: "Invalid items" });
    let lines: { productId: string; quantity: number }[] = directItems || [];
    const fromCart = !lines.length;
    if (fromCart) {
      const cart: any = await Cart.findOne({ user: req.user._id });
      lines = (cart?.items || []).map((i: any) => ({ productId: String(i.product), quantity: i.quantity }));
    }
    if (!lines.length) return res.status(400).json({ success: false, message: "Cart is empty" });
    if (updateConsent !== true)
      return res.status(400).json({ success: false, message: "অর্ডার করতে অর্ডার আপডেট ও শর্তের বক্সে টিক দিন / Please tick the order updates and terms box to place your order" });
    try {
      const order: any = await createOrder({ userId: req.user._id, lines, addr, paymentMethod, couponCode,
        marketingConsent: marketingConsent === true, updateConsent: true,
        idempotencyKey: req.get("idempotency-key") || req.body?.idempotencyKey });
      const replay = !!order.$locals?.idempotentReplay;
      // Only a cart-sourced checkout empties the cart; buy-now direct items
      // must not wipe a cart the customer is still building.
      if (fromCart && !replay) await Cart.updateOne({ user: req.user._id }, { items: [] });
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
      res.status(replay ? 200 : 201).json({ success: true, data: publicOrder(order), slip: slipData(order),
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
    CHECKOUT_PAYMENT_METHODS.map(m => [m, paymentMethodEnabled(s, m)]));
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
      area: z.string().trim().max(80).optional().default(""), // auto-detected server-side from address
      details: z.string({ required_error: "পুরো ঠিকানা দিন (বাসা, রোড, ফ্ল্যাট) / Please enter your full address (house, road, flat)" }).trim().min(5, "পুরো ঠিকানা দিন (বাসা, রোড, ফ্ল্যাট) / Please enter your full address (house, road, flat)").max(300),
      instructions: z.string().trim().max(200).optional(),
      email: z.string().trim().email("Please enter a valid email for your slip").max(120).optional().or(z.literal("")),
    }),
    items: z.array(guestItemSchema).min(1, "Cart is empty").max(50),
    paymentMethod: z.enum(["COD", "bKash", "BanglaQR", "Nagad", "Rocket", "Upay", "Bank", "Visa", "Mastercard", "OKWallet"]).default("COD"),
    couponCode: z.string().trim().max(30).optional(),
    idempotencyKey: z.string().trim().max(128).optional(),
    updateConsent: z.literal(true, { errorMap: () => ({ message: "অর্ডার করতে অর্ডার আপডেট ও শর্তের বক্সে টিক দিন / Please tick the order updates and terms box to place your order" }) }),
    marketingConsent: z.boolean().optional(),
  });

  // Main customer site requires signup/signin to buy (King): guest ordering is
  // only for the guest panel. A browser on the main site sends its Origin, so
  // reject guest checkout/coupon calls coming from there. /api/orders already
  // requires auth. Guest panel origin (and no-origin API tests) pass through.
  const MAIN_SITE_HOSTS = new Set(["firoza-super-shop-wv57.vercel.app",
    ...(process.env.MAIN_SITE_ORIGIN ? [(() => { try { const h = new URL(process.env.MAIN_SITE_ORIGIN!).host; return /onrender\.com/i.test(h) ? "" : h; } catch { return ""; } })()] : [])]);
  const rejectMainSiteGuest = (req: any, res: any, next: any) => {
    let host = "";
    try { host = new URL(req.get("origin") || req.get("referer") || "").host; } catch {}
    if (MAIN_SITE_HOSTS.has(host) && req.get("x-firoza-panel") !== "guest")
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

  app.post("/api/guest/orders", rejectMainSiteGuest, guestOrderLimiter, async (req, res) => { if (process.env.ALLOW_GUEST_CHECKOUT !== "1") return res.status(403).json({success:false,message:"Guest checkout is disabled. Please sign in."}); // King: Guest lagbe na
    const parsed = guestOrderSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0].message });
    const { address, items, paymentMethod, couponCode, marketingConsent, updateConsent, idempotencyKey } = parsed.data;
    const phone = normalizeBdPhone(address.phone);
    if (!phone) return res.status(400).json({ success: false, message: "Please enter a valid Bangladeshi mobile number (01XXXXXXXXX)" });
    try {
      const order: any = await createOrder({
        userId: null, guestName: address.fullName, guestPhone: phone,
        lines: items, addr: cleanCheckoutAddress({ ...address, phone }), paymentMethod, couponCode: couponCode || undefined,
        marketingConsent: !!marketingConsent, updateConsent: !!updateConsent,
        idempotencyKey: req.get("idempotency-key") || idempotencyKey,
      });
      res.status(order.$locals?.idempotentReplay ? 200 : 201)
        .json({ success: true, data: publicOrder(order), slip: slipData(order) });
    } catch (e: any) { res.status(e.status || 500).json({ success: false, message: e.message || "Server error" }); }
  });

  // King 2026-12-24: "Oder code deya track kora jai na" + "Statues dekhai na".
  // Order-code tracking for guest AND registered customer orders: code +
  // checkout mobile (privacy), or logged-in owner by code alone. Response is
  // masked (no full address/mobile/email) and always carries a status
  // timeline derived safely even for old orders missing statusHistory.
  const TRACK_CHAIN = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "Delivered"];
  const trackTimeline = (o: any) => {
    const current = String(o.status || "Pending");
    const hist = (Array.isArray(o.statusHistory) ? o.statusHistory : [])
      .filter((h: any) => h?.status)
      .map((h: any) => ({ status: String(h.status), at: h.at || null }));
    if (!hist.some((h: any) => h.status === "Pending"))
      hist.unshift({ status: "Pending", at: o.createdAt || null });
    if (!hist.some((h: any) => h.status === current))
      hist.push({ status: current, at: o.updatedAt || o.createdAt || null });
    const seen = new Map<string, any>();
    for (const h of hist) if (!seen.has(h.status)) seen.set(h.status, h);
    const terminal = ["Cancelled", "Returned", "Refunded", "ReturnRequested"].includes(current);
    const upto = terminal ? TRACK_CHAIN.length : TRACK_CHAIN.indexOf(current);
    const steps = TRACK_CHAIN.map((s, i) => ({
      status: s,
      at: seen.get(s)?.at || (i === 0 ? o.createdAt || null : null),
      done: terminal ? seen.has(s) : i < upto || s === current,
      current: s === current,
    }));
    if (terminal) steps.push({ status: current, at: seen.get(current)?.at || o.updatedAt || null, done: true, current: true });
    return steps;
  };
  const trackedOrderView = async (o: any, viewerId?: any) => {
    const row: any = (await decorateOrders([o], viewerId))[0];
    const phone = normalizeBdPhone(o.guestPhone) || normalizeBdPhone(o.address?.phone) || "";
    row.status = String(row.status || "Pending");
    row.timeline = trackTimeline(o);
    row.isGuest = !o.user;
    row.orderName = o.address?.fullName || o.guestName || "";
    row.maskedPhone = phone ? `${phone.slice(0, 3)}****${phone.slice(-3)}` : "";
    delete row.guestPhone; delete row.guestName; delete row.user;
    if (row.address) row.address = {
      area: row.address.area || "", district: row.address.district || "",
      // Area only: house/road/flat never leaves through code tracking.
      detailsMasked: row.address.details ? "•••" : "",
    };
    delete row.cancellation; delete row.paymentHistory;
    return row;
  };
  // guestOnly: the /api/guest/* surface must never reveal a registered
  // customer's order (same rule as guest slip/cancel/history below);
  // /api/orders/track is the customer code+mobile tracker and may.
  const trackByCodeMobile = (guestOnly: boolean) => async (req: any, res: any) => {
    const orderNumber = String(req.body?.orderNumber || req.body?.orderCode || "").trim().toUpperCase();
    const phone = normalizeBdPhone(req.body?.phone || req.body?.mobile);
    if (!orderNumber || !phone) return res.status(400).json({ success: false, message: "Enter your order code and mobile number" });
    const o: any = await Order.findOne({ orderNumber });
    const orderPhone = o ? (normalizeBdPhone(o.guestPhone) || normalizeBdPhone(o.address?.phone)) : "";
    if (!o || (guestOnly && o.user) || orderPhone !== phone)
      return res.status(404).json({ success: false, message: "Order not found. Check the order code and mobile number." });
    res.json({ success: true, data: await trackedOrderView(o) });
  };
  app.post("/api/orders/track", guestTrackLimiter, trackByCodeMobile(false));
  app.post("/api/guest/orders/track", guestTrackLimiter, trackByCodeMobile(true));
  // Logged-in customer: own order by code, no mobile re-entry.
  app.get("/api/orders/track/:orderNumber", auth, async (req, res) => {
    const orderNumber = String(req.params.orderNumber || "").trim().toUpperCase();
    const o: any = await Order.findOne({ orderNumber, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found." });
    res.json({ success: true, data: await trackedOrderView(o, req.user._id) });
  });

  // Guest slip + cost history: phone-verified like tracking, same DB.
  app.post("/api/guest/orders/slip", guestTrackLimiter, async (req, res) => {
    const orderNumber = String(req.body?.orderNumber || "").trim().toUpperCase();
    const phone = normalizeBdPhone(req.body?.phone);
    if (!orderNumber || !phone) return res.status(400).json({ success: false, message: "Enter your order number and mobile number" });
    const o: any = await Order.findOne({ orderNumber });
    const orderPhone = o ? (normalizeBdPhone(o.guestPhone) || normalizeBdPhone(o.address?.phone)) : "";
    if (!o || o.user || orderPhone !== phone) return res.status(404).json({ success: false, message: "Order not found. Check the order number and mobile number." });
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
    if (!o || o.user || orderPhone !== phone) return res.status(404).json({ success: false, message: "Order not found. Check the order number and mobile number." });
    if (!CUSTOMER_CANCELLABLE.includes(o.status))
      return res.status(400).json({ success: false, message: "এই অর্ডার এখন বাতিল করা যাবে না / Order cannot be cancelled now" });
    if (!customerCanCancel(o))
      return res.status(400).json({ success: false, code: "CANCEL_WINDOW_EXPIRED", message: "২৪ ঘণ্টা পার হয়ে গেছে — এখন বাতিলের জন্য দোকানে কল/WhatsApp করুন / 24-hour cancellation window has expired — please call/WhatsApp the shop" });
    const guestReason = String(req.body?.reason || "").trim().slice(0, 300);
    if (!guestReason) return res.status(400).json({ success: false, message: "বাতিলের কারণ দিন / Please give a cancellation reason" });
    const prevGuestStatus = o.status;
    const guestRefund = cancellationRefund(o);
    const guestCancel = { byRole: "customer", byName: o.guestName || o.address?.fullName || "Guest", reason: guestReason, previousStatus: prevGuestStatus, at: new Date(), ...guestRefund, refundRequestedAt: guestRefund.refundStatus === "Pending" ? new Date() : undefined };
    const claimed: any = await Order.findOneAndUpdate(
      { _id: o._id, status: prevGuestStatus, createdAt: { $gte: new Date(Date.now() - CANCEL_WINDOW_MS) } },
      { $set: { status: "Cancelled", cancellation: guestCancel },
        $push: { statusHistory: { status: "Cancelled", note: guestReason },
          cancellationHistory: { previousStatus: prevGuestStatus, newStatus: "Cancelled", reason: guestReason, byRole: "customer", byName: guestCancel.byName, ...guestRefund } } },
      { new: true });
    if (!claimed)
      return res.status(400).json({ success: false, message: "এই অর্ডার এখন বাতিল করা যাবে না / Order cannot be cancelled now" });
    Object.assign(o, claimed.toObject());
    await releaseOrderStock(o); await releaseCoupon(o);
    if (prevGuestStatus === "Pending")
      await resolveNewOrderAlarm(o, { role: "customer", name: o.guestName || o.address?.fullName }, "cancelled");
    await notifyCancellation(o, { role: "customer", name: o.guestName || o.address?.fullName }, prevGuestStatus, guestReason);
    logActivity(req, "order-cancelled", `${o.orderNumber}: ${prevGuestStatus} -> Cancelled (guest)`, { _id: o.user || o._id, name: o.guestName || "Guest", role: "customer" });
    await Promise.allSettled([emailAdminOrder(o, "cancelled by customer", null), emailCustomerSlip(o, "cancelled"),
      emailOperatorOrder(o, { kind: "cancelled", eventKey: `cancel:${o._id}`,
        actor: { role: "guest", name: o.guestName || o.address?.fullName },
        previousStatus: prevGuestStatus, reason: guestReason })]);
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
    const { page, limit } = parsePagination(req.body || {}, 100, 200);
    const filter = { user: null, $or: [{ guestPhone: phone }, { "address.phone": phone }, { "address.phone": "+88" + phone }] };
    const total = await Order.countDocuments(filter);
    const orders = await Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit);
    res.json({ success: true, data: await orderHistoryData(orders), pagination: paginationMeta(page, limit, total) });
  });

  app.get("/api/orders/history", auth, async (req, res) => {
    const { page, limit } = parsePagination(req.query, 100, 200);
    const total = await Order.countDocuments({ user: req.user._id });
    const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit);
    // Backfill the deduped review request for Paid orders that became
    // eligible before this rule/notification existed (idempotent).
    await Promise.allSettled(orders
      .filter((o: any) => reviewEligibleOrder(o))
      .map((o: any) => notifyReviewRequests(o)));
    res.json({ success: true, data: await orderHistoryData(orders, req.user._id),
      pagination: paginationMeta(page, limit, total) });
  });
  app.get("/api/orders", auth, async (req, res) => {
    // Back-compat: no page/limit = the full history existing clients
    // expect. Sending either opts into bounded pagination (max 200/page);
    // pagination metadata is always present so clients can tell whether
    // more pages exist instead of silently truncating.
    const paged = req.query.page !== undefined || req.query.limit !== undefined;
    const { page, limit } = parsePagination(req.query, 100, 200);
    const total = await Order.countDocuments({ user: req.user._id });
    const query = Order.find({ user: req.user._id }).sort({ createdAt: -1, _id: -1 });
    const data = paged ? await query.skip((page - 1) * limit).limit(limit) : await query;
    res.json({ success: true, data: await decorateOrders(data, req.user._id),
      pagination: paged ? paginationMeta(page, limit, total)
        : { page: 1, limit: total, total, pages: total ? 1 : 0, totalPages: total ? 1 : 0, hasMore: false, hasNextPage: false } });
  });
  app.get("/api/orders/:id", auth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Order not found" });
    const o = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    res.json({ success: true, data: (await decorateOrders([o], req.user._id))[0] });
  });
  app.get("/api/orders/:id/slip", auth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Order not found" });
    const o = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    res.json({ success: true, data: slipData(o) });
  });
  async function releaseCoupon(order: any) {
    if (!order.couponCode || order.couponReleased) return;
    // Claim the release exactly once, however many cancel paths race.
    const claim = await Order.updateOne(
      { _id: order._id, couponReleased: { $ne: true } }, { $set: { couponReleased: true } });
    if (!claim.modifiedCount) { order.couponReleased = true; return; }
    order.couponReleased = true;
    // Weekly audit 2026-12-28: claim added the checkout phone for
    // logged-in orders too, so release must pull it as well as guestPhone.
    const couponPhones = [order.guestPhone, normalizeBdPhone(order.address?.phone)].filter(Boolean);
    await Coupon.updateOne({ code: order.couponCode, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 },
      $pull: { ...(order.user ? { usedBy: order.user } : {}), ...(couponPhones.length ? { usedByPhones: { $in: couponPhones } } : {}) } });
  }
  async function releaseOrderStock(order: any) {
    if (!order.stockReserved) return;
    const claim = await Order.updateOne(
      { _id: order._id, stockReserved: true }, { $set: { stockReserved: false } });
    if (!claim.modifiedCount) { order.stockReserved = false; return; }
    order.stockReserved = false;
    for (const i of order.items) {
      await Product.findByIdAndUpdate(i.product, { $inc: { reservedStock: -i.quantity } });
      await InventoryTx.create({ product: i.product, type: "Release", quantity: i.quantity, orderNumber: order.orderNumber });
    }
  }
  app.post("/api/orders/:id/cancel", auth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Order not found" });
    const o: any = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    if (!CUSTOMER_CANCELLABLE.includes(o.status)) return res.status(400).json({ success: false, message: "Order cannot be cancelled now" });
    if (!customerCanCancel(o))
      return res.status(400).json({ success: false, code: "CANCEL_WINDOW_EXPIRED", message: "২৪ ঘণ্টা পার হয়ে গেছে — এখন বাতিলের জন্য দোকানে কল/WhatsApp করুন / 24-hour cancellation window has expired — please call/WhatsApp the shop" });
    const custReason = String(req.body?.reason || "").trim().slice(0, 300);
    if (!custReason) return res.status(400).json({ success: false, message: "বাতিলের কারণ দিন / Please give a cancellation reason" });
    const prevCustStatus = o.status;
    const custRefund = cancellationRefund(o);
    const custCancel = { byRole: "customer", byUser: req.user._id, byName: req.user.name, reason: custReason, previousStatus: prevCustStatus, at: new Date(), ...custRefund, refundRequestedAt: custRefund.refundStatus === "Pending" ? new Date() : undefined };
    const claimed: any = await Order.findOneAndUpdate(
      { _id: o._id, user: req.user._id, status: prevCustStatus, createdAt: { $gte: new Date(Date.now() - CANCEL_WINDOW_MS) } },
      { $set: { status: "Cancelled", cancellation: custCancel },
        $push: { statusHistory: { status: "Cancelled", note: custReason },
          cancellationHistory: { previousStatus: prevCustStatus, newStatus: "Cancelled", reason: custReason, byRole: "customer", byUser: req.user._id, byName: req.user.name, ...custRefund } } }, { new: true });
    if (!claimed) return res.status(400).json({ success: false, message: "Order cannot be cancelled now" });
    Object.assign(o, claimed.toObject());
    await releaseOrderStock(o); await releaseCoupon(o);
    if (prevCustStatus === "Pending") await resolveNewOrderAlarm(o, req.user, "cancelled");
    await notifyCancellation(o, req.user, prevCustStatus, custReason);
    await notifyOrderOwner(o, "Cancelled");
    logActivity(req, "order-cancelled", `${o.orderNumber}: ${prevCustStatus} -> Cancelled`);
    await Promise.allSettled([emailAdminOrder(o, "cancelled by customer", req.user), emailCustomerSlip(o, "cancelled"),
      emailOperatorOrder(o, { kind: "cancelled", eventKey: `cancel:${o._id}`, actor: req.user,
        previousStatus: prevCustStatus, reason: custReason })]);
    res.json({ success: true, data: publicOrder(o) });
  });
  app.post("/api/orders/:id/return", auth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Order not found" });
    const o: any = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    // Audit fix: a second item can be returned while the first return is
    // still open (status ReturnRequested), quantity-capped per item below.
    if (!["Delivered", "ReturnRequested"].includes(o.status))
      return res.status(400).json({ success: false, message: "Only delivered orders can be returned" });
    const line = o.items.find((i: any) => String(i.product) === String(req.body.productId));
    const qty = Number(req.body.quantity || 1);
    if (!line || !Number.isInteger(qty) || qty < 1 || qty > line.quantity)
      return res.status(400).json({ success: false, message: "Return item/quantity does not match this order" });
    const existingQty = (await ReturnRequest.find({ order: o._id, product: line.product, status: { $ne: "Rejected" } })).reduce((a: number, x: any) => a + (x.quantity || 0), 0);
    if (existingQty + qty > line.quantity) return res.status(400).json({ success: false, message: "Return quantity exceeds ordered quantity" });
    const images = Array.isArray(req.body.images)
      ? req.body.images.filter((x: any) => typeof x === "string" && x.length <= 1_600_000).slice(0, 5) : [];
    // Claim the transition first: concurrent return requests for the same
    // order cannot both pass the quantity check and double-create.
    const prevReturnStatus = o.status;
    const claimed: any = await Order.findOneAndUpdate(
      { _id: o._id, user: req.user._id, status: prevReturnStatus, __v: o.__v },
      { $set: { status: "ReturnRequested" }, $inc: { __v: 1 },
        ...(prevReturnStatus === "Delivered"
          ? { $push: { statusHistory: { status: "ReturnRequested" } } } : {}) },
      { new: true });
    if (!claimed) return res.status(400).json({ success: false, message: "Only delivered orders can be returned" });
    let r: any;
    try {
      r = await ReturnRequest.create({ order: o._id, user: req.user._id, product: line.product, quantity: qty, reason: String(req.body.reason || "").slice(0, 200), description: String(req.body.description || "").slice(0, 1000), images });
    } catch (e) {
      await Order.updateOne({ _id: o._id, status: "ReturnRequested" },
        { $set: { status: prevReturnStatus } }).catch(() => {});
      throw e;
    }
    await notifyStaff({ title: "↩️ রিটার্নের অনুরোধ / Return request", message: orderSummary(o).text, type: "return", category: "returns", link: "/orders?search=" + encodeURIComponent(o.orderNumber), roles: ["admin", "manager", "operator"], order: o, dedupeKey: `return:${r._id}` });
    // Order status changed Delivered -> ReturnRequested: operator email too.
    await emailOperatorOrder(claimed, { kind: "status",
      eventKey: `return:${r._id}`,
      actor: req.user, previousStatus: prevReturnStatus });
    res.status(201).json({ success: true, data: r });
  });
  // ---------- NOTIFICATIONS (Daraz-style, King) ----------
  // Root cause of "new customer sees old notifications": broadcasts had no
  // user and the public feed returned all history; the customer bell used
  // that unauthenticated feed. Now eligibility is server-side: a customer
  // only gets broadcasts published at/after their registration timestamp,
  // plus explicitly active (unexpired) campaigns. Personal order rows are
  // user-scoped and never leak to anyone else.
  const NOTIF_CATEGORIES = ["products", "offers", "mega", "orders", "delivery", "admin", "security", "system", "tasks", "payments", "returns", "cancellations", "stock", "support", "reminder"];
  const publishedNow = (now: Date) => ({
    $and: [
      { $or: [{ publishAt: { $exists: false } }, { publishAt: null }, { publishAt: { $lte: now } }] },
      { $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: now } }] },
    ],
  });
  const broadcastEligible = (registeredAt: Date, now: Date) => ({
    audience: "customer",
    $or: [{ user: null }, { user: { $exists: false } }],
    ...publishedNow(now),
    $and: [
      ...(publishedNow(now).$and),
      { $or: [
        // Published after this customer registered (legacy rows: createdAt).
        { publishAt: { $gte: registeredAt } },
        { publishAt: { $exists: false }, createdAt: { $gte: registeredAt } },
        { publishAt: null, createdAt: { $gte: registeredAt } },
        // Explicit active campaign for all eligible customers.
        { activeCampaign: true },
      ] },
    ],
  });
  const customerNotificationScope = (req: Request) => {
    const now = new Date();
    const registeredAt = req.user.createdAt ? new Date(req.user.createdAt) : now;
    return { deletedBy: { $ne: req.user._id },
      $or: [{ user: req.user._id }, broadcastEligible(registeredAt, now)] };
  };
  const STAFF_CATEGORIES = ["orders", "delivery", "admin", "security", "system", "tasks", "payments", "returns", "cancellations", "stock", "support", "reminder"];
  const notificationScope = (req: Request) => {
    if (req.user.role === "customer") return customerNotificationScope(req);
    if (!["admin", "manager", "operator"].includes(req.user.role))
      return { user: req.user._id, deletedBy: { $ne: req.user._id } };
    const prefs: any = req.user.notificationPreferences?.toObject ? req.user.notificationPreferences.toObject() : (req.user.notificationPreferences || {});
    const disabled = STAFF_CATEGORIES.filter(c => c !== "security" && prefs[c] === false);
    const role = req.user.role;
    // Explicit recipientRoles/Users win. Legacy audience=admin rows (no
    // recipientRoles) stay visible to staff, except adminOnly security
    // rows never reach operators.
    return { deletedBy: { $ne: req.user._id },
      ...(disabled.length ? { category: { $nin: disabled } } : {}),
      $or: [
        { recipientUsers: req.user._id },
        { recipientRoles: role },
        { audience: "admin", adminOnly: { $ne: true },
          $and: [
            { $or: [{ recipientRoles: { $exists: false } }, { recipientRoles: { $size: 0 } }] },
            { $or: [{ recipientUsers: { $exists: false } }, { recipientUsers: { $size: 0 } }] },
          ] },
        ...(role !== "operator" ? [{ audience: "admin", adminOnly: true,
          $and: [
            { $or: [{ recipientRoles: { $exists: false } }, { recipientRoles: { $size: 0 } }] },
            { $or: [{ recipientUsers: { $exists: false } }, { recipientUsers: { $size: 0 } }] },
          ] }] : []),
      ] };
  };
  // Shared rows carry per-reader state in readBy/deletedBy: one reader
  // marking read/deleting must not hide it from anyone else.
  const notificationView = (req: Request, rows: any) => {
    const list = Array.isArray(rows) ? rows : [rows];
    const out = list.map((n: any) => {
      const o = n.toObject ? n.toObject() : { ...n };
      if (!o.user || String(o.user) !== String(req.user._id))
        o.isRead = (o.readBy || []).some((u: any) => String(u) === String(req.user._id));
      // eslint-disable-next-line no-dupe-else-if -- pre-existing dead branch, notification logic out of audit scope
      else if (o.audience === "admin" && !o.user)
        o.isRead = (o.readBy || []).some((u: any) => String(u) === String(req.user._id))
          || (!!o.isRead && !(o.readBy || []).length); // legacy pre-readBy rows
      if (!o.category)
        o.category = o.type === "offer" ? "offers"
          : o.type === "reminder" ? "reminder"
          : String(o.type || "").includes("stock") ? "stock"
          : String(o.type || "").includes("security") || String(o.type || "").includes("login") ? "security"
          : String(o.type || "").includes("cancel") ? "cancellations"
          : String(o.type || "").includes("return") ? "returns"
          : String(o.type || "").includes("payment") || String(o.type || "").includes("refund") ? "payments"
          : o.type === "order" ? "orders"
          : o.audience === "admin" ? "admin" : "products";
      delete o.readBy; delete o.deletedBy; delete o.dedupeKey;
      return o;
    });
    return forOperator(req, Array.isArray(rows) ? out : out[0]);
  };
  // Public guest feed: no account = no registration time, so only active
  // campaigns by default; with ?since= (guest first-visit time) broadcasts
  // published after that moment. Never the full history, never personal rows.
  app.get("/api/notifications/public", async (req, res) => {
    const now = new Date();
    const base: any = { audience: "customer", $or: [{ user: null }, { user: { $exists: false } }], ...publishedNow(now) };
    if (req.query.since) {
      let since = new Date(String(req.query.since));
      if (isNaN(since.getTime())) return res.status(400).json({ success: false, message: "Invalid since timestamp" });
      const floor = new Date(Date.now() - 30 * 86400_000);
      if (since < floor) since = floor;
      if (since > now) since = now;
      base.$and = [...publishedNow(now).$and, { $or: [
        { publishAt: { $gt: since } },
        { publishAt: { $exists: false }, createdAt: { $gt: since } },
        { activeCampaign: true },
      ] }];
    } else base.activeCampaign = true;
    const cat = String(req.query.category || "");
    if (NOTIF_CATEGORIES.includes(cat)) base.category = cat;
    const data = await Notification.find(base).sort({ publishAt: -1, createdAt: -1 }).limit(50)
      .select("-readBy -deletedBy -dedupeKey");
    res.json({ success: true, data });
  });
  app.get("/api/notifications", auth, async (req, res) => {
    const scope: any = notificationScope(req);
    const cat = String(req.query.category || "");
    const q = NOTIF_CATEGORIES.includes(cat) ? { $and: [scope, { category: cat }] } : scope;
    const rows = await Notification.find(q).sort({ publishAt: -1, createdAt: -1 }).limit(100);
    const data = notificationView(req, rows);
    res.json({ success: true, data, unreadCount: data.filter((n: any) => !n.isRead).length });
  });
  app.patch("/api/notifications/:id/read", auth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Notification not found" });
    const wantRead = req.body?.isRead !== false; // default: mark read
    const found: any = await Notification.findOne({ _id: req.params.id, ...notificationScope(req) });
    if (!found) return res.status(404).json({ success: false, message: "Notification not found" });
    const own = found.user && String(found.user) === String(req.user._id);
    const managerShared = !own && found.audience === "admin"
      && ["admin", "manager"].includes(req.user.role);
    const update: any = own ? { isRead: wantRead }
      : wantRead
        ? { $addToSet: { readBy: req.user._id }, ...(managerShared ? { $set: { isRead: true } } : {}) }
        : { $pull: { readBy: req.user._id } };
    const n = await Notification.findByIdAndUpdate(req.params.id, update, { new: true });
    res.json({ success: true, data: notificationView(req, n) });
  });
  app.post("/api/notifications/read-all", auth, async (req, res) => {
    const scope: any = notificationScope(req);
    const rows = await Notification.find(scope).select("_id user").limit(500);
    const ownIds = rows.filter((r: any) => r.user && String(r.user) === String(req.user._id)).map((r: any) => r._id);
    const sharedIds = rows.filter((r: any) => !(r.user && String(r.user) === String(req.user._id))).map((r: any) => r._id);
    if (ownIds.length) await Notification.updateMany({ _id: { $in: ownIds } }, { isRead: true });
    if (sharedIds.length) await Notification.updateMany({ _id: { $in: sharedIds } },
      { $addToSet: { readBy: req.user._id },
        ...(["admin", "manager"].includes(req.user.role) ? { $set: { isRead: true } } : {}) });
    res.json({ success: true, modifiedCount: rows.length, unreadCount: 0 });
  });
  app.delete("/api/notifications/:id", auth, async (req, res, next) => {
    if (req.params.id === "devices") return next();
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Notification not found" });
    // Soft per-reader delete: broadcast stays for other eligible customers.
    const n = await Notification.findOneAndUpdate(
      { _id: req.params.id, ...notificationScope(req) },
      { $addToSet: { deletedBy: req.user._id } }, { new: true });
    if (!n) return res.status(404).json({ success: false, message: "Notification not found" });
    res.json({ success: true, message: "Notification deleted" });
  });
  // Own notification category preferences (all roles; security locked on).
  app.get("/api/notifications/preferences", auth, async (req, res) => {
    const prefs: any = req.user.notificationPreferences?.toObject ? req.user.notificationPreferences.toObject() : (req.user.notificationPreferences || {});
    const categories = (NOTIFICATION_CATEGORIES as readonly string[]).map(c =>
      ({ category: c, enabled: c === "security" ? true : prefs[c] !== false }));
    res.json({ success: true, data: { categories, preferences: Object.fromEntries(categories.map(x => [x.category, x.enabled])) } });
  });
  app.patch("/api/notifications/preferences", auth, async (req, res) => {
    const raw = req.body?.preferences || req.body || {};
    const cur: any = req.user.notificationPreferences?.toObject ? req.user.notificationPreferences.toObject() : (req.user.notificationPreferences || {});
    const next: Record<string, boolean> = { ...cur };
    for (const c of NOTIFICATION_CATEGORIES as readonly string[])
      if (raw[c] !== undefined) next[c] = c === "security" ? true : raw[c] === true;
    req.user.notificationPreferences = next; await req.user.save();
    res.json({ success: true, data: { preferences: next } });
  });
  // Admin announcement / task to operators (or all staff).
  app.post("/api/admin/notifications/announce", auth, managerOnly, async (req, res) => {
    const title = String(req.body?.title || "").trim().slice(0, 160);
    const message = String(req.body?.message || "").trim().slice(0, 1000);
    if (!title || !message) return res.status(400).json({ success: false, message: "Title and message required" });
    const target = ["operator", "staff", "admin"].includes(req.body?.target) ? req.body.target : "operator";
    const roles = target === "operator" ? ["operator"] : target === "admin" ? ["admin", "manager"] : ["admin", "manager", "operator"];
    const link = typeof req.body?.link === "string"
      && /^\/(?![/\\])[^\s\\]*$/.test(req.body.link) ? req.body.link : "/";
    const r = await notifyStaff({ title: `📢 ${title}`, message, type: "admin-announcement",
      category: "tasks", link, roles: roles as any, actor: req.user });
    logActivity(req, "staff-announcement", `${target}: ${title}`);
    res.status(201).json({ success: true, data: r });
  });
  // Customer complaint/support -> admin + operators; staff workflow.
  app.post("/api/support", rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
    let user: any = null;
    const h = req.headers.authorization || "";
    if (h.startsWith("Bearer ")) {
      try { const { jwtVerify } = await loadJose();
        const { payload } = await jwtVerify(h.slice(7), secret());
        const found: any = await User.findById(payload.sub);
        if (found && !found.isBlocked && (Number(payload.tv) || 0) === (found.tokenVersion || 0)) user = found;
      } catch {}
    }
    const name = String(req.body?.name || user?.name || "").trim().slice(0, 80);
    const phone = normalizeBdPhone(req.body?.phone || user?.phone || "");
    const subject = String(req.body?.subject || "").trim().slice(0, 160);
    const message = String(req.body?.message || "").trim().slice(0, 2000);
    if (!name || !subject || message.length < 5)
      return res.status(400).json({ success: false, message: "Name, subject and message required" });
    let order: any = null;
    const orderNumber = String(req.body?.orderNumber || "").trim().toUpperCase();
    if (orderNumber) {
      order = await Order.findOne({ orderNumber });
      const orderPhone = order ? (normalizeBdPhone(order.guestPhone) || normalizeBdPhone(order.address?.phone)) : "";
      if (!order || (user && order.user && String(order.user) !== String(user._id)) || (!user && orderPhone !== phone))
        return res.status(404).json({ success: false, message: "Order not found for this account/phone" });
    }
    const created: any = await SupportRequest.create({ user: user?._id, order: order?._id,
      orderNumber: order?.orderNumber, name, phone, subject, message });
    await notifyStaff({ title: "🆘 কাস্টমার অভিযোগ / Customer complaint",
      message: `${name}${order ? ` • ${order.orderNumber}` : ""}: ${subject} — ${message.slice(0, 300)}`,
      type: "complaint", category: "support", link: "/support",
      roles: ["admin", "manager", "operator"], order, dedupeKey: `support:${created._id}` });
    res.status(201).json({ success: true, data: { id: created._id, status: created.status } });
  });
  app.get("/api/admin/support", auth, operatorAllowed, async (req, res) => {
    const q: any = {};
    if (["open", "in-progress", "resolved", "closed"].includes(String(req.query.status))) q.status = req.query.status;
    if (req.user.role === "operator" && req.query.mine === "1") q.assignedOperator = req.user._id;
    const data = await SupportRequest.find(q).sort({ createdAt: -1 }).limit(200).lean();
    res.json({ success: true, data: forOperator(req, data) });
  });
  app.patch("/api/admin/support/:id", auth, operatorAllowed, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Support request not found" });
    const set: any = {};
    if (["open", "in-progress", "resolved", "closed"].includes(req.body?.status)) {
      set.status = req.body.status;
      if (["resolved", "closed"].includes(set.status)) set.resolvedAt = new Date();
    }
    if (typeof req.body?.resolution === "string") set.resolution = req.body.resolution.slice(0, 1000);
    if (req.body?.assignedOperator !== undefined) {
      if (req.user.role === "operator" && String(req.body.assignedOperator) !== String(req.user._id))
        return res.status(403).json({ success: false, message: "Operator can only assign themselves" });
      if (req.body.assignedOperator) {
        const op: any = await User.findOne({ _id: req.body.assignedOperator, role: "operator", isBlocked: { $ne: true } });
        if (!op) return res.status(400).json({ success: false, message: "Operator not found" });
        set.assignedOperator = op._id;
      } else set.assignedOperator = null;
    }
    const updated: any = await SupportRequest.findByIdAndUpdate(req.params.id, { $set: set }, { new: true });
    if (!updated) return res.status(404).json({ success: false, message: "Support request not found" });
    logActivity(req, "support-update", `${updated.subject}: ${updated.status}`);
    if (set.assignedOperator && String(set.assignedOperator) !== String(req.user._id))
      await notifyStaff({ title: "🆘 Support task assigned", message: updated.subject,
        type: "support-assigned", category: "support", link: "/support", roles: [],
        userIds: [String(set.assignedOperator)], actor: req.user,
        dedupeKey: `support-assign:${updated._id}:${set.assignedOperator}` });
    res.json({ success: true, data: forOperator(req, updated) });
  });
  // Admin+operator promotional campaigns (offers / mega-dhamaka):
  // big-offer hero banner on customer+guest home with countdown.
  // Operator actions audit-logged + admin notified.
  const cleanCampaign = (body: any, base: any = {}) => {
    const b: any = { ...base };
    for (const k of ["title", "message", "link", "image"]) if (body?.[k] !== undefined) b[k] = String(body[k] || "").trim();
    if (body?.category !== undefined) b.category = String(body.category);
    if (body?.discountPercent !== undefined) b.discountPercent = Number(body.discountPercent);
    if (body?.activeCampaign !== undefined) b.activeCampaign = body.activeCampaign === true;
    for (const k of ["publishAt", "expiresAt"]) if (body?.[k] !== undefined)
      b[k] = body[k] ? new Date(body[k]) : undefined;
    if (!b.title || b.title.length > 160) return { error: "Campaign title required (max 160)" };
    if ((b.message || "").length > 500) return { error: "Message too long (max 500)" };
    if (!["offers", "mega", "products"].includes(b.category)) return { error: "Category must be offers, mega or products" };
    if (b.link && !/^\/(?![/\\])[^\s\\]*$/.test(b.link)) return { error: "Link must be an internal path like /shop" };
    if (b.image && (b.image.length > 1_600_000
      || !/^(https:\/\/|data:image\/(png|jpe?g|webp|gif);base64,)/.test(b.image)))
      return { error: "Image must be an https URL or small image upload" };
    if (b.discountPercent !== undefined && (!Number.isFinite(b.discountPercent) || b.discountPercent < 0 || b.discountPercent > 100))
      return { error: "Discount must be 0-100" };
    if (b.publishAt && isNaN(new Date(b.publishAt).getTime())) return { error: "Invalid publish date" };
    if (b.expiresAt && isNaN(new Date(b.expiresAt).getTime())) return { error: "Invalid expiry date" };
    const pub = b.publishAt ? new Date(b.publishAt) : new Date();
    if (b.expiresAt && new Date(b.expiresAt) <= pub) return { error: "Expiry must be after publish time" };
    if (b.expiresAt && new Date(b.expiresAt) <= new Date()) return { error: "Campaign already expired" };
    return { data: { title: b.title, message: b.message || "", category: b.category,
      type: b.category === "mega" ? "mega-offer" : b.category === "offers" ? "offer" : "new-product",
      link: b.link || "/shop", image: b.image || undefined,
      discountPercent: b.discountPercent, publishAt: pub,
      expiresAt: b.expiresAt ? new Date(b.expiresAt) : undefined,
      activeCampaign: !!b.activeCampaign, isCampaign: true, audience: "customer" } };
  };
  // Public big-offer hero: latest published, unexpired mega/offers
  // campaign only — never fabricated. Customer + guest home banner.
  app.get("/api/campaigns/active", async (_req, res) => {
    const now = new Date();
    const c: any = await Notification.findOne({ isCampaign: true,
      audience: "customer", category: { $in: ["mega", "offers"] },
      publishAt: { $lte: now },
      $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: now } }],
    }).sort({ publishAt: -1, createdAt: -1 })
      .select("title message category discountPercent link image publishAt expiresAt").lean();
    res.json({ success: true, data: c || null });
  });
  app.get("/api/admin/notification-campaigns", auth, operatorAllowed, async (_req, res) =>
    res.json({ success: true, data: await Notification.find({ isCampaign: true })
      .sort({ publishAt: -1, createdAt: -1 }).limit(100).select("-readBy -deletedBy") }));
  app.post("/api/admin/notification-campaigns", auth, operatorAllowed, async (req, res) => {
    const { data, error } = cleanCampaign(req.body || {});
    if (error || !data) return res.status(400).json({ success: false, message: error });
    const created = await Notification.create(data);
    logActivity(req, "notification-campaign-create", `${data.category}: ${data.title}`);
    if (req.user.role === "operator") await Notification.create({ audience: "admin",
      adminOnly: true, category: "security", recipientRoles: ["admin", "manager"],
      type: "campaign-change", title: "📣 অপারেটর অফার ক্যাম্পেইন বানিয়েছেন / Operator created offer campaign",
      message: `${req.user.name || ""}: ${data.title}` }).catch(() => {});
    res.status(201).json({ success: true, data: created });
  });
  app.patch("/api/admin/notification-campaigns/:id", auth, operatorAllowed, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Campaign not found" });
    const existing: any = await Notification.findOne({ _id: req.params.id, isCampaign: true });
    if (!existing) return res.status(404).json({ success: false, message: "Campaign not found" });
    const { data, error } = cleanCampaign(req.body || {}, existing.toObject());
    if (error || !data) return res.status(400).json({ success: false, message: error });
    const d = await Notification.findByIdAndUpdate(req.params.id, data, { new: true });
    logActivity(req, "notification-campaign-update", `${data.category}: ${data.title}`);
    res.json({ success: true, data: d });
  });
  app.delete("/api/admin/notification-campaigns/:id", auth, operatorAllowed, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Campaign not found" });
    const gone = await Notification.findOneAndDelete({ _id: req.params.id, isCampaign: true });
    if (!gone) return res.status(404).json({ success: false, message: "Campaign not found" });
    logActivity(req, "notification-campaign-delete", gone.title || "");
    res.json({ success: true, message: "Campaign deleted" });
  });
  // Operator screenshot/print attempt detected by admin UI (PrintScreen,
  // Ctrl+P/S, beforeprint, window blur on customer/ledger pages).
  app.post("/api/admin/security/screenshot-attempt", auth, operatorAllowed, async (req, res) => {
    const event = ["printscreen", "print", "save", "blur", "contextmenu", "copy", "devtools"].includes(String(req.body?.event))
      ? String(req.body.event) : "screenshot";
    const path = String(req.body?.path || "").replace(/[^\w/-]/g, "").slice(0, 80);
    // King: operator — only Customers/Ledger/Orders/Marketing protected,
    // other pages free. Admin/manager (2026-12-23, latest): screenshot is
    // normal on EVERY page — never recorded/alerted; even a stale queued
    // report from an old admin client is ignored here.
    const role = req.user?.role;
    if (role !== "operator" || !isOperatorProtectedPath(path))
      return res.json({ success: true, data: { reported: false } });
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
  // JSON { dataUrl } base64 image -> stored in MongoDB (King: Cloudinary
  // bad, 2026-12-23), served from /api/images/:id with immutable cache.
  const IMAGE_MAGIC: Record<string, (b: Buffer) => boolean> = {
    png: b => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
    jpeg: b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    gif: b => b.length > 6 && b.toString("ascii", 0, 4) === "GIF8",
    webp: b => b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP",
  };
  async function uploadImage(dataUrl: any, req?: any): Promise<{ status: number; body: any }> {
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
    const url = await storeImageInMongo(decoded, `image/${kind}`, req, req?.user?._id);
    console.log("image upload: mongo", Math.round(decoded.length / 1024) + "KB");
    return reply(200, { success: true, url, provider: "mongo" });
  }
  app.post("/api/admin/upload/image", ...A, rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
    const r = await uploadImage(req.body?.dataUrl, req); res.status(r.status).json(r.body);
  });
  // King 2026-12-24: product photo auto white-bg + high-scale via existing
  // server Gemini key. Admin+Operator (A includes operator). Returns a
  // processed preview dataUrl only; client chooses processed/original,
  // then saves the chosen one to MongoDB via /upload/image above.
  // Gemini fail/quota -> clear error, client falls back to original.
  // King 2026-12-28: AI Camera tap-e server white-bg model warm kore
  // rakha hoi (asset download + session), jate pic submit-e wait kom lage.
  app.post("/api/admin/product-image/warm", ...A, rateLimit({ windowMs: 60_000, max: 20 }), async (_req, res) => {
    const t0 = Date.now();
    try { await warmWhiteBgModel(); res.json({ success: true, ready: true, ms: Date.now() - t0 }); }
    catch (e: any) { res.status(503).json({ success: false, ready: false, message: String(e?.message || e).slice(0, 160) }); }
  });
  app.post("/api/admin/product-image/enhance", ...A, rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
    // White bg: server RMBG model FIRST (no quota, original pixels,
    // packet text exact), Gemini Nano Banana fallback, honest
    // per-route reasons. Detail read parallel, never blocks image.
    const reasons: string[] = [];
    const [model, ex] = await Promise.all([
      whiteBgWithModel(req.body?.dataUrl).catch((e: any): WhiteBgResult => ({ ok: false, reason: String(e?.message || e) })),
      extractProductDetails(req.body?.dataUrl).catch(() => null),
    ]);
    const details = ex?.ok ? ex.details : null;
    if (model.ok && model.dataUrl)
      return res.json({ success: true, dataUrl: model.dataUrl, provider: model.provider, ms: model.ms, score: model.score, reasons, details });
    if (model.reason) reasons.push(model.reason);
    const r = await enhanceProductImage(req.body?.dataUrl);
    if (!r.ok) {
      reasons.push(r.message || "Gemini fail");
      return res.status(r.status).json({ success: false, code: r.code, message: reasons.join(" | "), reasons, fallback: "original", details });
    }
    res.json({ success: true, dataUrl: r.dataUrl, model: r.model, provider: "gemini", reasons, details });
  });
  // Customer profile picture: MongoDB-stored upload, saved on user.
  app.post("/api/auth/profile/picture", auth, rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
    const r = await uploadImage(req.body?.dataUrl, req);
    if (r.status !== 200) return res.status(r.status).json(r.body);
    req.user.avatar = r.body.url; await req.user.save();
    res.json({ success: true, avatar: r.body.url, provider: r.body.provider, user: publicUser(req.user) });
  });
  app.delete("/api/auth/profile/picture", auth, async (req, res) => {
    req.user.avatar = ""; await req.user.save();
    res.json({ success: true, user: publicUser(req.user) });
  });
  // Admin: Bangla QR setting — upload image (MongoDB-stored),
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
      const r = await uploadImage(req.body.dataUrl, req);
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
    // Audit fix: a partial update must not silently turn omitted methods
    // back ON — omitted keeps its current saved state.
    const current = paymentMethodsView(await Setting.findOne({ key: "paymentMethods" }));
    const methods: Record<string, boolean> = {};
    for (const m of CHECKOUT_PAYMENT_METHODS)
      methods[m] = m in incoming ? incoming[m] !== false : current[m] !== false;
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
  async function uploadAudio(dataUrl: any, req?: any): Promise<{ status: number; body: any }> {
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
    const ct = ({ mpeg: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", mp4: "audio/mp4", webm: "audio/webm" } as any)[kind] || "audio/mpeg";
    const url = await storeImageInMongo(decoded, ct, req, req?.user?._id);
    return reply(200, { success: true, url, provider: "mongo" });
  }
  app.get("/api/admin/settings/alarm-sound", ...A, async (_req, res) => {
    const s: any = await Setting.findOne({ key: "alarmSound" });
    res.json({ success: true, data: alarmView(s) });
  });
  app.post("/api/admin/settings/alarm-sound", auth, managerOnly, async (req, res) => {
    const existing: any = await Setting.findOne({ key: "alarmSound" });
    let url = existing?.alarm?.url || "";
    let name = existing?.alarm?.name || "";
    let provider: string | undefined;
    if (req.body?.dataUrl) {
      const r = await uploadAudio(req.body.dataUrl, req);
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
  app.delete("/api/admin/settings/alarm-sound", auth, managerOnly, async (req, res) => {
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
  // Plain backup download is closed — encrypted POST only (below).
  app.get("/api/admin/backup", auth, superAdmin, async (_req, res) =>
    res.status(400).json({ success: false, code: "ENCRYPTED_BACKUP_REQUIRED",
      message: "Use encrypted backup download with a backup password / ব্যাকআপ পাসওয়ার্ড দিয়ে এনক্রিপ্টেড ব্যাকআপ ডাউনলোড করুন" }));
  app.post("/api/admin/backup", auth, superAdmin, async (req, res) => {
    const currentPassword = String(req.body?.currentPassword || "");
    const backupPassword = String(req.body?.backupPassword || "");
    if (!currentPassword || !(await verifyPassword(currentPassword, req.user.passwordHash || "")))
      return res.status(400).json({ success: false,
        message: "Current admin password required / বর্তমান অ্যাডমিন পাসওয়ার্ড লাগবে" });
    if (backupPassword.length < 10)
      return res.status(400).json({ success: false,
        message: "Backup password must be at least 10 characters — you must remember it, it cannot be recovered / ব্যাকআপ পাসওয়ার্ড কমপক্ষে ১০ অক্ষর — মনে রাখতে হবে, ফেরত পাওয়া যাবে না" });
    const [users, categories, brands, products, orders, coupons, suppliers, inventory, reviews, returns, settings, storedImages] =
      await Promise.all([
        User.find().select("-passwordHash -googleId -security").lean(),
        Category.find().lean(), Brand.find().lean(), Product.find().lean(),
        Order.find().lean(), Coupon.find().lean(), Supplier.find().lean(),
        InventoryTx.find().lean(), Review.find().lean(), ReturnRequest.find().lean(),
        Setting.find().select("-vapidPrivateKey").lean(),
        StoredImage.find().lean(),
      ]);
    // Audit 2026-12-24: backup must carry the MongoDB pictures too,
    // base64 inside the encrypted file, with a manifest for restore.
    const images = (storedImages as any[]).map((im: any) => ({
      _id: String(im._id), contentType: im.contentType, size: im.size,
      sha256: im.sha256, createdAt: im.createdAt,
      dataBase64: Buffer.isBuffer(im.data) ? im.data.toString("base64")
        : Buffer.from(im.data?.buffer || im.data || []).toString("base64"),
    }));
    const data = { users, categories, brands, products, orders, coupons, suppliers, inventory, reviews, returns, settings, images };
    const counts = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, (v as any[]).length]));
    const stamp = fmtDateOnly(new Date()); // DD-MM-YY Dhaka (King)
    const plain = JSON.stringify({ version: 2, shop: "Firoza Super Shop",
      generatedAt: new Date().toISOString(), counts, data });
    const envelope = { ...encryptBackup(plain, backupPassword),
      shop: "Firoza Super Shop", generatedAt: new Date().toISOString(), counts,
      warning: "Encrypted backup. Anyone who copies this file (pendrive/USB/phone) cannot read it without the backup password. Never share the file or password. / এনক্রিপ্টেড ব্যাকআপ — পেনড্রাইভে কপি হলেও ব্যাকআপ পাসওয়ার্ড ছাড়া পড়া যাবে না। ফাইল বা পাসওয়ার্ড কারো কাছে পাঠাবেন না।" };
    // Security audit: activity + security event + admin email with
    // account, device/model, IP, OS/browser, approx location, time.
    const ctx = requestContext(req);
    logActivity(req, "backup-download",
      `Encrypted backup by ${req.user.name || ""} (${req.user.email || ""}) IP ${ctx.ip} ${ctx.deviceModel || ctx.device}`);
    await recordSecurityEvent(req.user, "database-backup-downloaded", "high", ctx,
      `counts ${JSON.stringify(counts)}`);
    await Notification.create({ audience: "admin", adminOnly: true, category: "security",
      recipientRoles: ["admin", "manager"], type: "backup-download",
      title: "🗄 ডেটাবেস ব্যাকআপ ডাউনলোড হয়েছে / Database backup downloaded",
      message: `${req.user.name || ""} (${req.user.email || ""}) • ${dhakaTime(ctx.at)} • IP ${ctx.ip || "Unknown"} • ${ctx.deviceModel || ctx.device} • ${ctx.location}` })
      .catch(() => {});
    const auditLines = [
      "A database backup was downloaded from Firoza Super Shop admin panel.",
      `Account: ${req.user.name || ""} (${req.user.email || ""}, role ${req.user.role})`,
      ...contextLines(ctx),
      `Records: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(", ")}`,
      "The file is encrypted with a backup password chosen at download.",
      "WARNING: if this file is copied to a pendrive/USB/phone, it still cannot be read without the backup password — but never share the file or the password with anyone.",
      "If this was not you, change the admin password immediately and check Security settings.",
    ];
    const recipients = [...new Set([req.user.email,
      ...(await adminEmails().catch(() => [] as string[]))].filter(Boolean))];
    await Promise.allSettled(recipients.map(to => sendMail(to,
      "🗄 Database backup downloaded — security audit / Firoza Super Shop",
      `<div style="font-family:Arial,sans-serif;padding:20px;max-width:560px;margin:auto"><h2 style="color:#b91c1c">🗄 Database backup downloaded</h2>${auditLines.map(l => `<p style="margin:6px 0">${esc(l)}</p>`).join("")}</div>`,
      auditLines.join("\n"), { type: "backup-audit" })));
    res.setHeader("Content-Disposition", `attachment; filename="firoza-backup-${stamp}.encrypted.json"`);
    res.json({ success: true, backup: envelope });
  });

  // ---------- FAKE TEST DATA CLEANUP (King authorized 2026-12-24) ----------
  // Exact fake/test orders King listed; Md Adnan (real) is never touched.
  // Super-admin + current password + typed confirm. Stock/coupon/ledger
  // side effects reversed; counts reported before/after.
  const FAKE_ORDER_NUMBERS = ["FSS-MXXL8KB8507", "FSS-MXXBVQZW638", "FSS-MXX9GG93311",
    "FSS-MXX6PFDM512", "FSS-MXX6LX8P869", "FSS-MXX43G17524", "FSS-MXX1ZACB674",
    "FSS-MXWUZY44707", "FSS-MXWS7VGF755", "FSS-MXWSKU23991"];
  const FAKE_CUSTOMER_NAMES = ["Chiki", "Jsjd", "Demo Customer", "Muntasir",
    "Kdmdmm", "Md jddjdj", "Jssnns", "Jdjd", "Verified Shop"];
  app.post("/api/admin/cleanup/fake-test-data", auth, superAdmin, async (req, res) => {
    if (String(req.body?.confirm || "") !== "DELETE FAKE")
      return res.status(400).json({ success: false, message: "Type DELETE FAKE to confirm" });
    if (!(await verifyPassword(String(req.body?.currentPassword || ""), req.user.passwordHash || "")))
      return res.status(400).json({ success: false, message: "Current admin password required / বর্তমান অ্যাডমিন পাসওয়ার্ড লাগবে" });
    const orders: any[] = await Order.find({ orderNumber: { $in: FAKE_ORDER_NUMBERS } });
    const adnanBefore = await User.countDocuments({ name: /adnan/i, role: "customer" });
    let stockReleased = 0, couponsReleased = 0;
    for (const o of orders) {
      if (o.stockReserved) {
        const rel = await Order.updateOne({ _id: o._id, stockReserved: true }, { $set: { stockReserved: false } });
        if (rel.modifiedCount) for (const i of o.items || []) {
          if (!i.product) continue;
          await Product.findByIdAndUpdate(i.product, { $inc: { reservedStock: -i.quantity } });
          stockReleased += i.quantity;
        }
      }
      if (o.couponCode && !o.couponReleased) {
        await Coupon.updateOne({ code: o.couponCode, usedCount: { $gt: 0 } },
          { $inc: { usedCount: -1 }, $pull: { usedBy: o.user, usedByPhones: o.guestPhone } }).catch(() => {});
        couponsReleased++;
      }
      await Review.deleteMany({ order: o._id }).catch(() => {});
      await ReturnRequest.deleteMany({ order: o._id }).catch(() => {});
      await Notification.deleteMany({ order: o._id }).catch(() => {});
    }
    const deletedOrders = (await Order.deleteMany({ orderNumber: { $in: FAKE_ORDER_NUMBERS } })).deletedCount;
    // Fake customer accounts only when no orders remain for them.
    let deletedCustomers = 0;
    const candidates: any[] = await User.find({ role: "customer",
      $or: [{ name: { $in: FAKE_CUSTOMER_NAMES } }, { email: "reserved-probe@example.com" }] });
    for (const u of candidates) {
      if (/adnan/i.test(u.name || "")) continue;
      if (await Order.countDocuments({ user: u._id })) continue;
      await u.deleteOne(); deletedCustomers++;
    }
    const adnanAfter = await User.countDocuments({ name: /adnan/i, role: "customer" });
    logActivity(req, "fake-cleanup",
      `orders=${deletedOrders} customers=${deletedCustomers} stockReleased=${stockReleased}`);
    res.json({ success: true, data: { foundOrders: orders.length, deletedOrders,
      deletedCustomers, stockReleased, couponsReleased,
      mdAdnanKept: adnanAfter >= adnanBefore && adnanBefore > 0, adnanCount: adnanAfter } });
  });

  // ---------- IMAGE GC (orphan MongoDB pictures) ----------
  app.post("/api/admin/images/gc", auth, superAdmin, async (req, res) => {
    const dryRun = req.body?.dryRun !== false;
    const ageDays = Math.max(7, Math.min(365, Number(req.body?.ageDays) || 30));
    const cutoff = new Date(Date.now() - ageDays * 86400_000);
    const [products, users, brands, categories, settings, reviews, returns] = await Promise.all([
      Product.find().select("images").lean(), User.find().select("avatar").lean(),
      Brand.find().select("logo").lean(), Category.find().select("image").lean(),
      Setting.find().lean(), Review.find().select("images").lean(),
      ReturnRequest.find().select("images").lean(),
    ]);
    const referenced = new Set<string>();
    const scan = (v: any) => {
      const text = JSON.stringify(v || "");
      for (const m of text.matchAll(/\/api\/images\/([a-f0-9]{24})/g)) referenced.add(m[1]);
    };
    [products, users, brands, categories, settings, reviews, returns].forEach(scan);
    const orphans: any[] = (await StoredImage.find({ createdAt: { $lte: cutoff } })
      .select("_id size createdAt").lean())
      .filter((im: any) => !referenced.has(String(im._id)));
    const bytes = orphans.reduce((a, im) => a + Number(im.size || 0), 0);
    let deleted = 0;
    if (!dryRun && orphans.length)
      deleted = (await StoredImage.deleteMany({ _id: { $in: orphans.map(o => o._id) } })).deletedCount;
    logActivity(req, "image-gc", `dryRun=${dryRun} orphans=${orphans.length} deleted=${deleted}`);
    res.json({ success: true, data: { dryRun, ageDays, referenced: referenced.size,
      orphans: orphans.length, orphanBytes: bytes, deleted } });
  });

  // ---------- ADMIN REMINDERS ----------
  const reminderSchema = z.object({
    title: z.string().trim().min(1, "Title required").max(120),
    message: z.string().trim().max(500).optional().default(""),
    intervalMinutes: z.number().int().min(1).max(525600).optional(),
    intervalValue: z.number().int().min(1).max(10080).optional(),
    intervalUnit: z.enum(["minutes", "hours"]).optional(),
    // King 2026-12-29 alarm clock: protidin ei time e bajbe (Asia/Dhaka).
    clockTime: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/).optional().or(z.literal("")),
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
    const intervalMinutes = d.clockTime ? 1440
      : d.intervalMinutes || (d.intervalValue ? d.intervalValue * (d.intervalUnit === "hours" ? 60 : 1) : 60);
    const reminder = await Reminder.create({
      title: d.title, message: d.message, isActive: d.isActive,
      clockTime: d.clockTime || "", intervalMinutes,
      nextAt: d.clockTime ? nextClockAt(d.clockTime) : d.nextAt || new Date(Date.now() + intervalMinutes * 60_000),
    });
    res.status(201).json({ success: true, data: reminder });
  });
  app.patch("/api/admin/reminders/:id", ...A, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Reminder not found" });
    const parsed = reminderPatchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0].message });
    const existing: any = await Reminder.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: "Reminder not found" });
    const update: any = { ...parsed.data };
    // King: off->on korle purano due time e sathe sathe bajbe na; nextAt notun.
    if (update.isActive === true && existing.isActive === false && !update.nextAt) {
      const clock = update.clockTime ?? existing.clockTime;
      update.nextAt = clock ? nextClockAt(clock) : new Date(Date.now() + (existing.intervalMinutes || 60) * 60_000);
    }
    const reminder = await Reminder.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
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
    const found: any = await Reminder.findById(req.params.id);
    if (!found) return res.status(404).json({ success: false, message: "Reminder not found" });
    if (found.isActive === false) return res.status(409).json({ success: false, message: "Reminder is off" });
    const now = new Date();
    // Claim by advancing nextAt first (same as the scheduler): a double
    // tap / racing scheduler tick cannot fire the same reminder twice.
    const reminder: any = await Reminder.findOneAndUpdate(
      { _id: found._id, nextAt: found.nextAt },
      { $set: { lastFiredAt: now, nextAt: found.clockTime ? nextClockAt(found.clockTime, now) : new Date(now.getTime() + found.intervalMinutes * 60_000) } },
      { new: true });
    if (!reminder)
      return res.status(409).json({ success: false, message: "Reminder already fired — please refresh" });
    const notification = await Notification.create({
      audience: "admin", title: reminder.title, message: reminder.message, type: "reminder", category: "reminder", link: "/reminders",
    });
    // King: reminder also on WhatsApp + push.
    await alertAdminEverywhere("reminder", `⏰ ${reminder.title}`, reminder.message || "রিমাইন্ডার", "/reminders");
    res.json({ success: true, data: reminder, notification });
  });
  app.get("/api/admin/stats", auth, adminOnly, blockOperator("Dashboard"), async (req, res) => {
    // Audit fix: bound days 1..365; Refunded/Cancelled excluded from
    // revenue/COGS/sales/payment figures (refunds reported separately).
    const days = Math.min(365, Math.max(1, Math.floor(Number(req.query.days) || 30)));
    const since = new Date(Date.now() - days * 86400_000);
    const allOrders: any[] = await Order.find({ createdAt: { $gte: since } });
    const isRefunded = (o: any) => o.status === "Refunded" || o.paymentStatus === "Refunded";
    const orders = allOrders.filter(o => o.status !== "Cancelled" && !isRefunded(o));
    const revenue = orders.reduce((s, o) => s + o.total, 0);
    const cogs = orders.reduce((s, o) => s + o.items.reduce((x: number, i: any) => x + (i.purchasePrice || 0) * i.quantity, 0), 0);
    const refunds = allOrders.filter(isRefunded).reduce((s, o) => s + o.total, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayOrders = orders.filter(o => o.createdAt >= today);
    const products: any[] = await Product.find();
    const salesByDay: Record<string, number> = {};
    orders.forEach(o => { const d = o.createdAt.toISOString().slice(0, 10); salesByDay[d] = (salesByDay[d] || 0) + o.total; });
    const categorySales = await Order.aggregate([
      { $match: { createdAt: { $gte: since }, status: { $nin: ["Cancelled", "Refunded"] }, paymentStatus: { $ne: "Refunded" } } },
      { $unwind: "$items" },
      { $lookup: { from: "products", localField: "items.product", foreignField: "_id", as: "p" } },
      { $unwind: "$p" },
      { $lookup: { from: "categories", localField: "p.category", foreignField: "_id", as: "c" } },
      { $unwind: "$c" },
      { $group: { _id: "$c.name", sales: { $sum: { $multiply: ["$items.price", "$items.quantity"] } }, qty: { $sum: "$items.quantity" } } },
      { $sort: { sales: -1 } },
    ]);
    const paymentDist = await Order.aggregate([
      { $match: { createdAt: { $gte: since }, status: { $nin: ["Cancelled", "Refunded"] }, paymentStatus: { $ne: "Refunded" } } },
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
          const unpaid = orders.filter(o => ["Unpaid", "Pending", "Failed"].includes(o.paymentStatus)).reduce((a, o) => a + paymentAmounts(o).dueAmount, 0);
          const total = paid + due + unpaid;
          const pct = (v: number) => total ? Math.round(v / total * 1000) / 10 : 0;
          return { total, paid, due, unpaid, paidPercent: pct(paid), duePercent: pct(due), unpaidPercent: pct(unpaid),
            paidOrders: orders.filter(o => o.paymentStatus === "Paid").length,
            dueOrders: orders.filter(o => o.paymentStatus === "Due").length,
            unpaidOrders: orders.filter(o => ["Unpaid", "Pending", "Failed"].includes(o.paymentStatus)).length };
        })(),
      },
    });
  });

  // Whitelist + validate product writes (create was raw mass-assignment:
  // _id, negative purchasePrice, unbounded images/tags all went to Mongo).
  const PRODUCT_FIELDS = ["name","description","category","brand","images","unit","packageSize","purchasePrice","price","discountPrice","physicalStock","lowStockThreshold","sku","barcode","tags","isImported","isFlashSale","isBestSeller","isActive"];
  // Operator product view: purchasePrice (cost) never leaves the server.
  const adminProductView = (req: Request, p: any, extra: any = {}) => {
    const obj = { ...(p?.toObject ? p.toObject() : p), ...extra };
    if (req.user?.role === "operator") delete obj.purchasePrice;
    return obj;
  };
  const cleanProduct = (body: any, base: any = {}, ignorePurchasePrice = false): { data?: any; error?: string } => {
    const b: any = {};
    for (const k of PRODUCT_FIELDS) if (k in (body || {})) b[k] = body[k];
    // Operator writes IGNORE purchasePrice entirely: it is neither stored
    // (create keeps the 0 default, patch keeps the admin-set cost) nor
    // validated, so a stale operator form echoing a value — even an
    // invalid one — cannot change or block the save.
    if (ignorePurchasePrice) delete b.purchasePrice;
    const merged = { ...base, ...b };
    if (typeof merged.name !== "string" || merged.name.trim().length < 2 || merged.name.trim().length > 200)
      return { error: "Name 2-200 characters required" };
    if (b.name !== undefined) b.name = b.name.trim();
    if (!mongoose.isValidObjectId(merged.category)) return { error: "Valid category required" };
    // AI Camera may send a brand NAME not yet in DB; resolved to an
    // ObjectId (find-or-create) in create/patch below.
    if (merged.brand && !mongoose.isValidObjectId(merged.brand)
      && (typeof merged.brand !== "string" || merged.brand.trim().length < 1 || merged.brand.trim().length > 80))
      return { error: "Invalid brand" };
    if (b.brand === "") b.brand = undefined;
    if (typeof b.sku === "string" && !b.sku.trim()) b.sku = undefined;
    if (typeof b.barcode === "string" && !b.barcode.trim()) b.barcode = undefined;
    const price = Number(merged.price);
    if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) return { error: "Valid price required" };
    if (b.price !== undefined) b.price = price;
    if (merged.discountPrice !== undefined && merged.discountPrice !== null && merged.discountPrice !== "") {
      const d = Number(merged.discountPrice);
      if (!Number.isFinite(d) || d < 0 || d > price) return { error: "Discount price must be between 0 and price" };
      if (b.discountPrice !== undefined) b.discountPrice = d;
    }
    for (const k of ignorePurchasePrice ? [] : ["purchasePrice"]) {
      if (merged[k] !== undefined) {
        const v = Number(merged[k]);
        if (!Number.isFinite(v) || v < 0 || v > 10_000_000) return { error: `Invalid ${k}` };
        if (b[k] !== undefined) b[k] = v;
      }
    }
    for (const k of ["physicalStock", "lowStockThreshold"]) {
      if (merged[k] !== undefined) {
        const v = Number(merged[k]);
        if (!Number.isInteger(v) || v < 0 || v > 1_000_000) return { error: `Invalid ${k}` };
        if (b[k] !== undefined) b[k] = v;
      }
    }
    // King rule (2026-12-23): product upload MUST include a pic.
    // Create needs at least one image and an edit cannot remove the
    // last image. The admin/operator form always sends images, so
    // editing a legacy no-pic product there also requires adding one;
    // a partial API patch that does not touch images (e.g. price) and
    // separate stock adjustments stay possible for legacy rows.
    const isCreate = !base || !base._id;
    if (isCreate || b.images !== undefined) {
      const mergedImages = merged.images;
      if (!Array.isArray(mergedImages) || mergedImages.length === 0
        || mergedImages.every((x: any) => typeof x !== "string" || !x.trim()))
        return { error: "Product image required — ছবি ছাড়া product save হবে না / A product picture is required" };
      if (mergedImages.length > 10
        || mergedImages.some((x: any) => typeof x !== "string" || !x.trim() || x.length > 6_000_000))
        return { error: "Invalid images (max 10)" };
      if (b.images !== undefined) b.images = b.images.map((x: string) => x.trim());
    }
    if (b.tags !== undefined) {
      if (!Array.isArray(b.tags) || b.tags.length > 30
        || b.tags.some((x: any) => typeof x !== "string" || x.length > 60))
        return { error: "Invalid tags (max 30)" };
    }
    for (const [k, max] of [["description", 5000], ["unit", 30], ["packageSize", 60], ["sku", 60], ["barcode", 60]] as const)
      if (b[k] !== undefined) {
        if (typeof b[k] !== "string" || b[k].length > max) return { error: `Invalid ${k}` };
        b[k] = b[k].trim();
      }
    for (const k of ["isImported", "isFlashSale", "isBestSeller", "isActive"])
      if (b[k] !== undefined) b[k] = b[k] === true;
    return { data: b };
  };

  app.get("/api/admin/products", ...A, async (req, res) => {
    const q: any = {};
    const adminSearch = String(req.query.search || "").slice(0, 80);
    if (adminSearch) {
      // Same typed-search synonyms as the customer catalog (dim/ডিম -> egg):
      // match the typed phrase OR its expanded catalogue phrase.
      const phrases = [...new Set([adminSearch, expandedSearchPhrase(adminSearch)].filter(Boolean))];
      q.$or = phrases.flatMap((p) => {
        const rx = { $regex: escapeRegex(p), $options: "i" };
        return [{ name: rx }, { sku: rx }, { barcode: rx }, { tags: rx }];
      });
    }
    // Default = latest 200 exactly as before (existing panels filter
    // locally); ?page=&limit= (max 200/page) reaches older products and
    // pagination metadata says whether more exist.
    // King search-speed: lean rows + category/brand joined from parallel
    // taxonomy queries in the SAME round-trip (populate added a stage).
    const { page, limit } = parsePagination(req.query, 200, 200);
    const [total, data, cats, brands]: any[] = await Promise.all([
      Product.countDocuments(q),
      Product.find(q).sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit).limit(limit).lean(),
      Category.find({}).select("name slug").lean(),
      Brand.find({}).select("name slug").lean(),
    ]);
    const catById = new Map<string, any>(cats.map((c: any) => [String(c._id), c]));
    const brandById = new Map<string, any>(brands.map((b: any) => [String(b._id), b]));
    for (const prod of data) {
      prod.category = catById.get(String(prod.category)) || prod.category;
      prod.brand = prod.brand ? (brandById.get(String(prod.brand)) || null) : null;
    }
    // Typed search: relevance first within the returned page (default page
    // is 200, above the whole catalogue), newest as tiebreaker.
    if (adminSearch) data.sort((a: any, b: any) =>
      catalogSearchScore(b, adminSearch) - catalogSearchScore(a, adminSearch)
      || +new Date(b.createdAt || 0) - +new Date(a.createdAt || 0));
    res.json({ success: true,
      data: data.map((p: any) => adminProductView(req, p, { availableStock: availableStock(p) })),
      pagination: paginationMeta(page, limit, total) });
  });
  const resolveBrandName = async (b: any) => {
    if (b.brand && !mongoose.isValidObjectId(b.brand)) {
      const name = String(b.brand).trim();
      const slug = slugify(name) || "brand-" + crypto.randomBytes(3).toString("hex");
      const brand: any = await Brand.findOneAndUpdate({ slug },
        { $set: { isActive: true }, $setOnInsert: { name, slug } },
        { upsert: true, new: true });
      b.brand = brand._id;
    }
  };
  app.post("/api/admin/products", ...A, async (req, res) => {
    const { data: b, error } = cleanProduct(req.body || {}, {}, req.user.role === "operator");
    if (error || !b) return res.status(400).json({ success: false, message: error || "Invalid product" });
    if (!(await Category.exists({ _id: b.category })))
      return res.status(400).json({ success: false, message: "Category পাওয়া যায়নি — সঠিক category বাছুন / Category not found" });
    await resolveBrandName(b);
    if (b.brand && !(await Brand.exists({ _id: b.brand })))
      return res.status(400).json({ success: false, message: "Brand পাওয়া যায়নি — সঠিক brand বাছুন / Brand not found" });
    b.slug = slugify(b.name) + "-" + crypto.randomBytes(3).toString("hex");
    const p: any = await Product.create(b);
    logActivity(req, "product-create", p.name);
    await notifyOperatorActivity(req, "product-create", p.name, "/products");
    if (b.physicalStock) await InventoryTx.create({ product: p._id, type: "StockIn", quantity: b.physicalStock, by: req.user._id });
    if (p.isActive !== false)
      await notifyCustomers(
        `🆕 নতুন প্রোডাক্ট: ${p.name} / 🆕 New product: ${p.name}`,
        `${p.name} এখন Firoza Super Shop-এ পাওয়া যাচ্ছে মাত্র ৳${effectivePrice(p)} দামে! / ${p.name} is now available at Firoza Super Shop for only ৳${effectivePrice(p)}!`,
        "new-product", { category: "products", link: `/product/${p.slug || p._id}`,
          image: (p.images || [])[0], price: effectivePrice(p),
          oldPrice: p.discountPrice && p.discountPrice < p.price ? p.price : undefined,
          discountPercent: p.discountPrice && p.discountPrice < p.price
            ? Math.round((1 - p.discountPrice / p.price) * 100) : undefined,
          dedupeKey: `product:${p._id}` });
    res.status(201).json({ success: true, data: adminProductView(req, p) });
  });
  app.patch("/api/admin/products/:id", ...A, async (req, res) => {
    const before: any = mongoose.isValidObjectId(req.params.id) ? await Product.findById(req.params.id) : null;
    if (!before) return res.status(404).json({ success: false, message: "Product not found" });
    const { data: patch, error } = cleanProduct(req.body || {}, before.toObject(), req.user.role === "operator");
    if (error || !patch) return res.status(400).json({ success: false, message: error || "Invalid product" });
    if (patch.category && !(await Category.exists({ _id: patch.category })))
      return res.status(400).json({ success: false, message: "Category পাওয়া যায়নি / Category not found" });
    await resolveBrandName(patch);
    if (patch.brand && !(await Brand.exists({ _id: patch.brand })))
      return res.status(400).json({ success: false, message: "Brand পাওয়া যায়নি / Brand not found" });
    if (patch.physicalStock !== undefined) patch.physicalStock = Math.max(Number(before.reservedStock || 0), patch.physicalStock);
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
          "offer", { category: "offers", link: `/product/${p.slug || p._id}`,
            image: (p.images || [])[0], price: nowPrice, oldPrice: beforePrice,
            discountPercent: beforePrice > 0 ? Math.round((1 - nowPrice / beforePrice) * 100) : undefined,
            dedupeKey: `offer:${p._id}:${nowPrice}` });
      }
    }
    res.json({ success: true, data: adminProductView(req, p) });
  });
  app.delete("/api/admin/products/:id", auth, adminOrOperator, async (req, res) => {
    const gone: any = await Product.findByIdAndUpdate(req.params.id, { isActive: false });
    logActivity(req, "product-deactivate", gone?.name || req.params.id);
    res.json({ success: true, message: "Product deactivated" });
  });
  app.post("/api/admin/products/:id/stock", ...A, async (req, res) => {
    const { type } = req.body || {};
    const rawQty = Number(req.body?.quantity);
    const note = typeof (req.body?.reason ?? req.body?.note) === "string" ? String(req.body?.reason ?? req.body?.note).trim().slice(0, 300) : undefined;
    if (!Number.isInteger(rawQty) || rawQty === 0 || Math.abs(rawQty) > 1_000_000)
      return res.status(400).json({ success: false, message: "Quantity must be a non-zero whole number" });
    const qty = Math.abs(rawQty);
    const inc: any = {};
    if (type === "StockIn") inc.physicalStock = qty;
    else if (type === "StockOut") inc.physicalStock = -qty;
    else if (type === "Damaged") { inc.physicalStock = -qty; inc.damagedStock = qty; }
    else if (type === "Adjustment") inc.physicalStock = rawQty;
    else return res.status(400).json({ success: false, message: "Invalid stock type" });
    if (!mongoose.isValidObjectId(req.params.id))
      return res.status(404).json({ success: false, message: "Product not found" });
    // Atomic guard: physical stock can never drop below reserved stock,
    // even when two staff adjust/check out at the same moment. The old
    // clamp-after-write could also resurrect stock another write removed.
    const filter: any = { _id: req.params.id };
    if (inc.physicalStock < 0)
      filter.$expr = { $gte: [{ $add: ["$physicalStock", inc.physicalStock] }, "$reservedStock"] };
    const p: any = await Product.findOneAndUpdate(filter, { $inc: inc }, { new: true });
    if (!p) {
      const exists = await Product.exists({ _id: req.params.id });
      return res.status(exists ? 400 : 404).json({ success: false,
        message: exists ? "Reserved stock-এর নিচে নামানো যাবে না / Cannot go below reserved stock" : "Product not found" });
    }
    await InventoryTx.create({ product: p._id, type, quantity: qty, note, by: req.user._id });
    logActivity(req, "stock-change", `${p.name}: ${type} ${qty}`);
    await notifyOperatorActivity(req, "stock-change", `${p.name}: ${type} ${qty}`, "/products");
    await notifyStockLevel(p._id);
    res.json({ success: true, data: adminProductView(req, p, { availableStock: availableStock(p) }) });
  });
  app.get("/api/admin/inventory", ...A, async (_req, res) => {
    const data = await InventoryTx.find().populate("product", "name sku").sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, data });
  });

  // Coupon writes: whitelist + validate against the EFFECTIVE discount
  // type. Patching only discountValue on a percent coupon used to clamp
  // against the fixed cap, allowing e.g. 500% (capped at free order).
  const cleanCoupon = (body: any, base: any = {}): { data?: any; error?: string } => {
    const fields = ["code","discountType","discountValue","minOrder","maxDiscount","expiresAt","usageLimit","isSpecial","isActive","products","isVisible"];
    const b: any = {};
    for (const k of fields) if (k in (body || {})) b[k] = body[k];
    const merged = { ...base, ...b };
    if (typeof merged.code !== "string" || !/^[A-Za-z0-9_-]{3,30}$/.test(merged.code.trim()))
      return { error: "Coupon code 3-30 letters/numbers required" };
    if (b.code !== undefined) b.code = b.code.trim().toUpperCase();
    const type = merged.discountType || "percent";
    if (!["percent", "fixed"].includes(type)) return { error: "Invalid discount type" };
    const value = Number(merged.discountValue);
    if (!Number.isFinite(value) || value <= 0 || value > (type === "percent" ? 100 : 1_000_000))
      return { error: type === "percent" ? "Percent discount must be 1-100" : "Invalid discount value" };
    if (b.discountValue !== undefined) b.discountValue = value;
    for (const k of ["minOrder", "maxDiscount"]) {
      if (merged[k] !== undefined && merged[k] !== null && merged[k] !== "") {
        const v = Number(merged[k]);
        if (!Number.isFinite(v) || v < 0 || v > 10_000_000) return { error: `Invalid ${k}` };
        if (b[k] !== undefined) b[k] = v;
      } else if (b[k] === "") b[k] = undefined;
    }
    if (merged.usageLimit !== undefined && merged.usageLimit !== null && merged.usageLimit !== "") {
      const v = Number(merged.usageLimit);
      if (!Number.isInteger(v) || v < 0 || v > 1_000_000) return { error: "Invalid usage limit" };
      if (b.usageLimit !== undefined) b.usageLimit = v;
    } else if (b.usageLimit === "") b.usageLimit = undefined;
    if (b.expiresAt !== undefined && b.expiresAt !== null && b.expiresAt !== "") {
      const d = new Date(b.expiresAt);
      if (isNaN(d.getTime())) return { error: "Invalid expiry date" };
      b.expiresAt = d;
    } else if (b.expiresAt === "") b.expiresAt = undefined;
    for (const k of ["isSpecial", "isActive", "isVisible"])
      if (b[k] !== undefined) b[k] = b[k] === true;
    if (b.products !== undefined) {
      if (!Array.isArray(b.products)) return { error: "Invalid products" };
      b.products = [...new Set(b.products.map(String).filter((x: string) => mongoose.isValidObjectId(x)))].slice(0, 100);
      // King: admin adds product coupon -> customer sees it and click applies.
      // Saving with products publishes it (active+visible); the toggle
      // buttons PATCH without products, so deliberate off/hide still works.
      if (b.products.length) { b.isVisible = true; b.isActive = true; }
    }
    return { data: b };
  };
  // King: same product maximum 1 coupon; already-discounted product gets no coupon.
  async function validateCouponProducts(b: any, excludeId?: string) {
    if (!Array.isArray(b.products) || !b.products.length) return;
    const prods: any[] = await Product.find({ _id: { $in: b.products } }).select("name price discountPrice").lean();
    if (prods.length !== b.products.length)
      throw Object.assign(new Error("কুপনের কোনো পণ্য পাওয়া যায়নি / A coupon product was not found"), { status: 400 });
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
  // Whitelists for the generic admin CRUD (was raw mass-assignment incl. _id).
  const CRUD_FIELDS: Record<string, string[]> = {
    categories: ["name","slug","image","icon","sortOrder","isActive","parent"],
    brands: ["name","slug","logo","isActive"],
    suppliers: ["name","contactPerson","phone","email","address","outstanding"],
  };
  const cleanCrud = (path: string, body: any, base: any = {}): { data?: any; error?: string } => {
    const b: any = {};
    for (const k of CRUD_FIELDS[path]) if (k in (body || {})) b[k] = body[k];
    const merged = { ...base, ...b };
    if (typeof merged.name !== "string" || merged.name.trim().length < 1 || merged.name.trim().length > 120)
      return { error: "Name required (max 120 characters)" };
    if (b.name !== undefined) b.name = b.name.trim();
    for (const [k, max] of [["slug",80],["image",6_000_000],["icon",20],["logo",6_000_000],
      ["contactPerson",80],["phone",20],["email",120],["address",300]] as const)
      if (b[k] !== undefined) {
        if (typeof b[k] !== "string" || b[k].length > max) return { error: `Invalid ${k}` };
        b[k] = b[k].trim();
      }
    if (b.slug !== undefined && b.slug && !/^[a-z0-9-]+$/.test(b.slug)) return { error: "Invalid slug" };
    // King: brand logo picture — uploaded Mongo image (/api/images/...),
    // a built-in /brands file, or an https link; "" removes it (official/
    // auto logo shows again). Never a data: blob or script URL in the DB.
    if (path === "brands" && b.logo !== undefined && b.logo !== "" &&
        !/^(https?:\/\/[^\s]+\/api\/images\/[a-f0-9]{24}|https:\/\/[^\s]+|\/api\/images\/[a-f0-9]{24}|\/brands\/[a-z0-9-]+\.svg(\?v=\d+)?)$/i.test(b.logo))
      return { error: "Invalid brand logo — upload a picture or use an https image link / সঠিক লোগো ছবি দিন" };
    if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) return { error: "Invalid email" };
    if (b.sortOrder !== undefined) {
      const v = Number(b.sortOrder);
      if (!Number.isFinite(v) || Math.abs(v) > 100_000) return { error: "Invalid sortOrder" };
      b.sortOrder = v;
    }
    if (b.outstanding !== undefined) {
      const v = Number(b.outstanding);
      if (!Number.isFinite(v) || v < 0 || v > 100_000_000) return { error: "Invalid outstanding" };
      b.outstanding = v;
    }
    if (b.parent !== undefined && b.parent !== null && b.parent !== "" && !mongoose.isValidObjectId(b.parent))
      return { error: "Invalid parent category" };
    if (b.parent === "") b.parent = null;
    if (b.isActive !== undefined) b.isActive = b.isActive === true;
    return { data: b };
  };
  // Visible, active, unexpired coupon = published offer. Hidden/special
  // coupons are code-only for special customers: never broadcast.
  const notifyCouponOffer = async (c: any) => {
    if (!c || c.isVisible !== true || c.isActive === false) return;
    if (c.expiresAt && new Date(c.expiresAt) <= new Date()) return;
    const off = c.discountType === "percent" ? `${c.discountValue}%` : `৳${c.discountValue}`;
    await notifyCustomers(
      `🔥 অফার: ${c.code} কোডে ${off} ছাড় / 🔥 Offer: ${off} off with code ${c.code}`,
      `${c.code} কোড ব্যবহার করুন${c.expiresAt ? ` — মেয়াদ ${fmtDateOnly(c.expiresAt)}` : ""} / Use code ${c.code}${c.expiresAt ? ` — valid until ${fmtDateOnly(c.expiresAt)}` : ""}`,
      "offer", { category: "offers", link: "/shop",
        discountPercent: c.discountType === "percent" ? c.discountValue : undefined,
        expiresAt: c.expiresAt || undefined,
        dedupeKey: `coupon:${c._id}:${c.code}:${c.discountType}:${c.discountValue}` });
  };
  app.get("/api/admin/coupons", ...A, blockOperator("Coupon"), async (_req, res) =>
    res.json({ success: true, data: await Coupon.find().populate("products", "name price discountPrice").sort({ createdAt: -1 }) }));
  for (const [path, Model] of [["categories", Category], ["brands", Brand], ["coupons", Coupon], ["suppliers", Supplier]] as const) {
    const guard = path === "suppliers" ? [auth, managerOnly] : A;
    if (path !== "coupons")
      app.get(`/api/admin/${path}`, ...guard, async (_req, res) => res.json({ success: true, data: await (Model as any).find().sort({ createdAt: -1 }) }));
    app.post(`/api/admin/${path}`, ...guard, ...(path === "coupons" ? [blockOperator("Coupon")] : []), async (req, res) => {
      const { data: b, error } = path === "coupons" ? cleanCoupon(req.body || {}) : cleanCrud(path, req.body || {});
      if (error || !b) return res.status(400).json({ success: false, message: error || "Invalid data" });
      if (path === "coupons") await validateCouponProducts(b);
      if ((path === "categories" || path === "brands") && b.name && !b.slug)
        b.slug = slugify(b.name) || `${path === "brands" ? "brand" : "category"}-${Date.now().toString(36)}`;
      const created = await (Model as any).create(b);
      logActivity(req, `${path}-create`, created.name || created.code || String(created._id));
      if (path === "coupons") await notifyCouponOffer(created);
      res.status(201).json({ success: true, data: created });
    });
    app.patch(`/api/admin/${path}/:id`, ...(path === "suppliers" ? [auth, managerOnly] : A), ...(path === "coupons" ? [blockOperator("Coupon")] : []), async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Not found" });
      const existing: any = await (Model as any).findById(req.params.id);
      if (!existing) return res.status(404).json({ success: false, message: "Not found" });
      const { data: b, error } = path === "coupons"
        ? cleanCoupon(req.body || {}, existing.toObject())
        : cleanCrud(path, req.body || {}, existing.toObject());
      if (error || !b) return res.status(400).json({ success: false, message: error || "Invalid data" });
      if (path === "coupons") await validateCouponProducts(b, req.params.id);
      const d = await (Model as any).findByIdAndUpdate(req.params.id, b, { new: true, runValidators: true });
      logActivity(req, `${path}-update`, d.name || d.code || String(d._id));
      if (path === "coupons") await notifyCouponOffer(d);
      res.json({ success: true, data: d });
    });
    app.delete(`/api/admin/${path}/:id`, auth, ...(path === "suppliers" ? [managerOnly] : [adminOrOperator]), ...(path === "coupons" ? [blockOperator("Coupon")] : []), async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id))
        return res.status(404).json({ success: false, message: "Not found" });
      // King: coupon delete means permanently gone (dustbin), not just off.
      if (path === "coupons") {
        const gone = await Coupon.findByIdAndDelete(req.params.id);
        if (!gone) return res.status(404).json({ success: false, message: "Coupon not found" });
        logActivity(req, "coupons-delete", gone.code);
        return res.json({ success: true, message: "কুপন একদম মুছে ফেলা হয়েছে / Coupon permanently deleted", data: { code: gone.code } });
      }
      // King: bin icon on EVERY row. Active category/brand -> deactivate
      // (customers stop seeing it, products keep their link). Already
      // inactive (e.g. Sensodyne) -> permanent delete, but blocked while
      // any product still uses it so products are never orphaned.
      if (path === "categories" || path === "brands") {
        const existing: any = await (Model as any).findById(req.params.id);
        if (!existing) return res.status(404).json({ success: false, message: "Not found" });
        if (existing.isActive) {
          await (Model as any).findByIdAndUpdate(req.params.id, { isActive: false });
          logActivity(req, `${path}-deactivate`, existing.name);
          return res.json({ success: true, message: `"${existing.name}" বন্ধ করা হয়েছে — আবার Active করা যাবে / "${existing.name}" deactivated — it can be reactivated` });
        }
        const linked = await Product.countDocuments(
          path === "brands" ? { brand: req.params.id } : { category: req.params.id })
          + (path === "categories" ? await Category.countDocuments({ parent: req.params.id }) : 0);
        if (linked > 0)
          return res.status(409).json({ success: false,
            message: `"${existing.name}" মুছা যাবে না — ${linked}টা প্রোডাক্টে এটা আছে। আগে প্রোডাক্টগুলোর ${path === "brands" ? "brand" : "category"} বদলাও, তারপর মুছো / Cannot delete "${existing.name}" — ${linked} product(s) use it. Change those products first, then delete.` });
        await (Model as any).findByIdAndDelete(req.params.id);
        logActivity(req, `${path}-delete`, existing.name);
        return res.json({ success: true, message: `"${existing.name}" একদম মুছে ফেলা হয়েছে / "${existing.name}" permanently deleted` });
      }
      const gone = await (Model as any).findByIdAndUpdate(req.params.id, { isActive: false });
      if (!gone) return res.status(404).json({ success: false, message: "Not found" });
      res.json({ success: true, message: "Deactivated" });
    });
  }

  app.get("/api/admin/orders", ...A, async (req, res) => {
    const q: any = {};
    if (req.query.status) q.status = req.query.status;
    if (req.query.search) q.orderNumber = { $regex: escapeRegex(req.query.search), $options: "i" };
    // Default = latest 200 exactly as before (panels filter locally);
    // ?page=&limit= (max 200/page) reaches older orders, and pagination
    // metadata (total = matching the status/search filter) says whether
    // more exist instead of silently truncating at 200.
    const { page, limit } = parsePagination(req.query, 200, 200);
    const [total, rows]: [number, any[]] = await Promise.all([
      Order.countDocuments(q),
      Order.find(q).populate("user", "name email phone")
        .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ]);
    const data = rows.map((o: any) => {
      const obj = { ...o };
      obj.customerKey = o.user ? String(o.user._id || o.user)
        : guestCustomerKey(o.guestPhone || o.address?.phone, o.address?.email, o.orderNumber);
      return obj;
    });
    // forOperator also strips item purchasePrice for operators.
    // Audit fix: the list must NOT carry real customer numbers (the old
    // callPhone field let an operator harvest 200 numbers with no audit).
    // The number is revealed one order at a time by POST .../call, which
    // audits + alerts admin first; call still works in any order state.
    const out: any = forOperator(req, data);
    res.json({ success: true, data: out, pagination: paginationMeta(page, limit, total) });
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
    const auditId = String(req.body?.auditId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
    let emailDelivered = !isOperator;
    let emailResults: any[] = [];
    if (isOperator) {
      const who = req.user;
      const atMsRaw = Number(req.body?.at) || Date.now();
      const atMs = atMsRaw > 0 && atMsRaw <= Date.now() + 60_000 ? atMsRaw : Date.now();
      const when = dhakaDate(atMs)
        + (queued && Date.now() - atMs > 60_000 ? " (offline queue থেকে এসেছে / delivered from offline queue)" : "");
      const opPhones = [...new Set([who.phone, ...(who.phones || [])].filter(Boolean))].join(", ");
      const custName = o.user?.name || o.guestName || o.address?.fullName || "Customer";
      // Customer number stays masked in the alert/log; admin already has it clear.
      const message = `অপারেটর ${who.name || ""} (${who.email || ""}${opPhones ? ` • 📱 ${opPhones}` : ""}) অর্ডার ${o.orderNumber}-এর কাস্টমার ${custName} (${maskPhone(phone)})-কে কল করেছেন • ${when} / Operator ${who.name || ""} (${who.email || ""}) called customer ${custName} (${maskPhone(phone)}) for order ${o.orderNumber} • ${when}`;
      // Idempotent retry (auditId): unique index alone races before it
      // is built, so check first. Bell/push once; email retried only
      // until one actually sent.
      // Audit fix: dedupe binds operator+order+auditId — reusing an
      // auditId for a DIFFERENT order (or by another operator) is a new
      // call and must alert again before the phone is revealed.
      const dedupeBase = auditId ? `operator-call:${who._id}:${o._id}:${auditId}` : "";
      const alreadyBell = auditId
        ? await Notification.exists({ dedupeKey: dedupeBase }) : null;
      const alreadyMailed = auditId
        ? await EmailLog.exists({ dedupeKey: { $regex: `^${dedupeBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:` }, status: "sent" }) : null;
      if (!alreadyBell) {
        logActivity(req, "operator-call", `${o.orderNumber}: ${custName} ${maskPhone(phone)}`);
        await Notification.create({ audience: "admin", adminOnly: true, category: "security",
          recipientRoles: ["admin", "manager"], ...(auditId ? { dedupeKey: dedupeBase } : {}),
          title: "📞 অপারেটর কাস্টমারকে কল করেছেন / Operator called customer", message, type: "operator-call" })
          .catch((e: any) => { if (e?.code !== 11000) throw e; }); // queue retry: no duplicate bell
      }
      if (alreadyMailed) emailDelivered = true;
      await Promise.allSettled([
        ...(alreadyBell ? [] : [
          sendAdminPush({ title: "📞 অপারেটর কাস্টমারকে কল করেছেন / Operator called customer", body: message, url: "/orders", tag: "firoza-operator-call", category: "security", type: "operator-call" }, { adminOnly: true }),
          sendFcmToRoles(["admin", "manager"], { title: "📞 অপারেটর কাস্টমারকে কল করেছেন / Operator called customer", body: message, url: "/orders", tag: "firoza-operator-call", category: "security", type: "operator-call" }),
        ]),
        (async () => {
          if (alreadyMailed) return;
          const recipients = await adminEmails().catch(() => [] as string[]);
          emailResults = await Promise.all(recipients.map(to => sendMail(to,
            "📞 অপারেটর কাস্টমারকে কল করেছেন / Operator called customer — Firoza Super Shop",
            `<div style="font-family:Arial,sans-serif;padding:20px"><h2>📞 অপারেটর কাস্টমারকে কল করেছেন / Operator called customer</h2><p>${esc(message)}</p>${panelButtonHtml(adminPanelOrderUrl(o.orderNumber), "👉 Open Admin Panel / View Order — অ্যাডমিন প্যানেলে অর্ডার খুলুন")}</div>`,
            `${message}\nOpen Admin Panel / View Order: ${adminPanelOrderUrl(o.orderNumber)}`,
            { type: "operator-call", orderNumber: o.orderNumber,
              ...(auditId ? { dedupeKey: `${dedupeBase}:${to}` } : {}) })));
          emailDelivered = emailResults.some(r => r.status === "sent" || r.status === "duplicate");
          if (!emailDelivered)
            console.error("operator-call email not delivered", o.orderNumber,
              emailResults.map(r => `${r.to}:${r.status}`).join(",") || "no-recipients");
        })(),
      ]);
    }
    const reveal = true; // King: call allowed in any state
    // King bug: a 200 used to drop the offline queue even when the admin
    // email failed / had no recipient. 502 keeps the tap queued; the
    // auditId dedupe above stops duplicate bell/email on the retry.
    if (isOperator && !emailDelivered)
      return res.status(502).json({ success: false,
        message: "Admin email alert failed — will retry / অ্যাডমিন ইমেইল যায়নি, আবার চেষ্টা হবে",
        data: { reported: true, emailDelivered: false, emailResults,
          orderNumber: o.orderNumber, phone } });
    res.json({ success: true, data: { reported: isOperator, emailDelivered, emailResults, orderNumber: o.orderNumber,
      customerName: o.user?.name || o.guestName || o.address?.fullName || "",
      phone: reveal ? phone : null } });
  });
  app.patch("/api/admin/orders/:id/status", ...A, async (req, res) => {
    const { status } = req.body || {};
    const note = typeof (req.body?.reason ?? req.body?.note) === "string" ? String(req.body?.reason ?? req.body?.note).trim().slice(0, 300) : undefined;
    if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ success: false, message: "Invalid status" });
    if (status === "Cancelled" && !note)
      return res.status(400).json({ success: false, message: "বাতিলের কারণ দিন / Cancellation reason is required" });
    // Weekly audit 2026-12-28: never fake Refunded — TrxID/reference
    // required here too, not only in the cancellation refund flow.
    const refundReference = String(req.body?.refundReference || "").trim().slice(0, 160);
    if (status === "Refunded" && !refundReference)
      return res.status(400).json({ success: false, message: "Refund reference দিন (bKash/bank TrxID) / Give the refund reference" });
    const o: any = mongoose.isValidObjectId(req.params.id) ? await Order.findById(req.params.id) : null;
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    const CHAIN = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "OutForDelivery", "Delivered"];
    const ci = CHAIN.indexOf(o.status), ni = CHAIN.indexOf(status);
    const allowed = status === o.status
      || (ci >= 0 && ni > ci) // forward along fulfilment chain (admin may skip steps)
      || (status === "Cancelled" && ci >= 0 && o.status !== "Delivered")
      || (["ReturnRequested", "Returned", "Refunded"].includes(status) && ["Delivered", "ReturnRequested", "Returned"].includes(o.status));
    if (!allowed)
      return res.status(400).json({ success: false, message: `অর্ডার ${o.status} থেকে ${status} করা যাবে না / Invalid status change ${o.status} -> ${status}` });
    const prevStatus = o.status;
    // Accept claim already taken by someone else: say so (alarm is off for
    // this caller) instead of a second silent "success". Same-actor retry
    // stays idempotent.
    if (status === prevStatus) {
      if (status === "Confirmed" && o.acceptedBy && String(o.acceptedBy) !== String(req.user._id))
        return res.status(409).json({ success: false, code: "ORDER_ALREADY_ACCEPTED",
          message: `অর্ডার ইতিমধ্যে ${o.acceptedByName || o.acceptedByRole || "অন্য স্টাফ"} গ্রহণ করেছেন — অ্যালার্ম বন্ধ / Order already accepted by ${o.acceptedByName || o.acceptedByRole || "another staff member"} — alarm off`,
          data: forOperator(req, o) });
      return res.json({ success: true, data: forOperator(req, o) });
    }
    const isAccept = prevStatus === "Pending" && ni > 0;
    // Atomic compare-and-swap on the status we validated: a racing
    // Deliver/Cancel/payment change cannot both apply side effects
    // (double stock decrement, double coupon release, double emails).
    const set: any = { status };
    if (isAccept) { set.acceptedBy = req.user._id; set.acceptedByName = req.user.name || "";
      set.acceptedByRole = req.user.role; set.acceptedAt = new Date(); }
    const staffRefund = status === "Cancelled" ? cancellationRefund(o) : null;
    if (status === "Cancelled") set.cancellation = { byRole: req.user.role, byUser: req.user._id,
      byName: req.user.name, reason: note || "", previousStatus: prevStatus, at: new Date(), ...staffRefund,
      refundRequestedAt: staffRefund?.refundStatus === "Pending" ? new Date() : undefined };
    const push: any = { statusHistory: { status, note },
      ...(status === "Cancelled" ? { cancellationHistory: { previousStatus: prevStatus, newStatus: "Cancelled",
        reason: note || "", byRole: req.user.role, byUser: req.user._id, byName: req.user.name, ...staffRefund } } : {}) };
    if (status === "Refunded") { set.paymentStatus = "Refunded";
      set["cancellation.refundReference"] = refundReference;
      set["cancellation.refundStatus"] = "Refunded"; }
    if (status === "Delivered" && o.paymentMethod === "COD"
      && !["Due", "Refunded", "Failed"].includes(o.paymentStatus)) {
      set.paymentStatus = "Paid"; set.paidAmount = o.total; set.dueAmount = 0;
      push.paymentHistory = { status: "Paid", paidAmount: o.total, dueAmount: 0, note: "COD delivered" };
    }
    // __v in the claim: a racing payment edit (also __v-guarded) cannot
    // interleave — exactly one of status/payment wins, other gets 409.
    const claimed: any = await Order.findOneAndUpdate(
      { _id: o._id, status: prevStatus, __v: o.__v },
      { $set: set, $push: push, $inc: { __v: 1 } }, { new: true });
    if (!claimed) {
      const current: any = await Order.findById(o._id).catch(() => null);
      const taken = current?.acceptedBy && String(current.acceptedBy) !== String(req.user._id);
      return res.status(409).json({ success: false,
        code: taken ? "ORDER_ALREADY_ACCEPTED" : "ORDER_STATUS_CHANGED",
        message: taken
          ? `অর্ডার ইতিমধ্যে ${current.acceptedByName || current.acceptedByRole || "অন্য স্টাফ"} গ্রহণ করেছেন — অ্যালার্ম বন্ধ / Order already accepted by ${current.acceptedByName || current.acceptedByRole || "another staff member"} — alarm off`
          : "অর্ডারের অবস্থা এরই মধ্যে বদলে গেছে — আবার দেখুন / Order status changed meanwhile — please refresh",
        ...(current ? { data: forOperator(req, current) } : {}) });
    }
    Object.assign(o, claimed.toObject());
    if (status === "Cancelled") { await releaseOrderStock(o); await releaseCoupon(o); }
    if (status === "Delivered") {
      // Claim the reservation exactly once before converting it to a sale.
      const stockClaim = await Order.updateOne(
        { _id: o._id, stockReserved: true }, { $set: { stockReserved: false } });
      if (stockClaim.modifiedCount) {
        o.stockReserved = false;
        for (const i of o.items) {
          await Product.findByIdAndUpdate(i.product, { $inc: { physicalStock: -i.quantity, reservedStock: -i.quantity, soldCount: i.quantity } });
          await InventoryTx.create({ product: i.product, type: "Sale", quantity: i.quantity, orderNumber: o.orderNumber, by: req.user._id });
        }
        for (const i of o.items) await notifyStockLevel(i.product);
      }
    }
    logActivity(req, "order-status", `${o.orderNumber}: ${prevStatus} -> ${status}`);
    // First accept (or cancel from Pending) resolves everyone else's alarm.
    if (isAccept) await resolveNewOrderAlarm(o, req.user, "accepted");
    else if (status === "Cancelled" && prevStatus === "Pending")
      await resolveNewOrderAlarm(o, req.user, "cancelled");
    await notifyOrderOwner(o, status);
    await notifyReviewRequests(o); // Paid orders notify on any status move too (deduped)
    if (status === "Cancelled") await notifyCancellation(o, req.user, prevStatus, note || "");
    else {
      if (o.assignedOperator && String(o.assignedOperator) !== String(req.user._id))
        await notifyStaff({ title: "📦 Assigned order status changed",
          message: `${o.orderNumber}: ${prevStatus} -> ${status} (${req.user.name || req.user.role})`,
          type: "order-status", category: "orders",
          link: `/orders?search=${encodeURIComponent(o.orderNumber)}`, roles: [],
          userIds: [String(o.assignedOperator)], actor: req.user, order: o,
          dedupeKey: `staff-status:${o._id}:${status}` });
      await notifyOperatorActivity(req, "order-status", `${o.orderNumber}: ${prevStatus} -> ${status}`,
        `/orders?search=${encodeURIComponent(o.orderNumber)}`);
    }
    // King anti-theft: delivered/cancelled -> automatic admin email (+ customer slip).
    // Every real status change also emails the assigned operator (else all
    // active operators; actor-operator excluded), in parallel. Cancel shares
    // the cancel:<order> dedupe identity with customer/guest cancel paths.
    // Auto payment side effects (COD Delivered -> Paid, Refunded) ride in
    // this same email's payment line — no second duplicate mail.
    await Promise.allSettled([
      ...(["Delivered", "Cancelled"].includes(status) ? [
        emailAdminOrder(o, status.toLowerCase(), req.user),
        emailCustomerSlip(o, status === "Delivered" ? "delivered" : "cancelled"),
      ] : []),
      // Accept status-update email: admin copy + operator copy below, so
      // the earlier new-order email is visibly superseded for everyone.
      ...(isAccept ? [emailAdminOrder(o, "accepted — alarm off", req.user)] : []),
      emailOperatorOrder(o, status === "Cancelled"
        ? { kind: "cancelled", eventKey: `cancel:${o._id}`, actor: req.user,
            previousStatus: prevStatus, reason: note || "" }
        : isAccept
        ? { kind: "accepted", eventKey: `accepted:${o._id}`, actor: req.user,
            previousStatus: prevStatus }
        : { kind: "status",
            eventKey: `status:${o._id}:${prevStatus}->${status}:${(o.statusHistory || []).length}`,
            actor: req.user, previousStatus: prevStatus }),
    ]);
    res.json({ success: true, data: forOperator(req, o) });
  });
  // King 2026-12-26: cancellation history (admin reviews operator
  // cancellations too) + refund workflow. Refunded only after staff
  // confirm the real money went back; duplicate refund impossible.
  app.get("/api/admin/orders/cancellations", ...A, async (req, res) => {
    const { page, limit } = parsePagination(req.query, 100, 200);
    const filter = { status: "Cancelled" };
    const total = await Order.countDocuments(filter);
    const rows = await Order.find(filter).sort({ "cancellation.at": -1, createdAt: -1 })
      .skip((page - 1) * limit).limit(limit).lean();
    res.json({ success: true, data: forOperator(req, rows.map((r: any) => ({ ...r,
      cancelDeadline: cancelDeadline(r).toISOString() }))),
      pagination: paginationMeta(page, limit, total) });
  });
  app.patch("/api/admin/orders/:id/refund", ...A, async (req, res) => {
    const next = String(req.body?.refundStatus || "");
    const reference = String(req.body?.refundReference || "").trim().slice(0, 160);
    if (!["Processing", "Refunded", "Failed"].includes(next))
      return res.status(400).json({ success: false, message: "Invalid refund status" });
    const o: any = mongoose.isValidObjectId(req.params.id) ? await Order.findById(req.params.id) : null;
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    const cur = o.cancellation?.refundStatus || "None";
    if (o.status !== "Cancelled" || cur === "None")
      return res.status(400).json({ success: false, message: "এই অর্ডারে refund নেই / No refund is due for this order" });
    if (cur === "Refunded")
      return res.status(409).json({ success: false, message: "Refund ইতিমধ্যে সম্পন্ন / Refund already completed" });
    const allowed: Record<string, string[]> = { Pending: ["Processing", "Refunded", "Failed"],
      Processing: ["Refunded", "Failed"], Failed: ["Processing", "Refunded"] };
    if (!(allowed[cur] || []).includes(next))
      return res.status(400).json({ success: false, message: `Refund ${cur} -> ${next} করা যাবে না / Invalid refund change` });
    if (next === "Refunded" && !reference && !o.cancellation?.refundReference)
      return res.status(400).json({ success: false, message: "Refund reference দিন (bKash/bank TrxID) / Give the refund reference" });
    const set: any = { "cancellation.refundStatus": next, "cancellation.refundUpdatedAt": new Date(),
      "cancellation.refundBy": req.user._id, "cancellation.refundByName": req.user.name,
      "cancellation.refundByRole": req.user.role,
      ...(reference ? { "cancellation.refundReference": reference } : {}),
      ...(next === "Refunded" ? { paymentStatus: "Refunded", paidAmount: 0, dueAmount: 0 } : {}) };
    const claimed: any = await Order.findOneAndUpdate(
      { _id: o._id, status: "Cancelled", "cancellation.refundStatus": cur, __v: o.__v },
      { $set: set, $inc: { __v: 1 },
        $push: { cancellationHistory: { previousStatus: "Cancelled", newStatus: "Cancelled",
          reason: `Refund ${cur} -> ${next}`, byRole: req.user.role, byUser: req.user._id,
          byName: req.user.name, refundStatus: next,
          refundAmount: o.cancellation?.refundAmount || 0,
          refundReference: reference || o.cancellation?.refundReference || "" },
          ...(next === "Refunded" ? { paymentHistory: { status: "Refunded", paidAmount: 0, dueAmount: 0,
            method: o.paidMethod || o.paymentMethod, note: `Refund confirmed ${reference}` } } : {}) } },
      { new: true });
    if (!claimed) return res.status(409).json({ success: false, message: "Refund অবস্থা বদলে গেছে — refresh করুন / Refund state changed — please refresh" });
    Object.assign(o, claimed.toObject());
    logActivity(req, "order-refund", `${o.orderNumber}: refund ${cur} -> ${next}`);
    const bn = next === "Refunded" ? "💸 Refund সম্পন্ন" : next === "Failed" ? "⚠️ Refund ব্যর্থ" : "💸 Refund চলছে";
    if (o.user) await Notification.create({ user: o.user, audience: "customer", category: "payments",
      type: "order-refund", title: `${bn} / Refund ${next}`,
      message: `অর্ডার ${o.orderNumber} • Refund ৳${o.cancellation?.refundAmount || 0} • ${next} / Order ${o.orderNumber} refund ${next}`,
      link: "/orders", dedupeKey: `refund:${o._id}:${next}:${Date.now()}` }).catch(() => {});
    await notifyStaff({ title: `${bn} / Refund ${next}`,
      message: `${o.orderNumber} • ৳${o.cancellation?.refundAmount || 0} • ${cur} -> ${next} (${req.user.name || req.user.role})`,
      type: "order-refund", category: "payments", link: `/orders?search=${encodeURIComponent(o.orderNumber)}`,
      roles: req.user.role === "operator" ? ["admin", "manager"] : ["operator"], actor: req.user, order: o,
      dedupeKey: `refund-staff:${o._id}:${next}:${Date.now()}` });
    res.json({ success: true, data: forOperator(req, o) });
  });
  app.patch("/api/admin/orders/:id/payment", auth, operatorAllowed, async (req, res) => {
    const status = String(req.body?.paymentStatus || "");
    if (!["Unpaid", "Due", "Pending", "Paid", "Failed", "Refunded"].includes(status))
      return res.status(400).json({ success: false, message: "Select Due or Paid" });
    const o: any = mongoose.isValidObjectId(req.params.id) ? await Order.findById(req.params.id) : null;
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    // Optimistic concurrency for two staff screens showing the same
    // order version: the loser gets 409 instead of silently overwriting
    // the winner, even if its request only reaches the DB after the
    // winner committed. Optional for back-compat; the __v claim below
    // still guards clients that do not send it.
    if (req.body?.expectedVersion !== undefined) {
      const expected = Number(req.body.expectedVersion);
      if (!Number.isInteger(expected) || expected < 0)
        return res.status(400).json({ success: false, message: "Invalid expectedVersion" });
      if (expected !== o.__v)
        return res.status(409).json({ success: false, message: "পেমেন্ট এরই মধ্যে বদলে গেছে — আবার দেখুন / Payment changed meanwhile — please refresh" });
    }
    if (status === "Refunded" && o.paymentStatus !== "Refunded"
      && !String(req.body?.refundReference || req.body?.transactionId || "").trim()
      && !o.cancellation?.refundReference)
      return res.status(400).json({ success: false, message: "Refund reference দিন (bKash/bank TrxID) / Give the refund reference" });
    if (o.status === "Cancelled" && status === "Paid")
      return res.status(400).json({ success: false, message: "বাতিল অর্ডার Paid করা যাবে না / Cancelled order cannot be marked Paid" });
    // Audit fix: Cancelled/Refunded orders cannot be moved back to a
    // collectable payment state (Paid/Due/Pending).
    if (["Cancelled", "Refunded"].includes(o.status)
      && ["Paid", "Due", "Pending"].includes(status))
      return res.status(400).json({ success: false, message: "বাতিল/ফেরত অর্ডারের পেমেন্ট বদলানো যাবে না / Cancelled/refunded order payment cannot be changed to Paid/Due/Pending" });
    const total = Number(o.total || 0);
    let paid = status === "Paid" ? total : Number(req.body?.paidAmount ?? o.paidAmount ?? 0);
    if (!Number.isFinite(paid) || paid < 0 || paid > total) return res.status(400).json({ success: false, message: "Paid amount must be between 0 and order total" });
    if (["Unpaid", "Pending", "Failed", "Refunded"].includes(status)) paid = 0;
    // Full amount collected = Paid, never "Due ৳0" (slip/review/ledger
    // all key off paymentStatus). Partial stays Due as selected.
    const effStatus = (status === "Due" && total > 0 && paid >= total) ? "Paid" : status;
    const paidMethod = PAYMENT_METHODS.includes(req.body?.paidMethod) ? req.body.paidMethod
      : (o.paidMethod || o.paymentMethod || "COD");
    const set: any = { paymentStatus: effStatus, paidAmount: paid, dueAmount: total - paid,
      ...(paid > 0 ? { paidMethod } : {}) };
    if (typeof req.body?.transactionId === "string" && req.body.transactionId)
      set.transactionId = req.body.transactionId.slice(0, 120);
    // Snapshot before the claim: operator email fires only on a REAL
    // due/paid/payment change, not a re-submit of identical values.
    const prevPayment = { status: o.paymentStatus, paid: Number(o.paidAmount || 0),
      due: Number(o.dueAmount ?? (total - Number(o.paidAmount || 0))), transactionId: o.transactionId || "" };
    const paymentChanged = prevPayment.status !== effStatus || prevPayment.paid !== paid
      || (paid > 0 && (o.paidMethod || o.paymentMethod) !== paidMethod)
      || prevPayment.due !== total - paid
      || (!!set.transactionId && set.transactionId !== prevPayment.transactionId);
    // Optimistic concurrency on __v: two staff editing payment at once
    // cannot silently overwrite each other's history entry.
    const claimed: any = await Order.findOneAndUpdate(
      { _id: o._id, __v: o.__v,
        ...(["Paid", "Due", "Pending"].includes(effStatus)
          ? { status: { $nin: ["Cancelled", "Refunded"] } } : {}) },
      { $set: set, $inc: { __v: 1 },
        $push: { paymentHistory: { status: effStatus, paidAmount: paid, dueAmount: total - paid, method: paid > 0 ? paidMethod : undefined,
          note: typeof req.body?.note === "string" ? req.body.note.slice(0, 300) : undefined } } },
      { new: true });
    if (!claimed)
      return res.status(409).json({ success: false, message: "পেমেন্ট এরই মধ্যে বদলে গেছে — আবার দেখুন / Payment changed meanwhile — please refresh" });
    Object.assign(o, claimed.toObject());
    logActivity(req, "order-payment", `${o.orderNumber}: ${effStatus} paid=${paid} due=${total - paid}`);
    if (["Paid", "Failed", "Refunded"].includes(effStatus))
      await notifyStaff({ title: effStatus === "Paid" ? "💰 পেমেন্ট পাওয়া গেছে / Payment received"
          : effStatus === "Failed" ? "❌ পেমেন্ট ব্যর্থ / Payment failed" : "💸 পেমেন্ট ফেরত / Payment refunded",
        message: `${orderSummary(o).text} • ${effStatus} • Paid ৳${paid}, Due ৳${total - paid} • ${req.user.name || req.user.role}`,
        type: `payment-${effStatus.toLowerCase()}`, category: "payments",
        link: `/orders?search=${encodeURIComponent(o.orderNumber)}`,
        roles: req.user.role === "operator" ? ["admin", "manager"] : ["admin", "manager", "operator"],
        actor: req.user, order: o, dedupeKey: `staff-payment:${o._id}:${effStatus}:${paid}` });
    await notifyOperatorActivity(req, "order-payment", `${o.orderNumber}: ${effStatus} paid=${paid}`,
      `/orders?search=${encodeURIComponent(o.orderNumber)}`);
    if (o.user) {
      // Customer payment = payments category + info push, never the
      // orders category (Royal channel / new-order voice). Push only
      // when the deduped bell row is newly created.
      const payTitle = effStatus === "Paid" ? "পেমেন্ট সম্পন্ন / Paid" : effStatus === "Refunded" ? "💸 টাকা ফেরত / Refunded"  : effStatus === "Due" ? "বাকি আছে / Due" : "Payment update";
      const payMessage = `${o.orderNumber}: ${effStatus} — Paid ৳${paid}, Due ৳${total - paid}. Slip available in My Orders.`;
      const payType = `payment-${effStatus.toLowerCase()}`;
      const up: any = await Notification.updateOne(
        { dedupeKey: `payment:${o._id}:${effStatus}:${paid}` },
        { $setOnInsert: { user: o.user, audience: "customer",
          title: payTitle, message: payMessage,
          type: payType, category: "payments", link: "/orders", publishAt: new Date(),
          dedupeKey: `payment:${o._id}:${effStatus}:${paid}` } }, { upsert: true });
      if (up.upsertedCount || up.upsertedId) {
        const payload = { title: payTitle, body: payMessage, url: "/orders",
          tag: `firoza-payment-${o.orderNumber}`, category: "payments",
          type: payType, orderNumber: o.orderNumber };
        await Promise.allSettled([sendPushToUsers([String(o.user)], payload),
          sendFcmToUsers([String(o.user)], payload)]);
      }
    }
    // Paid now (any non-cancelled/refunded status) unlocks reviews.
    if (effStatus === "Paid") await notifyReviewRequests(o);
    // King: paid/unpaid change -> updated slip email to customer + admin audit copy.
    // Operator copy only when payment actually changed (Due/Paid/any status);
    // paymentHistory length makes each real transition a distinct event,
    // while EmailLog dedupe stops a repeated delivery of the same one.
    await Promise.allSettled([emailCustomerSlip(o, "payment"), emailAdminOrder(o, `payment ${effStatus}`, req.user),
      ...(paymentChanged ? [emailOperatorOrder(o, { kind: "payment" as const,
        eventKey: `payment:${o._id}:${(o.paymentHistory || []).length}:${effStatus}:${paid}:${total - paid}`,
        actor: req.user, previousPaymentStatus: prevPayment.status,
        previousPaidAmount: prevPayment.paid, previousDueAmount: prevPayment.due })] : [])]);
    res.json({ success: true, data: forOperator(req, publicOrder(o)), slip: forOperator(req, slipData(o)) });
  });
  app.patch("/api/admin/orders/:id/assign", auth, managerOnly, async (req, res) => {
    const o: any = mongoose.isValidObjectId(req.params.id) ? await Order.findById(req.params.id) : null;
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    let op: any = null;
    if (req.body?.operatorId) {
      op = await User.findOne({ _id: req.body.operatorId, role: "operator", isBlocked: { $ne: true } });
      if (!op) return res.status(400).json({ success: false, message: "Operator not found" });
    }
    o.assignedOperator = op?._id || null; await o.save();
    logActivity(req, "order-assign", `${o.orderNumber} -> ${op?.name || "unassigned"}`);
    if (op) await notifyStaff({ title: "📦 নতুন assigned অর্ডার / New assigned order",
      message: orderSummary(o).text, type: "order-assigned", category: "orders",
      link: `/orders?search=${encodeURIComponent(o.orderNumber)}`, roles: [],
      userIds: [String(op._id)], actor: req.user, order: o,
      dedupeKey: `assign:${o._id}:${op._id}:${Date.now()}` });
    res.json({ success: true, data: forOperator(req, o) });
  });
  // King: stock update request is OPERATOR-only; admin receives it.
  app.post("/api/admin/stock-requests", auth, async (req, res) => {
    if (req.user.role !== "operator")
      return res.status(403).json({ success: false, message: "শুধু অপারেটর stock request পাঠাতে পারবে / Only operators can send stock requests" });
    const productName = String(req.body?.productName || "").trim().slice(0, 160);
    const note = String(req.body?.note || "").trim().slice(0, 500);
    if (!productName) return res.status(400).json({ success: false, message: "Product name required" });
    await notifyStaff({ title: "📦 Stock update request",
      message: `${productName}${note ? ` — ${note}` : ""} (${req.user.name || "Operator"} • ${req.user.email || ""})`,
      type: "stock-request", category: "stock", link: "/products",
      roles: ["admin", "manager"], actor: req.user });
    logActivity(req, "stock-request", productName);
    res.status(201).json({ success: true });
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
  // Assignment-safe view: a manager may assign orders/support to an
  // operator (managerOnly assign routes) but must not receive operator
  // email/phone numbers — only what an assignment dropdown needs.
  // isBlocked stays so clients can hide unassignable operators, matching
  // the assign routes, which reject blocked operators.
  const operatorAssignView = (u: any) => ({ id: String(u._id), name: u.name,
    avatar: u.avatar || "", role: u.role, isBlocked: !!u.isBlocked });
  // Admin keeps the full Operator Control list; manager gets the safe
  // assignment list from the same endpoint. Operators/customers: 403.
  // Creating/editing/blocking/deleting operators stays superAdmin below.
  app.get("/api/admin/operators", auth, managerOnly, async (req, res) => {
    const data = await User.find({ role: "operator" }).sort({ createdAt: -1 });
    res.json({ success: true,
      data: data.map(req.user.role === "admin" ? operatorView : operatorAssignView) });
  });
  // Explicit assignment list (safe view for admin AND manager).
  app.get("/api/admin/operators/assignable", auth, managerOnly, async (_req, res) => {
    const data = await User.find({ role: "operator" }).sort({ createdAt: -1 });
    res.json({ success: true, data: data.map(operatorAssignView) });
  });
  app.post("/api/admin/operators", auth, superAdmin, async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (name.length < 2) return res.status(400).json({ success: false, message: "অপারেটরের নাম দিন / Operator name required" });
    if (isReservedName(name))
      return res.status(400).json({ success: false, code: "RESERVED_NAME", message: RESERVED_NAME_MESSAGE });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: "সঠিক ইমেইল দিন / Valid email required" });
    if (password.length < 6 || password.length > 72) return res.status(400).json({ success: false, message: "পাসওয়ার্ড ৬–৭২ অক্ষর / Password 6-72 characters" });
    if (await User.findOne({ email })) return res.status(409).json({ success: false, message: "এই ইমেইলে অ্যাকাউন্ট আছে / Email already registered" });
    const phones = cleanPhones(req.body?.phones ?? req.body?.phone ?? []);
    if (!phones) return res.status(400).json({ success: false, message: "সঠিক মোবাইল নম্বর দিন (01 দিয়ে ১১ সংখ্যা) / Valid mobile number required (11 digits starting 01)" });
    const u = await User.create({ name, email, phones, passwordHash: await hashPassword(password), role: "operator", emailVerified: true });
    logActivity(req, "operator-create", `${name} (${maskEmail(email)})`);
    const invite = await sendOperatorInvite(u, "create", req);
    res.status(201).json({ success: true, data: operatorView(u), invite });
  });
  app.patch("/api/admin/operators/:id/block", auth, superAdmin, async (req, res) => {
    const u: any = mongoose.isValidObjectId(req.params.id) ? await User.findOne({ _id: req.params.id, role: "operator" }) : null;
    if (!u) return res.status(404).json({ success: false, message: "Operator not found" });
    u.isBlocked = !!req.body?.blocked;
    if (u.isBlocked) u.tokenVersion = (u.tokenVersion || 0) + 1; // unblock must not revive old session
    await u.save(); if (u.isBlocked) await revokeUserSessions(u._id);
    logActivity(req, u.isBlocked ? "operator-block" : "operator-unblock", `${u.name} (${u.email})`);
    await notifyStaff({ type: u.isBlocked ? "operator-blocked" : "operator-unblocked",
      category: "security", link: "/operators", roles: ["admin", "manager"], actor: req.user,
      title: u.isBlocked ? "🚨 অপারেটর বন্ধ করা হয়েছে / Operator blocked"
        : "✅ অপারেটর চালু করা হয়েছে / Operator unblocked",
      message: `${u.name} (${u.email}) — by ${req.user.name} (${req.user.email})${u.isBlocked ? " • sob device logout" : ""}`,
      dedupeKey: `operator-block:${u._id}:${Date.now()}` }).catch(() => {});
    if (u.email) void sendMail(u.email,
      u.isBlocked ? "🚨 Your Firoza operator account was blocked" : "✅ Your Firoza operator account was re-enabled",
      `<p>${u.isBlocked ? "Admin blocked your operator account and logged out all devices. Contact the shop admin."
        : "Admin re-enabled your operator account. Login again to continue."}</p>`,
      u.isBlocked ? "Admin blocked your operator account and logged out all devices. Contact the shop admin."
        : "Admin re-enabled your operator account. Login again to continue.",
      { type: "operator-block" }).catch(() => null);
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
    const before = { name: u.name, email: u.email || "", phones: operatorPhones(u) };
    const changes: string[] = [];
    // Validate everything before mutating anything.
    let nextName: string | undefined, nextEmail: string | undefined,
      nextPassword: string | undefined, nextPhones: string[] | undefined;
    if (req.body?.name !== undefined) {
      nextName = String(req.body.name || "").trim();
      if (nextName.length < 2) return res.status(400).json({ success: false, message: "অপারেটরের নাম দিন / Operator name required" });
      if (isReservedName(nextName) && normalizeReservedName(nextName) !== normalizeReservedName(before.name))
        return res.status(400).json({ success: false, code: "RESERVED_NAME", message: RESERVED_NAME_MESSAGE });
      if (nextName !== before.name) changes.push(`name: ${before.name} -> ${nextName}`);
    }
    if (req.body?.email !== undefined) {
      nextEmail = String(req.body.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) return res.status(400).json({ success: false, message: "সঠিক ইমেইল দিন / Valid email required" });
      const clash: any = await User.findOne({ email: nextEmail });
      if (clash && String(clash._id) !== String(u._id))
        return res.status(409).json({ success: false, message: "এই ইমেইলে অ্যাকাউন্ট আছে / Email already registered" });
      if (nextEmail !== before.email) changes.push(`email: ${before.email} -> ${nextEmail}`);
    }
    if (req.body?.password) {
      nextPassword = String(req.body.password);
      if (nextPassword.length < 6 || nextPassword.length > 72) return res.status(400).json({ success: false, message: "পাসওয়ার্ড ৬–৭২ অক্ষর / Password 6-72 characters" });
      changes.push("password changed");
    }
    if (req.body?.phones !== undefined) {
      const phones = cleanPhones(req.body.phones);
      if (!phones) return res.status(400).json({ success: false, message: "সঠিক মোবাইল নম্বর দিন (01 দিয়ে ১১ সংখ্যা) / Valid mobile number required (11 digits starting 01)" });
      if (phones.length) {
        const clash: any = await User.findOne({ _id: { $ne: u._id },
          $or: [{ phone: { $in: phones } }, { phones: { $in: phones } }] }).select("name email role").lean();
        if (clash) return res.status(409).json({ success: false, message: "এই মোবাইল নম্বর অন্য অ্যাকাউন্টে আছে / Mobile number already used by another account" });
      }
      nextPhones = phones;
      if (phones.join(",") !== before.phones.join(",")) changes.push(`phones: ${before.phones.join(", ") || "-"} -> ${phones.join(", ") || "-"}`);
    }
    const emailChanged = !!nextEmail && nextEmail !== before.email;
    if (nextName !== undefined) u.name = nextName;
    if (nextEmail !== undefined) u.email = nextEmail;
    if (nextPassword) u.passwordHash = await hashPassword(nextPassword);
    if (nextPhones !== undefined) { u.phones = nextPhones; u.phone = undefined; }
    // Email or password change kills every existing operator session.
    if (emailChanged || nextPassword) u.tokenVersion = (u.tokenVersion || 0) + 1;
    await u.save();
    if (emailChanged || nextPassword) await revokeUserSessions(u._id);
    logActivity(req, "operator-edit", `${before.name} (${before.email}) ${changes.join("; ") || "no change"}`);
    if (changes.length) {
      // Audit alert to admin/manager + email alert to old and new
      // operator addresses (never includes the password itself).
      try { await notifyStaff({ type: "operator-account-change", category: "security", link: "/operators",
        title: "👷 অপারেটর তথ্য বদলেছে / Operator account changed",
        roles: ["admin", "manager"], actor: req.user,
        message: `${before.name} (${before.email}): ${changes.join("; ")} — by ${req.user.name} (${req.user.email})`,
        dedupeKey: `operator-edit:${u._id}:${Date.now()}` }); } catch {}
      const subject = "⚠️ Security Alert – Your Firoza operator account was updated";
      const text = `Admin updated your operator account.\nChanges: ${changes.join("; ")}\n` +
        (emailChanged || nextPassword ? "You have been logged out everywhere — login again with the new details.\n" : "") +
        "If this was not expected, contact the shop admin immediately.";
      const html = `<p>Admin updated your operator account.</p><p>Changes: ${esc(changes.join("; "))}</p>` +
        (emailChanged || nextPassword ? "<p>You have been logged out everywhere — login again with the new details.</p>" : "") +
        "<p>If this was not expected, contact the shop admin immediately.</p>";
      const recipients = [...new Set([before.email, u.email].filter(Boolean))];
      await Promise.allSettled(recipients.map(to =>
        sendMail(to, subject, html, text, { type: "operator-account-change" })));
    }
    const invite = (emailChanged || nextPassword)
      ? await sendOperatorInvite(u, emailChanged ? "email-change" : "password-change", req)
      : undefined;
    res.json({ success: true, data: operatorView(u), ...(invite ? { invite } : {}) });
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
  // King 2026-12-28 emergency: operator ID hacked hole Admin ek tap-e
  // ber kore dite parbe — force logout all / block / password reset
  // (sessions revoked + invite to set new) / re-enable. Audit + alert.
  app.post("/api/admin/operators/:id/emergency", auth, superAdmin, async (req, res) => {
    const u: any = mongoose.isValidObjectId(req.params.id)
      ? await User.findOne({ _id: req.params.id, role: "operator" }) : null;
    if (!u) return res.status(404).json({ success: false, message: "Operator not found" });
    const action = String(req.body?.action || "");
    if (!["logout-all", "block", "unblock", "reset-password"].includes(action))
      return res.status(400).json({ success: false, message: "Unknown emergency action" });
    let invite: any;
    if (action === "block") u.isBlocked = true;
    if (action === "unblock") u.isBlocked = false;
    if (action === "reset-password")
      u.passwordHash = await hashPassword(crypto.randomBytes(32).toString("base64url"));
    if (action !== "unblock") u.tokenVersion = (u.tokenVersion || 0) + 1;
    await u.save();
    if (action !== "unblock") await revokeUserSessions(u._id);
    if (action === "reset-password") invite = await sendOperatorInvite(u, "emergency-reset", req);
    logActivity(req, `operator-emergency-${action}`, `${u.name} (${u.email})`);
    await notifyStaff({ type: `operator-emergency-${action}`, category: "security",
      link: "/operators", roles: ["admin", "manager"], actor: req.user,
      title: `🚨 Operator emergency: ${action}`,
      message: `${u.name} (${u.email}) — by ${req.user.name} (${req.user.email})`,
      dedupeKey: `operator-emergency:${u._id}:${action}:${Date.now()}` }).catch(() => {});
    if (u.email && action !== "reset-password") void sendMail(u.email,
      `🚨 Firoza operator account: ${action}`,
      `<p>Admin action on your operator account: <b>${action}</b>. ${action === "unblock"
        ? "Login again to continue." : "All devices were logged out. Contact the shop admin if this was not expected."}</p>`,
      `Admin action on your operator account: ${action}.`,
      { type: "operator-emergency" }).catch(() => null);
    res.json({ success: true, data: operatorView(u), action, ...(invite ? { invite } : {}) });
  });
  app.post("/api/admin/operators/:id/invite", auth, superAdmin, async (req, res) => {
    const u: any = mongoose.isValidObjectId(req.params.id) ? await User.findOne({ _id: req.params.id, role: "operator" }) : null;
    if (!u) return res.status(404).json({ success: false, message: "Operator not found" });
    if (!u.email) return res.status(400).json({ success: false, message: "Operator email set nai / Operator email not set" });
    const invite = await sendOperatorInvite(u, "resend", req);
    res.json({ success: true, invite,
      message: invite.sent ? "Invite email geche / Invite email sent"
        : "Invite email jay nai — abar try korun / Invite email failed, please retry" });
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
    const ledgerOrderFilter = { status: { $nin: ["Cancelled", "Refunded"] }, paymentStatus: { $ne: "Refunded" } };
    const [users, orders, totalCustomers, totalLedgerOrders]: any[] = await Promise.all([
      User.find({ role: "customer" }).sort({ createdAt: -1 }).limit(1000),
      Order.find(ledgerOrderFilter)
        .populate("user", "name email phone avatar").sort({ createdAt: -1 }).limit(2000),
      User.countDocuments({ role: "customer" }),
      Order.countDocuments(ledgerOrderFilter),
    ]);
    // Audit fix: truncation is reported, never silent wrong totals.
    const ledgerMeta = {
      totalCustomers, returnedCustomers: users.length,
      totalOrders: totalLedgerOrders, returnedOrders: orders.length,
      truncated: totalCustomers > users.length || totalLedgerOrders > orders.length,
      limits: { customers: 1000, orders: 2000 },
    };
    const map = new Map<string, any>();
    const byPhone = new Map<string, string>(), byEmail = new Map<string, string>();
    const blank = (base: any) => ({ orders: 0, total: 0, paid: 0, due: 0, unpaid: 0, paidMethods: {} as Record<string, { method: string; amount: number; orders: number }>,
      paidOrders: 0, dueOrders: 0, unpaidOrders: 0, pendingOrders: 0, lastOrderAt: null, ...base });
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
      if (amt.paidAmount > 0) {
        const method = o.paidMethod || o.paymentMethod || "COD";
        const row = c.paidMethods[method] || (c.paidMethods[method] = { method, amount: 0, orders: 0 });
        row.amount += amt.paidAmount; row.orders++;
      }
      if (o.paymentStatus === "Due") { c.due += amt.dueAmount; c.dueOrders++; }
      else if (["Unpaid", "Pending", "Failed"].includes(o.paymentStatus)) { c.unpaid += amt.dueAmount; c.unpaidOrders++; }
      if (o.paymentStatus === "Paid") c.paidOrders++;
      if (o.status === "Pending") c.pendingOrders++;
    }
    const customers = [...map.values()].map(c => ({
      ...c, paidMethods: Object.values(c.paidMethods).sort((a: any, b: any) => b.amount - a.amount),
      paidPercent: c.total ? Math.round(c.paid / c.total * 1000) / 10 : 0,
      duePercent: c.total ? Math.round((c.due + c.unpaid) / c.total * 1000) / 10 : 0,
    })).sort((a, b) => (b.due + b.unpaid) - (a.due + a.unpaid) || b.total - a.total
      || String(a.name).localeCompare(String(b.name)));
    const totals = customers.reduce((a, c) => ({ total: a.total + c.total, paid: a.paid + c.paid, due: a.due + c.due, unpaid: a.unpaid + c.unpaid, orders: a.orders + c.orders }), { total: 0, paid: 0, due: 0, unpaid: 0, orders: 0 });
    const pct = (v: number) => totals.total ? Math.round(v / totals.total * 1000) / 10 : 0;
    // King graphs (real data): Cash vs Mobile Banking vs Bank/Card paid
    // amounts, and top-selling products by quantity (demand) + revenue.
    const groupOf = (m: string) => m === "COD" ? "Cash"
      : ["bKash", "Nagad", "Upay", "Rocket", "SureCash", "OKWallet", "BanglaQR"].includes(m) ? "Mobile Banking"
      : "Bank/Card";
    const paymentGroups = Object.values(orders.reduce((acc: any, o: any) => {
      const amt = paymentAmounts(o); if (amt.paidAmount <= 0) return acc;
      const g = groupOf(o.paidMethod || o.paymentMethod || "COD");
      const r = acc[g] || (acc[g] = { group: g, amount: 0, orders: 0 });
      r.amount += amt.paidAmount; r.orders++; return acc;
    }, {})).sort((a: any, b: any) => b.amount - a.amount);
    const topProducts = Object.values(orders.reduce((acc: any, o: any) => {
      for (const it of o.items || []) {
        const name = it.name || "Product";
        const r = acc[name] || (acc[name] = { name, quantity: 0, orders: 0, revenue: 0 });
        r.quantity += Number(it.quantity || 0); r.orders++;
        r.revenue += Number(it.price || 0) * Number(it.quantity || 0);
      }
      return acc;
    }, {})).sort((a: any, b: any) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 8);
    const paidByMethod = Object.values(customers.reduce((acc: any, c: any) => {
      for (const m of c.paidMethods) { const r = acc[m.method] || (acc[m.method] = { method: m.method, amount: 0, orders: 0 }); r.amount += m.amount; r.orders += m.orders; }
      return acc;
    }, {})).sort((a: any, b: any) => b.amount - a.amount);
    res.json({ success: true, data: forOperator(req, { customers, paidByMethod, paymentGroups, topProducts, meta: ledgerMeta, totals: { ...totals, customers: customers.length,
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
  // King 2026-12-24: staff must see which name(s) this account ordered with.
  const orderNamesOf = (orders: any[]) => {
    const map = new Map<string, any>();
    for (const o of [...(orders || [])].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))) {
      const name = String(o.address?.fullName || o.guestName || "").trim();
      if (!name) continue;
      const k = name.toLowerCase();
      const cur = map.get(k);
      if (cur) cur.count++;
      else map.set(k, { name, count: 1, lastOrderAt: o.createdAt || null });
    }
    return [...map.values()];
  };
  const summarizeOrders = (orders: any[]) => {
    const { summary } = costSummary(orders);
    return {
      orders: summary.totalOrders, total: summary.totalCost,
      paid: summary.paidAmount, due: summary.dueAmount, unpaid: summary.unpaidAmount,
      paidOrders: summary.paidOrders, dueOrders: summary.dueOrders, unpaidOrders: summary.unpaidOrders,
      pendingOrders: summary.pendingOrders, cancelledOrders: summary.cancelledOrders,
      lastOrderAt: orders[0]?.createdAt || null,
      orderNames: orderNamesOf(orders),
    };
  };

  const buildAdminCustomersFresh = async (searchRaw = "", operator = false) => {
    const search = String(searchRaw || "").trim().toLowerCase();
    // King search-speed: lean + field whitelist only (full user/order
    // documents incl. items/security were dragged over the wire on every
    // keystroke), and no populate stage — grouping needs only the user id.
    const [users, orders]: any[] = await Promise.all([
      User.find({ role: "customer" })
        .select("name email phone avatar role emailVerified phoneVerified isBlocked addresses wishlist createdAt updatedAt")
        .sort({ createdAt: -1 }).limit(500).lean(),
      Order.find({})
        .select("user guestName guestPhone address orderNumber total status paymentStatus paidAmount dueAmount createdAt")
        .sort({ createdAt: -1 }).limit(2000).lean(),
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
        ...adminCustomerProfile(u), accountName: u.name || "",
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
        accountName: latest.guestName || latest.address?.fullName || "Guest customer",
        email: latest.address?.email || "", phone: orderPhoneOf(latest),
        avatar: "", role: "customer", emailVerified: false, phoneVerified: false, isBlocked: false,
        addresses: list.map((o: any) => o.address).filter(Boolean),
        wishlistCount: 0, registeredAt: list[list.length - 1]?.createdAt, updatedAt: latest.createdAt,
        area: latest.address?.area || "", address: latest.address?.details || latest.address?.address || "",
        ...summarizeOrders(list),
      };
    });
    // King 2026-12-24: customer account count + serial number.
    // Serial is stable by joined date (oldest account = #1) and stays the
    // same under search/filter. Guests get their own G-serial.
    const byJoined = (a: any, b: any) =>
      +new Date(a.registeredAt || 0) - +new Date(b.registeredAt || 0)
      || String(a.key).localeCompare(String(b.key));
    [...registered].sort(byJoined).forEach((c: any, i: number) => {
      c.serial = i + 1; c.customerSerial = i + 1;
      c.totalCustomers = registered.length; c.totalGuests = guestRows.length;
    });
    [...guestRows].sort(byJoined).forEach((c: any, i: number) => {
      c.serial = `G${i + 1}`; c.customerSerial = `G${i + 1}`;
      c.totalCustomers = registered.length; c.totalGuests = guestRows.length;
    });
    let data = [...registered, ...guestRows].sort((a, b) =>
      +new Date(b.lastOrderAt || b.registeredAt || 0) - +new Date(a.lastOrderAt || a.registeredAt || 0));
    if (search) data = data.filter(c =>
      // Operator: name/area only — searching by phone/email would let them
      // reconstruct the masked number digit by digit.
      (operator ? [c.name, c.area, `#${c.serial ?? ""}`, ...(c.orderNames || []).map((x: any) => x.name)]
        : [c.name, c.email, c.phone, c.area, `#${c.serial ?? ""}`, ...(c.orderNames || []).map((x: any) => x.name)])
        .join(" ").toLowerCase().includes(search));
    return data;
  };

  // King search-speed: customer directory snapshot (15s, stale-while-
  // revalidate, dropped on any successful write). Searching filters the
  // snapshot in memory instead of rebuilding 500 users + 2000 orders.
  let customersLoading: Promise<any[]> | null = null;
  const refreshCustomersCache = (): Promise<any[]> => {
    if (customersLoading) return customersLoading;
    const gen = searchCacheGen;
    customersLoading = buildAdminCustomersFresh("", false)
      .then(rows => { if (gen === searchCacheGen) customersCache = { at: Date.now(), rows }; return rows; })
      .finally(() => { customersLoading = null; });
    return customersLoading;
  };
  const buildAdminCustomers = async (searchRaw = "", operator = false) => {
    let rows: any[];
    if (customersCache) {
      rows = customersCache.rows;
      if (Date.now() - customersCache.at > SEARCH_CACHE_TTL_MS)
        void refreshCustomersCache().catch(() => {});
    } else {
      rows = await refreshCustomersCache();
    }
    const search = String(searchRaw || "").trim().toLowerCase();
    if (!search) return rows;
    return rows.filter((c: any) =>
      // Operator: name/area only — searching by phone/email would let them
      // reconstruct the masked number digit by digit.
      (operator ? [c.name, c.area, `#${c.serial ?? ""}`, ...(c.orderNames || []).map((x: any) => x.name)]
        : [c.name, c.email, c.phone, c.area, `#${c.serial ?? ""}`, ...(c.orderNames || []).map((x: any) => x.name)])
        .join(" ").toLowerCase().includes(search));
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
      orders = await Order.find({ $or: [{ user: u._id },
        ...(phone ? [{ user: null, $or: [{ guestPhone: phone }, { "address.phone": phone }, { "address.phone": "+88" + phone }] }] : [])] })
        .sort({ createdAt: -1, _id: -1 });
      returns = await ReturnRequest.find({ user: u._id }).populate("order product", "orderNumber name").sort({ createdAt: -1 });
    } else if (key.startsWith("guest-")) {
      const legacyPhone = normalizeBdPhone(key.slice(6));
      if (legacyPhone) {
        orders = await Order.find({ user: null, $or: [{ guestPhone: legacyPhone },
          { "address.phone": legacyPhone }, { "address.phone": "+88" + legacyPhone }] })
          .sort({ createdAt: -1, _id: -1 });
      } else {
        const all: any[] = await Order.find({ user: null }).sort({ createdAt: -1 }).limit(2000);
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
    // King: same account serial + totals as the customers list.
    const directory = await buildAdminCustomers("").catch(() => [] as any[]);
    const mine = directory.find((c: any) => String(c.key) === String(profile.key || profile.id));
    return {
      customer: { ...profile, accountName: profile.name || "", orderNames: orderNamesOf(orders), addresses, area: addresses[0]?.area || "",
        serial: mine?.serial ?? null, customerSerial: mine?.customerSerial ?? null,
        totalCustomers: mine?.totalCustomers ?? directory.filter((c: any) => !c.isGuest).length,
        totalGuests: mine?.totalGuests ?? directory.filter((c: any) => c.isGuest).length,
        address: [addresses[0]?.details || addresses[0]?.address, addresses[0]?.house, addresses[0]?.road, addresses[0]?.flat].filter(Boolean).join(", ") },
      summary: {
        orders: summary.totalOrders, total: summary.totalCost, paid: summary.paidAmount,
        due: summary.dueAmount, unpaid: summary.unpaidAmount,
        paidOrders: summary.paidOrders, dueOrders: summary.dueOrders, unpaidOrders: summary.unpaidOrders,
        pendingOrders: summary.pendingOrders, cancelledOrders: summary.cancelledOrders,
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

  // King: coupon abuse view (admin + operator, view-only for operator).
  // Signals only — never auto-block: same phone on many accounts, many
  // coupon orders/discount, cancelled coupon orders, unverified new
  // accounts. Staff decide; every fix action below is audit-logged.
  app.get("/api/admin/coupons/abuse", auth, operatorAllowed, async (req, res) => {
    const [coupons, orders, customers]: any[] = await Promise.all([
      Coupon.find().sort({ usedCount: -1 }).limit(200).lean(),
      Order.find({ couponCode: { $exists: true, $nin: [null, ""] } })
        .sort({ createdAt: -1 }).limit(2000).lean(),
      User.find({ role: "customer" }).sort({ createdAt: -1 }).limit(1000)
        .select("name email phone phones emailVerified phoneVerified isBlocked createdAt").lean(),
    ]);
    const phoneCount = new Map<string, number>();
    for (const u of customers) {
      for (const raw of [u.phone, ...(u.phones || [])]) {
        const ph = normalizeBdPhone(raw);
        if (ph) phoneCount.set(ph, (phoneCount.get(ph) || 0) + 1);
      }
    }
    const byUser = new Map<string, any[]>();
    const byPhone = new Map<string, any[]>();
    for (const o of orders) {
      if (o.user) byUser.set(String(o.user), [...(byUser.get(String(o.user)) || []), o]);
      const ph = orderPhoneOf(o);
      if (ph) byPhone.set(ph, [...(byPhone.get(ph) || []), o]);
    }
    const suspects = customers.map((u: any) => {
      const own = byUser.get(String(u._id)) || [];
      const phs = [u.phone, ...(u.phones || [])].map(normalizeBdPhone).filter(Boolean);
      const samePhone = Math.max(1, ...phs.map((ph: string) => Math.max(
        phoneCount.get(ph) || 1,
        new Set((byPhone.get(ph) || []).map((o: any) => String(o.user || o.guestPhone || ""))).size)));
      const discountTotal = own.reduce((a: number, o: any) => a + (Number(o.discount) || 0), 0);
      const cancelled = own.filter((o: any) => ["Cancelled", "Refunded"].includes(o.status)).length;
      const codes = new Set(own.map((o: any) => o.couponCode)).size;
      const reasons: string[] = []; let score = 0;
      if (samePhone >= 3) { score += 40; reasons.push(`${samePhone} accounts on same mobile / একই মোবাইলে ${samePhone}টি অ্যাকাউন্ট`); }
      else if (samePhone === 2) { score += 15; reasons.push("2 accounts on same mobile / একই মোবাইলে ২টি অ্যাকাউন্ট"); }
      if (own.length >= 5) { score += 30; reasons.push(`${own.length} coupon orders / ${own.length}টি কুপন অর্ডার`); }
      else if (own.length >= 3) { score += 15; reasons.push(`${own.length} coupon orders / ${own.length}টি কুপন অর্ডার`); }
      if (codes >= 3) { score += 15; reasons.push(`${codes} different coupons used / ${codes}টি আলাদা কুপন ব্যবহার`); }
      if (cancelled >= 2) { score += 20; reasons.push(`${cancelled} cancelled/refunded coupon orders / ${cancelled}টি বাতিল/রিফান্ড কুপন অর্ডার`); }
      if (discountTotal >= 1000) { score += 15; reasons.push(`৳${discountTotal} total coupon discount / মোট ৳${discountTotal} কুপন ছাড়`); }
      if (!u.emailVerified && !u.phoneVerified && own.length >= 2) { score += 10; reasons.push("Unverified account using coupons / যাচাই ছাড়া অ্যাকাউন্টে কুপন"); }
      return { id: String(u._id), name: u.name || "", email: u.email || "",
        phone: u.phone || "", isBlocked: !!u.isBlocked,
        emailVerified: !!u.emailVerified, phoneVerified: !!u.phoneVerified,
        createdAt: u.createdAt, score, reasons,
        couponOrders: own.length, discountTotal, cancelled,
        accountsSamePhone: samePhone };
    }).filter((x: any) => x.score >= 25)
      .sort((a: any, b: any) => b.score - a.score).slice(0, 100);
    const couponRows = coupons.map((c: any) => {
      const own = orders.filter((o: any) => o.couponCode === c.code);
      return { code: c.code, isSpecial: !!c.isSpecial, isActive: c.isActive !== false,
        usedCount: c.usedCount || 0,
        uniqueUsers: new Set(own.map((o: any) => String(o.user || ""))).size,
        uniquePhones: new Set(own.map((o: any) => orderPhoneOf(o)).filter(Boolean)).size,
        orders: own.length,
        cancelledOrders: own.filter((o: any) => ["Cancelled", "Refunded"].includes(o.status)).length,
        discountTotal: own.reduce((a: number, o: any) => a + (Number(o.discount) || 0), 0) };
    }).sort((a: any, b: any) => b.discountTotal - a.discountTotal);
    const data = { summary: {
        couponOrders: orders.length,
        discountTotal: orders.reduce((a: number, o: any) => a + (Number(o.discount) || 0), 0),
        suspects: suspects.length,
        blockedCustomers: customers.filter((u: any) => u.isBlocked).length,
      }, coupons: couponRows, suspects };
    res.json({ success: true, data: forOperator(req, data) });
  });
  // King: customer account problem-fix tools (admin + operator, audited).
  // Safe only: block/unblock, logout all devices, send reset email.
  // Never reveals/sets a password, never marks verified for operator.
  app.post("/api/admin/customers/:id/fix", auth, operatorAllowed, async (req, res) => {
    const action = String(req.body?.action || "");
    if (!["block", "unblock", "revoke-sessions", "send-password-reset"].includes(action))
      return res.status(400).json({ success: false, message: "Invalid action" });
    const u: any = mongoose.isValidObjectId(req.params.id)
      ? await User.findOne({ _id: req.params.id, role: "customer" }) : null;
    if (!u) return res.status(404).json({ success: false, message: "Customer not found (guest has no account to fix) / কাস্টমার পাওয়া যায়নি" });
    const reason = String(req.body?.reason || "").slice(0, 200);
    let message = "";
    if (action === "block" || action === "unblock") {
      u.isBlocked = action === "block";
      if (u.isBlocked) u.tokenVersion = (u.tokenVersion || 0) + 1;
      await u.save();
      if (u.isBlocked) await revokeUserSessions(u._id);
      message = u.isBlocked ? "Customer account blocked / কাস্টমার অ্যাকাউন্ট বন্ধ করা হয়েছে"
        : "Customer account unblocked / কাস্টমার অ্যাকাউন্ট চালু করা হয়েছে";
    } else if (action === "revoke-sessions") {
      u.tokenVersion = (u.tokenVersion || 0) + 1;
      await u.save(); await revokeUserSessions(u._id);
      message = "Logged out from all devices / সব ডিভাইস থেকে লগআউট করা হয়েছে";
    } else {
      if (!u.email) return res.status(400).json({ success: false,
        message: "Customer has no email — reset email cannot be sent / কাস্টমারের ইমেইল নেই" });
      if (secOf(u).faceEnabled) return res.status(400).json({ success: false,
        message: "Face verification is on — customer must use Forgot Password with face / ফেস চালু আছে — কাস্টমারকে ফেস দিয়ে পাসওয়ার্ড ভুলে গেছি ব্যবহার করতে হবে" });
      const r: any = await issueOtp(u.email, "email", "reset");
      if (r.error) return res.status(r.status || 400).json({ success: false, message: r.error });
      message = "Password reset code emailed to customer / পাসওয়ার্ড রিসেট কোড কাস্টমারের ইমেইলে পাঠানো হয়েছে";
    }
    logActivity(req, `customer-${action}`,
      `${u.name || ""} (${maskEmail(u.email || "")} ${maskPhone(u.phone || "")})${reason ? ` — ${reason}` : ""}`);
    if (req.user.role === "operator") {
      await Notification.create({ audience: "admin", adminOnly: true, category: "security",
        recipientRoles: ["admin", "manager"], type: "customer-fix",
        title: "🛠 অপারেটর কাস্টমার অ্যাকাউন্টে কাজ করেছেন / Operator used customer account tool",
        message: `${req.user.name || ""} → ${action}: ${u.name || ""} (${maskPhone(u.phone || "")})${reason ? ` — ${reason}` : ""}` })
        .catch(() => {});
    }
    res.json({ success: true, message,
      data: { id: String(u._id), isBlocked: !!u.isBlocked } });
  });

  app.get("/api/admin/customers", auth, operatorAllowed, async (req, res) => {
    const data = await buildAdminCustomers(String(req.query.search || ""), req.user.role === "operator");
    res.json({ success: true, data: forOperator(req, data) });
  });
  app.get("/api/admin/customers/export.csv", auth, blockOperatorDownload("সব কাস্টমার তথ্য শিট / All customers info sheet"), async (req, res) => {
    const rows = await buildAdminCustomers(String(req.query.search || ""));
    const lines = [csvLine(["Name","Type","Email","Phone","Area","Address","Email Verified","Phone Verified","Registered At","Orders","Total (BDT)","Paid (BDT)","Due (BDT)","Unpaid (BDT)","Last Order At"])];
    for (const c of rows) lines.push(csvLine([c.name, c.isGuest ? "Guest" : "Registered", c.email, c.phone, c.area, c.address,
      c.emailVerified ? "Yes" : "No", c.phoneVerified ? "Yes" : "No", c.registeredAt ? dhakaDate(c.registeredAt) : "",
      c.orders, c.total, c.paid, c.due, c.unpaid, c.lastOrderAt ? dhakaDate(c.lastOrderAt) : ""]));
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
      csvLine(["Generated At", dhakaDate(new Date())]),
      csvLine(["Name", c.name]), csvLine(["Type", c.isGuest ? "Guest" : "Registered"]),
      csvLine(["Email", c.email]), csvLine(["Phone", c.phone]), csvLine(["Area", c.area]),
      csvLine(["Email Verified", c.emailVerified ? "Yes" : "No"]),
      csvLine(["Phone Verified", c.phoneVerified ? "Yes" : "No"]),
      csvLine(["Registered At", c.registeredAt ? dhakaDate(c.registeredAt) : ""]),
      csvLine(["Orders", s.orders]), csvLine(["Total (BDT)", s.total]),
      csvLine(["Paid (BDT)", s.paid]), csvLine(["Due (BDT)", s.due]), csvLine(["Unpaid (BDT)", s.unpaid]),
      "", csvLine(["Addresses"]),
      ...(c.addresses || []).map((a: any) => csvLine([a.label || "Address", a.fullName || c.name, a.phone || c.phone, sheetAddress(a), a.instructions || ""])),
      "", csvLine(["Order Number","Date","Status","Payment Method","Payment Status","Items","Total (BDT)","Paid (BDT)","Due (BDT)","Delivery Address"]),
      ...data.orders.map((o: any) => csvLine([o.orderNumber, o.createdAt ? dhakaDate(o.createdAt) : "", o.status,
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
    const r: any = mongoose.isValidObjectId(req.params.id) ? await ReturnRequest.findById(req.params.id) : null;
    if (!r) return res.status(404).json({ success: false, message: "Return not found" });
    const set: any = {};
    if (req.body?.status !== undefined) {
      if (!["Requested", "Approved", "Rejected", "Inspected", "Refunded", "Replaced"].includes(req.body.status))
        return res.status(400).json({ success: false, message: "Invalid return status" });
      // Audit 2026-12-24: no jumping straight to Refunded/Replaced and
      // no reopening a finished return (double-stock / double-refund).
      const FLOW: Record<string, string[]> = {
        Requested: ["Requested", "Approved", "Rejected"],
        Approved: ["Approved", "Inspected", "Rejected"],
        Inspected: ["Inspected", "Refunded", "Replaced", "Rejected"],
        Rejected: ["Rejected"], Refunded: ["Refunded"], Replaced: ["Replaced"],
      };
      if (!(FLOW[r.status] || []).includes(req.body.status))
        return res.status(409).json({ success: false, code: "RETURN_FLOW",
          message: `Return cannot go from ${r.status} to ${req.body.status} / রিটার্ন ${r.status} থেকে ${req.body.status} করা যাবে না` });
      if (req.body.status === "Refunded" && r.status !== "Refunded"
        && !String(req.body?.refundReference || "").trim() && !r.refundReference)
        return res.status(400).json({ success: false, message: "Refund reference দিন (bKash/bank TrxID) / Give the refund reference" });
      set.status = req.body.status;
      if (req.body.status === "Refunded" && String(req.body?.refundReference || "").trim())
        set.refundReference = String(req.body.refundReference).trim().slice(0, 160);
    }
    // Once stock was counted (resalable/damaged) condition is locked:
    // flipping it would count the same item in both stocks.
    if (req.body?.condition !== undefined && (r.restocked || r.damagedCounted)
        && req.body.condition !== r.condition)
      return res.status(409).json({ success: false, code: "RETURN_COUNTED",
        message: "Stock already counted for this return — condition cannot change / এই রিটার্নের স্টক গোনা হয়ে গেছে" });
    if (req.body?.condition !== undefined) {
      if (!["unknown", "resalable", "damaged"].includes(req.body.condition))
        return res.status(400).json({ success: false, message: "Invalid condition" });
      set.condition = req.body.condition;
    }
    if (req.body?.refundAmount !== undefined) {
      const v = Number(req.body.refundAmount);
      const ord: any = await Order.findById(r.order).select("total paidAmount").lean();
      // Cumulative cap: all returns on this order together cannot
      // refund more than the customer actually paid (or order total).
      const others: any[] = await ReturnRequest.find(
        { order: r.order, _id: { $ne: r._id }, status: { $in: ["Refunded", "Replaced", "Inspected"] } })
        .select("refundAmount").lean();
      const already = others.reduce((a, x) => a + Number(x.refundAmount || 0), 0);
      const cap = Math.min(Number(ord?.total || 0),
        Number(ord?.paidAmount || 0) > 0 ? Number(ord.paidAmount) : Number(ord?.total || 0));
      if (!Number.isFinite(v) || v < 0 || already + v > cap)
        return res.status(400).json({ success: false,
          message: `Refund total cannot exceed ৳${cap} for this order / এই অর্ডারে মোট refund ৳${cap} এর বেশি হবে না` });
      set.refundAmount = v;
    }
    const updated: any = await ReturnRequest.findByIdAndUpdate(r._id, { $set: set }, { new: true, runValidators: true });
    Object.assign(r, updated.toObject());
    // Audit fix: rejecting the last open return restores the order to
    // Delivered (it was stuck in ReturnRequested forever, blocking any
    // future return). Other open returns keep ReturnRequested.
    if (r.status === "Rejected") {
      const open = await ReturnRequest.countDocuments(
        { order: r.order, status: { $nin: ["Rejected", "Refunded", "Replaced"] } });
      if (!open)
        await Order.updateOne({ _id: r.order, status: "ReturnRequested" },
          { $set: { status: "Delivered" },
            $push: { statusHistory: { status: "Delivered", note: "Return rejected" } } })
          .catch(() => {});
    }
    // Only inspected resalable items go back to sellable stock, exactly
    // once — claimed atomically so racing staff cannot double-restock.
    if (r.status === "Inspected" && r.condition === "resalable" && r.product) {
      const claim = await ReturnRequest.updateOne(
        { _id: r._id, restocked: { $ne: true } }, { $set: { restocked: true } });
      if (claim.modifiedCount) {
        r.restocked = true;
        await Product.findByIdAndUpdate(r.product, { $inc: { physicalStock: r.quantity } });
        await InventoryTx.create({ product: r.product, type: "Return", quantity: r.quantity, by: req.user._id });
      }
    }
    if (r.status === "Inspected" && r.condition === "damaged" && r.product) {
      const claim = await ReturnRequest.updateOne(
        { _id: r._id, damagedCounted: { $ne: true } }, { $set: { damagedCounted: true } });
      if (claim.modifiedCount) {
        r.damagedCounted = true;
        await Product.findByIdAndUpdate(r.product, { $inc: { damagedStock: r.quantity } });
      }
    }
    if (["Refunded", "Replaced"].includes(r.status)) {
      const open = await ReturnRequest.countDocuments(
        { order: r.order, status: { $nin: ["Rejected", "Refunded", "Replaced"] } });
      if (!open) {
        const ord: any = await Order.findById(r.order).select("total paidAmount").lean();
        const refundedTotal = (await ReturnRequest.find(
          { order: r.order, status: "Refunded" }).select("refundAmount").lean())
          .reduce((a: number, x: any) => a + Number(x.refundAmount || 0), 0);
        const fullyRefunded = r.status === "Refunded" && ord
          && refundedTotal >= Math.min(Number(ord.total || 0), Number(ord.paidAmount || ord.total || 0));
        await Order.updateOne({ _id: r.order, status: { $in: ["ReturnRequested", "Delivered", "Returned"] } },
          { $set: { status: fullyRefunded ? "Refunded" : "Returned",
              ...(fullyRefunded ? { paymentStatus: "Refunded", paidAmount: 0, dueAmount: 0 } : {}) },
            $push: { statusHistory: { status: fullyRefunded ? "Refunded" : "Returned",
              note: `Return ${r.status.toLowerCase()}` } } }).catch(() => {});
      }
    }
    logActivity(req, "return-update", `${r._id}: ${r.status}/${r.condition}`);
    res.json({ success: true, data: r });
  });


  // ---------- ADMIN GLOBAL SEARCH (King: find product fast, fix price/details) ----------
  app.get("/api/admin/search", ...A, async (req, res) => {
    const q = String(req.query.q || "").trim().slice(0, 80);
    if (q.length < 2) return res.json({ success: true, data: { products: [], orders: [], customers: [] } });
    const rx = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    // Products only: typed Bangla/Roman synonyms (dim/ডিম -> egg). Order and
    // customer search keep the literal query (no PII search widening).
    const productOr = [...new Set([q, expandedSearchPhrase(q)].filter(Boolean))].flatMap((p) => {
      const prx = { $regex: escapeRegex(p), $options: "i" };
      return [{ name: prx }, { sku: prx }, { barcode: prx }, { tags: prx }];
    });
    const isOp = req.user?.role === "operator";
    // King search-speed: lean + whitelisted fields + first image only
    // (full product docs with every base64 image used to cross the wire),
    // category/brand names joined from parallel taxonomy queries.
    const [products, orders, customers, cats, brands]: any[] = await Promise.all([
      Product.find({ $or: productOr })
        .select("name sku price discountPrice physicalStock reservedStock category brand isActive tags")
        .slice("images", 1).sort({ createdAt: -1 }).limit(50).lean(),
      // Operator search: order number + customer name only (no phone oracle).
      Order.find({ $or: isOp
          ? [{ orderNumber: rx }, { guestName: rx }, { "address.fullName": rx }]
          : [{ orderNumber: rx }, { guestName: rx }, { guestPhone: rx }, { "address.fullName": rx }, { "address.phone": rx }] })
        .select("orderNumber total status paymentStatus paymentMethod guestName guestPhone address createdAt")
        .populate("user", "name").sort({ createdAt: -1 }).limit(10).lean(),
      User.find({ role: "customer", $or: isOp ? [{ name: rx }] : [{ name: rx }, { email: rx }, { phone: rx }] })
        .select("name email phone avatar").sort({ createdAt: -1 }).limit(10).lean(),
      Category.find({}).select("name").lean(),
      Brand.find({}).select("name").lean(),
    ]);
    const catName = new Map(cats.map((c: any) => [String(c._id), c.name]));
    const brandName = new Map(brands.map((b: any) => [String(b._id), b.name]));
    // Relevance first (chocolate before chocolate-flavoured carriers),
    // then the historic top-10 cut.
    const rankedProducts = [...products].sort((a: any, b: any) =>
      catalogSearchScore({ ...b, category: { name: catName.get(String(b.category)) || "" }, brand: { name: brandName.get(String(b.brand)) || "" } }, q)
      - catalogSearchScore({ ...a, category: { name: catName.get(String(a.category)) || "" }, brand: { name: brandName.get(String(a.brand)) || "" } }, q)
      || +new Date(b.createdAt || 0) - +new Date(a.createdAt || 0)).slice(0, 10);
    res.json({ success: true, data: forOperator(req, {
      products: rankedProducts.map((p: any) => ({
        id: String(p._id), name: p.name, sku: p.sku || "", price: p.price,
        discountPrice: p.discountPrice || null, effectivePrice: effectivePrice(p),
        availableStock: availableStock(p), image: p.images?.[0] || "",
        category: catName.get(String(p.category)) || "", brand: brandName.get(String(p.brand)) || "", isActive: p.isActive,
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
  app.get("/api/admin/settings/notifications", auth, managerOnly, async (_req, res) => {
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

  // ---------- NOTIFICATION DEVICES (all roles) ----------
  const cleanCategories = (v: any) => Array.isArray(v)
    ? [...new Set(v.map(String).filter(c => (NOTIFICATION_CATEGORIES as readonly string[]).includes(c)))] : undefined;
  app.get("/api/notifications/push/status", auth, async (req, res) => {
    res.json({ success: true, data: { fcmConfigured: fcmConfigured(), role: req.user.role,
      devices: await DeviceToken.countDocuments({ user: req.user._id, enabled: true }),
      webSubscriptions: await PushSubscription.countDocuments({ user: req.user._id, enabled: { $ne: false } }) } });
  });
  app.post("/api/notifications/devices", auth, async (req, res) => {
    const token = String(req.body?.token || "").trim();
    if (token.length < 20 || token.length > 4096)
      return res.status(400).json({ success: false, message: "Invalid device token" });
    const existing: any = await DeviceToken.findOne({ token });
    if (existing && String(existing.user) !== String(req.user._id)
      && ["admin", "manager", "operator"].includes(existing.role)
      && !["admin", "manager"].includes(req.user.role))
      return res.status(409).json({ success: false, message: "Device token belongs to another staff account" });
    await DeviceToken.findOneAndUpdate({ token }, { $set: {
      user: req.user._id, role: req.user.role,
      platform: String(req.body?.platform || "android").slice(0, 30),
      app: String(req.body?.app || "").slice(0, 40),
      deviceName: String(req.body?.deviceName || "").slice(0, 120),
      ...(cleanCategories(req.body?.categories) ? { categories: cleanCategories(req.body.categories) } : {}),
      enabled: req.body?.enabled !== false, lastSeenAt: new Date(),
    } }, { upsert: true, new: true });
    res.json({ success: true, data: { registered: true, moved: !!(existing && String(existing.user) !== String(req.user._id)),
      fcmConfigured: fcmConfigured() } });
  });
  app.patch("/api/notifications/devices", auth, async (req, res) => {
    const token = String(req.body?.token || "").trim();
    const set: any = { lastSeenAt: new Date() };
    if (cleanCategories(req.body?.categories)) set.categories = cleanCategories(req.body.categories);
    if (req.body?.enabled !== undefined) set.enabled = !!req.body.enabled;
    const d = await DeviceToken.findOneAndUpdate({ token, user: req.user._id }, { $set: set }, { new: true });
    if (!d) return res.status(404).json({ success: false, message: "Device not found" });
    res.json({ success: true, data: { categories: d.categories, enabled: d.enabled } });
  });
  app.delete("/api/notifications/devices", auth, async (req, res) => {
    await DeviceToken.deleteOne({ token: String(req.body?.token || ""), user: req.user._id });
    res.json({ success: true, message: "Device unregistered" });
  });
  // Customer/staff Web Push (PWA/browser route; native apps use FCM above).
  app.get("/api/notifications/push/public-key", auth, async (_req, res) => {
    try {
      const v = await getVapid();
      res.json({ success: true, data: { publicKey: v.publicKey } });
    } catch (e: any) {
      console.error("web-push public-key failed:", e?.message || e);
      res.status(503).json({ success: false, message: "Push notification ekhon ready na, pore abar try korun / Push notifications are not ready right now" });
    }
  });
  app.post("/api/notifications/push/subscribe", auth, async (req, res) => {
    const sub = req.body?.subscription || req.body;
    const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
    let ok = false;
    try { const u = new URL(endpoint);
      ok = u.protocol === "https:" && endpoint.length <= 1000
        && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/.test(u.hostname);
    } catch {}
    if (!ok || typeof sub?.keys?.p256dh !== "string" || typeof sub?.keys?.auth !== "string"
      || sub.keys.p256dh.length > 200 || sub.keys.auth.length > 100)
      return res.status(400).json({ success: false, message: "Invalid push subscription" });
    const existingSub: any = await PushSubscription.findOne({ endpoint });
    if (existingSub?.user && String(existingSub.user) !== String(req.user._id)
      && ["admin", "manager", "operator"].includes(existingSub.role)
      && !["admin", "manager"].includes(req.user.role))
      return res.status(409).json({ success: false, message: "Push subscription belongs to another staff account" });
    await PushSubscription.findOneAndUpdate({ endpoint }, { $set: {
      keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, user: req.user._id, role: req.user.role,
      ...(cleanCategories(req.body?.categories) ? { categories: cleanCategories(req.body.categories) } : {}),
      enabled: true, userAgent: String(req.headers["user-agent"] || "").slice(0, 200),
    } }, { upsert: true, new: true });
    res.json({ success: true, data: { subscribed: true } });
  });
  app.post("/api/notifications/push/unsubscribe", auth, async (req, res) => {
    if (typeof req.body?.endpoint === "string" && req.body.endpoint)
      await PushSubscription.deleteOne({ endpoint: req.body.endpoint, user: req.user._id });
    res.json({ success: true, message: "Unsubscribed" });
  });

  // ---------- WEB PUSH (admin alarm outside website) ----------
  app.get("/api/admin/push/public-key", ...A, async (_req, res) => {
    try {
      const v = await getVapid();
      res.json({ success: true, data: { publicKey: v.publicKey, subscriptions: await PushSubscription.countDocuments({}) } });
    } catch (e: any) {
      console.error("web-push admin public-key failed:", e?.message || e);
      res.status(503).json({ success: false, message: "Push notification ekhon ready na, pore abar try korun / Push notifications are not ready right now" });
    }
  });
  app.post("/api/admin/push/subscribe", ...A, async (req, res) => {
    const sub = req.body?.subscription || req.body;
    const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
    let endpointOk = false;
    try { const u = new URL(endpoint);
      endpointOk = u.protocol === "https:" && endpoint.length <= 1000
        && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/.test(u.hostname);
    } catch {}
    if (!endpointOk || typeof sub?.keys?.p256dh !== "string" || typeof sub?.keys?.auth !== "string"
      || sub.keys.p256dh.length > 200 || sub.keys.auth.length > 100)
      return res.status(400).json({ success: false, message: "Invalid push subscription" });
    // An endpoint already bound to another staff account cannot be stolen
    // (that would redirect/stop the owner's alarm); admin/manager may move it.
    const existing: any = await PushSubscription.findOne({ endpoint });
    if (existing?.user && String(existing.user) !== String(req.user._id)
      && !["admin", "manager"].includes(req.user.role))
      return res.status(409).json({ success: false, message: "Push subscription belongs to another account" });
    await PushSubscription.findOneAndUpdate({ endpoint },
      { $set: { keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, user: req.user._id, role: req.user.role,
          enabled: true, userAgent: String(req.headers["user-agent"] || "").slice(0, 200) } },
      { upsert: true, new: true });
    res.json({ success: true, data: { subscriptions: await PushSubscription.countDocuments({}) } });
  });
  app.post("/api/admin/push/unsubscribe", ...A, async (req, res) => {
    // Own subscription only (admin/manager may remove any): an operator
    // must not silence the admin's alarm device.
    if (typeof req.body?.endpoint === "string" && req.body.endpoint) {
      const filter: any = { endpoint: req.body.endpoint };
      if (!["admin", "manager"].includes(req.user.role)) filter.user = req.user._id;
      await PushSubscription.deleteOne(filter);
    }
    res.json({ success: true, data: { subscriptions: await PushSubscription.countDocuments({}) } });
  });
  // King: send a test notification to MY OWN devices only (all roles).
  // Creates a bell row + Web Push + FCM (if configured). Never spams others.
  app.post("/api/notifications/push/test", auth, rateLimit({ windowMs: 60_000, max: 5 }), async (req, res) => {
    const payload = { title: "🔔 Test notification", body: "Firoza Super Shop notifications are working.",
      url: "/orders", tag: "firoza-test", category: "system" };
    try {
      await Notification.create({ user: req.user._id, audience: req.user.role === "customer" ? "customer" : "admin",
        recipientUsers: [req.user._id], title: payload.title, message: payload.body,
        type: "system", category: "system", link: "/orders" });
    } catch {}
    const [push, fcm] = await Promise.allSettled([
      sendPushToUsers([String(req.user._id)], payload),
      sendFcmToUsers([String(req.user._id)], payload),
    ]);
    res.json({ success: true, data: {
      push: push.status === "fulfilled" ? push.value : { sent: 0, failed: 0, subscriptions: 0 },
      fcm: fcm.status === "fulfilled" ? fcm.value : { configured: fcmConfigured(), sent: 0, failed: 0, devices: 0 },
      fcmConfigured: fcmConfigured(),
    } });
  });
  // Test blast also messages the owner on WhatsApp: admin/manager only.
  app.post("/api/admin/push/test", auth, managerOnly, async (_req, res) => {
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
    // Atomic add: concurrent signups cannot overwrite each other's email.
    const s: any = await Setting.findOneAndUpdate({ key: "newsletter" },
      { $addToSet: { newsletterEmails: email } }, { upsert: true, new: true });
    if ((s?.newsletterEmails || []).length > 5000)
      await Setting.updateOne({ key: "newsletter" },
        { $set: { newsletterEmails: s.newsletterEmails.slice(-5000) } });
    res.json({ success: true, message: "ধন্যবাদ! অফারের খবর পাবেন।" });
  });

  // ---------- AI AGENT (website chat + WhatsApp) ----------
  app.post("/api/agent/chat", rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
    const { message, phone } = req.body || {};
    if (!message) return res.status(400).json({ success: false, message: "Message required" });
    const r = await agentReply(String(message).slice(0, 1000), phone || req.ip);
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
    // HMAC over the exact raw bytes Meta sent (captured in express.json
    // verify); re-serialized JSON differs in spacing/key order and the
    // signature would never match in production.
    const raw: Buffer = (req as any).rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(raw).digest("hex");
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)))
      return res.sendStatus(403);
    res.sendStatus(200); // ack Meta immediately
    try {
      const messages = (req.body?.entry || [])
        .flatMap((e: any) => e?.changes || [])
        .flatMap((c: any) => c?.value?.messages || [])
        .slice(0, 20);
      for (const m of messages) {
        if (typeof m.text?.body === "string") m.text.body = m.text.body.slice(0, 1000);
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
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    console.error(err?.message);
    // King: bug hole Admin notification + email (deduped 1/error/hour).
    if (!err?.status && err?.code !== 11000 && err?.name !== "CastError" && err?.name !== "ValidationError")
      void reportBug({ source: "server", kind: "server-error",
        message: String(err?.message || "Server error"), page: req.path,
        userAgent: String(req.headers["user-agent"] || "") });
    if (err?.status) return res.status(err.status).json({ success: false, message: err.message });
    if (err?.type === "entity.too.large") return res.status(413).json({ success: false, message: "Payload too large" });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ success: false, message: "Invalid JSON" });
    if (err?.name === "CastError" || err?.name === "ValidationError")
      return res.status(400).json({ success: false, message: "Invalid data" });
    res.status(err?.code === 11000 ? 409 : 500).json({ success: false, message: err?.code === 11000 ? "Duplicate value" : "Server error" });
  });
  return app;
}
