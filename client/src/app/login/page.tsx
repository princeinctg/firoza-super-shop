"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Reveal } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
export default function Login() {
  const { t } = useLang();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "forgot" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: any) {
    e.preventDefault(); setMsg(""); setOk(""); setBusy(true);
    try {
      if (mode === "login") {
        const d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
        localStorage.setItem("firoza-token", d.token);
        localStorage.setItem("firoza-user", JSON.stringify(d.user));
        router.push((() => { const n = new URLSearchParams(location.search).get("next"); return n && n.startsWith("/") && !n.startsWith("//") ? n : "/orders"; })()); router.refresh();
      } else if (mode === "forgot") {
        await api("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
        setOk(t("otpSent")); setMode("reset");
      } else {
        await api("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ email, code, newPassword }) });
        setOk(t("passwordResetDone")); setMode("login"); setPassword(""); setCode(""); setNewPassword("");
      }
    } catch (err: any) { setMsg(err.message); }
    finally { setBusy(false); }
  }
  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="pt-10 max-w-md mx-auto px-3">
      <Reveal><form onSubmit={submit} className="bg-white rounded-3xl shadow p-7 space-y-3">
        <h1 className="text-2xl font-black text-center">{mode === "login" ? t("welcomeBack") : t("forgotTitle")}</h1>
        <p className="text-center text-slate-500 text-sm">{mode === "login" ? t("loginTo") : t("forgotSub")}</p>
        <input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={t("email")} className={input} autoComplete="email" />
        {mode === "login" && <>
          <input required type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder={t("password")} className={input} autoComplete="current-password" />
          <p className="text-right"><button type="button" onClick={() => { setMode("forgot"); setMsg(""); setOk(""); }}
            className="text-sm text-purple-700 font-bold">{t("forgotPassword")}</button></p>
        </>}
        {mode === "reset" && <>
          <input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, ""))} placeholder={t("otpCode")} className={input} />
          <input required type="password" minLength={6} value={newPassword} onChange={e => setNewPassword(e.target.value)}
            placeholder={t("newPassword")} className={input} autoComplete="new-password" />
        </>}
        {ok && <p className="bg-green-50 text-green-700 text-sm rounded-xl p-3">{ok}</p>}
        {msg && <p className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
        <button disabled={busy} className="grad text-white font-black w-full py-3 rounded-full disabled:opacity-60">
          {mode === "login" ? t("login") : mode === "forgot" ? t("sendOtp") : t("resetPassword")}
        </button>
        {mode === "login" ? <>
          <button type="button" onClick={() => setMsg("Google লগইন এখনো চালু হয়নি — ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন, অ্যাকাউন্ট না থাকলে সাইন আপ করুন।")}
            className="w-full border-2 font-bold py-3 rounded-full">{t("googleContinue")}</button>
          <div className="border-t pt-3 space-y-2">
            <p className="text-center text-sm font-bold">{t("newCustomer")}</p>
            <Link href="/register" className="block text-center border-2 border-purple-600 text-purple-700 font-black w-full py-3 rounded-full">✨ {t("signup")} — {t("createAccount")}</Link>
          </div>
        </> : (
          <p className="text-center text-sm"><button type="button" onClick={() => { setMode("login"); setMsg(""); }}
            className="text-purple-700 font-bold">{t("backToLogin")}</button></p>
        )}
      </form></Reveal>
    </div>
  );
}
