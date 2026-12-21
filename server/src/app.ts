import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import mongoose from "mongoose";
import { User, Otp, Category, Brand, Product, Cart, Coupon, Order, InventoryTx, Review, Notification, Supplier, ReturnRequest, slugify, availableStock, effectivePrice, publicProduct, ORDER_STATUSES } from "./models";
import { agentReply, sendWhatsApp } from "./whatsapp-agent";

const secret = () => new TextEncoder().encode(process.env.JWT_SECRET || "dev-only-change-me");
export async function signToken(user: any) {
  return new SignJWT({ sub: String(user._id), role: user.role, email: user.email, name: user.name })
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("7d").sign(secret());
}
declare global { namespace Express { interface Request { user?: any } } }

async function auth(req: Request, res: Response, next: NextFunction) {
  const h = req.headers.authorization || "";
  if (!h.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Login required" });
  try {
    const { payload } = await jwtVerify(h.slice(7), secret());
    const user = await User.findById(payload.sub);
    if (!user || user.isBlocked) return res.status(401).json({ success: false, message: "Invalid session" });
    req.user = user; next();
  } catch { return res.status(401).json({ success: false, message: "Invalid or expired token" }); }
}
const adminOnly = (req: Request, res: Response, next: NextFunction) =>
  ["admin", "manager", "inventory", "order", "support"].includes(req.user?.role) ? next() : res.status(403).json({ success: false, message: "Admin access required" });
const superAdmin = (req: Request, res: Response, next: NextFunction) =>
  req.user?.role === "admin" ? next() : res.status(403).json({ success: false, message: "Super admin required" });

const hashCode = (c: string) => crypto.createHash("sha256").update(c).digest("hex");

async function sendEmailOtp(email: string, code: string): Promise<boolean> {
  const key = process.env.BREVO_API_KEY, from = process.env.EMAIL_FROM;
  if (!key || !from) return false;
  const m = from.match(/<([^>]+)>/);
  const senderEmail = m ? m[1] : from;
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: "Firoza Super Shop", email: senderEmail },
      to: [{ email }],
      subject: `Firoza Super Shop কোড: ${code}`,
      textContent: `আপনার যাচাই কোড: ${code}\nকোডটি ৫ মিনিটের মধ্যে ব্যবহার করুন। কারো সাথে শেয়ার করবেন না।`,
    }),
  });
  return r.ok;
}

async function issueOtp(target: string, channel: "email" | "sms", purpose: "verify" | "reset" = "verify") {
  const existing = await Otp.findOne({ target, channel, purpose }).sort({ createdAt: -1 });
  if (existing && Date.now() - new Date(existing.lastSentAt).getTime() < 60_000)
    return { error: "Please wait 60 seconds before resending", status: 429 as const };
  await Otp.deleteMany({ target, channel, purpose });
  const code = String(crypto.randomInt(100000, 1000000));
  await Otp.create({ target, channel, purpose, codeHash: hashCode(code), expiresAt: new Date(Date.now() + 5 * 60_000), lastSentAt: new Date() });
  let delivered = false;
  if (channel === "email") delivered = await sendEmailOtp(target, code).catch(() => false);
  // SMS: provider not configured in Phase 1 — never fake delivery.
  if (!delivered && process.env.NODE_ENV === "production")
    return { error: channel === "email" ? "Email OTP provider not configured (set BREVO_API_KEY + EMAIL_FROM)" : "SMS gateway not configured (set SMS_API_KEY)", status: 503 as const };
  return { delivered, devCode: process.env.NODE_ENV !== "production" && !delivered ? code : undefined };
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

const publicUser = (u: any) => ({ id: u._id, name: u.name, email: u.email, phone: u.phone, role: u.role, emailVerified: u.emailVerified, phoneVerified: u.phoneVerified, addresses: u.addresses, wishlist: u.wishlist });

export function createApp() {
  const app = express();
  app.use(helmet());
  const origins = (process.env.CLIENT_URL || "http://localhost:3000,http://localhost:3001").split(",").map(s => s.trim());
  app.use(cors({ origin: (o, cb) => cb(null, !o || origins.includes(o)), credentials: true }));
  app.use(express.json({ limit: "2mb" }));
  app.use("/api/auth", rateLimit({ windowMs: 15 * 60_000, max: 100 }));

  app.get("/api/health", (_req, res) => res.json({ success: true, service: "firoza-super-shop", db: mongoose.connection.readyState === 1 ? "connected" : "disconnected" }));

  // ---------- AUTH ----------
  const registerSchema = z.object({
    name: z.string().min(2), email: z.string().email().optional(), phone: z.string().min(10).optional(),
    password: z.string().min(6), confirmPassword: z.string().optional(),
  }).refine(d => d.email || d.phone, { message: "Email or phone required" })
    .refine(d => !d.confirmPassword || d.confirmPassword === d.password, { message: "Passwords do not match" });

  app.post("/api/auth/register", async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0].message });
    const { name, email, phone, password } = parsed.data;
    if (email && await User.findOne({ email })) return res.status(409).json({ success: false, message: "Email already registered" });
    if (phone && await User.findOne({ phone })) return res.status(409).json({ success: false, message: "Phone already registered" });
    const user = await User.create({ name, email, phone, passwordHash: await bcrypt.hash(password, 10), role: "customer" });
    let otpInfo: any = null;
    if (email) otpInfo = await issueOtp(email, "email");
    else if (phone) otpInfo = await issueOtp(phone, "sms");
    res.status(201).json({ success: true, message: "Registered. Verify OTP to activate verification.", user: publicUser(user), otpDelivered: !!otpInfo?.delivered, ...(otpInfo?.devCode ? { devOtp: otpInfo.devCode } : {}), ...(otpInfo?.error ? { otpWarning: otpInfo.error } : {}) });
  });

  app.post("/api/auth/verify-otp", async (req, res) => {
    const { email, phone, code } = req.body || {};
    const target = email || phone, channel = email ? "email" : "sms";
    if (!target || !code) return res.status(400).json({ success: false, message: "Email/phone and code required" });
    const err = await verifyOtp(target, channel, String(code));
    if (err) return res.status(400).json({ success: false, message: err });
    const user = await User.findOne(email ? { email } : { phone });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (email) user.emailVerified = true; else user.phoneVerified = true;
    await user.save();
    res.json({ success: true, message: "Verified", user: publicUser(user), token: await signToken(user) });
  });

  app.post("/api/auth/resend-otp", async (req, res) => {
    const { email, phone } = req.body || {};
    const target = email || phone;
    if (!target) return res.status(400).json({ success: false, message: "Email or phone required" });
    const r: any = await issueOtp(target, email ? "email" : "sms");
    if (r.error) return res.status(r.status || 400).json({ success: false, message: r.error });
    res.json({ success: true, message: "OTP sent", otpDelivered: r.delivered, ...(r.devCode ? { devOtp: r.devCode } : {}) });
  });

  app.post("/api/auth/login", async (req, res) => {
    const { email, phone, password } = req.body || {};
    const user: any = await User.findOne(email ? { email } : { phone });
    if (!user || !user.passwordHash || !(await bcrypt.compare(password || "", user.passwordHash)))
      return res.status(401).json({ success: false, message: "Invalid credentials" });
    if (user.isBlocked) return res.status(403).json({ success: false, message: "Account blocked" });
    res.json({ success: true, user: publicUser(user), token: await signToken(user) });
  });

  app.get("/api/auth/google", (_req, res) => {
    if (!process.env.GOOGLE_CLIENT_ID)
      return res.status(501).json({ success: false, message: "Google sign-in not configured yet. Set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET and register redirect URI." });
    const redirect = `${process.env.API_URL || "http://localhost:4000"}/api/auth/google/callback`;
    const url = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${process.env.GOOGLE_CLIENT_ID}&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&scope=${encodeURIComponent("openid email profile")}`;
    res.redirect(url);
  });
  app.get("/api/auth/google/callback", (_req, res) =>
    res.status(501).json({ success: false, message: "Google callback exchange pending provider credentials (Phase 2)." }));

  app.post("/api/auth/forgot-password", async (req, res) => {
    const { email, phone } = req.body || {};
    const target = email || phone;
    if (!target) return res.status(400).json({ success: false, message: "Email or phone required" });
    const user = await User.findOne(email ? { email } : { phone });
    if (!user) return res.json({ success: true, message: "If account exists, OTP sent" });
    const r: any = await issueOtp(target, email ? "email" : "sms", "reset");
    if (r.error) return res.status(r.status || 400).json({ success: false, message: r.error });
    res.json({ success: true, message: "OTP sent", ...(r.devCode ? { devOtp: r.devCode } : {}) });
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    const { email, phone, code, newPassword } = req.body || {};
    if (!newPassword || newPassword.length < 6) return res.status(400).json({ success: false, message: "Password min 6 characters" });
    const err = await verifyOtp(email || phone, email ? "email" : "sms", String(code || ""), "reset");
    if (err) return res.status(400).json({ success: false, message: err });
    const user: any = await User.findOne(email ? { email } : { phone });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    user.passwordHash = await bcrypt.hash(newPassword, 10); await user.save();
    res.json({ success: true, message: "Password reset" });
  });

  app.get("/api/auth/me", auth, (req, res) => res.json({ success: true, user: publicUser(req.user) }));
  app.patch("/api/auth/profile", auth, async (req, res) => {
    if (req.body.name) req.user.name = req.body.name;
    if (req.body.phone && req.body.phone !== req.user.phone) { req.user.phone = req.body.phone; req.user.phoneVerified = false; }
    if (req.body.newPassword) {
      if (!(await bcrypt.compare(req.body.currentPassword || "", req.user.passwordHash || "")))
        return res.status(400).json({ success: false, message: "Current password incorrect" });
      req.user.passwordHash = await bcrypt.hash(req.body.newPassword, 10);
    }
    await req.user.save();
    res.json({ success: true, user: publicUser(req.user) });
  });

  // Addresses
  app.post("/api/addresses", auth, async (req, res) => {
    const a = { ...req.body };
    if (a.isDefault) req.user.addresses.forEach((x: any) => x.isDefault = false);
    req.user.addresses.push(a); await req.user.save();
    res.status(201).json({ success: true, addresses: req.user.addresses });
  });
  app.patch("/api/addresses/:id", auth, async (req, res) => {
    const a = req.user.addresses.id(req.params.id);
    if (!a) return res.status(404).json({ success: false, message: "Address not found" });
    if (req.body.isDefault) req.user.addresses.forEach((x: any) => x.isDefault = false);
    Object.assign(a, req.body); await req.user.save();
    res.json({ success: true, addresses: req.user.addresses });
  });
  app.delete("/api/addresses/:id", auth, async (req, res) => {
    req.user.addresses = req.user.addresses.filter((x: any) => String(x._id) !== req.params.id);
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
    if (search) q.name = { $regex: String(search), $options: "i" };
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

  app.get("/api/products/:id", async (req, res) => {
    const p = await Product.findOne(mongoose.isValidObjectId(req.params.id) ? { _id: req.params.id } : { slug: req.params.id }).populate("category brand", "name slug");
    if (!p || !p.isActive) return res.status(404).json({ success: false, message: "Product not found" });
    const related = await Product.find({ category: (p as any).category?._id || (p as any).category, _id: { $ne: p._id }, isActive: true }).limit(8).populate("category brand", "name slug");
    const reviews = await Review.find({ product: p._id }).populate("user", "name").sort({ createdAt: -1 }).limit(20);
    res.json({ success: true, data: publicProduct(p), related: related.map(publicProduct), reviews });
  });

  app.post("/api/products/:id/reviews", auth, async (req, res) => {
    const rating = Number(req.body.rating);
    if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ success: false, message: "Rating 1-5" });
    const review = await Review.create({ product: req.params.id, user: req.user._id, rating, comment: req.body.comment });
    const all = await Review.find({ product: req.params.id });
    await Product.findByIdAndUpdate(req.params.id, { rating: all.reduce((s, r: any) => s + r.rating, 0) / all.length, reviewCount: all.length });
    res.status(201).json({ success: true, data: review });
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
    const { productId, quantity = 1 } = req.body || {};
    const p: any = await Product.findById(productId);
    if (!p || !p.isActive) return res.status(404).json({ success: false, message: "Product not found" });
    if (availableStock(p) < quantity) return res.status(400).json({ success: false, message: "Insufficient stock" });
    let cart: any = await Cart.findOne({ user: req.user._id }) || await Cart.create({ user: req.user._id, items: [] });
    const item = cart.items.find((i: any) => String(i.product) === String(productId));
    if (item) item.quantity += quantity; else cart.items.push({ product: productId, quantity });
    await cart.save();
    res.json({ success: true, data: await cartView(req.user._id) });
  });
  app.patch("/api/cart/:productId", auth, async (req, res) => {
    const cart: any = await Cart.findOne({ user: req.user._id });
    if (!cart) return res.status(404).json({ success: false, message: "Cart empty" });
    const item = cart.items.find((i: any) => String(i.product) === req.params.productId);
    if (!item) return res.status(404).json({ success: false, message: "Item not in cart" });
    if (Number(req.body.quantity) <= 0) cart.items = cart.items.filter((i: any) => String(i.product) !== req.params.productId);
    else item.quantity = Number(req.body.quantity);
    await cart.save();
    res.json({ success: true, data: await cartView(req.user._id) });
  });
  app.delete("/api/cart/:productId", auth, async (req, res) => {
    await Cart.updateOne({ user: req.user._id }, { $pull: { items: { product: req.params.productId } } });
    res.json({ success: true, data: await cartView(req.user._id) });
  });

  // ---------- COUPONS + CHECKOUT ----------
  async function couponDiscount(code: string, subtotal: number, userId: any) {
    const c: any = await Coupon.findOne({ code: code.toUpperCase(), isActive: true });
    if (!c) throw new Error("Invalid coupon");
    if (c.expiresAt && c.expiresAt < new Date()) throw new Error("Coupon expired");
    if (subtotal < c.minOrder) throw new Error(`Minimum order ৳${c.minOrder}`);
    if (c.usageLimit && c.usedCount >= c.usageLimit) throw new Error("Coupon usage limit reached");
    if (c.usedBy.some((u: any) => String(u) === String(userId))) throw new Error("Coupon already used");
    let d = c.discountType === "percent" ? Math.round(subtotal * c.discountValue / 100) : c.discountValue;
    if (c.maxDiscount) d = Math.min(d, c.maxDiscount);
    return { coupon: c, discount: Math.min(d, subtotal) };
  }
  app.post("/api/coupons/validate", auth, async (req, res) => {
    try {
      const { subtotal } = await cartView(req.user._id);
      const { discount } = await couponDiscount(req.body.code || "", subtotal, req.user._id);
      res.json({ success: true, discount, subtotal });
    } catch (e: any) { res.status(400).json({ success: false, message: e.message }); }
  });

  app.post("/api/orders", auth, async (req, res) => {
    const { address, addressId, paymentMethod = "COD", couponCode, items: directItems } = req.body || {};
    let addr = address;
    if (!addr && addressId) addr = req.user.addresses.id(addressId)?.toObject();
    if (!addr && req.user.addresses.length) addr = (req.user.addresses.find((a: any) => a.isDefault) || req.user.addresses[0]).toObject();
    if (!addr) return res.status(400).json({ success: false, message: "Delivery address required" });

    let lines: { productId: string; quantity: number }[] = directItems || [];
    if (!lines.length) {
      const cart: any = await Cart.findOne({ user: req.user._id });
      lines = (cart?.items || []).map((i: any) => ({ productId: String(i.product), quantity: i.quantity }));
    }
    if (!lines.length) return res.status(400).json({ success: false, message: "Cart is empty" });

    // Reserve stock atomically per product (available = physical - reserved)
    const reserved: { p: any; quantity: number }[] = [];
    const orderItems: any[] = [];
    let subtotal = 0;
    for (const line of lines) {
      const p: any = await Product.findOneAndUpdate(
        { _id: line.productId, isActive: true, $expr: { $gte: [{ $subtract: ["$physicalStock", "$reservedStock"] }, line.quantity] } },
        { $inc: { reservedStock: line.quantity } }, { new: true });
      if (!p) {
        for (const r of reserved) await Product.findByIdAndUpdate(r.p._id, { $inc: { reservedStock: -r.quantity } });
        return res.status(400).json({ success: false, message: "Insufficient stock for an item" });
      }
      reserved.push({ p, quantity: line.quantity });
      const price = effectivePrice(p);
      subtotal += price * line.quantity;
      orderItems.push({ product: p._id, name: p.name, image: p.images?.[0], unit: p.unit, packageSize: p.packageSize, price, purchasePrice: p.purchasePrice, quantity: line.quantity });
    }
    let discount = 0, coupon: any = null;
    if (couponCode) {
      try { const r = await couponDiscount(couponCode, subtotal, req.user._id); discount = r.discount; coupon = r.coupon; }
      catch (e: any) {
        for (const r of reserved) await Product.findByIdAndUpdate(r.p._id, { $inc: { reservedStock: -r.quantity } });
        return res.status(400).json({ success: false, message: e.message });
      }
    }
    const deliveryCharge = subtotal - discount >= 1500 ? 0 : 60;
    const orderNumber = "FSS-" + Date.now().toString(36).toUpperCase() + crypto.randomInt(100, 999);
    const order = await Order.create({
      orderNumber, user: req.user._id, items: orderItems, subtotal, discount, deliveryCharge,
      total: subtotal - discount + deliveryCharge, couponCode: coupon?.code, address: addr,
      paymentMethod, paymentStatus: paymentMethod === "COD" ? "Unpaid" : "Pending",
      status: "Pending", statusHistory: [{ status: "Pending" }], stockReserved: true,
    });
    for (const r of reserved) await InventoryTx.create({ product: r.p._id, type: "Reservation", quantity: r.quantity, orderNumber, by: req.user._id });
    if (coupon) { coupon.usedCount++; coupon.usedBy.push(req.user._id); await coupon.save(); }
    await Cart.updateOne({ user: req.user._id }, { items: [] });
    await Notification.create([
      { user: req.user._id, audience: "customer", title: "Order placed", message: `Order ${orderNumber} placed successfully`, type: "order" },
      { audience: "admin", title: "New order", message: `Order ${orderNumber} ৳${order.total}`, type: "order" },
    ]);
    res.status(201).json({ success: true, data: order });
  });

  app.get("/api/orders", auth, async (req, res) => {
    const data = await Order.find({ user: req.user._id }).sort({ createdAt: -1 });
    res.json({ success: true, data });
  });
  app.get("/api/orders/:id", auth, async (req, res) => {
    const o = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    res.json({ success: true, data: o });
  });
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
    await releaseOrderStock(o);
    o.status = "Cancelled"; o.statusHistory.push({ status: "Cancelled" }); await o.save();
    res.json({ success: true, data: o });
  });
  app.post("/api/orders/:id/return", auth, async (req, res) => {
    const o: any = await Order.findOne({ _id: req.params.id, user: req.user._id });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    if (o.status !== "Delivered") return res.status(400).json({ success: false, message: "Only delivered orders can be returned" });
    const r = await ReturnRequest.create({ order: o._id, user: req.user._id, product: req.body.productId, quantity: req.body.quantity || 1, reason: req.body.reason, description: req.body.description, images: req.body.images || [] });
    o.status = "ReturnRequested"; o.statusHistory.push({ status: "ReturnRequested" }); await o.save();
    await Notification.create({ audience: "admin", title: "Return request", message: `Order ${o.orderNumber}`, type: "return" });
    res.status(201).json({ success: true, data: r });
  });
  app.get("/api/notifications", auth, async (req, res) => {
    const q = req.user.role === "customer" ? { user: req.user._id } : { audience: "admin" };
    res.json({ success: true, data: await Notification.find(q).sort({ createdAt: -1 }).limit(50) });
  });

  // ---------- ADMIN ----------
  const A = [auth, adminOnly];
  app.get("/api/admin/stats", ...A, async (req, res) => {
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
    res.json({
      success: true, data: {
        totalSales: revenue, todaySales: todayOrders.reduce((s, o) => s + o.total, 0),
        totalOrders: orders.length, pendingOrders: orders.filter(o => o.status === "Pending").length,
        completedOrders: orders.filter(o => o.status === "Delivered").length,
        productsSold: orders.reduce((s, o) => s + o.items.reduce((x: number, i: any) => x + i.quantity, 0), 0),
        totalProducts: products.length,
        lowStock: products.filter(p => availableStock(p) > 0 && availableStock(p) <= p.lowStockThreshold).length,
        outOfStock: products.filter(p => availableStock(p) === 0).length,
        grossProfit: revenue - cogs, refundAmount: refunds,
        salesChart: Object.entries(salesByDay).sort().map(([date, sales]) => ({ date, sales })),
        categorySales: categorySales.map((c: any) => ({ name: c._id, sales: c.sales, qty: c.qty })),
        paymentDist: paymentDist.map((p: any) => ({ name: p._id, value: p.value, count: p.count })),
        topProducts: [...products].sort((a, b) => b.soldCount - a.soldCount).slice(0, 10).map(p => ({ name: p.name, sold: p.soldCount, stock: availableStock(p) })),
      },
    });
  });

  app.get("/api/admin/products", ...A, async (req, res) => {
    const q: any = {};
    if (req.query.search) q.name = { $regex: String(req.query.search), $options: "i" };
    const data = await Product.find(q).populate("category brand", "name slug").sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, data: data.map((p: any) => ({ ...p.toObject(), availableStock: availableStock(p) })) });
  });
  app.post("/api/admin/products", ...A, async (req, res) => {
    const b = { ...req.body };
    b.slug = slugify(b.name) + "-" + crypto.randomInt(1000, 9999);
    const p = await Product.create(b);
    if (b.physicalStock) await InventoryTx.create({ product: p._id, type: "StockIn", quantity: b.physicalStock, by: req.user._id });
    res.status(201).json({ success: true, data: p });
  });
  app.patch("/api/admin/products/:id", ...A, async (req, res) => {
    const p = await Product.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!p) return res.status(404).json({ success: false, message: "Product not found" });
    res.json({ success: true, data: p });
  });
  app.delete("/api/admin/products/:id", auth, superAdmin, async (req, res) => {
    await Product.findByIdAndUpdate(req.params.id, { isActive: false });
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
    if (p.physicalStock < 0) { await Product.findByIdAndUpdate(p._id, { physicalStock: 0 }); p.physicalStock = 0; }
    await InventoryTx.create({ product: p._id, type, quantity: qty, note, by: req.user._id });
    if (availableStock(p) === 0) await Notification.create({ audience: "admin", title: "Out of stock", message: p.name, type: "stock" });
    else if (availableStock(p) <= p.lowStockThreshold) await Notification.create({ audience: "admin", title: "Low stock", message: p.name, type: "stock" });
    res.json({ success: true, data: { ...p.toObject(), availableStock: availableStock(p) } });
  });
  app.get("/api/admin/inventory", ...A, async (_req, res) => {
    const data = await InventoryTx.find().populate("product", "name sku").sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, data });
  });

  for (const [path, Model] of [["categories", Category], ["brands", Brand], ["coupons", Coupon], ["suppliers", Supplier]] as const) {
    app.get(`/api/admin/${path}`, ...A, async (_req, res) => res.json({ success: true, data: await (Model as any).find().sort({ createdAt: -1 }) }));
    app.post(`/api/admin/${path}`, ...A, async (req, res) => {
      const b = { ...req.body };
      if ((path === "categories" || path === "brands") && b.name && !b.slug) b.slug = slugify(b.name);
      res.status(201).json({ success: true, data: await (Model as any).create(b) });
    });
    app.patch(`/api/admin/${path}/:id`, ...A, async (req, res) => {
      const d = await (Model as any).findByIdAndUpdate(req.params.id, req.body, { new: true });
      if (!d) return res.status(404).json({ success: false, message: "Not found" });
      res.json({ success: true, data: d });
    });
    app.delete(`/api/admin/${path}/:id`, auth, superAdmin, async (req, res) => {
      await (Model as any).findByIdAndUpdate(req.params.id, { isActive: false }).catch(() => null);
      res.json({ success: true, message: "Deactivated" });
    });
  }

  app.get("/api/admin/orders", ...A, async (req, res) => {
    const q: any = {};
    if (req.query.status) q.status = req.query.status;
    if (req.query.search) q.orderNumber = { $regex: String(req.query.search), $options: "i" };
    const data = await Order.find(q).populate("user", "name email phone").sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, data });
  });
  app.patch("/api/admin/orders/:id/status", ...A, async (req, res) => {
    const { status, note } = req.body || {};
    if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ success: false, message: "Invalid status" });
    const o: any = await Order.findById(req.params.id);
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    if (status === "Cancelled") await releaseOrderStock(o);
    if (status === "Delivered" && o.stockReserved) {
      for (const i of o.items) {
        await Product.findByIdAndUpdate(i.product, { $inc: { physicalStock: -i.quantity, reservedStock: -i.quantity, soldCount: i.quantity } });
        await InventoryTx.create({ product: i.product, type: "Sale", quantity: i.quantity, orderNumber: o.orderNumber, by: req.user._id });
      }
      o.stockReserved = false;
      if (o.paymentMethod === "COD") o.paymentStatus = "Paid";
    }
    if (status === "Refunded") o.paymentStatus = "Refunded";
    o.status = status; o.statusHistory.push({ status, note }); await o.save();
    await Notification.create({ user: o.user, audience: "customer", title: "Order update", message: `${o.orderNumber}: ${status}`, type: "order" });
    res.json({ success: true, data: o });
  });
  app.patch("/api/admin/orders/:id/payment", ...A, async (req, res) => {
    const o: any = await Order.findByIdAndUpdate(req.params.id, { paymentStatus: req.body.paymentStatus, transactionId: req.body.transactionId }, { new: true });
    if (!o) return res.status(404).json({ success: false, message: "Order not found" });
    res.json({ success: true, data: o });
  });

  app.get("/api/admin/customers", ...A, async (_req, res) => {
    const data = await User.find({ role: "customer" }).select("-passwordHash").sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, data });
  });
  app.get("/api/admin/returns", ...A, async (_req, res) =>
    res.json({ success: true, data: await ReturnRequest.find().populate("order user product", "orderNumber name email").sort({ createdAt: -1 }) }));
  app.patch("/api/admin/returns/:id", ...A, async (req, res) => {
    const r: any = await ReturnRequest.findById(req.params.id);
    if (!r) return res.status(404).json({ success: false, message: "Return not found" });
    Object.assign(r, req.body); await r.save();
    // Only inspected resalable items go back to sellable stock
    if (r.status === "Inspected" && r.condition === "resalable" && r.product) {
      await Product.findByIdAndUpdate(r.product, { $inc: { physicalStock: r.quantity } });
      await InventoryTx.create({ product: r.product, type: "Return", quantity: r.quantity, by: req.user._id });
    }
    if (r.status === "Inspected" && r.condition === "damaged" && r.product)
      await Product.findByIdAndUpdate(r.product, { $inc: { damagedStock: r.quantity } });
    res.json({ success: true, data: r });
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
    res.status(err?.code === 11000 ? 409 : 500).json({ success: false, message: err?.code === 11000 ? "Duplicate value" : "Server error" });
  });
  return app;
}
