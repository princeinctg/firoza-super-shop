"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { setSession, clearSession } from "@/lib/session";
import { useLang } from "@/lib/i18n";
import { Lock } from "lucide-react";

// Lands here after Google sign-in: the server puts our normal JWT in the
// URL fragment (#token=...). Store it exactly like email login does, load
// the profile, then continue. Fragment is cleared from history at once.
export default function GoogleCallback() {
  const { lang } = useLang();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [challenge, setChallenge] = useState<{ token: string; methods: string[]; next: string } | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    (async () => {
      try {
        const frag = new URLSearchParams(location.hash.replace(/^#/, ""));
        const token = frag?.get("token") || "";
        const refresh = frag?.get("refreshToken") || "";
        const nextRaw = frag?.get("next") || "";
        const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") && !nextRaw.includes("\\") ? nextRaw : "/orders";
        history.replaceState(null, "", location.pathname);
        // 2FA enabled: Google proved factor 1 only — collect the code here.
        if (frag?.get("requires2fa") && frag?.get("challengeToken")) {
          setChallenge({ token: frag?.get("challengeToken") || "",
            methods: (frag?.get("methods") || "").split(",").filter(Boolean), next });
          return;
        }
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
  async function verify(e: any) {
    e.preventDefault();
    if (!challenge || busy) return;
    setBusy(true); setMsg("");
    try {
      const d = await api("/api/auth/2fa/verify", { method: "POST",
        body: JSON.stringify({ challengeToken: challenge.token, code: code.trim() }) });
      setSession(d.token, d.user, d.refreshToken);
      router.replace(challenge.next); router.refresh();
    } catch (err: any) { setMsg(err.message); }
    finally { setBusy(false); }
  }
  if (challenge) return (
    <div className="pt-16 pb-24 max-w-md mx-auto px-4">
      <form onSubmit={verify} className="bg-white rounded-3xl shadow p-8 space-y-3 text-center">
        <p className="grid place-items-center text-purple-600"><Lock size={40} strokeWidth={1.5} aria-hidden="true" /></p>
        <h1 className="font-black text-xl">{lang === "en" ? "Two-Step Verification" : "টু-স্টেপ যাচাই"}</h1>
        <p className="text-sm text-slate-500">{lang === "en"
          ? "Enter the code from your email/authenticator app, or a recovery code."
          : "ইমেইল/অথেনটিকেটর অ্যাপের কোড অথবা রিকভারি কোড দিন।"}</p>
        <input required autoComplete="one-time-code" value={code}
          onChange={e => setCode(e.target.value.slice(0, 20))}
          placeholder={lang === "en" ? "Verification / recovery code" : "যাচাই কোড / রিকভারি কোড"} aria-label={lang === "en" ? "Verification / recovery code" : "যাচাই কোড / রিকভারি কোড"}
          className="w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500" />
        {msg && <p className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
        <button disabled={busy} className="grad text-white font-black w-full py-3 rounded-full disabled:opacity-60">
          {lang === "en" ? "Verify & Login" : "যাচাই করে লগইন করুন"}
        </button>
        {challenge.methods.includes("email") && (
          <button type="button" disabled={busy} className="inline-flex min-h-10 items-center px-1 text-sm text-purple-700 font-black"
            onClick={async () => { try { await api("/api/auth/2fa/resend", { method: "POST", body: JSON.stringify({ challengeToken: challenge.token }) }); setMsg(lang === "en" ? "A new code was emailed to you." : "নতুন কোড ইমেইলে পাঠানো হয়েছে।"); } catch (err: any) { setMsg(err.message); } }}>
            {lang === "en" ? "Resend code" : "আবার কোড পাঠান"}
          </button>
        )}
      </form>
    </div>
  );
  return (
    <div className="pt-16 pb-24 max-w-md mx-auto px-4 text-center">
      <div className="bg-white rounded-3xl shadow p-8 space-y-3">
        <p className="grid place-items-center text-purple-600"><Lock size={40} strokeWidth={1.5} aria-hidden="true" /></p>
        <p className="font-black">{failed
          ? (lang === "en" ? "Google login failed. Going back…" : "Google লগইন হয়নি। ফিরে যাচ্ছি…")
          : (lang === "en" ? "Signing you in with Google…" : "Google দিয়ে লগইন হচ্ছে…")}</p>
      </div>
    </div>
  );
}
