import { Product, Category, Notification, availableStock, effectivePrice } from "./models";

/**
 * Firoza Super Shop — AI agent (website chat + WhatsApp).
 * Owner: Zakaria Islam Farhan. Owner number comes ONLY from env OWNER_WHATSAPP_NUMBER.
 * Answers product/price/stock from DB. Gemini used if GEMINI_API_KEY set (grounded on DB results),
 * otherwise rule-based search. If it cannot answer, it escalates: tells the customer the owner
 * will be notified and sends the owner a WhatsApp message (if WhatsApp env configured).
 */

const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");

export async function searchProducts(query: string) {
  const words = query.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
    .filter(w => w.length > 2 && !["price", "dam", "koto", "ache", "stock", "product", "the", "and", "for", "buy", "order", "please", "hello", "hi"].includes(w));
  if (!words.length) return [];
  const regex = new RegExp(words.join("|"), "i");
  const cats = await Category.find({ name: regex }).select("_id");
  const found = await Product.find({
    isActive: true,
    $or: [{ name: regex }, { description: regex }, { tags: regex }, { category: { $in: cats.map(c => c._id) } }],
  }).populate("category brand", "name").limit(20);
  // Rank: name matches first, then most word hits
  const score = (p: any) => words.reduce((s, w) => s + (p.name.toLowerCase().includes(w) ? 3 : 0) + ((p.brand?.name || "").toLowerCase().includes(w) ? 2 : 0), 0);
  return found.sort((a: any, b: any) => score(b) - score(a)).slice(0, 5);
}

function productLine(p: any) {
  const stock = availableStock(p);
  return `• ${p.name}${p.packageSize ? ` (${p.packageSize})` : ""} — ${taka(effectivePrice(p))}${p.discountPrice && p.discountPrice < p.price ? ` (was ${taka(p.price)})` : ""} — ${stock > 0 ? `✅ In stock (${stock})` : "❌ Out of stock"}`;
}

const ESCALATION_WORDS = ["complaint", "refund", "return", "damaged", "wrong", "problem", "owner", "manager", "human", "call me", "ovijog", "ferot"];
const GREETINGS = ["hi", "hello", "salam", "assalamu", "hey", "hii"];
const ORDER_WORDS = ["order", "delivery", "deliver", "shipping", "track", "cod", "cash", "bkash", "nagad", "payment"];

export interface AgentResult { reply: string; escalated: boolean; products: any[]; source: "rule" | "gemini" }

export async function agentReply(message: string, customerPhone?: string): Promise<AgentResult> {
  const text = (message || "").trim();
  const lower = text.toLowerCase();
  if (!text) return { reply: "Hello! How can I help? Ask me about any product, price or stock.", escalated: false, products: [], source: "rule" };

  if (GREETINGS.some(g => lower === g || lower.startsWith(g + " ") || lower.startsWith(g + "!")))
    return { reply: "Assalamu Alaikum! Welcome to Firoza Super Shop 🛍️ Ask me about any product — price, stock, or delivery. Example: \"Ferrero Rocher price?\"", escalated: false, products: [], source: "rule" };

  const products = await searchProducts(text);

  if (products.length) {
    const lines = products.map(productLine).join("\n");
    let reply = `Here is what I found:\n${lines}\n\nWant to order? Add to cart on our website or tell me the product name. Cash on Delivery available 🚚`;
    let source: "rule" | "gemini" = "rule";
    if (process.env.GEMINI_API_KEY) {
      const g = await geminiAnswer(text, lines).catch(() => null);
      if (g) { reply = g; source = "gemini"; }
    }
    return { reply, escalated: false, products: products.map((p: any) => ({ id: p._id, name: p.name, price: effectivePrice(p), stock: availableStock(p) })), source };
  }

  if (ORDER_WORDS.some(w => lower.includes(w)) && !ESCALATION_WORDS.some(w => lower.includes(w)))
    return {
      reply: "🚚 Delivery: Inside Dhaka 24-48 hrs, delivery charge ৳60 (FREE on orders ৳1,500+). Payment: Cash on Delivery, bKash, Nagad, Rocket, Upay, Bank. To track an order, login on the website → My Orders, or share your order number here and our owner will check.",
      escalated: false, products: [], source: "rule",
    };

  // Cannot answer -> escalate to owner (Zakaria Islam Farhan) via WhatsApp
  const ownerNotified = await notifyOwner(text, customerPhone);
  await Notification.create({
    audience: "admin", type: "whatsapp-escalation",
    title: "AI agent escalation",
    message: `Customer${customerPhone ? ` (${customerPhone})` : ""} asked: "${text.slice(0, 300)}" — owner WhatsApp ${ownerNotified ? "notified" : "NOT configured (set OWNER_WHATSAPP_NUMBER + WhatsApp env)"}`,
  }).catch(() => {});
  return {
    reply: ownerNotified
      ? "Sorry, I could not answer that myself 🙏 I have notified our shop owner, Zakaria Islam Farhan. He will reply to you soon. Meanwhile you can ask me about any product price or stock."
      : "Sorry, I could not answer that myself 🙏 Our shop owner, Zakaria Islam Farhan, will be notified and will reply soon. Meanwhile you can ask me about any product price or stock.",
    escalated: true, products: [], source: "rule",
  };
}

async function geminiAnswer(question: string, dbFacts: string): Promise<string | null> {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash-lite";
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: "You are Firoza Super Shop's helpful assistant. Answer ONLY using the product facts given. Never invent price/stock. Keep short, friendly, Bangla/English mix matching customer. Mention Cash on Delivery." }] },
      contents: [{ parts: [{ text: `Customer: ${question}\n\nProduct facts from database:\n${dbFacts}` }] }],
    }),
  });
  if (!r.ok) return null;
  const d: any = await r.json();
  return d?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") || null;
}

/** Send a WhatsApp text via Meta WhatsApp Cloud API. Returns false if not configured — never fakes success. */
export async function sendWhatsApp(to: string, body: string): Promise<boolean> {
  const token = process.env.WHATSAPP_TOKEN, phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId || !to) return false;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: to.replace(/[^\d]/g, ""), type: "text", text: { body } }),
    });
    return r.ok;
  } catch { return false; }
}

export async function notifyOwner(customerMessage: string, customerPhone?: string): Promise<boolean> {
  const owner = process.env.OWNER_WHATSAPP_NUMBER;
  if (!owner) return false;
  return sendWhatsApp(owner,
    `🔔 Firoza Super Shop — AI agent escalation\nCustomer${customerPhone ? ` (${customerPhone})` : ""} asked:\n"${customerMessage}"\nPlease reply to the customer.`);
}
