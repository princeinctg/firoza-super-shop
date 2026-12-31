"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  META_PIXEL_CONSENT_EVENT,
  META_PIXEL_CONSENT_KEY,
  hasMetaPixelConsent,
  trackMeta,
} from "@/lib/meta-pixel";

// Mounted once in the root layout. Fires PageView on first load and on
// every client-side route change — only after marketing consent (see
// lib/meta-pixel). Granting consent mid-page fires PageView for the
// current route exactly once; repeat renders of the same route don't.
export default function MetaPixel() {
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const lastFiredRef = useRef<string | null>(null);

  useEffect(() => {
    const fire = (path: string | null) => {
      if (!path || lastFiredRef.current === path) return;
      if (trackMeta("PageView")) lastFiredRef.current = path;
    };
    fire(pathname);
    const onConsent = () => { if (hasMetaPixelConsent()) fire(pathRef.current); };
    const onStorage = (e: StorageEvent) => {
      if (e.key === META_PIXEL_CONSENT_KEY) onConsent();
    };
    window.addEventListener(META_PIXEL_CONSENT_EVENT, onConsent);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(META_PIXEL_CONSENT_EVENT, onConsent);
      window.removeEventListener("storage", onStorage);
    };
  }, [pathname]);

  return null;
}
