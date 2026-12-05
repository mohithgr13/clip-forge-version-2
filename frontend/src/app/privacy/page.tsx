'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white px-6 py-12">
      <div className="max-w-3xl mx-auto">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white mb-8">
          <ArrowLeft className="w-4 h-4" /> Back to Home
        </Link>
        <h1 className="text-3xl font-bold mb-6">Privacy Policy</h1>
        <div className="space-y-4 text-sm text-gray-300 leading-relaxed bg-[#13131a] border border-[#1e1e2e] rounded-2xl p-6">
          <p>Passwords are salted and hashed using bcrypt before persistence in local storage.</p>
          <p>Uploaded source videos, audio tracks, and rendered short clips are stored locally for processing and deleted when you delete a project or your account.</p>
          <p>When external LLM API keys are omitted, transcription and moment detection run entirely locally without sending transcript data off-device.</p>
        </div>
      </div>
    </div>
  );
}
