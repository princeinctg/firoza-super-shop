import crypto from "crypto";
import type { Request } from "express";

/**
 * Master security helpers (customer + admin only; operator excluded).
 * Pure / provider-ready pieces live here so app.ts stays route wiring:
 * request context (IP/device/browser/approx location), TOTP (RFC 4226/
 * 6238), AES-256-GCM secret encryption, recovery codes, redirect safety,
 * and the face-verification provider interface.
 *
 * Face verification is intentionally NOT faked: no liveness, no matching,
 * no stored face image/template until a real provider is configured and
 * implemented behind FaceVerificationProvider. The default provider
 * reports configured=false and every enrollment attempt is refused.
 */

export const SECURITY_ROLES = ["customer", "admin"] as const;
export const isSecurityRole = (role: any) => (SECURITY_ROLES as readonly string[]).includes(String(role || ""));

// ---------------------------------------------------------------- context
export interface RequestContext {
  ip: string; device: string; browser: string; os: string;
  location: string; userAgent: string; fingerprint: string; at: Date;
}

const header = (req: Request, name: string) => {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v || "").toString().trim();
};
const cleanGeo = (v: string) => {
  try { return decodeURIComponent(v).replace(/[^\p{L}\p{N} .,'-]/gu, "").trim().slice(0, 60); }
  catch { return v.replace(/[^\w .,'-]/g, "").trim().slice(0, 60); }
};

export function parseUserAgent(ua: string): { device: string; browser: string; os: string } {
  const s = String(ua || "");
  const os = /Android/i.test(s) ? "Android"
    : /iPhone|iPad|iPod/i.test(s) ? "iOS"
    : /Windows/i.test(s) ? "Windows"
    : /Mac OS X|Macintosh/i.test(s) ? "macOS"
    : /CrOS/i.test(s) ? "ChromeOS"
    : /Linux/i.test(s) ? "Linux" : "Unknown OS";
  const device = /iPad|Tablet/i.test(s) ? "Tablet"
    : /Mobi|Android|iPhone|iPod/i.test(s) ? "Mobile phone"
    : /Windows|Macintosh|Linux|CrOS/i.test(s) ? "Computer" : "Unknown device";
  // Order matters: Edge/Opera/Samsung UAs also contain "Chrome".
  const browser = /Edg\//i.test(s) ? "Microsoft Edge"
    : /OPR\/|Opera/i.test(s) ? "Opera"
    : /SamsungBrowser/i.test(s) ? "Samsung Internet"
    : /Firefox\//i.test(s) ? "Firefox"
    : /CriOS|Chrome\//i.test(s) ? "Chrome"
    : /Safari\//i.test(s) ? "Safari" : "Unknown browser";
  return { device, browser, os };
}

export function requestContext(req: Request): RequestContext {
  const ua = header(req, "user-agent").slice(0, 300);
  const { device, browser, os } = parseUserAgent(ua);
  const deviceName = String((req as any).body?.deviceName || header(req, "x-device-name") || "")
    .replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 60);
  // Approximate location ONLY from geo headers a trusted proxy/CDN already
  // attached. No third-party IP lookup: it would leak customer IPs to an
  // outside service and is often wrong on mobile networks anyway.
  const city = cleanGeo(header(req, "cf-ipcity") || header(req, "x-vercel-ip-city") || header(req, "x-geo-city"));
  const region = cleanGeo(header(req, "x-vercel-ip-country-region") || header(req, "x-geo-region"));
  const country = cleanGeo(header(req, "cf-ipcountry") || header(req, "x-vercel-ip-country") || header(req, "x-geo-country"));
  const location = [city, region, country].filter(Boolean).join(", ") || "Unknown (network did not provide it)";
  const ip = String(req.ip || header(req, "x-forwarded-for").split(",")[0] || "").trim().slice(0, 80);
  // Device fingerprint: browser/device identity, deliberately NOT the IP
  // (mobile IPs rotate constantly and would cry wolf on every login).
  const lang = header(req, "accept-language").split(",")[0].slice(0, 20);
  const fingerprint = crypto.createHash("sha256")
    .update(`${ua}|${deviceName}|${lang}`).digest("hex");
  return {
    ip, browser, os, location, userAgent: ua, fingerprint, at: new Date(),
    device: deviceName ? `${deviceName} (${device}, ${os})` : `${device} (${os})`,
  };
}

export const dhakaTime = (d: Date | string | number = new Date()) =>
  new Date(d).toLocaleString("en-GB", {
    timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true,
  }) + " (Asia/Dhaka)";

// ---------------------------------------------------------------- tokens
const hmacSecret = () => process.env.JWT_SECRET || "dev-only-change-me";
export const hashSecurityToken = (raw: string) =>
  crypto.createHmac("sha256", hmacSecret()).update(`firoza-security:${raw}`).digest("hex");
export const newSecurityToken = () => crypto.randomBytes(32).toString("base64url");
export const timingSafeEqualStr = (a: string, b: string) => {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

// ------------------------------------------------------- secret encryption
// AES-256-GCM. Key: SECURITY_ENCRYPTION_KEY (any strong string, hashed to
// 32 bytes) preferred; falls back to a JWT_SECRET-derived key so existing
// deployments work with zero new env. Rotating the key source makes stored
// TOTP secrets unreadable (users re-enroll) — set the dedicated env in prod.
function encryptionKey(): Buffer {
  const material = process.env.SECURITY_ENCRYPTION_KEY
    ? `firoza-security-enc:${process.env.SECURITY_ENCRYPTION_KEY}`
    : `firoza-security-enc-from-jwt:${hmacSecret()}`;
  return crypto.createHash("sha256").update(material).digest();
}
export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"),
    body.toString("base64url")].join(".");
}
export function decryptSecret(enc: string): string | null {
  try {
    const [v, iv, tag, body] = String(enc || "").split(".");
    if (v !== "v1" || !iv || !tag || !body) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch { return null; }
}

// ------------------------------------------------------------------- TOTP
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer | null {
  const clean = String(s || "").toUpperCase().replace(/[\s=-]/g, "");
  if (!clean || /[^A-Z2-7]/.test(clean)) return null;
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export const generateTotpSecret = () => base32Encode(crypto.randomBytes(20));

export function totpCode(secretBase32: string, atMs = Date.now(), digits = 6): string | null {
  const key = base32Decode(secretBase32);
  if (!key?.length) return null;
  const counter = Math.floor(atMs / 30_000);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16)
    | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, "0");
}
/** ±1 step window for clock drift; constant-time compare per candidate. */
export function verifyTotp(secretBase32: string, code: string, atMs = Date.now()): boolean {
  const given = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(given)) return false;
  let ok = false;
  for (const drift of [-30_000, 0, 30_000]) {
    const expected = totpCode(secretBase32, atMs + drift);
    if (expected && timingSafeEqualStr(expected, given)) ok = true;
  }
  return ok;
}
export const totpAuthUrl = (secret: string, account: string) =>
  `otpauth://totp/${encodeURIComponent("Firoza Super Shop")}:${encodeURIComponent(account)}`
  + `?secret=${secret}&issuer=${encodeURIComponent("Firoza Super Shop")}&algorithm=SHA1&digits=6&period=30`;

// ---------------------------------------------------------- recovery codes
export const generateRecoveryCodes = (count = 10): string[] =>
  Array.from({ length: count }, () => {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase(); // 10 hex chars
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
export const hashRecoveryCode = (code: string) =>
  crypto.createHmac("sha256", hmacSecret())
    .update(`firoza-recovery:${String(code).toUpperCase().replace(/[^A-Z0-9]/g, "")}`).digest("hex");
export const isRecoveryCodeShape = (code: string) =>
  /^[A-F0-9]{5}-?[A-F0-9]{5}$/i.test(String(code || "").trim());

// ------------------------------------------------------------ redirect safety
/** Internal-path-only redirect target (anti open-redirect / phishing). */
export function safeInternalPath(v: any, fallback = "/orders"): string {
  let n = String(v || "");
  try { n = decodeURIComponent(n); } catch { return fallback; }
  if (!n.startsWith("/") || n.startsWith("//") || n.includes("\\")
    || /[\u0000-\u001f\u007f]/.test(n) || /^\/[^/]*:/.test(n)) return fallback;
  return n.slice(0, 200);
}
/** Absolute return origin must be on the allowlist (exact origin match). */
export function safeAllowlistedOrigin(v: any, allowlist: string[]): string {
  try {
    const o = new URL(String(v || "")).origin;
    return allowlist.includes(o) ? o : allowlist[0];
  } catch { return allowlist[0]; }
}

// ------------------------------------------------------ face provider (stub)
export interface FaceEnrollmentResult { enrollmentId: string; provider: string }
export interface FaceVerificationProvider {
  readonly name: string;
  readonly configured: boolean;
  /** Real providers run consented enrollment + liveness here. */
  enroll(userId: string, imageDataUrl: string): Promise<FaceEnrollmentResult>;
  verify(userId: string, enrollmentId: string, imageDataUrl: string): Promise<boolean>;
  deleteEnrollment(userId: string, enrollmentId: string): Promise<void>;
}
/**
 * Default provider: nothing configured. It never pretends to enroll or
 * match — callers must surface the blocker to the user. To go live, set
 * FACE_PROVIDER + provider credentials in env and implement this interface
 * against that vendor (liveness + template storage on the vendor side;
 * raw face images must never be stored in our DB).
 */
export class UnconfiguredFaceProvider implements FaceVerificationProvider {
  readonly name = process.env.FACE_PROVIDER || "none";
  readonly configured = false;
  async enroll(): Promise<FaceEnrollmentResult> {
    throw new Error("Face verification provider is not configured");
  }
  async verify(): Promise<boolean> { return false; }
  async deleteEnrollment(): Promise<void> { /* nothing was ever stored */ }
}
export const faceProvider: FaceVerificationProvider = new UnconfiguredFaceProvider();
export const faceStatus = () => ({
  configured: faceProvider.configured,
  provider: faceProvider.name,
  blocker: faceProvider.configured ? null
    : "Face-verification provider is not configured (FACE_PROVIDER + vendor credentials + liveness implementation required). Enrollment is disabled; nothing is faked.",
});
