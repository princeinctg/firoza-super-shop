// Meta marketing: Pixel (browser) + Conversions API (server), Facebook Page
// link/chat, and a hashed Custom Audience export.
//
// Honest limits (King): Facebook does NOT hand over visitor/customer info
// just because a Page is linked. We only ever use data the customer gave us
// on this website AND agreed to marketing use (consent checkbox / banner).
// No scraping, no buying data. WhatsApp auto-messages need Meta's WhatsApp
// Cloud API token + phone-number-id (env) — a wa.me link cannot auto-send.
import crypto from "crypto";
import { Setting, User, Order } from "./models";

export interface MarketingSettings {
  pixelId: string;          // Meta Pixel / dataset ID (public, safe in browser)
  facebookPageUrl: string;  // e.g. https://www.facebook.com/firozasupershop
  facebookPageId: string;   // numeric Page ID (for chat plugin / m.me)
  messengerUsername: string;// m.me/<username> chat link
  chatEnabled: boolean;     // show Facebook chat button on website
  consentBanner: boolean;   // show marketing consent banner
}

const clean = (v: any, max = 200) => String(v || "").trim().slice(0, max);

export async function getMarketingSettings(): Promise<MarketingSettings> {
  const s: any = await Setting.findOne({ key: "marketing" }).lean();
  const m = s?.marketing || {};
  // Env wins over DB so King/owner can configure from the host dashboard without the UI.
  return {
    pixelId: clean(process.env.META_PIXEL_ID || m.pixelId || "1170743159004870", 40).replace(/[^\d]/g, ""),
    facebookPageUrl: clean(process.env.FACEBOOK_PAGE_URL || m.facebookPageUrl, 300),
    facebookPageId: clean(process.env.FACEBOOK_PAGE_ID || m.facebookPageId, 40).replace(/[^\d]/g, ""),
    messengerUsername: clean(process.env.MESSENGER_USERNAME || m.messengerUsername, 80).replace(/^@/, "").replace(/[^A-Za-z0-9._-]/g, ""),
    chatEnabled: m.chatEnabled !== false,
    consentBanner: m.consentBanner !== false,
  };
}

export const capiConfigured = () =>
  !!(process.env.META_PIXEL_ID && process.env.META_CAPI_ACCESS_TOKEN);
export const whatsappConfigured = () =>
  !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

// Public view: only what the browser needs. Never tokens.
export async function publicMarketing() {
  const m = await getMarketingSettings();
  const chatUrl = m.messengerUsername
    ? `https://m.me/${encodeURIComponent(m.messengerUsername)}`
    : m.facebookPageId ? `https://m.me/${m.facebookPageId}` : "";
  return {
    pixelId: m.pixelId,
    pixelConfigured: !!m.pixelId,
    facebookPageUrl: m.facebookPageUrl,
    facebookPageId: m.facebookPageId,
    chatUrl: m.chatEnabled ? chatUrl : "",
    chatEnabled: m.chatEnabled && !!chatUrl,
    consentBanner: m.consentBanner,
  };
}

export async function adminMarketing() {
  const m = await getMarketingSettings();
  const pub = await publicMarketing();
  return {
    ...m,
    ...pub,
    // Status only — token values never leave the server.
    capiConfigured: capiConfigured() || !!(m.pixelId && process.env.META_CAPI_ACCESS_TOKEN),
    capiTokenSet: !!process.env.META_CAPI_ACCESS_TOKEN,
    whatsappConfigured: whatsappConfigured(),
    whatsappNote: whatsappConfigured()
      ? "WhatsApp অটো মেসেজ চালু আছে (Meta Cloud API)।"
      : "WhatsApp অটো মেসেজ এখনো চালু নয় — Meta WhatsApp token + phone-number-id লাগবে। wa.me লিংক অটো পাঠাতে পারে না।",
    facebookNote:
      "Facebook Page যোগ করলেই কাস্টমারের তথ্য অটো আসে না। শুধু এই ওয়েবসাইটে কাস্টমার নিজে যে তথ্য দিয়েছে এবং মার্কেটিংয়ে সম্মতি দিয়েছে, সেটাই ব্যবহার করা যায়। স্ক্র্যাপিং করা হয় না।",
  };
}

export async function saveMarketing(body: any, userId: any) {
  const marketing: MarketingSettings = {
    pixelId: clean(body?.pixelId, 40).replace(/[^\d]/g, ""),
    facebookPageUrl: clean(body?.facebookPageUrl, 300),
    facebookPageId: clean(body?.facebookPageId, 40).replace(/[^\d]/g, ""),
    messengerUsername: clean(body?.messengerUsername, 80).replace(/^@/, "").replace(/[^A-Za-z0-9._-]/g, ""),
    chatEnabled: body?.chatEnabled !== false,
    consentBanner: body?.consentBanner !== false,
  };
  if (marketing.facebookPageUrl && !/^https:\/\/(www\.)?(facebook\.com|fb\.com)\//i.test(marketing.facebookPageUrl))
    throw Object.assign(new Error("Facebook Page link must start with https://www.facebook.com/"), { status: 400 });
  await Setting.findOneAndUpdate({ key: "marketing" },
    { $set: { marketing, updatedBy: userId } }, { new: true, upsert: true });
  return adminMarketing();
}

// ---- hashing for Meta (SHA-256 of normalized values, as Meta requires) ----
export const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
export const normEmail = (v: any) => clean(v, 160).toLowerCase();
export const normPhoneBd = (v: any) => {
  let d = String(v || "").replace(/[^\d]/g, "");
  if (d.startsWith("880")) return d;
  if (d.startsWith("0")) d = "880" + d.slice(1);
  else if (d.length === 10 && d.startsWith("1")) d = "880" + d;
  return d;
};
const normName = (v: any) => clean(v, 80).toLowerCase().replace(/[^a-z\u0980-\u09FF ]/g, "").trim();

export function hashedUserData(c: { email?: string; phone?: string; name?: string }) {
  const out: Record<string, string[]> = {};
  const email = normEmail(c.email);
  if (email.includes("@")) out.em = [sha256(email)];
  const phone = normPhoneBd(c.phone);
  if (phone.length >= 11) out.ph = [sha256(phone)];
  const parts = normName(c.name).split(/\s+/).filter(Boolean);
  if (parts[0]) out.fn = [sha256(parts[0])];
  if (parts.length > 1) out.ln = [sha256(parts.slice(1).join(" "))];
  out.country = [sha256("bd")];
  return out;
}

// Conversions API server event. Only sent when pixel + token are configured
// AND the customer consented. Failure never breaks checkout/registration.
export async function sendCapiEvent(opts: {
  eventName: "Purchase" | "Lead" | "CompleteRegistration" | "InitiateCheckout";
  eventId?: string;
  email?: string; phone?: string; name?: string;
  value?: number; currency?: string;
  consented: boolean;
}): Promise<{ sent: boolean; reason?: string }> {
  if (!opts.consented) return { sent: false, reason: "no-consent" };
  const m = await getMarketingSettings().catch(() => null);
  const pixelId = m?.pixelId || "";
  const token = process.env.META_CAPI_ACCESS_TOKEN || "";
  if (!pixelId || !token) return { sent: false, reason: "not-configured" };
  try {
    const payload = {
      access_token: token,
      data: [{
        event_name: opts.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: opts.eventId || crypto.randomUUID(),
        action_source: "website",
        user_data: hashedUserData(opts),
        custom_data: opts.value != null
          ? { value: opts.value, currency: opts.currency || "BDT" } : undefined,
      }],
      ...(process.env.META_CAPI_TEST_EVENT_CODE
        ? { test_event_code: process.env.META_CAPI_TEST_EVENT_CODE } : {}),
    };
    const r = await fetch(
      `https://graph.facebook.com/v21.0/${pixelId}/events`,
      { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { sent: false, reason: `meta-${r.status}` };
    return { sent: true };
  } catch (e: any) {
    return { sent: false, reason: e?.name === "TimeoutError" ? "timeout" : "network" };
  }
}

// ---- Custom Audience export (hashed, consent-only) ----
// Meta Ads Manager accepts a CSV of SHA-256 hashed email/phone/name.
// Only customers who ticked marketing consent are included — nobody else.
export async function marketingAudience() {
  const users: any[] = await User.find({ role: "customer", marketingConsent: true })
    .select("name email phone").lean();
  const guestOrders: any[] = await Order.find({ isGuest: true, marketingConsent: true })
    .select("guestName guestPhone address").sort({ createdAt: -1 }).lean();

  const seen = new Set<string>();
  const rows: { emailHash: string; phoneHash: string; fnHash: string; lnHash: string; countryHash: string }[] = [];
  const add = (c: { email?: string; phone?: string; name?: string }) => {
    const h = hashedUserData(c);
    if (!h.em && !h.ph) return; // Meta needs at least email or phone
    const key = (h.em?.[0] || "") + "|" + (h.ph?.[0] || "");
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({
      emailHash: h.em?.[0] || "", phoneHash: h.ph?.[0] || "",
      fnHash: h.fn?.[0] || "", lnHash: h.ln?.[0] || "",
      countryHash: h.country[0],
    });
  };
  for (const u of users) add(u);
  for (const o of guestOrders)
    add({ name: o.guestName || o.address?.fullName, phone: o.guestPhone || o.address?.phone, email: o.address?.email });

  const totalCustomers = await User.countDocuments({ role: "customer" });
  return { rows, consentedCount: rows.length, totalCustomers };
}

export function audienceCsv(rows: Awaited<ReturnType<typeof marketingAudience>>["rows"]) {
  // Column names Meta's Custom Audience upload recognises.
  const lines = ["email,phone,fn,ln,country"];
  for (const r of rows)
    lines.push([r.emailHash, r.phoneHash, r.fnHash, r.lnHash, r.countryHash].join(","));
  return lines.join("\n") + "\n";
}
