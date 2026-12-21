"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
export default function AdminLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("admin@firoza.shop");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  async function submit(e: any) {
    e.preventDefault();
    try {
      const d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      if (d.user.role === "customer") { setMsg("This account is not an admin."); return; }
      localStorage.setItem("firoza-admin-token", d.token);
      router.push("/");
    } catch (err: any) { setMsg(err.message); }
  }
  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="min-h-screen grid place-items-center p-4 bg-gradient-to-br from-purple-100 via-pink-50 to-cyan-50">
      <form onSubmit={submit} className="bg-white rounded-3xl shadow-xl p-7 w-full max-w-md space-y-3">
        <h1 className="text-3xl font-black text-center grad-text">FIROZA</h1>
        <p className="text-center text-slate-500 text-sm">Admin Panel Login</p>
        <input required type="email" value={email} onChange={e => setEmail(e.target.value)} className={input} placeholder="Admin email" />
        <input required type="password" value={password} onChange={e => setPassword(e.target.value)} className={input} placeholder="Password" />
        {msg && <p className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
        <button className="grad text-white font-black w-full py-3 rounded-full">Login to Dashboard</button>
      </form>
    </div>
  );
}
