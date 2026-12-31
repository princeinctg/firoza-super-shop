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

// Audit fix: manager gets the same 2FA/face/password-email protections
// as admin (manager has money/PII/settings power); operator excluded.
export const SECURITY_ROLES = ["customer", "admin", "manager"] as const;
export const isSecurityRole = (role: any) => (SECURITY_ROLES as readonly string[]).includes(String(role || ""));

// ---------------------------------------------------------------- context
export interface RequestContext {
  ip: string; device: string; browser: string; os: string;
  deviceName: string; deviceModel: string;
  location: string; userAgent: string; fingerprint: string; at: Date;
  // King (2026-12-24): "Device er sob info dekhabe" — every field the
  // browser actually shares; empty when not shared, never faked.
  deviceType: string; osVersion: string; browserVersion: string;
  timezone: string; language: string; screen: string; platform: string;
}

const header = (req: Request, name: string) => {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v || "").toString().trim();
};
const cleanGeo = (v: string) => {
  try { return decodeURIComponent(v).replace(/[^\p{L}\p{N} .,'-]/gu, "").trim().slice(0, 60); }
  catch { return v.replace(/[^\w .,'-]/g, "").trim().slice(0, 60); }
};

export function parseUserAgent(ua: string): { device: string; browser: string; os: string; model: string; osVersion: string; browserVersion: string } {
  const s = String(ua || "");
  const os = /Android/i.test(s) ? "Android"
    : /iPhone|iPad|iPod/i.test(s) ? "iOS"
    : /Windows/i.test(s) ? "Windows"
    : /Mac OS X|Macintosh/i.test(s) ? "macOS"
    : /CrOS/i.test(s) ? "ChromeOS"
    : /Linux/i.test(s) ? "Linux" : "Unknown OS";
  const osVersion = (s.match(/Android ([\d.]+)/i)?.[1]
    || s.match(/(?:iPhone OS|CPU OS|OS) ([\d_]+)/i)?.[1]?.replace(/_/g, ".")
    || (s.match(/Windows NT ([\d.]+)/i)?.[1] ? `NT ${s.match(/Windows NT ([\d.]+)/i)![1]}` : "")
    || s.match(/Mac OS X ([\d_]+)/i)?.[1]?.replace(/_/g, ".")
    || s.match(/CrOS \S+ ([\d.]+)/i)?.[1] || "").slice(0, 30);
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
  const browserVersion = (s.match(/Edg\/([\d.]+)/i)?.[1]
    || s.match(/OPR\/([\d.]+)/i)?.[1]
    || s.match(/SamsungBrowser\/([\d.]+)/i)?.[1]
    || s.match(/Firefox\/([\d.]+)/i)?.[1]
    || s.match(/(?:CriOS|Chrome)\/([\d.]+)/i)?.[1]
    || s.match(/Version\/([\d.]+)/i)?.[1] || "").slice(0, 30);
  // Device model from the UA when the browser exposes it, e.g.
  // "(Linux; Android 14; SM-A155F Build/...)" or "; POCO X2)".
  // Chrome may freeze/reduce it ("K"); then model stays empty — never fake.
  let model = "";
  const androidModel = s.match(/Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/|\))/i)?.[1]?.trim() || "";
  if (androidModel && !/^(K|wv|Mobile)$/i.test(androidModel)) model = androidModel.slice(0, 60);
  else if (/iPhone/i.test(s)) model = "iPhone";
  else if (/iPad/i.test(s)) model = "iPad";
  return { device, browser, os, model, osVersion, browserVersion };
}

const cleanHint = (v: string) => v.replace(/^"|"$/g, "")
  .replace(/[^\p{L}\p{N} .,_/-]/gu, "").trim().slice(0, 60);
export function requestContext(req: Request): RequestContext {
  const ua = header(req, "user-agent").slice(0, 300);
  const parsed = parseUserAgent(ua);
  const { device, browser, os } = parsed;
  // User-Agent Client Hints (Chrome/Edge Android): real model/platform
  // when the browser shares them; absent on Safari/Firefox — honest empty.
  const hintModel = cleanHint(header(req, "sec-ch-ua-model"));
  const hintPlatform = cleanHint(header(req, "sec-ch-ua-platform"));
  const hintPlatformVersion = cleanHint(header(req, "sec-ch-ua-platform-version"));
  const model = (hintModel && !/^(K|wv|Mobile)$/i.test(hintModel)) ? hintModel : parsed.model;
  const deviceName = String((req as any).body?.deviceName || header(req, "x-device-name") || "")
    .replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 60);
  // Panel-sent device info (login body / Google start query): timezone,
  // language, screen size — sanitized, display-only.
  const info = ((req as any).body?.deviceInfo || {}) as any;
  const q = ((req as any).query || {}) as any;
  const timezone = cleanHint(String(info.timezone || q.tz || header(req, "x-device-timezone") || ""));
  const screenRaw = String(info.screen || q.screen || header(req, "x-device-screen") || "");
  const screen = /^\d{2,5}x\d{2,5}$/.test(screenRaw.trim()) ? screenRaw.trim() : "";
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
  const lang = cleanHint(String(info.language || q.lang || header(req, "accept-language").split(",")[0] || "")).slice(0, 30);
  const fingerprint = crypto.createHash("sha256")
    .update(`${ua}|${deviceName}|${lang}`).digest("hex");
  const deviceModel = deviceName || model;
  return {
    ip, browser, os, location, userAgent: ua, fingerprint, at: new Date(),
    deviceName, deviceModel,
    device: deviceModel ? `${deviceModel} (${device}, ${os})` : `${device} (${os})`,
    deviceType: device,
    osVersion: hintPlatformVersion || parsed.osVersion,
    browserVersion: parsed.browserVersion,
    timezone, language: lang, screen,
    platform: hintPlatform || os,
  };
}

// King (2026-12-24): full device info in login/unknown-mail alerts.
// Honest labels: model only if the device shares it, location is
// approximate (network), never exact GPS.
export function deviceInfoLines(ctx: RequestContext): string[] {
  return [
    `Device type: ${ctx.deviceType || "Unknown"}`,
    `Device name/model: ${ctx.deviceModel || "Not shared by browser"}`,
    `OS: ${ctx.os}${ctx.osVersion ? ` ${ctx.osVersion}` : ""}`,
    `Browser: ${ctx.browser}${ctx.browserVersion ? ` ${ctx.browserVersion}` : ""}`,
    `IP address: ${ctx.ip || "Unknown"}`,
    `Approximate location: ${ctx.location}`,
    `Timezone: ${ctx.timezone || "Not shared by browser"}`,
    `Language: ${ctx.language || "Unknown"}`,
    `Screen size: ${ctx.screen || "Not shared by browser"}`,
  ];
}

export const dhakaTime = (d: Date | string | number = new Date()) => {
  const dt = new Date(d);
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "2-digit", year: "2-digit" }).formatToParts(dt);
  const g = (x: string) => p.find(y => y.type === x)?.value || "";
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }).format(dt).toUpperCase();
  return `${g("day")}-${g("month")}-${g("year")}, ${time} (Asia/Dhaka)`;
};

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
    // eslint-disable-next-line no-control-regex -- intentional control-char rejection
    || /[\u0000-\u001f\u007f]/.test(n) || /^\/[^/]*:/.test(n)) return fallback;
  return n.slice(0, 200);
}
/** King (2026-12-24): Admin/Operator Google sign-in. Only the exact
 * Gmail already set on that staff account may sign in — never a signup,
 * never a customer, never another staff role. */
export function googleStaffMatch(panel: any, user: any, googleEmail: any, emailVerified: any): boolean {
  if (emailVerified !== true || !user || user.isBlocked) return false;
  const email = String(googleEmail || "").trim().toLowerCase();
  if (!email || String(user.email || "").trim().toLowerCase() !== email) return false;
  if (panel === "admin") return user.role === "admin" || user.role === "manager";
  if (panel === "operator") return user.role === "operator";
  return false;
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
 * AWS Rekognition provider. King fills these in the host dashboard only
 * (never in chat / never committed):
 *   AWS_ACCESS_KEY_ID=
 *   AWS_SECRET_ACCESS_KEY=
 *   AWS_REGION=            e.g. ap-southeast-1
 * Optional: AWS_REKOGNITION_COLLECTION_ID=firoza-face-users
 * Until all three are set, configured=false, face stays OFF and enrollment
 * is refused — nothing is faked. Enrollment indexes the face vector in an
 * AWS Rekognition collection (ExternalImageId = user id); raw images are
 * never stored in our DB. Note: Rekognition Face Liveness is a separate
 * session flow; Compare/Search matching here does not claim liveness.
 */
const awsEnv = () => ({
  accessKeyId: (process.env.AWS_ACCESS_KEY_ID || "").trim(),
  secretAccessKey: (process.env.AWS_SECRET_ACCESS_KEY || "").trim(),
  region: (process.env.AWS_REGION || "").trim(),
  collectionId: (process.env.AWS_REKOGNITION_COLLECTION_ID || "firoza-face-users").trim(),
});
export const awsFaceConfigured = () => {
  const e = awsEnv();
  return !!(e.accessKeyId && e.secretAccessKey && e.region);
};
const sha256hex = (s: string | Buffer) => crypto.createHash("sha256").update(s).digest("hex");
const hmac = (key: Buffer | string, s: string) => crypto.createHmac("sha256", key).update(s).digest();
async function rekognition(action: string, payload: any): Promise<any> {
  const { accessKeyId, secretAccessKey, region } = awsEnv();
  if (!accessKeyId || !secretAccessKey || !region)
    throw new Error("AWS face verification is not configured");
  const host = `rekognition.${region}.amazonaws.com`;
  const body = JSON.stringify(payload);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const headers: Record<string, string> = {
    "content-type": "application/x-amz-json-1.1",
    host,
    "x-amz-date": amzDate,
    "x-amz-target": `RekognitionService.${action}`,
  };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalHeaders = Object.keys(headers).sort().map(k => `${k}:${headers[k]}\n`).join("");
  const canonicalRequest = ["POST", "/", "", canonicalHeaders, signedHeaders, sha256hex(body)].join("\n");
  const scope = `${dateStamp}/${region}/rekognition/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256hex(canonicalRequest)].join("\n");
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, dateStamp), region), "rekognition"), "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  const res = await fetch(`https://${host}/`, {
    method: "POST",
    headers: { ...headers, Authorization:
      `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` },
    body,
  });
  const text = await res.text();
  let data: any = {};
  try { data = text ? JSON.parse(text) : {}; } catch { /* keep {} */ }
  if (!res.ok) throw new Error(`AWS Rekognition ${action} failed (${res.status}): ${data?.message || data?.__type || "error"}`);
  return data;
}
const imageBytes = (imageDataUrl: string) => {
  const m = /^data:image\/(?:jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(imageDataUrl || "").trim());
  if (!m) throw new Error("A JPEG/PNG face photo is required");
  const buf = Buffer.from(m[1], "base64");
  if (buf.length < 1024 || buf.length > 5 * 1024 * 1024) throw new Error("Face photo size is invalid");
  return buf.toString("base64");
};
export class AwsRekognitionFaceProvider implements FaceVerificationProvider {
  readonly name = "aws-rekognition";
  get configured() { return awsFaceConfigured(); }
  async enroll(userId: string, imageDataUrl: string): Promise<FaceEnrollmentResult> {
    const { collectionId } = awsEnv();
    try { await rekognition("CreateCollection", { CollectionId: collectionId }); }
    catch (e: any) { if (!/ResourceAlreadyExists/.test(String(e?.message))) throw e; }
    const out = await rekognition("IndexFaces", {
      CollectionId: collectionId,
      Image: { Bytes: imageBytes(imageDataUrl) },
      ExternalImageId: userId,
      DetectionAttributes: [],
      MaxFaces: 1,
      QualityFilter: "AUTO",
    });
    const faceId = out?.FaceRecords?.[0]?.Face?.FaceId;
    if (!faceId) throw new Error("No clear face detected — try again in good light");
    return { enrollmentId: String(faceId), provider: this.name };
  }
  async verify(userId: string, enrollmentId: string, imageDataUrl: string): Promise<boolean> {
    if (!this.configured || !enrollmentId) return false;
    const { collectionId } = awsEnv();
    const out = await rekognition("SearchFacesByImage", {
      CollectionId: collectionId,
      Image: { Bytes: imageBytes(imageDataUrl) },
      FaceMatchThreshold: 90,
      MaxFaces: 5,
      QualityFilter: "AUTO",
    });
    return (out?.FaceMatches || []).some((m: any) =>
      m?.Face?.FaceId === enrollmentId && m?.Face?.ExternalImageId === userId && Number(m?.Similarity) >= 90);
  }
  async deleteEnrollment(_userId: string, enrollmentId: string): Promise<void> {
    if (!this.configured || !enrollmentId) return;
    await rekognition("DeleteFaces", { CollectionId: awsEnv().collectionId, FaceIds: [enrollmentId] });
  }
}
export class UnconfiguredFaceProvider implements FaceVerificationProvider {
  readonly name = "aws-rekognition";
  readonly configured = false;
  async enroll(): Promise<FaceEnrollmentResult> {
    throw new Error("AWS face verification is not configured");
  }
  async verify(): Promise<boolean> { return false; }
  async deleteEnrollment(): Promise<void> { /* nothing was ever stored */ }
}
export const faceProvider: FaceVerificationProvider = new AwsRekognitionFaceProvider();
// Free open-source face verification (face-api.js in the browser):
// descriptor is computed on-device, only the encrypted 128-d descriptor is
// stored. Blink + head-turn liveness challenge runs live on camera.
// Honest limit: this is convenience-grade, NOT bank-grade biometrics;
// email/TOTP remain the strong alternative. AWS Rekognition above stays
// available if King later fills AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY /
// AWS_REGION in the host dashboard (empty by default, never in chat).
export const validFaceDescriptor = (d: any): d is number[] =>
  Array.isArray(d) && d.length === 128 && d.every((n: any) => Number.isFinite(n) && Math.abs(n) < 2);
export const faceDistance = (a: number[], b: number[]) =>
  Math.sqrt(a.reduce((sum, n, i) => sum + (n - b[i]) ** 2, 0));
export const FACE_MATCH_THRESHOLD = 0.55;
export const faceStatus = () => ({
  configured: true,
  provider: "open-source-face-api",
  awsConfigured: awsFaceConfigured(),
  env: ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_REGION"],
  blocker: null,
  note: "Free open-source face check with blink/head-turn liveness. Convenience-grade, not bank-grade; email/TOTP alternative always available.",
});

// ------------------------------------------------- encrypted DB backup
// King: database backup must be encrypted with a password the admin
// chooses at download time (scrypt + AES-256-GCM). A copied file /
// pendrive copy is useless without that password. Never store it.
export function encryptBackup(plain: string, password: string) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(password, salt, 32);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return { format: "firoza-encrypted-backup-v1", kdf: "scrypt",
    cipher: "aes-256-gcm", salt: salt.toString("base64"),
    iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"),
    ciphertext: body.toString("base64") };
}
export function decryptBackup(env: any, password: string): string | null {
  try {
    if (env?.format !== "firoza-encrypted-backup-v1") return null;
    const key = crypto.scryptSync(password, Buffer.from(env.salt, "base64"), 32);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(env.iv, "base64"));
    decipher.setAuthTag(Buffer.from(env.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(env.ciphertext, "base64")),
      decipher.final()]).toString("utf8");
  } catch { return null; }
}
