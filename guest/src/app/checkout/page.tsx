"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Reveal, readLocalCart } from "@/components/ui";
import { SlipModal } from "@/components/Slip";
import { BanglaQrPanel } from "@/components/BanglaQr";
import { PaymentLogo } from "@/components/PaymentLogo";
import { useLang, paymentLabel } from "@/lib/i18n";
import { api, taka } from "@/lib/api";
import { LabelChips } from "@/components/SavedInfoPickers";
import { PartyPopper, ReceiptText, ShoppingBag, Save, CircleCheck, MapPin, Plus, Truck, TicketPercent, Check, Banknote, Smartphone, Landmark, CreditCard, Zap, Pin } from "lucide-react";

const PAYMENTS = [["COD", "Cash on Delivery"], ["bKash", "bKash"], ["BanglaQR", "Bangla QR"], ["Nagad", "Nagad"], ["Rocket", "Rocket"], ["Upay", "Upay"], ["Bank", "Bank Payment"], ["Visa", "Visa Card"], ["Mastercard", "Mastercard"], ["OKWallet", "OK Wallet"]];
export default function Checkout() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [cart, setCart] = useState<any[]>([]);
  const [form, setForm] = useState({ fullName: "", phone: "", email: "", area: "", details: "", instructions: "" });
  // King: guest saved info — local device only (no account), multiple, select/update/delete.
  const [savedInfos, setSavedInfos] = useState<any[]>([]);
  const [selectedInfoId, setSelectedInfoId] = useState("");
  const [infoLabel, setInfoLabel] = useState("Home");
  const [saveInfo, setSaveInfo] = useState(true);
  const persistInfos = (list: any[]) => { setSavedInfos(list); try { localStorage.setItem("firoza-guest-addresses", JSON.stringify(list)); } catch {} };
  function selectInfo(a: any) {
    setSelectedInfoId(a.id); setInfoLabel(a.label || "Home"); setSaveInfo(true);
    setForm({ fullName: a.fullName || "", phone: a.phone || "", email: a.email || "", area: a.area || "", details: a.details || "", instructions: a.instructions || "" });
  }
  function newInfo() {
    setSelectedInfoId(""); setInfoLabel("Home"); setSaveInfo(true);
    setForm({ fullName: "", phone: "", email: "", area: "", details: "", instructions: "" });
  }
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem("firoza-guest-addresses") || "[]");
      if (Array.isArray(list) && list.length) {
        const sorted = [...list].sort((x, y) => Number(!!y.isDefault) - Number(!!x.isDefault));
        setSavedInfos(sorted); selectInfo(sorted[0]);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [payment, setPayment] = useState("COD");
  // Weekly audit 2026-12-28: default COD + Bangla QR only — never show
  // all methods while settings load or if the settings API fails.
  const [enabledPayments, setEnabledPayments] = useState<Record<string, boolean>>({ COD: true, BanglaQR: true });
  useEffect(() => {
    api("/api/settings/payment-methods").then(d => {
      setEnabledPayments(d.data);
      setPayment(prev => (d.data?.[prev] === false
        ? (PAYMENTS.find(([v]) => d.data?.[v] === true)?.[0] || "COD") : prev));
    }).catch(() => {}); // API down: keep COD + Bangla QR default
  }, []);
  const [coupon, setCoupon] = useState("");
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [updateConsent, setUpdateConsent] = useState(false);
  const [visibleCoupons, setVisibleCoupons] = useState<any[]>([]);
  useEffect(() => { api("/api/coupons/visible").then(d => setVisibleCoupons(d.data || [])).catch(() => {}); }, []);
  const [discount, setDiscount] = useState(0);
  const [pendingCoupon, setPendingCoupon] = useState("");
  useEffect(() => { try { const c = localStorage.getItem("firoza-pending-coupon") || ""; if (c) { setPendingCoupon(c); setCoupon(c); localStorage.removeItem("firoza-pending-coupon"); } } catch {} }, []);
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState<any>(null);
  const [showSlip, setShowSlip] = useState(false);
  const [busy, setBusy] = useState(false);
  const placingRef = useRef(false); // synchronous duplicate-order guard
  const idemRef = useRef<{key:string;payload:string}|null>(null); // server idempotency: retry of same attempt reuses key
  const [isBuyNow, setIsBuyNow] = useState(false);
  const [cartLoaded, setCartLoaded] = useState(false);
  useEffect(() => {
    try {
      const bn = JSON.parse(localStorage.getItem("firoza-buynow") || "[]");
      if (Array.isArray(bn) && bn.length && Date.now() - Number(bn[0]?._ts || 0) < 30 * 60 * 1000) { setCart(bn); setIsBuyNow(true); setCartLoaded(true); return; }
    } catch {}
    try { localStorage.removeItem("firoza-buynow"); } catch {}
    setCart(readLocalCart()); setCartLoaded(true);
  }, []);
  const revalidatedRef = useRef(false);
  useEffect(() => {
    if (!cart.length || revalidatedRef.current) return;
    revalidatedRef.current = true;
    let cancelled = false;
    (async () => {
      const fresh = await Promise.all(cart.map(async (i: any) => {
        try { const d = await api(`/api/products/${i._id}`); return d.data || d; } catch { return { __keep: true }; } // network/server fail: never delete cart
      }));
      if (cancelled) return;
      let changed = false;
      const next = cart.flatMap((i: any, idx: number) => {
        const p = fresh[idx];
        if (p?.__keep) return [i];
        if (!p || p.isActive === false) { changed = true; return []; }
        const stock = typeof p.availableStock === "number" ? p.availableStock : i.availableStock;
        const qty = typeof stock === "number" ? Math.min(i.quantity, stock) : i.quantity;
        if (qty <= 0) { changed = true; return []; }
        const price = p.effectivePrice ?? p.discountPrice ?? p.price;
        if (price !== i.price || qty !== i.quantity) changed = true;
        return [{ ...i, name: p.name, price, basePrice: p.price, discountPrice: p.discountPrice, image: p.images?.[0] || i.image, quantity: qty, availableStock: stock }];
      });
      if (changed) {
        setCart(next); setDiscount(0);
        setMsg(L("দাম/মজুদ হালনাগাদ হয়েছে — অর্ডারের আগে মোট টাকা দেখে নিন।", "Price/stock updated — please check the total before ordering."));
        try {
          if (isBuyNow) localStorage.setItem("firoza-buynow", JSON.stringify(next));
          else { localStorage.setItem("firoza-cart", JSON.stringify(next)); window.dispatchEvent(new Event("firoza-cart")); }
        } catch {}
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.length]);
  const subtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);
  const addrText = `${form.details}`.toLowerCase().replace(/[-_.,/]/g, " ").replace(/\s+/g, " ").trim();
  const isHal = /(halishahar|halisahar|halishar|হালিশহর)/.test(addrText);
  const isHalishaharL = isHal &&
    (/(^| )(l block|block l)( |$)/.test(addrText) || addrText.includes("lblock") || addrText.includes("এল ব্লক") || addrText.includes("এলব্লক") || addrText.includes("ব্লক এল"));
  // halishahar-spelling-v5: no area buttons, charge auto from address
  const [areas, setAreas] = useState<any[]>([]);
  useEffect(() => { api("/api/settings/delivery-areas").then(d => setAreas(d.data || [])).catch(() => {}); }, []);
  const areaCharge = (() => {
    if (isHalishaharL) return Number(areas.find((a: any) => /l block/i.test(a.name))?.charge ?? 0);
    if (isHal) return Number(areas.find((a: any) => a.name?.toLowerCase() === "halishahar")?.charge ?? 40);
    const t = addrText;
    const m = areas.filter((a: any) => a.name && a.name.toLowerCase() !== "other area" && t.includes(a.name.toLowerCase())).sort((a: any, b: any) => b.name.length - a.name.length)[0];
    if (m) return Number(m.charge) || 0;
    return Number(areas.find((a: any) => a.name?.toLowerCase() === "other area")?.charge ?? 60);
  })();
  const safeDiscount = Math.min(Math.max(0, discount), subtotal);
  const delivery = !cart.length || subtotal - safeDiscount >= 1500 ? 0 : areaCharge;
  const total = Math.max(0, subtotal - safeDiscount + delivery);
  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });
  const cleanForm = { ...form, fullName: form.fullName.trim(), phone: form.phone.trim(), email: form.email.trim().toLowerCase(), details: form.details.trim(), instructions: form.instructions.trim() };

  const items = () => cart.filter(i => !String(i._id).startsWith("sample"))
    .map(i => ({ productId: i._id, quantity: i.quantity }));
  async function applyCoupon(codeArg?: string) {
    const code = (codeArg ?? coupon).trim(); if (codeArg) setCoupon(codeArg);
    if (!code) { setMsg(L("কুপন কোড লিখুন।", "Enter a coupon code.")); return; }
    try {
      const d = await api("/api/guest/coupons/validate", {
        method: "POST",
        body: JSON.stringify({ code, items: items(), phone: form.phone }),
      });
      setDiscount(d.discount); setMsg(lang === "en"
        ? `Coupon discount -${taka(d.discount)} (on non-discounted items ${taka(d.eligibleSubtotal ?? 0)}${d.excludedSubtotal ? `; already-discounted items ${taka(d.excludedSubtotal)} excluded` : ""})`
        : `কুপন ছাড় -${taka(d.discount)} (শুধু ছাড়বিহীন পণ্য ${taka(d.eligibleSubtotal ?? 0)}-এর উপর${d.excludedSubtotal ? `; ইতিমধ্যে ছাড় পাওয়া পণ্য ${taka(d.excludedSubtotal)} বাদ` : ""})`);
    } catch (e: any) { setDiscount(0); setMsg(e.message); }
  }
  useEffect(() => { if (pendingCoupon && cart.length) { const c = pendingCoupon; setPendingCoupon(""); applyCoupon(c); } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCoupon, cart.length]);

  // King: location access on tap only — never background tracking.
  // Fills address suggestion; delivery charge auto-updates from the
  // detected area text. Denied = manual address still works.
  const [locBusy, setLocBusy] = useState(false);
  const [locMsg, setLocMsg] = useState("");
  async function useMyLocation() {
    setLocMsg("");
    try { (window as any).FirozaNative?.requestLocationPermission?.(); } catch {}
    if (!navigator.geolocation) { setLocMsg(L("এই ডিভাইসে লোকেশন নেই — ঠিকানা নিজে লিখুন।", "Location is not available on this device — please write your address.")); return; }
    setLocBusy(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude, longitude } = pos.coords;
      let area = "";
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&zoom=16`,
          { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
        const d = await r.json().catch(() => null);
        const a = d?.address || {};
        area = [a.road, a.suburb || a.neighbourhood || a.quarter, a.city || a.town || a.village, a.state]
          .filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(", ");
      } catch {}
      const suggestion = area || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
      setForm((f: any) => ({ ...f, details: f.details?.trim() ? `${f.details.trim()}, ${suggestion}` : suggestion }));
      setLocMsg(L("লোকেশন পাওয়া গেছে — ঠিকানাটা দেখে ঠিক করে নিন।", "Location found — please check and fix the address if needed."));
      setLocBusy(false);
    }, () => {
      setLocBusy(false);
      setLocMsg(L("লোকেশনের অনুমতি বন্ধ আছে — ঠিকানা নিজে লিখলেই হবে। Settings থেকে Location চালু করলে আবার চেষ্টা করতে পারবেন।",
        "Location access is off — you can write your address manually. Turn on Location in Settings to try again."));
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  }
  async function placeOrder(e: any) {
    e.preventDefault();
    if (placingRef.current || done) return; // double-tap must not order twice
    placingRef.current = true;
    // Guest checkout: no account/password — just name + phone + address.
    if (!items().length) { placingRef.current = false; setMsg(L("কার্টে কোনো পণ্য নেই — আগে পণ্য যোগ করুন।", "Your cart is empty — add a product first.")); return; }
    if (!updateConsent) { placingRef.current = false; setMsg(L("অর্ডার করতে অর্ডার আপডেট ও শর্তের বক্সে টিক দিন।", "Please tick the order updates and terms box to place your order.")); return; }
    setBusy(true); setMsg("");
    try {
      const payload = JSON.stringify({
          address: { fullName: cleanForm.fullName, phone: cleanForm.phone, email: cleanForm.email || undefined, area: "", details: cleanForm.details, instructions: cleanForm.instructions },
          items: items(),
          paymentMethod: payment,
          couponCode: discount ? coupon : undefined, marketingConsent, updateConsent,
        });
      if (!idemRef.current || idemRef.current.payload !== payload)
        idemRef.current = { key: (crypto.randomUUID?.() || `o-${Date.now()}-${Math.random().toString(36).slice(2)}`), payload };
      const d = await api("/api/guest/orders", {
        method: "POST", headers: { "Idempotency-Key": idemRef.current.key }, body: payload,
      });
      if (isBuyNow) localStorage.removeItem("firoza-buynow");
      else { localStorage.removeItem("firoza-cart"); window.dispatchEvent(new Event("firoza-cart")); }
      localStorage.setItem("firoza-last-order", JSON.stringify({ orderNumber: d.data.orderNumber, phone: cleanForm.phone, guest: true }));
      if (saveInfo) {
        const entry = { id: selectedInfoId || `g-${Date.now()}`, label: infoLabel || "Home", ...form,
          isDefault: savedInfos.length === 0 || !!savedInfos.find((x: any) => x.id === selectedInfoId)?.isDefault };
        const rest = savedInfos.filter((x: any) => x.id !== entry.id &&
          !(x.phone === entry.phone && x.area === entry.area && x.details === entry.details));
        persistInfos([entry, ...rest].slice(0, 10));
      }
      setDone(d.data); setShowSlip(true); // slip immediately after order placed
    } catch (err: any) { setMsg(err.message); placingRef.current = false; }
    setBusy(false);
  }
  if (done) return (
    <div className="pt-10 max-w-xl mx-auto text-center">
      <Reveal><div className="bg-white rounded-3xl shadow p-5 sm:p-8">
        <p className="grid place-items-center text-purple-600"><PartyPopper size={64} strokeWidth={1.4} aria-hidden="true" /></p><h1 className="text-2xl font-black mt-3">{t("orderPlaced")}</h1>
        <p className="text-slate-500 mt-2">{t("order")} <b>{done.orderNumber}</b> • {t("total")} <b>{taka(done.total)}</b> • {paymentLabel(done.paymentMethod, lang)}</p>
        <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3 mt-4"><Pin size={15} className="inline -mt-0.5 mr-1" aria-hidden="true" />{t("saveOrderNumber")} <b>{done.orderNumber}</b></p>
        {(done.paymentMethod === "bKash" || done.paymentMethod === "BanglaQR") && <div className="mt-4 text-left"><BanglaQrPanel total={done.total} /></div>}
        <div className="flex flex-wrap justify-center gap-3 mt-5">
          <button onClick={() => setShowSlip(true)} className="grad text-white font-bold px-6 py-3 rounded-full inline-flex items-center gap-1.5"><ReceiptText size={17} aria-hidden="true" />{L("স্লিপ দেখুন / ডাউনলোড", "View / Download Slip")}</button>
          <Link href={`/track?order=${done.orderNumber}`} className="border-2 border-purple-200 text-purple-700 font-bold px-6 py-3 rounded-full inline-block">{t("trackMyOrder")}</Link>
        </div>
        {showSlip && <SlipModal order={done} onClose={() => setShowSlip(false)} />}
      </div></Reveal>
    </div>
  );
  if (!cartLoaded) return <div className="pt-16 text-center text-slate-500 animate-pulse">{t("loading")}</div>;
  if (!cart.length) return (<div className="pt-10 max-w-xl mx-auto text-center"><div className="bg-white rounded-3xl shadow p-8"><p className="grid place-items-center text-purple-300"><ShoppingBag size={64} strokeWidth={1.4} aria-hidden="true" /></p><h1 className="text-2xl font-black mt-3">{L("আগে প্রোডাক্ট পছন্দ করুন","Choose a product first")}</h1><p className="text-slate-500 mt-2">{L("প্রোডাক্ট কিনলেই চেকআউট আসবে।","Checkout appears after you choose a product to buy.")}</p><Link href="/" className="grad text-white font-bold px-6 py-3 rounded-full inline-block mt-5">{L("সব প্রোডাক্ট দেখুন","View all products")}</Link></div></div>);
  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white";
  return (
    <div className="pt-6 w-full min-w-0 max-w-5xl mx-auto">
      <h1 className="text-3xl font-black mb-2">{t("checkout")}</h1>
      <p className="bg-green-50 text-green-800 text-sm font-medium rounded-2xl px-4 py-3 mb-5"><CircleCheck size={16} className="inline -mt-0.5 mr-1.5" aria-hidden="true" />{t("guestCheckoutBanner")}</p>
      {isBuyNow && (
        <p className="bg-purple-50 text-purple-800 text-sm font-medium rounded-2xl px-4 py-3 mb-5 flex flex-wrap items-center gap-2">
          <span className="min-w-0"><Zap size={15} className="inline -mt-0.5 mr-1" fill="currentColor" aria-hidden="true" />{t("buyNowBanner")}</span>
          <button type="button" className="font-bold underline shrink-0"
            onClick={() => { localStorage.removeItem("firoza-buynow"); setIsBuyNow(false); setCart(readLocalCart()); setDiscount(0); }}>
            {t("useCartItems")}
          </button>
        </p>
      )}
      <form onSubmit={placeOrder} className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start w-full min-w-0">
        <Reveal className="min-w-0 w-full">
          <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3 w-full min-w-0">
            <h2 className="font-black text-lg">{t("deliveryAddress")}</h2>
            {savedInfos.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-black inline-flex items-center gap-1.5"><Save size={15} className="text-purple-600" aria-hidden="true" />{L("Save করা তথ্য — একটা বেছে নিন", "Saved info — choose one")}</p>
                <div className="grid sm:grid-cols-2 gap-2">
                  {savedInfos.map((a: any) => (
                    <div key={a.id} className={`border-2 rounded-2xl p-3 min-w-0 ${selectedInfoId === a.id ? "border-purple-600 bg-purple-50" : "border-slate-200 bg-white"}`}>
                      <button type="button" onClick={() => selectInfo(a)} className="w-full text-left min-w-0">
                        <span className="font-black text-sm inline-flex items-center gap-1.5">{selectedInfoId === a.id ? <CircleCheck size={16} className="text-green-600 shrink-0" aria-hidden="true" /> : <MapPin size={16} className="text-purple-600 shrink-0" aria-hidden="true" />}{a.label || L("ঠিকানা", "Address")}{a.isDefault ? ` • ${L("ডিফল্ট", "Default")}` : ""}</span>
                        <span className="block text-sm font-bold mt-1 break-words">{a.fullName} • {a.phone}</span>
                        <span className="block text-xs text-slate-500 break-words">{a.area} — {a.details}</span>
                      </button>
                      <span className="flex flex-wrap gap-2 mt-2 text-xs font-bold">
                        {!a.isDefault && <button type="button" className="text-purple-700 underline"
                          onClick={() => persistInfos(savedInfos.map((x: any) => ({ ...x, isDefault: x.id === a.id })))}>{L("ডিফল্ট করুন", "Make default")}</button>}
                        <button type="button" className="text-red-600 underline"
                          onClick={() => { const list = savedInfos.filter((x: any) => x.id !== a.id); persistInfos(list); if (selectedInfoId === a.id) newInfo(); }}>{L("মুছুন", "Delete")}</button>
                      </span>
                    </div>
                  ))}
                  <button type="button" onClick={newInfo}
                    className={`border-2 border-dashed rounded-2xl p-3 font-black text-sm min-h-[76px] ${!selectedInfoId ? "border-purple-600 bg-purple-50 text-purple-700" : "border-slate-300 text-slate-600"}`}>
                    <span className="inline-flex items-center gap-1.5"><Plus size={16} aria-hidden="true" />{L("নতুন তথ্য যোগ করুন", "Add new info")}</span>
                  </button>
                </div>
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              <input required minLength={2} placeholder={t("fullName") + " *"} value={form.fullName} onChange={set("fullName")} className={input} />
              <input required type="tel" inputMode="tel" minLength={11} maxLength={14} pattern="[0-9+\- ]{11,14}" title="01XXXXXXXXX" placeholder={t("mobileNumber") + " *"} value={form.phone} onChange={set("phone")} className={input} />
              <input type="email" inputMode="email" placeholder={L("ইমেইল (স্লিপ পেতে, ঐচ্ছিক)", "Email for slip (optional)")} value={form.email} onChange={set("email")} className={input} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={useMyLocation} disabled={locBusy}
                className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-4 min-h-11 inline-flex items-center gap-1.5 disabled:opacity-50">
                <MapPin size={16} aria-hidden="true" />{locBusy ? L("লোকেশন খুঁজছি…", "Finding location…") : L("আমার লোকেশন ব্যবহার করুন", "Use my location")}
              </button>
              <span className="text-xs text-slate-500">{L("শুধু চাপ দিলেই লোকেশন নেওয়া হবে, ব্যাকগ্রাউন্ডে নয়।", "Location is taken only when you tap — never in the background.")}</span>
            </div>
            {locMsg && <p role="status" className="text-sm font-bold text-purple-800 bg-purple-50 rounded-2xl px-4 py-2.5">{locMsg}</p>}
            <textarea required minLength={5} placeholder={t("addressDetails") + " *"} value={form.details} onChange={set("details")} className={input} rows={2} />
            {isHalishaharL && <p className="bg-green-50 text-green-800 text-sm font-black rounded-2xl px-4 py-3"><Truck size={16} className="inline -mt-0.5 mr-1.5" aria-hidden="true" />{L("হালিশহর এল ব্লক — শুধু এল ব্লকের জন্য আপনার ডেলিভারি চার্জ সম্পূর্ণ ফ্রি (৳0)!", "Halishahar L Block — your delivery charge is completely free (৳0), for L Block only!")}</p>}
            <input placeholder={t("instructions")} value={form.instructions} onChange={set("instructions")} className={input} />
            <div className="grid sm:grid-cols-2 gap-3 items-center">
              <LabelChips value={infoLabel} onChange={setInfoLabel} />
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={saveInfo} onChange={e => setSaveInfo(e.target.checked)} className="w-4 h-4 accent-purple-700" />
                <span className="inline-flex items-center gap-1.5"><Save size={15} className="text-purple-600" aria-hidden="true" />{L("এই তথ্য এই ফোনে save থাকবে", "Save this info on this phone")}</span>
              </label>
            </div>
            <h2 className="font-black text-lg pt-2">{t("paymentMethod")}</h2>
            {[
              { icon: Banknote, title: t("cashSection"), methods: ["COD"], tint: "from-green-50 to-emerald-50 border-green-100" },
              { icon: Smartphone, title: t("mobileBanking"), methods: ["bKash", "Nagad", "Rocket", "Upay", "OKWallet", "BanglaQR"], tint: "from-pink-50 to-purple-50 border-pink-100" },
              { icon: Landmark, title: t("bankSection"), methods: ["Bank"], tint: "from-blue-50 to-sky-50 border-blue-100" },
              { icon: CreditCard, title: t("cardPayment"), methods: ["Visa", "Mastercard"], tint: "from-indigo-50 to-violet-50 border-indigo-100" },
            ].map(group => {
              const items = PAYMENTS.filter(([v]) => group.methods.includes(v) && enabledPayments[v] === true);
              if (!items.length) return null;
              return (
                <div key={group.title} className={`rounded-3xl border bg-gradient-to-br ${group.tint} p-3 space-y-2`}>
                  <h3 className="font-black text-sm inline-flex items-center gap-1.5"><group.icon size={16} className="text-purple-600" aria-hidden="true" />{group.title}</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {items.map(([v, label]) => (
                      <button type="button" key={v} onClick={() => setPayment(v)} aria-pressed={payment === v}
                        className={`border-2 rounded-2xl px-1 py-2 font-bold text-[12px] sm:text-[13px] flex flex-col items-center gap-1 bg-white/80 transition hover:shadow ${payment === v ? "border-purple-600 bg-purple-50 text-purple-700 ring-2 ring-purple-200" : "border-slate-200"}`}><PaymentLogo method={v} /><span>{v === "COD" ? t("cod") : v === "Bank" ? t("bankPayment") : v === "Visa" ? L("ভিসা কার্ড", label) : label}</span>{payment === v && <Check size={14} className="text-purple-600" strokeWidth={3} aria-hidden="true" />}</button>
                    ))}
                  </div>
                </div>
              );
            })}
            {(payment === "bKash" || payment === "BanglaQR") && <BanglaQrPanel total={total} />}
            {(payment === "Visa" || payment === "Mastercard") && <p className="text-sm text-amber-600 bg-amber-50 rounded-xl p-3"><CreditCard size={15} className="inline -mt-0.5 mr-1.5" aria-hidden="true" />{t("cardNote")}</p>}
            {payment !== "COD" && payment !== "bKash" && payment !== "BanglaQR" && payment !== "Visa" && payment !== "Mastercard" && <p className="text-sm text-amber-600 bg-amber-50 rounded-xl p-3">{t("paymentPending")}</p>}
          </div>
        </Reveal>
        <Reveal delay={0.1} className="min-w-0 w-full">
          <div className="bg-white rounded-3xl shadow-sm p-5 lg:sticky lg:top-44 w-full min-w-0">
            <h2 className="font-black text-lg mb-3">{t("summary")} ({cart.length} {t("items")})</h2>
            {cart.map(i => <p key={i._id} className="flex justify-between gap-2 text-sm py-1 min-w-0"><span className="min-w-0 break-words mr-2">{i.name} ×{i.quantity}</span><b className="shrink-0 whitespace-nowrap">{taka(i.price * i.quantity)}</b></p>)}
            {visibleCoupons.filter((c: any) => cart.some((i: any) => !(i.discountPrice && i.discountPrice < (i.basePrice ?? i.price)) && (!(c.productIds || []).length || (c.productIds || []).some((id: string) => String(i._id) === String(id))))).length > 0 && (
            <div className="mt-3 bg-gradient-to-r from-purple-50 to-pink-50 border border-purple-100 rounded-2xl p-3">
              <p className="text-sm font-black text-purple-800 inline-flex items-center gap-1.5"><TicketPercent size={16} aria-hidden="true" />{L("কুপন — চাপলেই ছাড়!", "Coupon — tap to apply!")}</p>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {visibleCoupons.filter((c: any) => cart.some((i: any) => !(i.discountPrice && i.discountPrice < (i.basePrice ?? i.price)) && (!(c.productIds || []).length || (c.productIds || []).some((id: string) => String(i._id) === String(id))))).map((c: any) => (
                  <button type="button" key={c.code} onClick={() => applyCoupon(c.code)}
                    className={`border-2 border-dashed text-xs font-black px-2.5 py-1.5 rounded-full hover:bg-purple-100 inline-flex items-center gap-1 ${coupon === c.code && discount > 0 ? "bg-green-100 border-green-400 text-green-700" : "bg-white border-purple-300 text-purple-700"}`}><TicketPercent size={13} aria-hidden="true" />{c.code} • {c.discountType === "percent" ? `${c.discountValue}%` : `৳${c.discountValue}`} {L("ছাড়", "OFF")}{c.productNames?.length ? ` — ${c.productNames.join(", ")}` : ""}{coupon === c.code && discount > 0 && <Check size={13} strokeWidth={3} aria-hidden="true" />}</button>
                ))}
              </div><p className="text-[11px] text-slate-500 mt-1.5">{L("কুপন শুধু নির্দিষ্ট ছাড়বিহীন পণ্যে প্রযোজ্য।", "Coupons apply only to eligible non-discounted products.")}</p>
            </div>)}
            <div className="flex gap-2 mt-3">
              <input value={coupon} onChange={e => { setCoupon(e.target.value); setDiscount(0); }} placeholder={t("couponCode")} className="border rounded-full px-3 py-2 flex-1 min-w-0 outline-none" />
              <button type="button" onClick={() => applyCoupon()} className="bg-purple-100 text-purple-700 font-bold px-4 rounded-full shrink-0">{t("apply")}</button>
            </div>
            <div className="space-y-2 text-sm mt-4 border-t pt-3">
              <p className="flex justify-between"><span>{t("subtotal")}</span><b>{taka(subtotal)}</b></p>
              {safeDiscount > 0 && <p className="flex justify-between text-green-600"><span>{t("discount")}</span><b>-{taka(safeDiscount)}</b></p>}
              <p className="flex justify-between"><span>{t("delivery")}</span><b>{delivery === 0 ? t("free") : taka(delivery)}</b></p>
              <p className="flex justify-between text-lg"><span>{t("total")}</span><b className="text-purple-700">{taka(total)}</b></p>
            </div>
            {msg && <p role="alert" className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3 mt-3">{msg}</p>}
            <label className="flex items-start gap-2 text-sm mt-4 cursor-pointer">
              <input type="checkbox" required checked={updateConsent} onChange={e => setUpdateConsent(e.target.checked)} className="mt-1 w-4 h-4 accent-purple-700" />
              <span>{L("অর্ডার আপডেট (কনফার্মেশন, ডেলিভারি ও পেমেন্টের খবর) পেতে ও শর্তে সম্মতি দিচ্ছি *", "I agree to receive order updates (confirmation, delivery and payment news) and accept the terms *")}</span>
            </label>
            <label className="flex items-start gap-2 text-sm mt-3 cursor-pointer">
              <input type="checkbox" checked={marketingConsent} onChange={e => setMarketingConsent(e.target.checked)} className="mt-1 w-4 h-4 accent-purple-700" />
              <span>{L("আমার পছন্দ অনুযায়ী আকর্ষণীয় অফার ও বিজ্ঞাপন পেতে সম্মতি দিচ্ছি (ঐচ্ছিক)", "I consent to receive attractive offers and ads based on my preferences (optional)")}</span>
            </label>
            <button disabled={busy || cart.length === 0} className="grad text-white font-black w-full py-3.5 rounded-full mt-4 disabled:opacity-40">
              {busy ? t("placingOrder") : `${t("placeOrder")} • ${taka(total)}`}
            </button>
            <p className="text-center text-sm mt-2 text-slate-500">{t("orderingAsGuest")}</p>
          </div>
        </Reveal>
      </form>
    </div>
  );
}
