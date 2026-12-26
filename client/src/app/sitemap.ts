import type { MetadataRoute } from "next";

// King 2026-12-26 SEO: sitemap with the public pages + live products
// (from the shop API) so Google can find every product page.
export const revalidate = 3600;

const API = "https://firoza-super-shop-server.onrender.com";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "https://firoza-super-shop-wv57.vercel.app").trim().replace(/\/+$/, "");
  const now = new Date();
  const pages: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/shop`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/track`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
  ];
  try {
    // API caps limit at 60/page — walk every page (cap 20 pages).
    let totalPages = 1;
    for (let page = 1; page <= Math.min(totalPages, 20); page++) {
      const res = await fetch(`${API}/api/products?limit=60&page=${page}`, { next: { revalidate: 3600 } });
      if (!res.ok) break;
      const d = await res.json();
      totalPages = d.pagination?.totalPages || d.pagination?.pages || 1;
      for (const p of d.data || []) {
        const slug = p.slug || p._id;
        if (slug) pages.push({ url: `${base}/product/${slug}`, lastModified: p.updatedAt ? new Date(p.updatedAt) : now, changeFrequency: "weekly", priority: 0.7 });
      }
      if (!(d.data || []).length) break;
    }
  } catch { /* API asleep: static pages still served, products next revalidate */ }
  return pages;
}
