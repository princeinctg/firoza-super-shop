import { Product, Category, Notification, availableStock, effectivePrice } from "./models";

/**
 * Firoza Super Shop — AI agent (website chat + WhatsApp).
 * Owner: Zakaria Islam Farhan. Owner number comes ONLY from env OWNER_WHATSAPP_NUMBER.
 * Answers product/price/stock from DB. Gemini used if GEMINI_API_KEY set (grounded on DB results),
 * otherwise rule-based search. If it cannot answer, it escalates: tells the customer the owner
 * will be notified and sends the owner a WhatsApp message (if WhatsApp env configured).
 *
 * Language (King's rule): default reply is Bengali script (খাঁটি বাংলা).
 * English input (mostly Latin, English words, no Bengali script) -> English reply.
 * Roman Bangla input (Latin letters, Bangla words) -> Bengali script reply.
 */

const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");

export type AgentLang = "bn" | "en";

// Bengali script, excluding ৳ (U+09F3 taka sign) so an English reply quoting
// a ৳ price is not misread as Bengali.
const BENGALI_SCRIPT = /[\u0980-\u09F2\u09F4-\u09FF]/;

// Roman Bangla marker words (Latin script, Bangla language).
const ROMAN_BANGLA_WORDS = new Set([
  "ami", "amar", "amader", "tumi", "tumar", "apni", "apnar", "apnader", "ache", "ase", "nai",
  "koto", "dam", "ki", "kemon", "valo", "bhalo", "chai", "lagbe", "hobe", "korbo", "korte",
  "parbo", "bolen", "bolo", "janaben", "janabo", "dhonnobad", "vai", "bhai", "bhaiya", "apu",
  "dokan", "dokane", "kinte", "kinbo", "paoa", "pawa", "pabo", "jabe", "gulo", "kore", "diye",
  "theke", "jonno", "ekhon", "ajke", "kalke", "er", "ta", "na", "taka", "pathaben", "diben",
  "assalamu", "salam", "alaikum", "ovijog", "ferot", "somossa", "nosto", "chaile", "nite",
  "dekhte", "bolun", "janun", "bujhte", "parchi", "hoise", "hoiche", "geche", "ashbe",
]);
// Strong English marker words. Words shared with Roman Bangla usage
// (price, stock, delivery, order) are deliberately excluded.
const ENGLISH_WORDS = new Set([
  "how", "much", "what", "please", "thanks", "thank", "available", "availability", "have",
  "want", "buy", "need", "where", "when", "can", "could", "would", "is", "are", "the",
  "cost", "show", "tell", "looking", "hello", "hi", "hey", "you", "your", "this", "that",
  "with", "for", "any", "offer", "discount", "give", "get", "know", "about", "there",
]);

export function detectLanguage(message: string): AgentLang {
  const text = (message || "").trim();
  if (BENGALI_SCRIPT.test(text)) return "bn"; // Bengali script -> Bengali reply
  const words = text.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return "bn"; // empty / numbers / emoji -> default Bengali
  let roman = 0, english = 0;
  for (const w of words) {
    if (ROMAN_BANGLA_WORDS.has(w)) roman++;
    if (ENGLISH_WORDS.has(w)) english++;
  }
  if (roman > 0 && roman >= english) return "bn"; // Roman Bangla -> Bengali script reply
  if (english > 0) return "en";
  return "bn"; // ambiguous (e.g. only a product name) -> default Bengali
}

export async function searchProducts(query: string) {
  const words = query.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
    .filter(w => w.length > 2 && !["price", "dam", "koto", "ache", "stock", "product", "the", "and", "for", "buy", "order", "please", "hello", "hi",
      // Roman Bangla / English question words must not pollute the product search
      "amar", "apnar", "apnader", "chai", "lagbe", "hobe", "dokane", "kinte", "kinbo", "janaben",
      "how", "much", "what", "available", "have", "want", "need", "tell", "show", "cost",
      // Delivery/payment/escalation intent words are not product names
      "delivery", "charge", "shipping", "track", "payment", "cash", "bkash", "nagad",
      "complaint", "refund", "damaged", "parcel", "problem", "owner", "manager", "return",
      "ovijog", "ferot", "somossa", "nosto"].includes(w));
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

function productLine(p: any, lang: AgentLang) {
  const stock = availableStock(p);
  const discount = p.discountPrice && p.discountPrice < p.price;
  if (lang === "bn")
    return `• ${p.name}${p.packageSize ? ` (${p.packageSize})` : ""} — ${taka(effectivePrice(p))}${discount ? ` (আগে ছিল ${taka(p.price)})` : ""} — ${stock > 0 ? `✅ স্টকে আছে (${stock}টি)` : "❌ স্টক শেষ"}`;
  return `• ${p.name}${p.packageSize ? ` (${p.packageSize})` : ""} — ${taka(effectivePrice(p))}${discount ? ` (was ${taka(p.price)})` : ""} — ${stock > 0 ? `✅ In stock (${stock})` : "❌ Out of stock"}`;
}

const ESCALATION_WORDS = ["complaint", "refund", "return", "damaged", "wrong", "problem", "owner", "manager", "human", "call me", "ovijog", "ferot", "somossa", "nosto",
  "অভিযোগ", "ফেরত", "সমস্যা", "নষ্ট", "ভুল", "মালিক"];
const GREETINGS = ["hi", "hello", "salam", "assalamu", "hey", "hii", "হাই", "হ্যালো", "সালাম", "আসসালামু"];
const ORDER_WORDS = ["order", "delivery", "deliver", "shipping", "track", "cod", "cash", "bkash", "nagad", "payment", "charge", "pabo", "pathaben",
  "ডেলিভারি", "অর্ডার", "পেমেন্ট", "ক্যাশ", "বিকাশ", "নগদ"];

const T = {
  empty: {
    bn: "আসসালামু আলাইকুম! আমি কীভাবে সাহায্য করতে পারি? যেকোনো প্রোডাক্টের দাম বা স্টক সম্পর্কে জিজ্ঞেস করুন।",
    en: "Hello! How can I help? Ask me about any product, price or stock.",
  },
  greeting: {
    bn: "আসসালামু আলাইকুম! Firoza Super Shop-এ স্বাগতম 🛍️ যেকোনো প্রোডাক্টের দাম, স্টক বা ডেলিভারি সম্পর্কে জিজ্ঞেস করুন। যেমন: \"Ferrero Rocher-এর দাম কত?\"",
    en: "Assalamu Alaikum! Welcome to Firoza Super Shop 🛍️ Ask me about any product — price, stock, or delivery. Example: \"Ferrero Rocher price?\"",
  },
  foundIntro: { bn: "আপনার জন্য এই প্রোডাক্টগুলো পেয়েছি:", en: "Here is what I found:" },
  foundOutro: {
    bn: "অর্ডার করতে চাইলে ওয়েবসাইটে কার্টে যোগ করুন অথবা প্রোডাক্টের নামটি আমাকে বলুন। ক্যাশ অন ডেলিভারি সুবিধা আছে 🚚",
    en: "Want to order? Add to cart on our website or tell me the product name. Cash on Delivery available 🚚",
  },
  delivery: {
    bn: "🚚 ডেলিভারি: হালিশহর এল ব্লকে ফ্রি, হালিশহরে ৳৪০, অন্য এলাকায় ৳৬০ (৳১,৫০০ বা তার বেশি অর্ডারে ফ্রি)। পেমেন্ট: ক্যাশ অন ডেলিভারি, বিকাশ, নগদ, রকেট, উপায়, ব্যাংক। অর্ডার ট্র্যাক করতে ওয়েবসাইটে অর্ডার নম্বর ও মোবাইল নম্বর দিন, অথবা অর্ডার নম্বরটি এখানে পাঠান — আমাদের মালিক দেখে জানাবেন।",
    en: "🚚 Delivery: Halishahar L Block FREE, Halishahar ৳40, other areas ৳60 (FREE on orders ৳1,500+). Payment: Cash on Delivery, bKash, Nagad, Rocket, Upay, Bank. To track an order, enter your order number and mobile number on the website, or share your order number here and our owner will check.",
  },
  escalationNotified: {
    bn: "দুঃখিত, এই প্রশ্নের উত্তর আমি নিজে দিতে পারলাম না 🙏 আমাদের দোকানের মালিক Zakaria Islam Farhan-কে জানানো হয়েছে। তিনি শীঘ্রই আপনাকে উত্তর দেবেন। এর মধ্যে যেকোনো প্রোডাক্টের দাম বা স্টক সম্পর্কে জিজ্ঞেস করতে পারেন।",
    en: "Sorry, I could not answer that myself 🙏 I have notified our shop owner, Zakaria Islam Farhan. He will reply to you soon. Meanwhile you can ask me about any product price or stock.",
  },
  escalationPending: {
    bn: "দুঃখিত, এই প্রশ্নের উত্তর আমি নিজে দিতে পারলাম না 🙏 আমাদের দোকানের মালিক Zakaria Islam Farhan-কে জানানো হবে। তিনি শীঘ্রই আপনাকে উত্তর দেবেন। এর মধ্যে যেকোনো প্রোডাক্টের দাম বা স্টক সম্পর্কে জিজ্ঞেস করতে পারেন।",
    en: "Sorry, I could not answer that myself 🙏 Our shop owner, Zakaria Islam Farhan, will be notified and will reply soon. Meanwhile you can ask me about any product price or stock.",
  },
} as const;

export interface AgentResult { reply: string; escalated: boolean; products: any[]; source: "rule" | "gemini" }

const escalationHits = new Map<string, number[]>();
export async function agentReply(message: string, customerPhone?: string): Promise<AgentResult> {
  const text = (message || "").trim();
  const lower = text.toLowerCase();
  const lang = detectLanguage(text);
  if (!text) return { reply: T.empty.bn, escalated: false, products: [], source: "rule" };

  // Greeting-only messages get a greeting; greeting + question falls through to search.
  if (text.split(/\s+/).length <= 3 &&
    GREETINGS.some(g => lower === g || lower.startsWith(g + " ") || lower.startsWith(g + "!") || lower.startsWith(g + ",")))
    return { reply: T.greeting[lang], escalated: false, products: [], source: "rule" };

  const products = await searchProducts(text);

  if (products.length) {
    const lines = products.map((p: any) => productLine(p, lang)).join("\n");
    let reply = `${T.foundIntro[lang]}\n${lines}\n\n${T.foundOutro[lang]}`;
    let source: "rule" | "gemini" = "rule";
    if (process.env.GEMINI_API_KEY) {
      const g = await geminiAnswer(text, lines, lang).catch(() => null);
      // Enforce the language rule even if Gemini ignores the prompt instruction.
      const langOk = g && (lang === "bn" ? BENGALI_SCRIPT.test(g) : !BENGALI_SCRIPT.test(g));
      if (g && langOk) { reply = g; source = "gemini"; }
    }
    return { reply, escalated: false, products: products.map((p: any) => ({ id: p._id, name: p.name, price: effectivePrice(p), stock: availableStock(p) })), source };
  }

  if (ORDER_WORDS.some(w => lower.includes(w)) && !ESCALATION_WORDS.some(w => lower.includes(w)))
    return { reply: T.delivery[lang], escalated: false, products: [], source: "rule" };

  // Cannot answer -> escalate to owner (Zakaria Islam Farhan) via WhatsApp.
  // Audit fix: escalation throttle — max 3 owner alerts per customer/IP
  // per 15 minutes, so chat spam cannot flood the owner/bell.
  const escKey = String(customerPhone || "anon").slice(0, 60);
  const escNow = Date.now();
  const escHits = (escalationHits.get(escKey) || []).filter(t => escNow - t < 15 * 60_000);
  if (escHits.length >= 3)
    return { reply: T.escalationPending[lang], escalated: true, products: [], source: "rule" };
  escalationHits.set(escKey, [...escHits, escNow]);
  const ownerNotified = await notifyOwner(text, customerPhone);
  await Notification.create({
    audience: "admin", type: "whatsapp-escalation",
    title: "AI agent escalation",
    message: `Customer${customerPhone ? ` (${customerPhone})` : ""} asked: "${text.slice(0, 300)}" — owner WhatsApp ${ownerNotified ? "notified" : "NOT configured (set OWNER_WHATSAPP_NUMBER + WhatsApp env)"}`,
  }).catch(() => {});
  return {
    reply: ownerNotified ? T.escalationNotified[lang] : T.escalationPending[lang],
    escalated: true, products: [], source: "rule",
  };
}

async function geminiAnswer(question: string, dbFacts: string, lang: AgentLang): Promise<string | null> {
  const models = [...new Set([process.env.GEMINI_MODEL,
    "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.1-flash-lite"].filter(Boolean))] as string[];
  const languageRule = lang === "bn"
    ? "Reply ONLY in Bengali script (খাঁটি বাংলা). Never use Roman Bangla/Banglish. Product names and prices may stay exactly as given in the facts."
    : "Reply in English only. Product names and prices may stay exactly as given in the facts.";
  for (const model of models) {
    try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST", signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: `You are Firoza Super Shop's helpful assistant. Answer ONLY using the product facts given. Never invent price/stock. Keep short and friendly. Mention Cash on Delivery. ${languageRule}` }] },
        contents: [{ parts: [{ text: `Customer: ${question}\n\nProduct facts from database:\n${dbFacts}` }] }],
      }),
    });
    if (!r.ok) { console.error("chatbot gemini", model, r.status); continue; }
    const d: any = await r.json();
    const answer = d?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") || null;
    if (answer) return answer;
    } catch (e: any) { console.error("chatbot gemini error", model, e?.message); }
  }
  return null;
}

/** Send a WhatsApp text via Meta WhatsApp Cloud API. Returns false if not configured — never fakes success. */
export async function sendWhatsApp(to: string, body: string): Promise<boolean> {
  const token = process.env.WHATSAPP_TOKEN, phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId || !to) return false;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: "POST", signal: AbortSignal.timeout(10000),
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
