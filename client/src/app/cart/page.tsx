"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Reveal, readLocalCart } from "@/components/ui";
import { taka, token } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Trash2, ShoppingCart, ShoppingBag, X, Minus, Plus, ArrowRight } from "lucide-react";
import { optimizedImage } from "@/lib/image";
import { metaProductParams, trackMeta } from "@/lib/meta-pixel";

export default function CartPage() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [cart, setCart] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const load = () => { setCart(readLocalCart()); setLoaded(true); };
  useEffect(load, []);
  const save = (c: any[]) => { setCart(c); localStorage.setItem("firoza-cart", JSON.stringify(c)); window.dispatchEvent(new Event("firoza-cart")); };
  const subtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);
  const delivery = subtotal >= 1500 || subtotal === 0 ? 0 : 60;
  return (
    <div className="pt-6 w-full min-w-0 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h1 className="text-3xl font-black">{t("shoppingCart")} <span className="text-base text-purple-700">({cart.reduce((s, i) => s + i.quantity, 0)})</span></h1>
        {cart.length > 0 && (
          <button onClick={() => { if (confirm(L("কার্টের সব পণ্য মুছে ফেলবেন?", "Clear all cart items?"))) save([]); }}
            className="bg-red-600 text-white font-black px-4 min-h-10 rounded-full text-sm shadow inline-flex items-center gap-1.5"><Trash2 size={15} aria-hidden="true" />{L("সব মুছুন", "Clear All")}</button>
        )}
      </div>
      {!loaded ? <div className="bg-white rounded-3xl p-10 text-center animate-pulse text-slate-500">{t("loading")}</div>
      : cart.length === 0 ? (
        <Reveal><div className="bg-white rounded-3xl p-10 text-center"><p className="mb-3 grid place-items-center text-purple-300"><ShoppingCart size={64} strokeWidth={1.4} aria-hidden="true" /></p><p className="text-slate-500 mb-4">{t("cartEmpty")}</p><Link href="/shop" className="grad text-white font-bold px-6 py-3 rounded-full inline-block">{t("startShopping")}</Link></div></Reveal>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start w-full min-w-0">
          <div className="space-y-3 min-w-0 w-full">
            {cart.map((i, idx) => (
              <Reveal key={i._id} delay={idx * 0.05} className="min-w-0 w-full">
                <div className="bg-white rounded-2xl shadow-sm p-3 sm:p-4 flex flex-wrap sm:flex-nowrap gap-3 sm:gap-4 items-center w-full min-w-0">
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-purple-50 grid place-items-center text-3xl shrink-0 overflow-hidden">{i.image ? <img decoding="async" loading="lazy" src={optimizedImage(i.image, 192)} alt="" className="w-full h-full object-cover" /> : <ShoppingBag size={26} className="text-purple-400" aria-hidden="true" />}</div>
                  <div className="flex-1 min-w-0 basis-[calc(100%-4.25rem)] sm:basis-auto"><b className="block break-words leading-snug">{i.name}</b><span className="text-purple-700 font-bold">{taka(i.price)}</span></div>
                  <div className="flex items-center border rounded-full shrink-0 ml-auto sm:ml-0">
                    <button className="min-w-11 min-h-11" aria-label={t("decrease")} onClick={() => save(cart.map(x => x._id === i._id ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x))}><Minus size={16} className="mx-auto" aria-hidden="true" /></button>
                    <span className="w-6 text-center">{i.quantity}</span>
                    <button className="min-w-11 min-h-11" aria-label={t("increase")} onClick={() => { const nextQty = Math.min(i.availableStock ?? 999, i.quantity + 1); save(cart.map(x => x._id === i._id ? { ...x, quantity: nextQty } : x)); if (nextQty > i.quantity) trackMeta("AddToCart", metaProductParams(i, 1)); }}><Plus size={16} className="mx-auto" aria-hidden="true" /></button>
                  </div>
                  <b className="min-w-0 text-right whitespace-nowrap sm:w-20">{taka(i.price * i.quantity)}</b>
                  <button className="text-red-500 font-bold shrink-0 min-w-11 min-h-11" onClick={() => save(cart.filter(x => x._id !== i._id))} aria-label={t("remove")}><X size={18} className="mx-auto" aria-hidden="true" /></button>
                </div>
              </Reveal>
            ))}
          </div>
          <Reveal delay={0.1} className="min-w-0 w-full">
            <div className="bg-white rounded-3xl shadow-sm p-5 lg:sticky lg:top-44 w-full min-w-0">
              <h2 className="font-black text-lg mb-3">{t("orderSummary")}</h2>
              <div className="space-y-2 text-sm">
                <p className="flex justify-between"><span>{t("subtotal")}</span><b>{taka(subtotal)}</b></p>
                <p className="flex justify-between"><span>{t("delivery")} <span className="text-slate-500">({lang === "en" ? "estimated, final by area at checkout" : "আনুমানিক, এলাকা অনুযায়ী চেকআউটে ঠিক হবে"})</span></span><b>{delivery === 0 ? t("free") : taka(delivery)}</b></p>
                <p className="flex justify-between text-lg border-t pt-2"><span>{t("total")}</span><b className="text-purple-700">{taka(subtotal + delivery)}</b></p>
              </div>
              <Link href={token() ? "/checkout" : "/login?next=/checkout"} className="grad text-white font-bold flex items-center justify-center gap-1.5 py-3 rounded-full mt-4">{t("checkout")}<ArrowRight size={17} aria-hidden="true" /></Link>
              <Link href="/shop" className="flex min-h-10 items-center justify-center text-center text-purple-700 font-bold text-sm">{t("continueShopping")}</Link>
            </div>
          </Reveal>
        </div>
      )}
    </div>
  );
}
