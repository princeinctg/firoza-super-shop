import type { Metadata } from "next";

// King: shared product link must show name, price, picture + shop trust
// (Facebook/WhatsApp preview) so nobody thinks scam. Server-rendered OG
// metadata; canonical = NEXT_PUBLIC_SITE_URL or this panel's public URL.
const SITE = (() => {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  try { return new URL(raw || "https://firoza-super-shop-guest.onrender.com").origin; } catch { return "https://firoza-super-shop-guest.onrender.com"; }
})();
// Shared resolver: localhost env can never leak into production metadata.
import { API } from "@/lib/api";

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  let p: any = null;
  try {
    const r = await fetch(`${API}/api/products/${encodeURIComponent(params.id)}`, { next: { revalidate: 300 } });
    if (r.ok) p = (await r.json())?.data;
  } catch {}
  if (!p) return { title: "Firoza Super Shop", description: "আসল পণ্য, ক্যাশ অন ডেলিভারি — Firoza Super Shop" };
  const price = p.effectivePrice ?? p.discountPrice ?? p.price;
  const title = `${p.name} — ৳${Number(price).toLocaleString("en-IN")} | Firoza Super Shop`;
  const description = `${String(p.description || "").slice(0, 140)} | ✅ আসল পণ্য • ক্যাশ অন ডেলিভারি • হালিশহর এল ব্লকে ডেলিভারি ফ্রি • Firoza Super Shop`;
  const url = `${SITE}/product/${p.slug || p._id}`;
  const image = p.images?.[0] || `${SITE}/pwa-icon/512`;
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: "Firoza Super Shop", type: "website", locale: "bn_BD",
      images: [{ url: image, alt: p.name }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
    other: { "product:price:amount": String(price), "product:price:currency": "BDT" },
  };
}
export default function ProductLayout({ children }: { children: React.ReactNode }) { return <>{children}</>; }
