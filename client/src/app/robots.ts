import type { MetadataRoute } from "next";

// King 2026-12-26 SEO: let Google index the shop + app download,
// keep private account/checkout pages out of search.
export default function robots(): MetadataRoute.Robots {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "https://firoza-super-shop-wv57.vercel.app").trim().replace(/\/+$/, "");
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/cart", "/checkout", "/orders", "/profile", "/wishlist", "/login", "/register", "/auth/"],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
