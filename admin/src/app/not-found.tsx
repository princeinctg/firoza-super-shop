import { Home, Search } from "lucide-react";
import Link from "next/link";
export default function NotFound() {
  return (
    <div className="min-h-[50vh] grid place-items-center p-6 text-center">
      <div className="bg-white rounded-3xl shadow-sm p-8 max-w-md w-full">
        <p className="text-6xl mb-3"><Search size={56} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></p>
        <h1 className="text-2xl font-black">পেজটি পাওয়া যায়নি</h1>
        <p className="text-slate-500 mt-2">Page not found — লিংকটি ভুল হতে পারে।</p>
        <Link href="/" className="grad text-white font-bold px-6 min-h-11 inline-flex items-center rounded-full mt-5"><Home size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> হোমে যান / Home</Link>
      </div>
    </div>
  );
}
