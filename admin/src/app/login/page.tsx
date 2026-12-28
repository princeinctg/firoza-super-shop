"use client";
// Vercel auto-deploy trigger: Google sign-in login (a5900ed) must reach Vercel panels.
import { LockKeyhole } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, API, refreshStaffSessionDetailed, clearStaffSession, storeStaffSession, adminRole } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import FaceVerify from "@/components/FaceVerify";
// King (2026-12-24): login alert email-e device er sob info.
const deviceInfo = () => { try { return { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "", language: navigator.language || "", screen: `${window.screen.width}x${window.screen.height}` }; } catch { return {}; } };
const deviceQuery = () => { const d: any = deviceInfo(); return `&tz=${encodeURIComponent(d.timezone || "")}&lang=${encodeURIComponent(d.language || "")}&screen=${encodeURIComponent(d.screen || "")}`; };
export default function AdminLogin() {
  const { t, lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const pasteOtp = (setter: (v: string) => void) => (e: any) => { const text = e.clipboardData?.getData("text") || ""; const m = text.match(/\d{6}/); const digits = text.replace(/\D/g, "").slice(0, 6); if (m || digits) { e.preventDefault(); setter(m ? m[0] : digits); } };
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "forgot" | "reset" | "twofa">("login");
  const [challengeToken, setChallengeToken] = useState("");
  const [twofaMethods, setTwofaMethods] = useState<string[]>([]);
  const [emailDelivered, setEmailDelivered] = useState(true);
  const [faceLoginChallenge, setFaceLoginChallenge] = useState<any>(null);
  const [twofaCode, setTwofaCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    (async () => {
      let hasRefresh = false;
      try { hasRefresh = !!localStorage.getItem("firoza-admin-refresh-token"); } catch {}
      if (hasRefresh) {
        const outcome = await refreshStaffSessionDetailed();
        if (outcome === "ok") {
          const role = adminRole();
          if (["admin", "manager", "operator"].includes(role)) {
            window.location.replace(role === "operator" ? "/operator" : "/"); return;
          }
          clearStaffSession(); // customer/legacy role: not a staff panel login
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
          ? "এই Gmail দিয়ে Admin লগইন হবে না — অ্যাকাউন্টে দেওয়া Gmail ব্যবহার করুন / This Gmail cannot sign in as Admin — use the Gmail set on the admin account"
          : gErr === "google_not_configured"
          ? "Google লগইন এখনো চালু হয়নি / Google login is not active yet"
          : "Google লগইন হয়নি — আবার চেষ্টা করুন / Google login failed — please try again");
        if (new URLSearchParams(window.location.search).get("expired"))
          setMsg("সেশন শেষ হয়ে গেছে — আবার লগইন করুন / Session expired — please login again");
      } catch {}
    })();
  }, [router]);
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // synchronous duplicate-submit guard
  const [cooldown, setCooldown] = useState(0);
  const [faceChallenge, setFaceChallenge] = useState<any>(null); // King: forgot + face ON -> face first
  useEffect(() => { if (!cooldown) return; const id = setInterval(() => setCooldown(c => Math.max(0, c - 1)), 1000); return () => clearInterval(id); }, [cooldown > 0]);
  async function requestForgot(proof?: any) {
    const d = await api("/api/auth/forgot-password", { method: "POST",
      body: JSON.stringify({ email: email.trim().toLowerCase(), ...(proof || {}) }) });
    if (d.requiresFace) { setFaceChallenge(d.faceChallenge); setMode("forgot"); }
    else setFaceChallenge(null);
    return d;
  }
  async function resend() {
    if (cooldown || busyRef.current) return;
    busyRef.current = true; setBusy(true); setMsg("");
    try { const d = await requestForgot(); if (d.requiresFace) { setOk(L("OTP আবার পেতে Face যাচাই করুন।", "Verify your face to get a new OTP.")); return; } setCooldown(60);
      setOk(L("নতুন OTP পাঠানো হয়েছে। ইনবক্সে না পেলে Spam/Promotions ফোল্ডার দেখুন।", "New OTP sent. Check Spam/Promotions if it is not in your inbox.")); }
    catch (err: any) { setMsg(err.message); } finally { busyRef.current = false; setBusy(false); }
  }
  async function submit(e: any) {
    e.preventDefault(); if (busyRef.current) return;
    busyRef.current = true; setMsg(""); setOk(""); setBusy(true);
    try {
      if (mode === "login") {
        const d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password, panel: "admin", deviceInfo: deviceInfo() }) });
        if (d.requires2fa) {
          setChallengeToken(d.challengeToken); setTwofaMethods(d.methods || []); setTwofaCode("");
          setEmailDelivered(d.emailDelivered !== false); setFaceLoginChallenge(null);
          setOk(d.emailDelivered === false
            ? L("ইমেইল কোড পাঠানো যায়নি — অথেনটিকেটর/রিকভারি কোড বা Face দিয়ে লগইন করুন।", "Email code could not be sent — login with authenticator/recovery code or Face instead.")
            : L("টু-স্টেপ যাচাই: কোড দিন।", "Two-step verification: enter your code."));
          if ((d.methods || []).includes("face")) {
            api("/api/auth/2fa/face/challenge", { method: "POST",
              body: JSON.stringify({ twoFactorToken: d.challengeToken }) })
              .then(r => setFaceLoginChallenge(r.data)).catch(() => {});
          }
          setMode("twofa"); return;
        }
        if (!["admin", "manager", "operator"].includes(d.user?.role)) { setMsg(t("login.notAdmin")); return; }
        storeStaffSession(d);
        window.location.replace(d.user?.role === "operator" ? "/operator" : "/");
      } else if (mode === "twofa") {
        const d = await api("/api/auth/2fa/verify", { method: "POST", body: JSON.stringify({ challengeToken, code: twofaCode.trim() }) });
        if (!["admin", "manager", "operator"].includes(d.user?.role)) { setMsg(t("login.notAdmin")); return; }
        storeStaffSession(d);
        window.location.replace(d.user?.role === "operator" ? "/operator" : "/");
      } else if (mode === "forgot") {
        const d = await requestForgot();
        if (d.requiresFace) { setOk(L("এই অ্যাকাউন্টে Face যাচাই চালু আছে — ফেস যাচাই করুন।", "Face verification is on for this account — please verify your face.")); return; }
        setOk(L("ইমেইলে ৬ সংখ্যার OTP পাঠানো হয়েছে (অ্যাকাউন্ট থাকলে)।", "A 6-digit OTP was sent to your email (if the account exists)."));
        setMode("reset"); setCooldown(60);
      } else {
        await api("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ email, code, newPassword }) });
        setOk(L("পাসওয়ার্ড বদল হয়েছে — নতুন পাসওয়ার্ড দিয়ে লগইন করুন।", "Password changed — login with your new password."));
        setMode("login"); setPassword(""); setCode(""); setNewPassword("");
      }
    } catch (err: any) { setMsg(err.message); }
    finally { busyRef.current = false; setBusy(false); }
  }
  const input = "w-full min-h-[48px] border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="min-h-screen grid place-items-center p-4 bg-gradient-to-br from-purple-100 via-pink-50 to-cyan-50">
      <form onSubmit={submit} className="bg-white rounded-3xl shadow-xl p-7 w-full max-w-md space-y-3">
        <img decoding="async" src="/logo.svg" alt="Firoza Super Shop Admin" className="mx-auto w-64 max-w-full h-auto" /><h1 className="sr-only">FIROZA</h1>
        <p className="text-center text-slate-500 text-sm">{mode === "login" ? t("login.subtitle") : mode === "twofa" ? L("টু-স্টেপ যাচাই — ইমেইল/অথেনটিকেটর কোড বা রিকভারি কোড দিন", "Two-step verification — enter your email/authenticator or recovery code") : L("পাসওয়ার্ড ফিরে পান — ইমেইলে OTP যাবে", "Recover password — OTP will go to your email")}</p>
        <input required type="email" aria-label={t("login.email")} value={email} onChange={e => { setEmail(e.target.value); setFaceChallenge(null); }} className={input} placeholder={t("login.email")} autoComplete="email" />
        {mode === "login" && <>
          <input required type="password" aria-label={t("login.password")} value={password} onChange={e => setPassword(e.target.value)} className={input} placeholder={t("login.password")} autoComplete="current-password" />
          <p className="text-right"><button type="button" onClick={() => { setMode("forgot"); setMsg(""); setOk(""); }}
            className="inline-flex min-h-[44px] items-center px-2 -mr-2 text-sm text-purple-700 font-bold">{L("পাসওয়ার্ড ভুলে গেছেন?", "Forgot password?")}</button></p>
        </>}
        {mode === "twofa" && <>
          <input required autoComplete="one-time-code" value={twofaCode}
            onChange={e => setTwofaCode(e.target.value.slice(0, 20))}
            aria-label={L("যাচাই কোড / রিকভারি কোড", "Verification / recovery code")} placeholder={L("যাচাই কোড / রিকভারি কোড", "Verification / recovery code")} className={input} />
          <p className="text-center text-sm text-slate-500">
            {[
              twofaMethods.includes("email") ? (emailDelivered ? L("ইমেইল কোড", "Email code") : L("ইমেইল কোড পাঠানো যায়নি", "Email code not sent")) : "",
              twofaMethods.includes("totp") ? L("অথেনটিকেটর অ্যাপ কোড", "Authenticator app code") : "",
              twofaMethods.includes("recovery") ? L("রিকভারি কোড", "Recovery code") : "",
              twofaMethods.includes("face") ? L("Face যাচাই", "Face verification") : "",
            ].filter(Boolean).join(" • ")}
          </p>
          {twofaMethods.includes("face") && faceLoginChallenge && (
            <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4 text-center">
              <FaceVerify mode="forgot" lang={lang} challenge={faceLoginChallenge} fullWidth
                label={L("Face দিয়ে লগইন করুন", "Login with Face")}
                onProof={async (proof) => {
                  const d = await api("/api/auth/2fa/face/verify", { method: "POST",
                    body: JSON.stringify({ twoFactorToken: challengeToken, ...proof }) });
                  if (!["admin", "manager", "operator"].includes(d.user?.role)) throw new Error(t("login.notAdmin"));
                  storeStaffSession(d);
                  window.location.replace(d.user?.role === "operator" ? "/operator" : "/");
                }} />
            </div>
          )}
          {twofaMethods.includes("email") && (
            <p className="text-center text-sm text-slate-500">
              <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center px-2 text-purple-700 font-black disabled:text-slate-400"
                onClick={async () => { try { await api("/api/auth/2fa/resend", { method: "POST", body: JSON.stringify({ challengeToken }) }); setOk(L("নতুন কোড ইমেইলে পাঠানো হয়েছে।", "A new code was emailed to you.")); } catch (err: any) { setMsg(err.message); } }}>
                {L("আবার কোড পাঠান", "Resend code")}
              </button></p>
            )}
        </>}
        {mode === "reset" && <>
          <input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} onPaste={pasteOtp(setCode)} aria-label={L("৬ সংখ্যার OTP কোড", "6-digit OTP code")} placeholder={L("৬ সংখ্যার OTP কোড", "6-digit OTP code")} className={input} />
          <input required type="password" minLength={6} value={newPassword} onChange={e => setNewPassword(e.target.value)}
            aria-label={L("নতুন পাসওয়ার্ড", "New password")} placeholder={L("নতুন পাসওয়ার্ড", "New password")} className={input} autoComplete="new-password" />
        </>}
        {mode === "reset" && <p className="text-center text-sm text-slate-500">{L("কোড পাননি? Spam/Promotions ফোল্ডার দেখুন।", "Didn't get the code? Check Spam/Promotions.")}{" "}
          <button type="button" disabled={cooldown > 0 || busy} onClick={resend} className="inline-flex min-h-[44px] items-center px-2 text-purple-700 font-black disabled:text-slate-400">
            {cooldown > 0 ? L(`${cooldown} সেকেন্ড পর আবার পাঠান`, `Resend in ${cooldown}s`) : L("আবার OTP পাঠান", "Resend OTP")}
          </button></p>}
        {(mode === "forgot" || mode === "reset") && faceChallenge && (
          <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4 text-center">
            <p className="font-black"><LockKeyhole size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ফেস যাচাই", "Face verification")}</p>
            <p className="text-sm text-slate-500">{L("এই অ্যাকাউন্টে Face যাচাই চালু আছে — ফেস মিললেই OTP ইমেইলে যাবে।", "Face verification is on for this account — the OTP is emailed after your face matches.")}</p>
            <FaceVerify mode="forgot" lang={lang} challenge={faceChallenge}
              onProof={async (proof) => {
                const d = await requestForgot(proof);
                if (d.requiresFace) throw new Error(L("ফেস যাচাই আবার করুন", "Please verify your face again"));
                setOk(L("ইমেইলে ৬ সংখ্যার OTP পাঠানো হয়েছে।", "A 6-digit OTP was sent to your email."));
                setMode("reset"); setCooldown(60);
              }} />
          </div>
        )}
        {ok && <p role="status" className="bg-green-50 text-green-700 text-sm font-bold rounded-xl p-3">{ok}</p>}
        {msg && <p role="alert" className="bg-red-50 text-red-600 text-sm font-bold rounded-xl p-3">{msg}</p>}
        <button disabled={busy} className="grad text-white font-black w-full min-h-[48px] py-3 rounded-full disabled:opacity-60">
          {mode === "login" ? t("login.button") : mode === "twofa" ? L("যাচাই করে লগইন করুন", "Verify & Login") : mode === "forgot" ? L("OTP পাঠান", "Send OTP") : L("পাসওয়ার্ড বদলান", "Reset password")}
        </button>
        {mode === "login" && <>
          <div className="flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200" />{L("অথবা", "OR")}<span className="h-px flex-1 bg-slate-200" /></div>
          <button type="button" onClick={() => { location.href = `${API}/api/auth/google?panel=admin${(window as any).FirozaNative ? "&app=admin" : ""}&return_to=${encodeURIComponent(location.origin)}&next=/${deviceQuery()}`; }}
            className="w-full border-2 font-bold py-3 rounded-full flex items-center justify-center gap-3 bg-white hover:bg-slate-50">
            <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5 shrink-0"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>
            <span>{L("Google দিয়ে লগইন করুন", "Continue with Google")}</span>
          </button>
          <p className="text-center text-xs text-slate-500">{L("শুধু অ্যাকাউন্টে দেওয়া Gmail দিয়েই লগইন হবে।", "Only the Gmail set on this account can sign in.")}</p>
        </>}
        {mode !== "login" && (
          <p className="text-center text-sm"><button type="button" onClick={() => { setMode("login"); setMsg(""); }}
            className="text-purple-700 font-bold">{L("লগইনে ফিরুন", "Back to login")}</button></p>
          )}
      </form>
    </div>
  );
}

