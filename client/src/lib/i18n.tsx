"use client";
import { useCallback, useEffect, useState } from "react";

// Khanti Bangla (Bengali script) by default, English optional.
// Persists in localStorage "firoza-lang"; components re-render via a window event.
export type Lang = "bn" | "en";
const KEY = "firoza-lang";
const EVENT = "firoza-lang-change";

const dict = {
  bn: {
    home: "হোম", shop: "দোকান", chocolates: "চকলেট", cosmetics: "প্রসাধনী", skincare: "ত্বকের যত্ন",
    grocery: "মুদি পণ্য", babyCare: "শিশু যত্ন", imported: "আমদানি করা পণ্য", flashSale: "ফ্ল্যাশ সেল",
    searchPlaceholder: "চকলেট, প্রসাধনী, ত্বকের যত্ন খুঁজুন…", searchProducts: "পণ্য খুঁজুন…", search: "খুঁজুন",
    login: "লগইন", signup: "সাইন আপ", profile: "প্রোফাইল", wishlist: "পছন্দের তালিকা", cart: "কার্ট", trackOrder: "অর্ডার ট্র্যাক", alerts: "বিজ্ঞপ্তি",
    dark: "ডার্ক", light: "লাইট", menu: "মেনু", myOrders: "আমার অর্ডার",
    freeDelivery: "🚚 হালিশহর এল ব্লকে ডেলিভারি সম্পূর্ণ ফ্রি • ৳১,৫০০+ অর্ডারেও ফ্রি", authentic: "১০০% আসল আমদানি করা পণ্য",
    guestNoLogin: "অতিথি — লগইন লাগবে না",
    addToCart: "কার্টে যোগ করুন", added: "✓ যোগ হয়েছে", outOfStock: "মজুদ শেষ", inStock: "মজুদে আছে",
    viewAll: "সব দেখুন →", decrease: "কমান", increase: "বাড়ান",
    shopByCategory: "বিভাগ অনুযায়ী কিনুন", shopByCategorySub: "যা দরকার, সহজেই খুঁজে নিন",
    bestSellers: "সর্বাধিক বিক্রিত", bestSellersSub: "প্রতিদিন গ্রাহকদের পছন্দ",
    importedProducts: "আমদানি করা পণ্য", importedSub: "১০০% আসল, যুক্তরাজ্য, যুক্তরাষ্ট্র, কোরিয়া ও ইউরোপ থেকে",
    popularBrands: "জনপ্রিয় ব্র্যান্ড", flashSub: "সর্বোচ্চ ৪৫% ছাড় — সীমিত সময়ের জন্য!",
    viewAllDeals: "সব অফার দেখুন →", shopNow: "এখনই কিনুন",
    trustDelivery: "সারা দেশে দ্রুত ডেলিভারি", trustDeliverySub: "ঢাকার ভিতরে ২৪-৪৮ ঘণ্টা",
    trustAuthentic: "১০০% আসল পণ্য", trustAuthenticSub: "যাচাই করা দোকান থেকে সংগৃহীত",
    trustPayment: "নিরাপদ পেমেন্ট", trustPaymentSub: "বিকাশ, নগদ, ক্যাশ অন ডেলিভারি",
    trustReturn: "৭ দিনের সহজ ফেরত", trustReturnSub: "ঝামেলাহীন নীতি",
    limitedOffer: "✨ সীমিত সময়ের অফার", getOff: "পণ্যে কুপন ছাড়",
    offerSub: "নির্দিষ্ট পণ্যে কুপন থাকলে পণ্যের পেজ ও চেকআউটে দেখাবে", orderNow: "এখনই অর্ডার করুন →",
    categories: "বিভাগসমূহ", allProducts: "সব পণ্য", noProducts: "কোনো পণ্য পাওয়া যায়নি। অন্য বিভাগ দেখুন।",
    loading: "লোড হচ্ছে…", sortNewest: "সবচেয়ে নতুন", sortPopular: "জনপ্রিয়",
    sortPriceAsc: "দাম: কম থেকে বেশি", sortPriceDesc: "দাম: বেশি থেকে কম", sortRating: "সেরা রেটিং",
    buyNow: "এখনই কিনুন", reviews: "মতামত", relatedProducts: "সম্পর্কিত পণ্য",
    noReviews: "এখনো কোনো মতামত নেই। প্রথম মতামতটি আপনিই দিন!", available: "টি আছে",
    fastDelivery: "🚚 দ্রুত ডেলিভারি", hundredOriginal: "🛡️ ১০০% আসল", sevenDayReturn: "↩️ ৭ দিনের ফেরত",
    shoppingCart: "কেনাকাটার কার্ট 🛒", cartEmpty: "আপনার কার্ট খালি।", startShopping: "কেনাকাটা শুরু করুন",
    orderSummary: "অর্ডারের সারসংক্ষেপ", subtotal: "উপমোট", delivery: "ডেলিভারি চার্জ", free: "ফ্রি",
    total: "সর্বমোট", checkout: "চেকআউট", continueShopping: "কেনাকাটা চালিয়ে যান", remove: "বাদ দিন",
    deliveryAddress: "ডেলিভারির ঠিকানা", fullName: "পুরো নাম", mobileNumber: "মোবাইল নম্বর (01XXXXXXXXX)",
    division: "বিভাগ", district: "জেলা", area: "এলাকা",
    addressDetails: "বাসা, রাস্তা, ফ্ল্যাট — পুরো ঠিকানা", instructions: "ডেলিভারির নির্দেশনা (ঐচ্ছিক)",
    paymentMethod: "পেমেন্টের মাধ্যম", mobileBanking: "📱 মোবাইল ব্যাংকিং", bankSection: "🏦 ব্যাংক", cardPayment: "💳 কার্ড পেমেন্ট", cashSection: "💵 ক্যাশ", cod: "💵 ক্যাশ অন ডেলিভারি", bankPayment: "🏦 ব্যাংক পেমেন্ট",
    paymentPending: "অনলাইন পেমেন্ট গেটওয়ে চালু হওয়া মার্চেন্ট তথ্যের অপেক্ষায় — অর্ডারটি পেমেন্ট বাকি হিসেবে নেওয়া হবে, আমাদের দল নিশ্চিত করবে। ক্যাশ অন ডেলিভারি পুরোপুরি চালু আছে।",
    cardNote: "💳 কার্ডের নম্বর এই ওয়েবসাইটে নেওয়া হয় না। অর্ডার অপেক্ষমাণ থাকবে — আমাদের দল নিরাপদ পেমেন্টের ব্যবস্থা নিশ্চিত করে জানাবে, যাচাইয়ের পর পরিশোধিত হবে।",
    banglaQrTitle: "বাংলা QR দিয়ে পেমেন্ট করুন", banglaQrNotAdded: "অ্যাডমিন শীঘ্রই QR ছবি যোগ করবেন — ততক্ষণ অর্ডার করুন, দোকান থেকে যোগাযোগ করা হবে।", banglaQrPayAmount: "পরিশোধের পরিমাণ:", banglaQrStep1: "bKash / ব্যাংক অ্যাপে QR স্ক্যান করুন", banglaQrStep2: "মোট টাকার পরিমাণ পাঠান", banglaQrStep3: "অর্ডার করুন — টাকা পৌঁছেছে কিনা যাচাই করে দোকান পরিশোধিত করে দেবে", banglaQrPending: "পেমেন্ট যাচাই না হওয়া পর্যন্ত অর্ডার অপেক্ষমাণ ও অপরিশোধিত থাকবে। যাচাইয়ের পর অ্যাডমিন পরিশোধিত করবেন।", banglaQrLoadFail: "QR লোড করা যায়নি — পেজ রিফ্রেশ করুন বা দোকানে কল করুন।",
    summary: "সারসংক্ষেপ", items: "টি পণ্য", couponCode: "কুপন কোড", apply: "প্রয়োগ করুন", discount: "ছাড়",
    placeOrder: "অর্ডার করুন", placingOrder: "অর্ডার করা হচ্ছে…",
    guestCheckoutBanner: "✅ গেস্ট চেকআউট — লগইন লাগবে না। অ্যাকাউন্ট বা পাসওয়ার্ড ছাড়াই শুধু নাম, মোবাইল নম্বর ও ঠিকানা দিন।",
    orderingAsGuest: "গেস্ট হিসেবে অর্ডার করছেন — লগইন লাগবে না।",
    orderPlaced: "অর্ডার সম্পন্ন হয়েছে!", order: "অর্ডার", trackMyOrder: "আমার অর্ডার ট্র্যাক করুন",
    saveOrderNumber: "📌 আপনার অর্ডার নম্বরটি সংরক্ষণ করুন — এই নম্বর ও মোবাইল নম্বর দিয়ে যেকোনো সময় ট্র্যাক করুন। লগইন লাগবে না।",
    trackTitle: "অর্ডার ট্র্যাক 📦", trackYourOrder: "আপনার অর্ডার ট্র্যাক করুন 🔍",
    trackHelp: "গেস্ট — লগইন লাগবে না। শুধু অর্ডার নম্বর ও যে মোবাইল নম্বর দিয়ে অর্ডার করেছেন তা দিন।",
    orderNumber: "অর্ডার নম্বর (FSS-...)", track: "খুঁজুন", checking: "যাচাই করা হচ্ছে…",
    guestOrder: "গেস্ট অর্ডার", invoicePrint: "ইনভয়েস / প্রিন্ট", cancelOrder: "অর্ডার বাতিল করুন",
    footerDesc: "১০০% আসল আমদানি করা ও স্থানীয় পণ্য, সারা বাংলাদেশে ডেলিভারি।",
    weAccept: "পেমেন্ট: ক্যাশ অন ডেলিভারি • Bangla QR (চেকআউটে চালু থাকা মাধ্যমগুলো দেখাবে)",
    quickLinks: "দ্রুত লিংক", customerService: "গ্রাহক সেবা", returns: "ফেরত ও টাকা ফেরত",
    deliveryInfo: "ডেলিভারির তথ্য", privacy: "গোপনীয়তা নীতি", newsletter: "অফারের খবর",
    newsletterSub: "ফ্ল্যাশ সেল ও নতুন পণ্যের খবর সবার আগে পান।", yourEmail: "আপনার ইমেইল", join: "যোগ দিন",
    subscribed: "সাবস্ক্রাইব করা হয়েছে!", rights: "সর্বস্বত্ব সংরক্ষিত।",
    notifications: "বিজ্ঞপ্তি 🔔", noNotifications: "এখনো কোনো বিজ্ঞপ্তি নেই।",
    noNotificationsSub: "নতুন পণ্য 🆕 ও অফার 🔥 এখানে দেখা যাবে।",
    enableBrowser: "🔔 ব্রাউজার বিজ্ঞপ্তি চালু করুন", browserOn: "✅ ব্রাউজার বিজ্ঞপ্তি চালু আছে",
    browserBlocked: "ব্রাউজার বিজ্ঞপ্তি বন্ধ আছে — ব্রাউজারের সেটিংস থেকে অনুমতি দিন।",
    browserUnsupported: "এই ব্রাউজারে বিজ্ঞপ্তি সমর্থিত নয়।",
    viewNotifications: "বিজ্ঞপ্তি দেখুন →", moreNotifications: "আরও নতুন বিজ্ঞপ্তি", unread: "অপঠিত",
    close: "বন্ধ করুন", dismiss: "বাদ দিন",
    chatTitle: "ফিরোজা এআই সহকারী 🤖", chatSub: "পণ্যের দাম, মজুদ ও ডেলিভারির সাহায্য — উত্তর না পেলে মালিককে জানানো হবে",
    chatPlaceholder: "পণ্য সম্পর্কে জিজ্ঞাসা করুন…", send: "পাঠান", thinking: "ভাবছি…",
    chatGreeting: "আসসালামু আলাইকুম! 🛍️ ফিরোজা সুপার শপের এআই সহকারী। যেকোনো পণ্যের দাম বা মজুদ জানতে চান — যেমন \"Ferrero Rocher-এর দাম কত?\"",
    chatOffline: "দুঃখিত, সহকারী এখন অফলাইন। একটু পরে আবার চেষ্টা করুন, অথবা হোয়াটসঅ্যাপে মেসেজ করুন।",
    chatOpen: "এআই সহকারীর সঙ্গে চ্যাট করুন", whatsapp: "হোয়াটসঅ্যাপ", callNow: "কল করুন",
    buyNowBanner: "⚡ এখনই কিনুন — শুধু এই পণ্যটির অর্ডার হচ্ছে, কার্টের পণ্য আগের মতোই থাকবে।",
    useCartItems: "কার্টের পণ্য দিয়ে অর্ডার করুন",
    welcomeBack: "আবার স্বাগতম 👋", loginTo: "ফিরোজা সুপার শপে লগইন করুন", email: "ইমেইল",
    password: "পাসওয়ার্ড", googleContinue: "গুগল দিয়ে চালিয়ে যান", newCustomer: "নতুন গ্রাহক?",
    createAccount: "অ্যাকাউন্ট তৈরি করুন", alreadyAccount: "ইতিমধ্যে অ্যাকাউন্ট আছে?",
    forgotPassword: "পাসওয়ার্ড ভুলে গেছেন?", forgotTitle: "পাসওয়ার্ড ফিরে পান 🔑",
    forgotSub: "ইমেইল দিন — ৬ সংখ্যার ওটিপি কোড পাঠানো হবে", sendOtp: "ওটিপি পাঠান",
    otpCode: "৬ সংখ্যার ওটিপি কোড", newPassword: "নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)",
    resetPassword: "নতুন পাসওয়ার্ড সেট করুন", backToLogin: "← লগইনে ফিরুন",
    otpSent: "ওটিপি পাঠানো হয়েছে — ইমেইল দেখুন (মাত্র ১ মিনিটের মধ্যে ব্যবহার করুন)",
    passwordResetDone: "✅ পাসওয়ার্ড বদলে গেছে — নতুন পাসওয়ার্ড দিয়ে লগইন করুন",
  },
  en: {
    home: "Home", shop: "Shop", chocolates: "Chocolates", cosmetics: "Cosmetics", skincare: "Skincare",
    grocery: "Grocery", babyCare: "Baby Care", imported: "Imported", flashSale: "Flash Sale",
    searchPlaceholder: "Search chocolates, cosmetics, skincare…", searchProducts: "Search products…", search: "Search",
    login: "Login", signup: "Sign Up", profile: "Profile", wishlist: "Wishlist", cart: "Cart", trackOrder: "Track Order", alerts: "Alerts",
    dark: "Dark", light: "Light", menu: "Menu", myOrders: "My Orders",
    freeDelivery: "🚚 Free delivery in Halishahar L Block only • also free on ৳1,500+ orders", authentic: "100% Authentic Imported Products",
    guestNoLogin: "Guest — no login needed",
    addToCart: "Add to Cart", added: "✓ Added", outOfStock: "Out of Stock", inStock: "in stock",
    viewAll: "View All →", decrease: "Decrease", increase: "Increase",
    shopByCategory: "Shop by Category", shopByCategorySub: "Find everything you need, quickly",
    bestSellers: "Best Sellers", bestSellersSub: "Loved by our customers every day",
    importedProducts: "Imported Products", importedSub: "100% original, from UK, USA, Korea & Europe",
    popularBrands: "Popular Brands", flashSub: "Up to 45% OFF — Limited Time Only!",
    viewAllDeals: "View All Deals →", shopNow: "Shop Now",
    trustDelivery: "Fast Nationwide Delivery", trustDeliverySub: "Inside Dhaka 24-48 hrs",
    trustAuthentic: "100% Authentic Products", trustAuthenticSub: "Sourced from verified stores",
    trustPayment: "Secure Payment", trustPaymentSub: "bKash, Nagad, COD",
    trustReturn: "7-Day Easy Return", trustReturnSub: "Hassle-free policy",
    limitedOffer: "✨ LIMITED TIME OFFER", getOff: "Product Coupon Offers",
    offerSub: "Product coupons appear on the product page and at checkout", orderNow: "Order Now →",
    categories: "Categories", allProducts: "All Products", noProducts: "No products found. Try another category.",
    loading: "Loading…", sortNewest: "Newest", sortPopular: "Popular",
    sortPriceAsc: "Price: Low to High", sortPriceDesc: "Price: High to Low", sortRating: "Top Rated",
    buyNow: "Buy Now", reviews: "Reviews", relatedProducts: "Related Products",
    noReviews: "No reviews yet. Be the first!", available: "available",
    fastDelivery: "🚚 Fast Delivery", hundredOriginal: "🛡️ 100% Original", sevenDayReturn: "↩️ 7-Day Return",
    shoppingCart: "Shopping Cart 🛒", cartEmpty: "Your cart is empty.", startShopping: "Start Shopping",
    orderSummary: "Order Summary", subtotal: "Subtotal", delivery: "Delivery", free: "FREE",
    total: "Total", checkout: "Checkout", continueShopping: "Continue Shopping", remove: "Remove",
    deliveryAddress: "Delivery Address", fullName: "Full name", mobileNumber: "Mobile number (01XXXXXXXXX)",
    division: "Division", district: "District", area: "Area",
    addressDetails: "House, road, flat — full address", instructions: "Delivery instructions (optional)",
    paymentMethod: "Payment Method", mobileBanking: "📱 Mobile Banking", bankSection: "🏦 Bank", cardPayment: "💳 Card Payment", cashSection: "💵 Cash", cod: "💵 Cash on Delivery", bankPayment: "🏦 Bank Payment",
    paymentPending: "Online payment gateway activation pending merchant credentials — order will be placed as Pending payment, our team will confirm. COD is fully active.",
    cardNote: "💳 Card details are never collected on this website. Your order stays Pending — our team will confirm a secure payment arrangement, and it becomes Paid only after verification.",
    banglaQrTitle: "Pay with Bangla QR", banglaQrNotAdded: "Admin will add the QR image soon — place your order and the shop will contact you.", banglaQrPayAmount: "Amount to pay:", banglaQrStep1: "Scan the QR in your bKash / banking app", banglaQrStep2: "Send the total amount", banglaQrStep3: "Place the order — the shop will verify the money and mark it Paid", banglaQrPending: "Order stays Pending / Unpaid until payment is verified. Admin marks Paid after checking.", banglaQrLoadFail: "Could not load the QR — refresh the page or call the shop.",
    summary: "Summary", items: "items", couponCode: "Coupon code", apply: "Apply", discount: "Discount",
    placeOrder: "Place Order", placingOrder: "Placing order…",
    guestCheckoutBanner: "✅ Guest checkout — no login needed. Just your name, mobile number & address.",
    orderingAsGuest: "Ordering as guest — no login needed.",
    orderPlaced: "Order Placed!", order: "Order", trackMyOrder: "Track My Order",
    saveOrderNumber: "📌 Save your order number — track anytime with this number + your mobile number. No login needed.",
    trackTitle: "Track Order 📦", trackYourOrder: "Track your order 🔍",
    trackHelp: "Guest — no login needed. Just your order number + the mobile number you ordered with.",
    orderNumber: "Order number (FSS-...)", track: "Track", checking: "Checking…",
    guestOrder: "Guest order", invoicePrint: "Invoice / Print", cancelOrder: "Cancel Order",
    footerDesc: "100% authentic imported & local products, delivered across Bangladesh.",
    weAccept: "Payment: Cash on Delivery • Bangla QR (active methods shown at checkout)",
    quickLinks: "Quick Links", customerService: "Customer Service", returns: "Returns & Refunds",
    deliveryInfo: "Delivery Info", privacy: "Privacy Policy", newsletter: "Newsletter",
    newsletterSub: "Flash sales & new arrivals first.", yourEmail: "Your email", join: "Join",
    subscribed: "Subscribed!", rights: "All rights reserved.",
    notifications: "Notifications 🔔", noNotifications: "No notifications yet.",
    noNotificationsSub: "New products 🆕 & offers 🔥 will appear here.",
    enableBrowser: "🔔 Enable browser notifications", browserOn: "✅ Browser notifications on",
    browserBlocked: "Browser notifications blocked — allow them in browser settings.",
    browserUnsupported: "Browser notifications not supported here.",
    viewNotifications: "View notifications →", moreNotifications: "more new notifications", unread: "unread",
    close: "Close", dismiss: "Dismiss",
    chatTitle: "Firoza AI Assistant 🤖", chatSub: "Product price, stock & delivery help — owner notified if I can't answer",
    chatPlaceholder: "Ask about a product…", send: "Send", thinking: "Thinking…",
    chatGreeting: "Assalamu Alaikum! 🛍️ Firoza Super Shop AI assistant. Ask me any product price or stock — e.g. \"Ferrero Rocher price?\"",
    chatOffline: "Sorry, assistant is offline right now. Please try again shortly, or message us on WhatsApp.",
    chatOpen: "Chat with AI assistant", whatsapp: "WhatsApp", callNow: "Call Now",
    buyNowBanner: "⚡ Buy Now — ordering only this item; your cart stays as it is.",
    useCartItems: "Use cart items instead",
    welcomeBack: "Welcome Back 👋", loginTo: "Login to Firoza Super Shop", email: "Email",
    password: "Password", googleContinue: "Continue with Google", newCustomer: "New customer?",
    createAccount: "Create Account 🛍️", alreadyAccount: "Already have account?",
    forgotPassword: "Forgot password?", forgotTitle: "Recover password 🔑",
    forgotSub: "Enter your email — a 6-digit OTP code will be sent", sendOtp: "Send OTP",
    otpCode: "6-digit OTP code", newPassword: "New password (min 6 characters)",
    resetPassword: "Set new password", backToLogin: "← Back to login",
    otpSent: "OTP sent — check your email (use within 1 minute only)",
    passwordResetDone: "✅ Password changed — login with your new password",
  },
} as const;
export type TKey = keyof typeof dict.bn;

export function getLang(): Lang {
  try { return localStorage.getItem(KEY) === "en" ? "en" : "bn"; } catch { return "bn"; }
}
export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch {}
  document.documentElement.lang = l === "bn" ? "bn" : "en";
  window.dispatchEvent(new CustomEvent(EVENT, { detail: l }));
}
export function useLang() {
  const [lang, setLangState] = useState<Lang>("bn"); // default khanti Bangla
  useEffect(() => {
    const sync = () => { const l = getLang(); setLangState(l); document.documentElement.lang = l; };
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const t = useCallback((k: TKey) => dict[lang][k] || dict.bn[k] || k, [lang]);
  return { lang, t, setLang };
}

// Display-only translation of server status / payment-method values.
// Unknown values (brand names, product data) pass through unchanged.
const STATUS_BN: Record<string, string> = {
  Pending: "অপেক্ষমাণ", Confirmed: "নিশ্চিত", Shipped: "পাঠানো হয়েছে",
  Delivered: "পৌঁছে গেছে", Cancelled: "বাতিল", Paid: "পরিশোধিত",
  Unpaid: "অপরিশোধিত", Due: "বাকি", "Partially Paid": "আংশিক পরিশোধিত",
};
export function statusLabel(status: string, lang: Lang): string {
  return lang === "en" ? status : STATUS_BN[status] || status;
}
export function paymentMethodLabel(method: string, lang: Lang): string {
  if (lang === "en") return method === "COD" ? "Cash on Delivery" : method === "Bank" ? "Bank Payment" : method;
  return method === "COD" ? "ক্যাশ অন ডেলিভারি" : method === "Bank" ? "ব্যাংক পেমেন্ট" : method;
}

const CATEGORY_BN: Record<string, string> = {
  "chocolate confectionery": "চকলেট ও মিষ্টান্ন", "chocolates": "চকলেট",
  "biscuits cookies": "বিস্কুট ও কুকিজ", "imported snacks": "আমদানি করা স্ন্যাকস",
  "chips crisps": "চিপস ও ক্রিস্পস", "beverages": "পানীয়",
  "grocery essentials": "মুদি পণ্য", "grocery": "মুদি পণ্য",
  "cosmetics beauty": "প্রসাধনী ও সৌন্দর্য", "cosmetics": "প্রসাধনী",
  "skin care": "ত্বকের যত্ন", "skincare": "ত্বকের যত্ন", "baby care": "শিশু যত্ন",
  "imported products": "আমদানি করা পণ্য", "imported": "আমদানি করা পণ্য",
  "perfumes fragrances": "পারফিউম ও সুগন্ধি", "fragrance": "সুগন্ধি",
  "personal care": "ব্যক্তিগত যত্ন", "household": "গৃহস্থালি পণ্য",
  "dairy": "দুগ্ধজাত পণ্য", "breakfast": "সকালের নাস্তা",
};
export function categoryLabel(v: any, lang: Lang) {
  const s = String(v ?? "");
  if (lang === "en") return s.replace(/-/g, " ");
  const key = s.toLowerCase().replace(/[-_&/]+/g, " ").replace(/\s+/g, " ").trim();
  return CATEGORY_BN[key] || s;
}

export function LangToggle() {
  const { lang } = useLang();
  // King: Bangla + English both visible, tap to switch
  return (
    <div className="shrink-0 flex items-center border-2 border-purple-300 rounded-full overflow-hidden bg-white text-xs font-black whitespace-nowrap" role="group" aria-label={lang === "en" ? "Language" : "ভাষা"}>
      <button type="button" onClick={() => setLang("bn")} aria-pressed={lang === "bn"}
        className={lang === "bn" ? "grad text-white px-2.5 py-1.5" : "px-2.5 py-1.5 text-purple-700 hover:bg-purple-50"}>বাংলা</button>
      <button type="button" onClick={() => setLang("en")} aria-pressed={lang === "en"}
        className={lang === "en" ? "grad text-white px-2.5 py-1.5" : "px-2.5 py-1.5 text-purple-700 hover:bg-purple-50"}>EN</button>
    </div>
  );
}
