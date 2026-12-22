/** @type {import('next').NextConfig} */
// King: automatic PWA update — HTML/SW/manifest never stuck in cache;
// hashed /_next/static assets stay immutable (Next default).
export default {
  images: { remotePatterns: [{ protocol: "https", hostname: "**" }] },
  async headers() {
    return [
      { source: "/sw.js", headers: [
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Service-Worker-Allowed", value: "/" },
      ]},
      { source: "/manifest.webmanifest", headers: [
        { key: "Cache-Control", value: "no-cache, must-revalidate" },
      ]},
      { source: "/((?!_next/static/|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|woff2?)$).*)", headers: [
        { key: "Cache-Control", value: "no-cache, must-revalidate" },
      ]},
    ];
  },
};
