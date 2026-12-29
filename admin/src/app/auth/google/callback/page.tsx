"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, storeStaffSession, clearStaffSession } from "@/lib/api";
import { useLang } from "@/lib/i18n";

// King (2026-12-24): Admin Google sign-in lands here. Server already
// verified the Google Gmail is exactly the admin account Gmail; the
// session JWT arrives in the URL fragment. Store it like password
// login, confirm the role really is admin/manager, then open panel.
export default function GoogleCallback() {
  const { lang } = useLang();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; ran.current = true;
    (async () => {
      try {
        const frag = new URLSearchParams(location.hash.replace(/^#/, ""));
        const token = frag?.get("token") || "";
        const refresh = frag?.get("refreshToken") || "";
        history.replaceState(null, "", location.pathname);
        if (!token) throw new Error("no token");
        localStorage.setItem("firoza-admin-token", token);
        if (refresh) localStorage.setItem("firoza-admin-refresh-token", refresh);
        let d: any; try { d = await api("/api/auth/me"); } catch { await new Promise(r => setTimeout(r, 1500)); d = await api("/api/auth/me"); }
        if (!["admin", "manager"].includes(d.user?.role)) throw new Error("wrong role");
        storeStaffSession({ token, refreshToken: refresh, user: d.user });
        window.location.replace("/");
      } catch {
        clearStaffSession();
        setFailed(true);
        setTimeout(() => router.replace("/login?error=google_failed"), 1200);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="min-h-screen grid place-items-center p-4">
      <div className="bg-white rounded-3xl shadow p-8 text-center max-w-md w-full">
        <p className="font-black">{failed
          ? (lang === "en" ? "Google login failed. Going back…" : "Google লগইন হয়নি। ফিরে যাচ্ছি…")
          : (lang === "en" ? "Signing you in with Google…" : "Google দিয়ে লগইন হচ্ছে…")}</p>
      </div>
    </div>
  );
}
