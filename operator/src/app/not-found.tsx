import Link from "next/link";
import AppIcon from "@/components/AppIcon";
export default function NotFound() {
  return (
    <div className="min-h-[50vh] grid place-items-center p-6 text-center">
      <div className="bg-white rounded-3xl shadow-sm p-8 max-w-md w-full">
        <p className="mb-3 grid place-items-center"><span className="grid h-20 w-20 place-items-center rounded-full bg-purple-50 text-purple-600"><AppIcon kind="search" size={38} /></span></p>
        <h1 className="text-2xl font-black">পেজটি পাওয়া যায়নি</h1>
        <p className="text-slate-500 mt-2">Page not found — লিংকটি ভুল হতে পারে।</p>
        <Link href="/" className="grad text-white font-bold px-6 min-h-11 inline-flex items-center gap-2 rounded-full mt-5"><AppIcon kind="home" size={17} /> হোমে যান / Home</Link>
      </div>
    </div>
  );
}
