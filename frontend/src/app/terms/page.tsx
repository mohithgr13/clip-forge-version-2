'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white px-6 py-12">
      <div className="max-w-3xl mx-auto">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white mb-8">
          <ArrowLeft className="w-4 h-4" /> Back to Home
        </Link>
        <h1 className="text-3xl font-bold mb-6">Terms of Service</h1>
        <div className="space-y-4 text-sm text-gray-300 leading-relaxed bg-[#13131a] border border-[#1e1e2e] rounded-2xl p-6">
          <p>Only upload or submit public video URLs for content you own or are authorized to edit and redistribute.</p>
          <p>Engagement scores range from 0–100 as probabilistic content quality signals and do not constitute a guarantee of social media views or virality.</p>
          <p>Credits are deducted when clip generation starts and refunded automatically if a processing run fails cleanly.</p>
        </div>
      </div>
    </div>
  );
}
