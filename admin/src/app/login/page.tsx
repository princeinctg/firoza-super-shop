"use client";
import { LockKeyhole } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, refreshStaffSessionDetailed, clearStaffSession, storeStaffSession, adminRole } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import FaceVerify from "@/components/FaceVerify";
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
            router.replace(role === "operator" ? "/operator" : "/"); return;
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
    try { const d = await requestForgot({ skipFace: true }); if (d.requiresFace) return; setCooldown(60);
      setOk(L("নতুন OTP পাঠানো হয়েছে। ইনবক্সে না পেলে Spam/Promotions ফোল্ডার দেখুন।", "New OTP sent. Check Spam/Promotions if it is not in your inbox.")); }
    catch (err: any) { setMsg(err.message); } finally { busyRef.current = false; setBusy(false); }
  }
  async function submit(e: any) {
    e.preventDefault(); if (busyRef.current) return;
    busyRef.current = true; setMsg(""); setOk(""); setBusy(true);
    try {
      if (mode === "login") {
        const d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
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
        if (!["admin", "manager", "operator"].includes(d.user.role)) { setMsg(t("login.notAdmin")); return; }
        storeStaffSession(d);
        router.push(d.user.role === "operator" ? "/operator" : "/");
      } else if (mode === "twofa") {
        const d = await api("/api/auth/2fa/verify", { method: "POST", body: JSON.stringify({ challengeToken, code: twofaCode.trim() }) });
        if (!["admin", "manager", "operator"].includes(d.user.role)) { setMsg(t("login.notAdmin")); return; }
        storeStaffSession(d);
        router.push(d.user.role === "operator" ? "/operator" : "/");
      } else if (mode === "forgot") {
        const d = await requestForgot();
        if (d.requiresFace) { setOk(L("Face চালু থাকলে আগে ফেস যাচাই করুন — না থাকলে নিচের OTP কোড পাঠান বাটনে চাপ দিন।", "If Face is set up, verify your face first — otherwise tap Send OTP code below.")); return; }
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
  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="min-h-screen grid place-items-center p-4 bg-gradient-to-br from-purple-100 via-pink-50 to-cyan-50">
      <form onSubmit={submit} className="bg-white rounded-3xl shadow-xl p-7 w-full max-w-md space-y-3">
        <img decoding="async" src="/logo.svg" alt="Firoza Super Shop Admin" className="mx-auto w-64 max-w-full h-auto" /><h1 className="sr-only">FIROZA</h1>
        <p className="text-center text-slate-500 text-sm">{mode === "login" ? t("login.subtitle") : mode === "twofa" ? L("টু-স্টেপ যাচাই — ইমেইল/অথেনটিকেটর কোড বা রিকভারি কোড দিন", "Two-step verification — enter your email/authenticator or recovery code") : L("পাসওয়ার্ড ফিরে পান — ইমেইলে OTP যাবে", "Recover password — OTP will go to your email")}</p>
        <input required type="email" value={email} onChange={e => { setEmail(e.target.value); setFaceChallenge(null); }} className={input} placeholder={t("login.email")} autoComplete="email" />
        {mode === "login" && <>
          <input required type="password" value={password} onChange={e => setPassword(e.target.value)} className={input} placeholder={t("login.password")} autoComplete="current-password" />
          <p className="text-right"><button type="button" onClick={() => { setMode("forgot"); setMsg(""); setOk(""); }}
            className="text-sm text-purple-700 font-bold">{L("পাসওয়ার্ড ভুলে গেছেন?", "Forgot password?")}</button></p>
        </>}
        {mode === "twofa" && <>
          <input required autoComplete="one-time-code" value={twofaCode}
            onChange={e => setTwofaCode(e.target.value.slice(0, 20))}
            placeholder={L("যাচাই কোড / রিকভারি কোড", "Verification / recovery code")} className={input} />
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
                  if (!["admin", "manager", "operator"].includes(d.user.role)) throw new Error(t("login.notAdmin"));
                  storeStaffSession(d);
                  router.push(d.user.role === "operator" ? "/operator" : "/");
                }} />
            </div>
          )}
          {twofaMethods.includes("email") && (
            <p className="text-center text-sm text-slate-500">
              <button type="button" disabled={busy} className="text-purple-700 font-black disabled:text-slate-400"
                onClick={async () => { try { await api("/api/auth/2fa/resend", { method: "POST", body: JSON.stringify({ challengeToken }) }); setOk(L("নতুন কোড ইমেইলে পাঠানো হয়েছে।", "A new code was emailed to you.")); } catch (err: any) { setMsg(err.message); } }}>
                {L("আবার কোড পাঠান", "Resend code")}
              </button></p>
            )}
        </>}
        {mode === "reset" && <>
          <input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} onPaste={pasteOtp(setCode)} placeholder={L("৬ সংখ্যার OTP কোড", "6-digit OTP code")} className={input} />
          <input required type="password" minLength={6} value={newPassword} onChange={e => setNewPassword(e.target.value)}
            placeholder={L("নতুন পাসওয়ার্ড", "New password")} className={input} autoComplete="new-password" />
        </>}
        {mode === "reset" && <p className="text-center text-sm text-slate-500">{L("কোড পাননি? Spam/Promotions ফোল্ডার দেখুন।", "Didn't get the code? Check Spam/Promotions.")}{" "}
          <button type="button" disabled={cooldown > 0 || busy} onClick={resend} className="text-purple-700 font-black disabled:text-slate-400">
            {cooldown > 0 ? L(`${cooldown} সেকেন্ড পর আবার পাঠান`, `Resend in ${cooldown}s`) : L("আবার OTP পাঠান", "Resend OTP")}
          </button></p>}
        {(mode === "forgot" || mode === "reset") && faceChallenge && (
          <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4 text-center">
            <p className="font-black"><LockKeyhole size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ফেস যাচাই", "Face verification")}</p>
            <p className="text-sm text-slate-500">{L("এই অ্যাকাউন্টে Face চালু থাকলে ফেস মিললেই OTP ইমেইলে যাবে। Face না থাকলে OTP কোড পাঠান বাটনে চাপ দিন।", "If Face is set up on this account, the OTP is emailed only after your face matches. If not, tap Send OTP code.")}</p>
            <FaceVerify mode="forgot" lang={lang} challenge={faceChallenge}
              onProof={async (proof) => {
                const d = await requestForgot(proof);
                if (d.requiresFace) throw new Error(L("ফেস যাচাই আবার করুন", "Please verify your face again"));
                setOk(L("ইমেইলে ৬ সংখ্যার OTP পাঠানো হয়েছে।", "A 6-digit OTP was sent to your email."));
                setMode("reset"); setCooldown(60);
              }} />
            <button type="button" disabled={busy}
              className="mt-3 border-2 border-purple-300 text-purple-700 font-black px-5 py-2.5 rounded-full disabled:opacity-40"
              onClick={async () => {
                try {
                  await requestForgot({ skipFace: true });
                  setFaceChallenge(null);
                  setOk(L("ইমেইলে ৬ সংখ্যার OTP পাঠানো হয়েছে।", "A 6-digit OTP was sent to your email."));
                  setMode("reset"); setCooldown(60);
                } catch (err: any) { setMsg(err.message); }
              }}>
              {L("OTP কোড পাঠান (Face নেই)", "Send OTP code (no Face)")}
            </button>
          </div>
        )}
        {ok && <p className="bg-green-50 text-green-700 text-sm rounded-xl p-3">{ok}</p>}
        {msg && <p className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
        <button disabled={busy} className="grad text-white font-black w-full py-3 rounded-full disabled:opacity-60">
          {mode === "login" ? t("login.button") : mode === "twofa" ? L("যাচাই করে লগইন করুন", "Verify & Login") : mode === "forgot" ? L("OTP পাঠান", "Send OTP") : L("পাসওয়ার্ড বদলান", "Reset password")}
        </button>
        {mode !== "login" && (
          <p className="text-center text-sm"><button type="button" onClick={() => { setMode("login"); setMsg(""); }}
            className="text-purple-700 font-bold">{L("লগইনে ফিরুন", "Back to login")}</button></p>
          )}
      </form>
    </div>
  );
}
