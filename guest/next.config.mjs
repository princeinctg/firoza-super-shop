/** @type {import('next').NextConfig} */
// King: automatic PWA update — HTML/SW/manifest never stuck in cache;
// hashed /_next/static assets stay immutable (Next default).
import { POLYFILL_BANNER } from "./polyfill-banner.mjs";
export default {
  // King 2026-12-26 fast load: only imported Lucide icons in bundle.
  experimental: { optimizePackageImports: ["lucide-react"] },
  webpack(config, { isServer, webpack }) {
    if (!isServer) config.plugins.push(new webpack.BannerPlugin({ banner: POLYFILL_BANNER, raw: true, entryOnly: false, test: /\.js$/ }));
    return config;
  },
  images: { remotePatterns: [{ protocol: "https", hostname: "**" }], formats: ["image/avif", "image/webp"], minimumCacheTTL: 2592000, deviceSizes: [360, 480, 640, 750, 828, 1080, 1200], imageSizes: [64, 96, 128, 160, 192, 256, 320, 384, 480] },
  compress: true,
  // Guest panel: no login/signup ever. Config redirects always send a real
  // Location header (a static page redirect() served 307 with no Location).
  async redirects() {
    return [
      { source: "/login", destination: "/", permanent: false },
      { source: "/register", destination: "/", permanent: false },
      { source: "/orders", destination: "/track", permanent: false },
    ];
  },
  async headers() {
    return [
      // Master security headers (anti-XSS/clickjacking/phishing). Next.js
      // inline boot/hydration still needs 'unsafe-inline' for script/style;
      // object/base/frame vectors are fully closed.
      { source: "/:path*", headers: [
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://connect.facebook.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://cdn.jsdelivr.net https://firoza-super-shop-server.onrender.com https://firoza-api-backup.vercel.app http://localhost:4000 http://127.0.0.1:4000 https://www.facebook.com https://connect.facebook.net https://nominatim.openstreetmap.org; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; frame-src https://www.facebook.com; form-action 'self' https://firoza-super-shop-server.onrender.com https://firoza-api-backup.vercel.app" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), payment=()" },
      ]},
      { source: "/:dir(hero|brands|payment)/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=604800" }] },
      { source: "/sw.js", headers: [
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        { key: "Service-Worker-Allowed", value: "/" },
      ]},
      { source: "/manifest.webmanifest", headers: [
        { key: "Cache-Control", value: "no-cache, must-revalidate" },
        { key: "Content-Type", value: "application/manifest+json; charset=utf-8" },
      ]},
      // PWA icons: cacheable, but a logo change still lands within a day.
      { source: "/:icon(icon-192.png|icon-512.png|apple-touch-icon.png|logo-mark.svg|favicon.svg)", headers: [
        { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
      ]},
      // Everything else (HTML/RSC): revalidate. sw.js/manifest/pwa-icon are
      // excluded here so this rule can never override their headers above.
      { source: "/((?!_next/static/|_next/image|favicon.ico|sw\\.js$|manifest\\.webmanifest$|pwa-icon/|.*\\.(?:png|jpg|jpeg|svg|ico|webp|woff2?)$).*)", headers: [
        { key: "Cache-Control", value: "no-cache, must-revalidate" },
      ]},
    ];
  },
};
