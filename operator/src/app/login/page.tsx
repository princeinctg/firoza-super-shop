"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, refreshStaffSessionDetailed, clearStaffSession, storeStaffSession, adminRole } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import AppIcon from "@/components/AppIcon";
export default function AdminLogin() {
  const { t, lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // synchronous duplicate-submit guard
  useEffect(() => {
    // Persistent login recovery: a stored refresh token (365 days) should
    // reopen the panel without typing the password again. Only a truly
    // invalid refresh shows "expired"; a waking server keeps the session.
    (async () => {
      let hasRefresh = false;
      try { hasRefresh = !!localStorage.getItem("firoza-admin-refresh-token"); } catch {}
      if (hasRefresh) {
        const outcome = await refreshStaffSessionDetailed();
        if (outcome === "ok") {
          // A non-operator session on this origin used to loop
          // / -> /login -> / forever. Clear it and show the form.
          if (adminRole() === "operator") { router.replace("/"); return; }
          clearStaffSession();
        }
        if (outcome === "transient") {
          setMsg("সার্ভার জাগছে — একটু পরে আবার খুলুন, লগইন থাকবে / Server is waking up — reopen shortly, your login is saved");
          return;
        }
        clearStaffSession();
      }
      try {
        const q = new URLSearchParams(window.location.search).get("expired");
        if (q) setMsg(q === "idle"
          ? "অনেকক্ষণ ব্যবহার না করায় লগআউট হয়েছে — আবার লগইন করুন / Logged out after inactivity — please login again"
          : "সেশন শেষ হয়ে গেছে — আবার লগইন করুন / Session expired — please login again");
      } catch {}
    })();
  }, [router]);
  async function submit(e: any) {
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setMsg("");
    try {
      const d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      if (d.user.role !== "operator") { setMsg(t("login.notAdmin")); return; }
      storeStaffSession(d);
      router.push("/");
    } catch (err: any) { setMsg(err.message); }
    finally { busyRef.current = false; setBusy(false); }
  }
  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="min-h-screen grid place-items-center p-4 bg-gradient-to-br from-purple-100 via-pink-50 to-cyan-50">
      <form onSubmit={submit} className="bg-white rounded-3xl shadow-xl p-7 w-full max-w-md space-y-3">
        <img decoding="async" src="/logo.svg" alt="Firoza Super Shop" className="mx-auto w-64 max-w-full h-auto" /><h1 className="sr-only">FIROZA</h1>
        <p className="text-center text-slate-500 text-sm">{t("login.subtitle")}</p>
        <input required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className={input} placeholder={t("login.email")} />
        <input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className={input} placeholder={t("login.password")} />
        {msg && <p className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
        <button disabled={busy} className="grad flex w-full items-center justify-center gap-2 text-white font-black py-3 rounded-full disabled:opacity-60"><AppIcon kind="next" size={17} />{t("login.button")}</button>
        <p className="flex items-start justify-center gap-1.5 text-center text-xs text-slate-500"><AppIcon kind="lock" size={14} className="mt-0.5" /> {L("পাসওয়ার্ড বদলাতে অ্যাডমিনকে বলুন — অপারেটর নিজে বদলাতে পারবে না। নতুন ডিভাইসে লগইন হলে অ্যাডমিন ও আপনার ইমেইলে অ্যালার্ট যাবে।", "Ask admin to change your password — operators cannot change it themselves. A new-device login alerts admin and your email.")}</p>
      </form>
    </div>
  );
}
