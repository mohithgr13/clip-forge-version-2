'use client';

import Link from 'next/link';
import { ArrowLeft, KeyRound, Play } from 'lucide-react';

export default function ForgotPasswordPage() {
  return (
    <div className="min-h-screen bg-[#11120e] flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-[#f7f4ec] text-[#141611] rounded-[28px] p-8 text-center shadow-2xl">
        <div className="flex items-center justify-center gap-2.5 mb-6">
          <div className="w-9 h-9 rounded-xl bg-[#d4fa4a] text-[#11120e] flex items-center justify-center">
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </div>
          <span className="text-xl font-extrabold text-[#141611]">ClipForge</span>
        </div>

        <div className="w-12 h-12 rounded-full bg-[#141611] text-[#d4fa4a] flex items-center justify-center mx-auto mb-4">
          <KeyRound className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-extrabold mb-2">Password Recovery</h1>
        <p className="text-sm text-[#66685c] mb-6 leading-relaxed">
          In this local ClipForge workspace, outbound email reset is disabled to protect your account. If you are signed in, update your password under <span className="text-[#141611] font-bold">Settings</span>; otherwise, create a new account or reset the local database.
        </p>

        <div className="flex flex-col gap-3">
          <Link
            href="/login"
            className="w-full py-3 rounded-full cf-lime-btn text-sm font-bold flex items-center justify-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Login
          </Link>
          <Link
            href="/signup"
            className="w-full py-3 rounded-full bg-[#141611] text-sm font-bold text-white hover:bg-[#26291f]"
          >
            Create New Account
          </Link>
        </div>
      </div>
    </div>
  );
}
