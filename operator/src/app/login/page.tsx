"use client";
// Vercel auto-deploy trigger: Google sign-in login (a5900ed) must reach Vercel panels.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, API, refreshStaffSessionDetailed, clearStaffSession, storeStaffSession, adminRole } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import AppIcon from "@/components/AppIcon";
// King (2026-12-24): login alert email-e device er sob info.
const deviceInfo = () => { try { return { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "", language: navigator.language || "", screen: `${window.screen.width}x${window.screen.height}` }; } catch { return {}; } };
const deviceQuery = () => { const d: any = deviceInfo(); return `&tz=${encodeURIComponent(d.timezone || "")}&lang=${encodeURIComponent(d.language || "")}&screen=${encodeURIComponent(d.screen || "")}`; };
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
          if (adminRole() === "operator") { window.location.replace("/"); return; }
          clearStaffSession();
        }
        if (outcome === "transient") {
          setMsg("সার্ভার জাগছে — একটু পরে আবার খুলুন, লগইন থাকবে / Server is waking up — reopen shortly, your login is saved");
          return;
        }
        clearStaffSession();
      }
      try {
        const gErr = new URLSearchParams(window.location.search).get("error");
        if (gErr) setMsg(gErr === "google_wrong_account"
          ? "এই Gmail দিয়ে Operator লগইন হবে না — অ্যাডমিন যে Gmail দিয়েছে সেটা ব্যবহার করুন / This Gmail cannot sign in as Operator — use the Gmail admin set for you"
          : gErr === "google_not_configured"
          ? "Google লগইন এখনো চালু হয়নি / Google login is not active yet"
          : "Google লগইন হয়নি — আবার চেষ্টা করুন / Google login failed — please try again");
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
      const d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password, panel: "operator", deviceInfo: deviceInfo() }) });
      if (d.user.role !== "operator") { setMsg(t("login.notAdmin")); return; }
      storeStaffSession(d);
      window.location.replace("/");
    } catch (err: any) { setMsg(err.message); }
    finally { busyRef.current = false; setBusy(false); }
  }
  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="min-h-screen grid place-items-center p-4 bg-gradient-to-br from-purple-100 via-pink-50 to-cyan-50">
      <form onSubmit={submit} className="bg-white rounded-3xl shadow-xl p-7 w-full max-w-md space-y-3">
        <img decoding="async" src="/logo.svg" alt="Firoza Super Shop" className="mx-auto w-64 max-w-full h-auto" /><h1 className="sr-only">FIROZA</h1>
        <p className="text-center text-slate-500 text-sm">{t("login.subtitle")}</p>
        <input aria-label={t("login.email")} required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className={input} placeholder={t("login.email")} />
        <input aria-label={t("login.password")} required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className={input} placeholder={t("login.password")} />
        {msg && <p role="alert" className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
        <button disabled={busy} className="grad flex w-full items-center justify-center gap-2 text-white font-black py-3 rounded-full disabled:opacity-60"><AppIcon kind="next" size={17} />{t("login.button")}</button>
        <div className="flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200" />{L("অথবা", "OR")}<span className="h-px flex-1 bg-slate-200" /></div>
        <button type="button" onClick={() => { location.href = `${API}/api/auth/google?panel=operator${(window as any).FirozaNative ? "&app=operator" : ""}&return_to=${encodeURIComponent(location.origin)}&next=/${deviceQuery()}`; }}
          className="w-full border-2 font-bold py-3 rounded-full flex items-center justify-center gap-3 bg-white hover:bg-slate-50">
          <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5 shrink-0"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>
          <span>{L("Google দিয়ে লগইন করুন", "Continue with Google")}</span>
        </button>
        <p className="text-center text-xs text-slate-500">{L("শুধু অ্যাডমিনের দেওয়া Gmail দিয়েই লগইন হবে।", "Only the Gmail admin set for you can sign in.")}</p>
        <p className="flex items-start justify-center gap-1.5 text-center text-xs text-slate-500"><AppIcon kind="lock" size={14} className="mt-0.5" /> {L("পাসওয়ার্ড বদলাতে অ্যাডমিনকে বলুন — অপারেটর নিজে বদলাতে পারবে না। নতুন ডিভাইসে লগইন হলে অ্যাডমিন ও আপনার ইমেইলে অ্যালার্ট যাবে।", "Ask admin to change your password — operators cannot change it themselves. A new-device login alerts admin and your email.")}</p>
      </form>
    </div>
  );
}

