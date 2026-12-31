import mongoose, { Schema, Document } from "mongoose";

export interface IUser extends Document {
  name: string; email?: string; phone?: string; phones?: string[]; passwordHash?: string;
  role: "customer" | "admin" | "manager" | "operator" | "inventory" | "order" | "support";
  emailVerified: boolean; phoneVerified: boolean; googleId?: string; avatar?: string;
  // King: admin custom profile — title/bio/contact + own label/value fields.
  title?: string; bio?: string; whatsapp?: string; profileAddress?: string;
  customFields?: { label: string; value: string }[];
  addresses: any[]; wishlist: mongoose.Types.ObjectId[]; isBlocked: boolean;
  tokenVersion: number; // bumped to revoke every existing session
  marketingConsent: boolean; marketingConsentAt?: Date;
  updateConsent: boolean; updateConsentAt?: Date;
  notificationPreferences?: Record<string, boolean>;
  security?: any; // master security (customer+admin): 2FA/TOTP/face/devices
}
// King: saved delivery info (multiple per customer) — name/mobile/email/area/address/note.
const AddressSchema = new Schema({
  label: { type: String, default: "Home", trim: true, maxlength: 40 },
  fullName: { type: String, trim: true, maxlength: 80 },
  phone: { type: String, trim: true, maxlength: 20 },
  email: { type: String, trim: true, lowercase: true, maxlength: 120 },
  division: String, district: String, upazila: String,
  area: { type: String, trim: true, maxlength: 80 }, postalCode: String,
  house: String, road: String, flat: String,
  details: { type: String, trim: true, maxlength: 300 },
  instructions: { type: String, trim: true, maxlength: 200 },
  isDefault: { type: Boolean, default: false },
}, { _id: true, timestamps: true });

export const User = mongoose.model<IUser>("User", new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, lowercase: true, trim: true, sparse: true, unique: true },
  phone: { type: String, trim: true, sparse: true, unique: true },
  phones: [{ type: String, trim: true }], // operator: multiple numbers (King)
  passwordHash: String,
  role: { type: String, enum: ["customer", "admin", "manager", "operator", "inventory", "order", "support"], default: "customer" },
  emailVerified: { type: Boolean, default: false },
  phoneVerified: { type: Boolean, default: false },
  googleId: { type: String, unique: true, sparse: true },
  avatar: String,
  title: { type: String, trim: true, maxlength: 80 },
  bio: { type: String, trim: true, maxlength: 500 },
  whatsapp: { type: String, trim: true },
  profileAddress: { type: String, trim: true, maxlength: 300 },
  customFields: [{ _id: false, label: { type: String, trim: true, maxlength: 40 }, value: { type: String, trim: true, maxlength: 200 } }],
  addresses: [AddressSchema],
  wishlist: [{ type: Schema.Types.ObjectId, ref: "Product" }],
  isBlocked: { type: Boolean, default: false },
  tokenVersion: { type: Number, default: 0 },
  // Marketing (Meta ads) consent — optional, only consented customers are exported/sent.
  marketingConsent: { type: Boolean, default: false },
  marketingConsentAt: Date,
  // Required account/order update + terms consent (separate from marketing).
  updateConsent: { type: Boolean, default: false },
  updateConsentAt: Date,
  // Per-category in-app/push opt-outs (security alerts always remain).
  notificationPreferences: { type: Object, default: {} },
  // Master security — customer + admin only (operator excluded; existing
  // operator flows untouched). Everything optional, default OFF except
  // new-device alerts. TOTP secret is AES-256-GCM encrypted at rest;
  // recovery codes and device fingerprints are stored only as hashes.
  security: {
    email2faEnabled: { type: Boolean, default: false },
    totpEnabled: { type: Boolean, default: false },
    totpSecretEnc: { type: String, default: "" },
    totpPendingSecretEnc: { type: String, default: "" },
    totpPendingAt: Date,
    recoveryCodeHashes: [{ type: String }],
    loginAlertsEnabled: { type: Boolean, default: false }, // every login email
    newDeviceAlertsEnabled: { type: Boolean, default: true },
    faceEnabled: { type: Boolean, default: false },
    faceConsentAt: Date,
    faceProvider: { type: String, default: "" },
    faceEnrollmentId: { type: String, default: "" }, // provider-side ref only
    faceDescriptorEnc: { type: String, default: "" }, // AES-256-GCM encrypted 128-d descriptor, no photo
    faceEnrolledAt: Date,
    faceTrustedDevice: { type: String, default: "" }, // fingerprint hash of enroll device
    knownDevices: [{
      _id: false,
      fingerprintHash: String, label: { type: String, maxlength: 160 },
      ip: { type: String, maxlength: 80 }, location: { type: String, maxlength: 120 },
      firstSeenAt: Date, lastSeenAt: Date,
    }],
    lastLoginAt: Date,
  },
}, { timestamps: true }));

const OtpSchema = new Schema({
  target: { type: String, required: true, index: true }, // email or phone
  channel: { type: String, enum: ["email", "sms"], required: true },
  purpose: { type: String, enum: ["verify", "reset"], default: "verify" },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  lastSentAt: { type: Date, default: Date.now },
}, { timestamps: true });
// One live OTP per target/channel/purpose: issue is an atomic claim, so
// concurrent resends cannot mint several valid codes or bypass cooldown.
OtpSchema.index({ target: 1, channel: 1, purpose: 1 }, { unique: true });
// Expired codes are useless; let MongoDB reap them (verify also checks expiry).
OtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Otp = mongoose.model("Otp", OtpSchema);

export const Category = mongoose.model("Category", new Schema({
  name: { type: String, required: true, unique: true, trim: true },
  slug: { type: String, required: true, unique: true },
  image: String, icon: String, sortOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  parent: { type: Schema.Types.ObjectId, ref: "Category", default: null },
}, { timestamps: true }));

export const Brand = mongoose.model("Brand", new Schema({
  name: { type: String, required: true, unique: true, trim: true },
  slug: { type: String, required: true, unique: true },
  logo: String, isActive: { type: Boolean, default: true },
}, { timestamps: true }));

export const Product = mongoose.model("Product", new Schema({
  name: { type: String, required: true, trim: true, index: true },
  slug: { type: String, unique: true },
  sku: { type: String, unique: true, sparse: true },
  barcode: String,
  description: String, specifications: { type: Map, of: String },
  category: { type: Schema.Types.ObjectId, ref: "Category", required: true, index: true },
  brand: { type: Schema.Types.ObjectId, ref: "Brand" },
  images: [String], unit: { type: String, default: "pcs" }, packageSize: String,
  purchasePrice: { type: Number, default: 0 },
  price: { type: Number, required: true, min: 0 },
  discountPrice: { type: Number, min: 0 },
  physicalStock: { type: Number, default: 0, min: 0 },
  reservedStock: { type: Number, default: 0, min: 0 },
  soldCount: { type: Number, default: 0 },
  damagedStock: { type: Number, default: 0 },
  lowStockThreshold: { type: Number, default: 5 },
  rating: { type: Number, default: 0 }, reviewCount: { type: Number, default: 0 },
  tags: [String], isImported: { type: Boolean, default: false },
  isFlashSale: { type: Boolean, default: false }, isBestSeller: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  variants: [{ name: String, price: Number, stock: Number }],
}, { timestamps: true }));

export const Cart = mongoose.model("Cart", new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  items: [{ product: { type: Schema.Types.ObjectId, ref: "Product" }, quantity: { type: Number, default: 1, min: 1 } }],
}, { timestamps: true }));

const CouponSchema = new Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  discountType: { type: String, enum: ["percent", "fixed"], default: "percent" },
  discountValue: { type: Number, required: true },
  minOrder: { type: Number, default: 0 }, maxDiscount: Number,
  expiresAt: Date, usageLimit: Number, usedCount: { type: Number, default: 0 },
  usedBy: [{ type: Schema.Types.ObjectId, ref: "User" }],
  usedByPhones: [{ type: String }], // guest identity = phone, once in life
  // King: special code for special customer = lifetime unlimited use.
  // Normal coupon = one customer once in life.
  isSpecial: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  // King: coupon customize per product. Empty products = general/special coupon
  // (typed manually, never shown). Product coupons are shown to customers on
  // that product + checkout, click applies the discount.
  products: [{ type: Schema.Types.ObjectId, ref: "Product" }],
  isVisible: { type: Boolean, default: false },
}, { timestamps: true });
// NOTE: no unique index on products — legacy DBs may already hold
// duplicate product coupons and the visible-coupon logic must keep
// reading them (newest wins). Route validation enforces max-1 on writes.
export const Coupon = mongoose.model("Coupon", CouponSchema);

export const ORDER_STATUSES = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "OutForDelivery", "Delivered", "Cancelled", "ReturnRequested", "Returned", "Refunded"] as const;
export const REFUND_STATUSES = ["None", "Pending", "Processing", "Refunded", "Failed"] as const;
const OrderSchema = new Schema({
  orderNumber: { type: String, required: true, unique: true },
  // Guest checkout: no account/password — user is null, identity is delivery name+phone.
  user: { type: Schema.Types.ObjectId, ref: "User", required: false, default: null, index: true },
  isGuest: { type: Boolean, default: false },
  guestName: String, guestPhone: String,
  items: [{
    product: { type: Schema.Types.ObjectId, ref: "Product" },
    name: String, image: String, unit: String, packageSize: String,
    price: Number, purchasePrice: Number, quantity: Number,
  }],
  subtotal: Number, discount: { type: Number, default: 0 }, couponEligibleSubtotal: Number, deliveryCharge: { type: Number, default: 60 },
  total: Number, couponCode: String,
  couponReleased: { type: Boolean, default: false },
  address: { type: Object, required: true },
  paymentMethod: { type: String, enum: ["COD", "bKash", "BanglaQR", "Nagad", "Rocket", "Upay", "SureCash", "Bank", "Visa", "Mastercard", "OKWallet"], default: "COD" },
  // King: actual method money was received by (staff selects when marking
  // Due/Paid) — may differ from checkout choice; shown in every ledger.
  paidMethod: { type: String, enum: ["COD", "bKash", "BanglaQR", "Nagad", "Rocket", "Upay", "SureCash", "Bank", "Visa", "Mastercard", "OKWallet"], default: undefined },
  paymentStatus: { type: String, enum: ["Unpaid", "Due", "Pending", "Paid", "Failed", "Refunded"], default: "Unpaid" },
  paidAmount: { type: Number, default: 0 }, dueAmount: { type: Number, default: 0 },
  paymentHistory: [{ status: String, paidAmount: Number, dueAmount: Number, method: String, at: { type: Date, default: Date.now }, note: String }],
  transactionId: String,
  marketingConsent: { type: Boolean, default: false },
  updateConsent: { type: Boolean, default: false },
  status: { type: String, enum: ORDER_STATUSES, default: "Pending" },
  statusHistory: [{ status: String, at: { type: Date, default: Date.now }, note: String }],
  stockReserved: { type: Boolean, default: true },
  assignedOperator: { type: Schema.Types.ObjectId, ref: "User", index: true },
  // King: first staff member to accept a Pending order claims it atomically;
  // everyone else's alarm/notification then resolves (race-safe CAS).
  acceptedBy: { type: Schema.Types.ObjectId, ref: "User", index: true },
  acceptedByName: String, acceptedByRole: String, acceptedAt: Date,
  cancellation: {
    byRole: String, byUser: { type: Schema.Types.ObjectId, ref: "User" },
    byName: String, reason: { type: String, maxlength: 300 },
    previousStatus: String, at: Date,
    // King 2026-12-26 cancellation system: prepaid money is never
    // auto-refunded; staff confirm the real refund step by step.
    refundStatus: { type: String, enum: REFUND_STATUSES, default: "None" },
    refundAmount: { type: Number, default: 0 },
    refundReference: { type: String, maxlength: 160 },
    refundRequestedAt: Date, refundUpdatedAt: Date,
    refundBy: { type: Schema.Types.ObjectId, ref: "User" },
    refundByName: String, refundByRole: String,
  },
  // Permanent audit trail (never deleted with the order).
  cancellationHistory: [{
    previousStatus: String, newStatus: String, reason: { type: String, maxlength: 300 },
    byRole: String, byUser: { type: Schema.Types.ObjectId, ref: "User" },
    byName: String, refundStatus: String, refundAmount: Number,
    refundReference: { type: String, maxlength: 160 }, at: { type: Date, default: Date.now },
  }],
  // Checkout idempotency: client-supplied key, scoped to account/guest
  // phone. A retried/double-submitted checkout returns the same order
  // instead of reserving stock (and claiming a coupon) twice.
  idempotencyKey: { type: String },
  idempotencyScope: { type: String },
  idempotencyFingerprint: { type: String },
}, { timestamps: true });
OrderSchema.index({ idempotencyScope: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $exists: true, $type: "string" } } });
export const Order = mongoose.model("Order", OrderSchema);

export const InventoryTx = mongoose.model("InventoryTx", new Schema({
  product: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
  type: { type: String, enum: ["StockIn", "StockOut", "Sale", "Return", "Cancellation", "Adjustment", "Damaged", "Reservation", "Release"], required: true },
  quantity: Number, note: String, orderNumber: String,
  by: { type: Schema.Types.ObjectId, ref: "User" },
}, { timestamps: true }));

// King: verified-purchase reviews only — tied to one Paid (not Cancelled/Refunded) order item,
// one review per order item, images, report + admin moderation.
const ReviewSchema = new Schema({
  product: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  order: { type: Schema.Types.ObjectId, ref: "Order", index: true },
  orderItemId: { type: String },
  rating: { type: Number, min: 1, max: 5, required: true },
  comment: { type: String, trim: true, maxlength: 1000, default: "" },
  images: [{ type: String }],
  verifiedPurchase: { type: Boolean, default: false },
  // King 2026-12-24: review shows the ORDER-TIME (checkout) name, not account name.
  displayName: { type: String, trim: true, maxlength: 120 },
  orderName: { type: String, trim: true, maxlength: 120 },
  // King: customer switches review display name account <-> delivery.
  displayNameChoice: { type: String, enum: ["delivery", "account"], default: "delivery" },
  status: { type: String, enum: ["visible", "hidden"], default: "visible", index: true },
  reports: [{ user: { type: Schema.Types.ObjectId, ref: "User" }, reason: { type: String, maxlength: 300 }, at: { type: Date, default: Date.now } }],
  // King: shop reply (admin/operator) shown under the customer review
  // with a verified shop badge. One reply per review, editable.
  reply: {
    text: { type: String, trim: true, maxlength: 1000 },
    by: { type: Schema.Types.ObjectId, ref: "User" },
    byName: { type: String, maxlength: 120 },
    byRole: { type: String, enum: ["admin", "manager", "operator"] },
    at: Date, editedAt: Date,
  },
  editedAt: Date,
}, { timestamps: true });
ReviewSchema.index({ order: 1, orderItemId: 1 }, { unique: true, partialFilterExpression: { order: { $exists: true, $ne: null }, orderItemId: { $exists: true, $ne: null } } });
export const Review = mongoose.model("Review", ReviewSchema);

// King (Daraz-style notifications): one DB record per event/campaign.
// Broadcast rows have no user; eligibility is decided SERVER-side from the
// customer's registration timestamp (createdAt/publishAt >= user.createdAt),
// so a new signup never receives historical notifications. The only
// exception is activeCampaign=true while unexpired (explicitly configured
// for all eligible customers, incl. new signups). Per-reader read/delete
// state lives in readBy/deletedBy so one customer never affects another.
const NotificationSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", index: true },
  audience: { type: String, enum: ["customer", "admin", "operator", "staff"], default: "customer" },
  recipientRoles: [{ type: String, enum: ["admin", "manager", "operator"] }],
  recipientUsers: [{ type: Schema.Types.ObjectId, ref: "User", index: true }],
  actor: { type: Schema.Types.ObjectId, ref: "User" }, actorRole: String,
  order: { type: Schema.Types.ObjectId, ref: "Order", index: true }, orderNumber: String,
  meta: { type: Object },
  title: String, message: String, type: String,
  category: { type: String, enum: ["products", "offers", "mega", "orders", "delivery", "admin", "security", "system", "tasks", "payments", "returns", "cancellations", "stock", "support", "reminder"], index: true },
  link: String, image: String,
  price: Number, oldPrice: Number, discountPercent: Number,
  publishAt: { type: Date, index: true }, // scheduled campaigns stay hidden until then
  expiresAt: { type: Date, index: true },
  activeCampaign: { type: Boolean, default: false },
  isCampaign: { type: Boolean, default: false }, // admin-managed promotional campaign
  dedupeKey: { type: String }, // one record per real event (product/order-status/coupon)
  adminOnly: { type: Boolean, default: false }, // security alerts: admin/manager only, never operator
  isRead: { type: Boolean, default: false },
  // Per-reader state for shared notifications: one reader marking read or
  // deleting must not hide it from anyone else.
  readBy: [{ type: Schema.Types.ObjectId, ref: "User" }],
  deletedBy: [{ type: Schema.Types.ObjectId, ref: "User" }],
  // Shared alarm resolution: once one staff member accepts/cancels the
  // order, the new-order alarm row is resolved for every recipient.
  resolvedAt: Date,
  resolvedBy: { type: Schema.Types.ObjectId, ref: "User" },
  resolvedByName: String, resolvedByRole: String, resolution: String,
}, { timestamps: true });
NotificationSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } });
NotificationSchema.index({ audience: 1, publishAt: 1, createdAt: -1 });
export const Notification = mongoose.model("Notification", NotificationSchema);

// Admin reminder: fires an admin Notification every intervalMinutes.
// Scheduling/firing is driven by the admin client calling POST /:id/fire when due.
export const Reminder = mongoose.model("Reminder", new Schema({
  title: { type: String, required: true, trim: true },
  message: { type: String, default: "" },
  intervalMinutes: { type: Number, required: true, min: 1 },
  // King 2026-12-29: alarm-clock reminder — protidin ei clock time e
  // (Asia/Dhaka "HH:MM") bajbe. Thakle intervalMinutes = 1440 (daily).
  clockTime: { type: String, default: "" },
  nextAt: { type: Date, required: true, index: true },
  isActive: { type: Boolean, default: true },
  lastFiredAt: { type: Date, default: null },
}, { timestamps: true }));

export const Supplier = mongoose.model("Supplier", new Schema({
  name: { type: String, required: true }, contactPerson: String, phone: String,
  email: String, address: String, outstanding: { type: Number, default: 0 },
}, { timestamps: true }));

export const ReturnRequest = mongoose.model("ReturnRequest", new Schema({
  order: { type: Schema.Types.ObjectId, ref: "Order", required: true },
  user: { type: Schema.Types.ObjectId, ref: "User", required: true },
  product: { type: Schema.Types.ObjectId, ref: "Product" },
  quantity: { type: Number, default: 1 }, reason: String, description: String, images: [String],
  status: { type: String, enum: ["Requested", "Approved", "Rejected", "Inspected", "Refunded", "Replaced"], default: "Requested" },
  condition: { type: String, enum: ["unknown", "resalable", "damaged"], default: "unknown" },
  refundAmount: Number, refundReference: { type: String, maxlength: 160 }, restocked: { type: Boolean, default: false }, damagedCounted: { type: Boolean, default: false },
}, { timestamps: true }));

// Shop settings (singleton docs by key), e.g. Bangla QR payment image.
export const Setting = mongoose.model("Setting", new Schema({
  key: { type: String, required: true, unique: true },
  imageUrl: { type: String, default: "" },
  instructions: { type: String, default: "" },
  accountName: { type: String, default: "" },
  paymentMethods: { type: Object, default: undefined },
  deliveryAreas: { type: Array, default: undefined }, // {COD:true,bKash:true,...} admin toggles
  notificationEmail: { type: String, default: "" }, // admin alert/statement recipient
  vapidPublicKey: { type: String, default: "" }, // Web Push (generated once, stored in DB)
  vapidPrivateKey: { type: String, default: "" },
  sentStatements: [{ type: String }], // e.g. "monthly:2026-12", "yearly:2026"
  marketing: { type: Object, default: undefined }, // pixelId, facebookPageUrl/Id, messenger, toggles (no tokens)
  newsletterEmails: { type: Array, default: undefined },
  alarm: { type: Object, default: undefined }, // { mode:"default"|"custom", url, name } custom admin alarm sound; default built-in alarm always fallback
  bugAlerts: { type: Object, default: undefined }, // { emailEnabled, notificationEnabled } King bug alert toggles
  bugIncidentAt: { type: Date }, // DB-backed bug incident claim (serverless dedupe)
  bugIncidentCount: { type: Number, default: 0 },
  brevoHealth: { type: Object, default: undefined }, // last Brevo success/failure (King quota safeguard)
  updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
}, { timestamps: true }));

// Audit trail for every transactional email / owner alert attempt.
// Delivered/cancelled admin emails land here too (anti-theft record).
// dedupeKey (operator order emails) is claimed as "pending" BEFORE the
// Brevo call and then updated to the real outcome, so a retried/concurrent
// event can never email the same operator twice for the same event.
const EmailLogSchema = new Schema({
  to: { type: String, default: "", index: true },
  subject: String,
  type: { type: String, index: true }, // customer-slip-*, admin-order-*, operator-order-*, statement-*, owner-alert
  orderNumber: { type: String, index: true },
  dedupeKey: { type: String },
  status: { type: String, enum: ["pending", "sent", "failed", "not-configured", "no-recipient"], required: true },
  error: String,
}, { timestamps: true });
EmailLogSchema.index({ dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } });
export const EmailLog = mongoose.model("EmailLog", EmailLogSchema);

// Critical email retry queue (King 2026-12-29 Brevo quota): bug-alert
// email Brevo fail/quota-te atke gele ekhane thake, Brevo fire ashle
// cron tick abar pathai. OTP kokhono queue na (code expire hoi).
const EmailQueueSchema = new Schema({
  to: { type: String, required: true }, subject: String, html: String, text: String,
  type: { type: String, index: true }, dedupeKey: { type: String, required: true },
  status: { type: String, enum: ["pending", "sent", "failed"], default: "pending", index: true },
  attempts: { type: Number, default: 0 }, nextRetryAt: { type: Date, default: Date.now },
  lastError: String,
}, { timestamps: true });
EmailQueueSchema.index({ dedupeKey: 1 }, { unique: true });
export const EmailQueue = mongoose.model("EmailQueue", EmailQueueSchema);

// Staff activity / security audit trail (King): who did what, when, from
// where. Written for logins, operator control, order/payment/product/coupon/
// settings changes, downloads and blocked security attempts. Admin-only read.
export const ActivityLog = mongoose.model("ActivityLog", new Schema({
  actor: { type: Schema.Types.ObjectId, ref: "User", index: true },
  actorName: String, actorEmail: String, role: { type: String, index: true },
  action: { type: String, required: true, index: true },
  detail: { type: String, default: "" },
  ip: String, userAgent: String,
}, { timestamps: true }));

export const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const availableStock = (p: any) => Math.max(0, (p.physicalStock || 0) - (p.reservedStock || 0));
export const effectivePrice = (p: any) => (p.discountPrice && p.discountPrice < p.price ? p.discountPrice : p.price);
export function publicProduct(p: any) {
  const o = p.toObject ? p.toObject() : { ...p };
  o.availableStock = availableStock(o);
  o.effectivePrice = effectivePrice(o);
  o.discountPercent = o.discountPrice && o.discountPrice < o.price ? Math.round((1 - o.discountPrice / o.price) * 100) : 0;
  delete o.purchasePrice; delete o.physicalStock; delete o.reservedStock; delete o.damagedStock; delete o.lowStockThreshold;
  return o;
}

// Admin Web Push subscriptions (phone/browser) — order alarm outside website.
export const PushSubscription = mongoose.model("PushSubscription", new Schema({
  endpoint: { type: String, required: true, unique: true },
  keys: { p256dh: String, auth: String },
  user: { type: Schema.Types.ObjectId, ref: "User", index: true },
  role: { type: String, index: true },
  categories: [{ type: String }],
  enabled: { type: Boolean, default: true },
  userAgent: String,
}, { timestamps: true }));

// King persistent login: refresh tokens are opaque, only their SHA-256 hash
// is stored. Each device gets its own session family; rotation revokes the
// previous token in that family, reuse of a rotated token revokes the family.
const AuthSessionSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  familyId: { type: String, required: true, index: true },
  refreshHash: { type: String, required: true },
  tokenVersion: { type: Number, default: 0 },
  deviceName: { type: String, default: "", maxlength: 120 },
  browser: { type: String, default: "", maxlength: 120 },
  location: { type: String, default: "", maxlength: 160 },
  userAgent: { type: String, default: "", maxlength: 300 },
  ip: { type: String, default: "", maxlength: 80 },
  expiresAt: { type: Date, required: true },
  lastUsedAt: { type: Date, default: Date.now },
  revokedAt: Date,
  replacedBy: { type: Schema.Types.ObjectId, ref: "AuthSession" },
}, { timestamps: true });
AuthSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const AuthSession = mongoose.model("AuthSession", AuthSessionSchema);

// Native FCM device registrations (customer/operator/admin). A token moves
// to the account that most recently proved login on that device; category
// preferences are per device and enforced before any send.
export const NOTIFICATION_CATEGORIES = ["orders", "delivery", "offers", "mega", "products", "admin", "security", "system", "tasks", "payments", "returns", "cancellations", "stock", "support", "reminder"] as const;
const DeviceTokenSchema = new Schema({
  token: { type: String, required: true, unique: true, maxlength: 4096 },
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  role: { type: String, required: true, index: true },
  platform: { type: String, default: "android", maxlength: 30 },
  app: { type: String, default: "", maxlength: 40 },
  deviceName: { type: String, default: "", maxlength: 120 },
  categories: [{ type: String }],
  enabled: { type: Boolean, default: true },
  lastSeenAt: { type: Date, default: Date.now },
}, { timestamps: true });
export const DeviceToken = mongoose.model("DeviceToken", DeviceTokenSchema);

// Customer complaint/support request: real DB record, staff workflow.
export const SupportRequest = mongoose.model("SupportRequest", new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", index: true },
  order: { type: Schema.Types.ObjectId, ref: "Order", index: true }, orderNumber: String,
  name: { type: String, required: true, trim: true, maxlength: 80 },
  phone: { type: String, trim: true, maxlength: 20 },
  subject: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 2000 },
  status: { type: String, enum: ["open", "in-progress", "resolved", "closed"], default: "open", index: true },
  assignedOperator: { type: Schema.Types.ObjectId, ref: "User", index: true },
  resolution: { type: String, maxlength: 1000 }, resolvedAt: Date,
}, { timestamps: true }));

// ---------- Master security (customer + admin) ----------
// Risk/audit events for the admin security dashboard + own-account history.
// Kept 180 days (TTL), then MongoDB reaps them.
const SecurityEventSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", index: true },
  role: { type: String, index: true },
  type: { type: String, required: true, index: true },
  severity: { type: String, enum: ["info", "low", "medium", "high", "critical"], default: "info", index: true },
  detail: { type: String, default: "", maxlength: 500 },
  ip: { type: String, default: "", maxlength: 80 },
  device: { type: String, default: "", maxlength: 160 },
  browser: { type: String, default: "", maxlength: 60 },
  location: { type: String, default: "", maxlength: 120 },
  acknowledgedAt: Date, acknowledgedBy: { type: Schema.Types.ObjectId, ref: "User" },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 180 * 24 * 3600_000) },
}, { timestamps: true });
SecurityEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
SecurityEventSchema.index({ createdAt: -1 });
export const SecurityEvent = mongoose.model("SecurityEvent", SecurityEventSchema);

// Password-reset approve/reject: the email carries two single-use POST
// tokens (approve / reject), stored only as HMAC hashes. One atomic
// pending->approved|rejected transition consumes BOTH, so a mail scanner
// prefetch (GET) can never decide, and replay always fails.
const PasswordResetRequestSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  role: String,
  target: { type: String, required: true, index: true }, // email or phone the OTP went to
  channel: { type: String, enum: ["email", "sms"], default: "email" },
  approveHash: { type: String, required: true },
  rejectHash: { type: String, required: true },
  status: { type: String, enum: ["pending", "approved", "rejected", "used", "expired"], default: "pending", index: true },
  ip: String, device: String, browser: String, location: String,
  kind: { type: String, enum: ["reset", "change"], default: "reset" },
  pendingPasswordHashEnc: { type: String, default: "" }, // encrypted Argon2id hash, change-kind only
  decidedAt: Date, decidedIp: String,
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
PasswordResetRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
export const PasswordResetRequest = mongoose.model("PasswordResetRequest", PasswordResetRequestSchema);

// King (2026-12-24): every Admin (and Operator) login emails admin
// "Ami login korsi / Ami kori nai". Yes = confirmed. No = revoke all
// sessions at once, then a short-lived change token lets admin set a
// new password on the secure page (operator: admin changes it).
// Tokens stored only as HMAC hashes, single-use, 24h expiry.
const LoginConfirmRequestSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  role: String, panel: { type: String, enum: ["admin", "operator"], required: true },
  method: { type: String, default: "password" },
  yesHash: { type: String, required: true },
  noHash: { type: String, required: true },
  changeHash: { type: String, default: "" },
  status: { type: String, enum: ["pending", "confirmed", "not-me", "password-changed", "expired"], default: "pending", index: true },
  ip: String, device: String, browser: String, location: String,
  deviceInfo: { type: Object, default: {} },
  decidedAt: Date, decidedIp: String,
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
LoginConfirmRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
export const LoginConfirmRequest = mongoose.model("LoginConfirmRequest", LoginConfirmRequestSchema);

// Login 2FA challenge: password/Google proved factor 1; no session exists
// until this single-use, attempt-capped challenge is answered (email code,
// TOTP, or a recovery code). Only hashes are stored.
const TwoFactorChallengeSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  emailCodeHash: { type: String, default: "" },
  methods: [{ type: String }], // ["email","totp","recovery"]
  attempts: { type: Number, default: 0 },
  ip: String, device: String, browser: String, location: String,
  via: { type: String, default: "password" }, // password | google | otp | settings
  action: { type: String, default: "" }, // settings confirmation target, bound to the code
  targetEmail: { type: String, default: "" }, // new-email code is bound to this address
  expiresAt: { type: Date, required: true },
  consumedAt: Date,
}, { timestamps: true });
TwoFactorChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const TwoFactorChallenge = mongoose.model("TwoFactorChallenge", TwoFactorChallengeSchema);

// Face template in its OWN collection: AES-256-GCM encrypted 128-d
// descriptor only, never a photo, never returned by any API.
const FaceTemplateSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
  descriptorEnc: { type: String, required: true },
  provider: { type: String, default: "open-source-face-api" },
  quality: { type: Number, default: 0 },
  failedAttempts: { type: Number, default: 0 },
  lockedUntil: Date,
  lastVerifiedAt: Date,
}, { timestamps: true });
export const FaceTemplate = mongoose.model("FaceTemplate", FaceTemplateSchema);

// Single-use face liveness challenge: server-issued nonce + required
// head-turn direction, hashed at rest, 2-minute expiry, consumed atomically.
const FaceChallengeSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  purpose: { type: String, enum: ["enroll", "verify", "password-change", "forgot-password", "login-2fa"], required: true },
  turnDirection: { type: String, enum: ["left", "right"], required: true },
  expiresAt: { type: Date, required: true },
  consumedAt: Date,
}, { timestamps: true });
FaceChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
export const FaceChallenge = mongoose.model("FaceChallenge", FaceChallengeSchema);

// Face failure evidence: consented attempt image ONLY, AES-256-GCM
// encrypted, restricted API access, auto-deleted after 30 days.
const FaceAttemptSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  role: String, purpose: String, result: { type: String, enum: ["success", "failed"], required: true },
  attempt: { type: Number, default: 1 },
  imageEnc: { type: String, default: "" },
  ip: String, location: String, device: String, browser: String,
  alertSentAt: Date, alertStatus: { type: String, default: "pending" },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 30 * 24 * 3600_000) },
}, { timestamps: true });
FaceAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
FaceAttemptSchema.index({ user: 1, createdAt: -1 });
export const FaceAttempt = mongoose.model("FaceAttempt", FaceAttemptSchema);

// King 2026-12-23: search was slow on every panel. Substring regex cannot
// use a normal index, so the hot paths are served from a short-lived
// in-memory catalog/customer snapshot (app.ts); these compound indexes
// cover the DB queries that remain (filters, sorts, joins, lookups) so
// MongoDB never collection-scans as products/orders/customers grow.
User.schema.index({ role: 1, createdAt: -1 });
User.schema.index({ role: 1, name: 1 });
Category.schema.index({ isActive: 1, sortOrder: 1, name: 1 });
Brand.schema.index({ isActive: 1, name: 1 });
Product.schema.index({ isActive: 1, createdAt: -1, _id: -1 });
Product.schema.index({ isActive: 1, category: 1, createdAt: -1 });
Product.schema.index({ isActive: 1, brand: 1, createdAt: -1 });
Product.schema.index({ isActive: 1, soldCount: -1, createdAt: -1 });
Product.schema.index({ isActive: 1, rating: -1, reviewCount: -1, soldCount: -1 });
Product.schema.index({ isActive: 1, price: 1 });
Product.schema.index({ isActive: 1, isFlashSale: 1, soldCount: -1 });
Product.schema.index({ isActive: 1, isBestSeller: 1, soldCount: -1 });
Product.schema.index({ isActive: 1, isImported: 1, soldCount: -1 });
Product.schema.index({ barcode: 1 });
Product.schema.index({ tags: 1 });
Order.schema.index({ createdAt: -1, _id: -1 });
Order.schema.index({ user: 1, createdAt: -1 });
Order.schema.index({ guestPhone: 1, createdAt: -1 });
Order.schema.index({ "address.phone": 1, createdAt: -1 });
Order.schema.index({ status: 1, createdAt: -1 });
Order.schema.index({ paymentStatus: 1, createdAt: -1 });
Review.schema.index({ product: 1, status: 1, rating: 1 });
Review.schema.index({ status: 1, product: 1 });

// King 2026-12-23: Cloudinary bad — pics live in MongoDB itself and are
// served by our own API (/api/images/:id) with long immutable cache.
// Dedupe by content hash so re-uploading the same pic stores it once.
const StoredImageSchema = new Schema({
  data: { type: Buffer, required: true },
  contentType: { type: String, required: true },
  size: { type: Number, required: true },
  sha256: { type: String, required: true, unique: true, index: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User" },
}, { timestamps: true });
export const StoredImage = mongoose.model("StoredImage", StoredImageSchema);

// King (2026-12-24): operator email/password set korle operator email-e
// peye jabe — safe version: plain password NEVER emailed; one-time
// set-password link (48h, hashed token) + panel links + Google note.
const OperatorInviteSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  email: { type: String, required: true },
  tokenHash: { type: String, required: true },
  reason: { type: String, enum: ["create", "email-change", "password-change", "resend", "emergency-reset"], default: "create" },
  status: { type: String, enum: ["pending", "used", "expired"], default: "pending", index: true },
  emailStatus: { type: String, default: "pending" },
  usedAt: Date,
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
OperatorInviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
export const OperatorInvite = mongoose.model("OperatorInvite", OperatorInviteSchema);

// Indexes declared after model creation only exist once syncIndexes runs.
export async function ensureIndexes() {
  await Promise.all([User, Category, Brand, Product, Order, Review, StoredImage, Setting]
    .map(m => m.syncIndexes().catch(() => null)));
}
