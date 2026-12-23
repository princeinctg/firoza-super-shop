"use client";
// King: mobile-e option click kore khulle seta auto screen-e chole ashbe.
import { useEffect } from "react";
export default function AutoScrollClicked() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (window.innerWidth > 820) return;
      const el = (e.target as HTMLElement)?.closest?.(
        'button[aria-expanded], summary, a[href^="#"], [data-scroll-target]') as HTMLElement | null;
      if (!el || el.hasAttribute("data-no-scroll")) return; // owner component scrolls itself
      // Fixed header / bottom nav / floating buttons: no scroll.
      let n: HTMLElement | null = el;
      while (n) {
        const pos = getComputedStyle(n).position;
        if (pos === "fixed" || pos === "sticky") return;
        n = n.parentElement;
      }
      const wasOpen = el.getAttribute("aria-expanded") === "true";
      const scroll = () => {
        const targetId = el.getAttribute("data-scroll-target")
          || el.getAttribute("aria-controls")
          || (el.getAttribute("href") || "").replace(/^#/, "");
        const target = (targetId && document.getElementById(targetId)) || el;
        const top = target.getBoundingClientRect().top + window.scrollY - 84;
        window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      };
      setTimeout(() => {
        const nowOpen = el.getAttribute("aria-expanded") === "true";
        if (el.tagName === "SUMMARY" || el.hasAttribute("data-scroll-target")
          || (el.getAttribute("href") || "").startsWith("#") || (nowOpen && !wasOpen)) scroll();
      }, 160);
      setTimeout(() => {
        if (el.getAttribute("aria-expanded") === "true" && !wasOpen) scroll();
      }, 450);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
