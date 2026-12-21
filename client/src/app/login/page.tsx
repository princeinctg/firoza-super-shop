"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Reveal } from "@/components/ui";
import { api } from "@/lib/api";
export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("customer@firoza.shop");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  async function submit(e: any) {
    e.preventDefault();
    try {
      const d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      localStorage.setItem("firoza-token", d.token);
      localStorage.setItem("firoza-user", JSON.stringify(d.user));
      router.push("/orders"); router.refresh();
    } catch (err: any) { setMsg(err.message); }
  }
  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="pt-10 max-w-md mx-auto">
      <Reveal><form onSubmit={submit} className="bg-white rounded-3xl shadow p-7 space-y-3">
        <h1 className="text-2xl font-black text-center">Welcome Back 👋</h1>
        <p className="text-center text-slate-500 text-sm">Login to Firoza Super Shop</p>
        <input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" className={input} />
        <input required type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" className={input} />
        {msg && <p className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
        <button className="grad text-white font-black w-full py-3 rounded-full">Login</button>
        <button type="button" onClick={() => setMsg("Google sign-in activation pending Google credentials.")}
          className="w-full border-2 font-bold py-3 rounded-full">Continue with Google</button>
        <p className="text-center text-sm">New customer? <Link href="/register" className="text-purple-700 font-bold">Create account</Link></p>
      </form></Reveal>
    </div>
  );
}
