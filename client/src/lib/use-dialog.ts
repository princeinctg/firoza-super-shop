"use client";
import { useEffect, type RefObject } from "react";

// Shared dialog behaviour (audit 2026-12-28): every modal/drawer gets the
// same focus trap, Escape-to-close, initial focus, focus restore and body
// scroll lock instead of each component hand-rolling a partial version.
// Initial focus: [data-dialog-initial] if present, else the container
// itself (give it tabIndex={-1}), else the first focusable element.
// Mark a full-screen backdrop button with data-dialog-backdrop so Tab
// never lands on it.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute("data-dialog-backdrop") && el.getClientRects().length > 0
  );
}

export function useDialog(
  open: boolean,
  onClose: () => void,
  containerRef: RefObject<HTMLElement | null>
) {
  // Lifecycle: initial focus + scroll lock + focus restore on close.
  useEffect(() => {
    if (!open) return;
    const root = containerRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (root) {
      const initial =
        root.querySelector<HTMLElement>("[data-dialog-initial]") ??
        (root.tabIndex === -1 ? root : focusables(root)[0]);
      initial?.focus({ preventScroll: true });
    }
    return () => {
      document.body.style.overflow = prevOverflow;
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
    // containerRef is stable; re-running on onClose identity would steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Keys: Escape closes, Tab cycles inside the dialog.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const root = containerRef.current;
      if (!root) return;
      const items = focusables(root);
      if (items.length === 0) {
        e.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === root || !root.contains(active))) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && (active === last || !root.contains(active))) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);
}
