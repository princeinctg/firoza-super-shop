"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { setSession, clearSession } from "@/lib/session";
import { useLang } from "@/lib/i18n";

// Lands here after Google sign-in: the server puts our normal JWT in the
// URL fragment (#token=...). Store it exactly like email login does, load
// the profile, then continue. Fragment is cleared from history at once.
export default function GoogleCallback() {
  const { lang } = useLang();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    (async () => {
      try {
        const frag = new URLSearchParams(location.hash.replace(/^#/, ""));
        const token = frag.get("token") || "";
        const refresh = frag.get("refreshToken") || "";
        const nextRaw = frag.get("next") || "";
        const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") && !nextRaw.includes("\\") ? nextRaw : "/orders";
        history.replaceState(null, "", location.pathname);
        if (!token) throw new Error("no token");
        localStorage.setItem("firoza-token", token); if (refresh) localStorage.setItem("firoza-refresh-token", refresh);
        const d = await api("/api/auth/me");
        setSession(token, d.user, refresh);
        router.replace(next); router.refresh();
      } catch {
        clearSession();
        setFailed(true);
        setTimeout(() => router.replace("/login?error=google_failed"), 1200);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="pt-16 pb-24 max-w-md mx-auto px-4 text-center">
      <div className="bg-white rounded-3xl shadow p-8 space-y-3">
        <p className="text-4xl">🔐</p>
        <p className="font-black">{failed
          ? (lang === "en" ? "Google login failed. Going back…" : "Google লগইন হয়নি। ফিরে যাচ্ছি…")
          : (lang === "en" ? "Signing you in with Google…" : "Google দিয়ে লগইন হচ্ছে…")}</p>
      </div>
    </div>
  );
}
