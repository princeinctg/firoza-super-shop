"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
export default function AdminLogin() {
  const { t } = useLang();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // synchronous duplicate-submit guard
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("expired");
      if (q) setMsg(q === "idle"
        ? "⏰ অনেকক্ষণ ব্যবহার না করায় লগআউট হয়েছে — আবার লগইন করুন / Logged out after inactivity — please login again"
        : "⏰ সেশন শেষ হয়ে গেছে — আবার লগইন করুন / Session expired — please login again");
    } catch {}
  }, []);
  async function submit(e: any) {
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setMsg("");
    try {
      const d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      if (d.user.role !== "operator") { setMsg(t("login.notAdmin")); return; }
      localStorage.setItem("firoza-admin-token", d.token); if (d.refreshToken) localStorage.setItem("firoza-admin-refresh-token", d.refreshToken);
      localStorage.setItem("firoza-admin-role", d.user.role);
      router.push("/");
    } catch (err: any) { setMsg(err.message); }
    finally { busyRef.current = false; setBusy(false); }
  }
  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="min-h-screen grid place-items-center p-4 bg-gradient-to-br from-purple-100 via-pink-50 to-cyan-50">
      <form onSubmit={submit} className="bg-white rounded-3xl shadow-xl p-7 w-full max-w-md space-y-3">
        <img src="/logo.svg" alt="Firoza Super Shop" className="mx-auto w-64 max-w-full h-auto" /><h1 className="sr-only">FIROZA</h1>
        <p className="text-center text-slate-500 text-sm">{t("login.subtitle")}</p>
        <input required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className={input} placeholder={t("login.email")} />
        <input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className={input} placeholder={t("login.password")} />
        {msg && <p className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
        <button disabled={busy} className="grad text-white font-black w-full py-3 rounded-full disabled:opacity-60">{t("login.button")}</button>
      </form>
    </div>
  );
}
