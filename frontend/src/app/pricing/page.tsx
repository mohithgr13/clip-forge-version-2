'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  X,
  Zap,
  Crown,
  Building2,
  ChevronDown,
  ChevronUp,
  Loader2,
  AlertTriangle,
  Sparkles,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
import { getPlans, getMe, upgradePlan } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import type { Plan, UserProfile } from '@/lib/api';

const faqItems = [
  {
    question: 'Can I switch plans at any time?',
    answer:
      'Yes! You can switch between Free, Pro, and Business plans anytime directly from this page. Credits for upgraded tiers are added immediately.',
  },
  {
    question: 'What happens when a video fails processing?',
    answer:
      'Credits deducted for clip generation are automatically refunded on the backend if processing fails, and tracked in your credit ledger.',
  },
  {
    question: 'What export resolutions and limits apply per plan?',
    answer:
      'Free plans support up to 3 uploads/month, 5 clips/video, and 720p exports with a watermark. Pro unlocks 25 uploads/month, 15 clips/video, and watermark-free 1080p. Business unlocks unlimited uploads and up to 30 clips/video.',
  },
  {
    question: 'What video formats and links are supported?',
    answer:
      'ClipForge supports MP4, MOV, AVI, MKV, WebM, and FLV uploads (up to 4 GB and 5 hours / 300 minutes) as well as public YouTube links you are authorized to process.',
  },
];

const comparisonFeatures = [
  { name: 'Monthly Uploads', free: '3', pro: '25', business: 'Unlimited' },
  { name: 'Starting / Monthly Credits', free: '10', pro: '100', business: '500' },
  { name: 'Clips per Video', free: 'Up to 5', pro: 'Up to 15', business: 'Up to 30' },
  { name: 'Export Quality', free: '720p', pro: '1080p', business: '1080p / 4K' },
  { name: 'Max Video Length', free: '5 hours (300 min)', pro: '5 hours (300 min)', business: '5 hours (300 min)' },
  { name: 'Watermark-Free Exports', free: false, pro: true, business: true },
  { name: 'Word-by-Word Karaoke Captions', free: true, pro: true, business: true },
  { name: 'Smart Speaker Framing', free: true, pro: true, business: true },
  { name: 'AI Pre-Delivery Quality Checks', free: true, pro: true, business: true },
];

const planIcons: Record<string, React.ReactNode> = {
  free: <Zap className="w-6 h-6" />,
  pro: <Crown className="w-6 h-6" />,
  business: <Building2 className="w-6 h-6" />,
};

export default function PricingPage() {
  const router = useRouter();
  const { setUser } = useAuthStore();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [user, setLocalUser] = useState<UserProfile | null>(null);
  const [isAnnual, setIsAnnual] = useState(false);
  const [loading, setLoading] = useState(true);
  const [switchingPlan, setSwitchingPlan] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [plansData, userData] = await Promise.allSettled([getPlans(), getMe()]);
        if (plansData.status === 'fulfilled') setPlans(plansData.value);
        if (userData.status === 'fulfilled') setLocalUser(userData.value);
      } catch (err: any) {
        setError(err?.message || 'Failed to load pricing data');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const getPrice = (price: number) => (isAnnual ? Math.round(price * 0.8) : price);

  const isCurrentPlan = (planId: string) =>
    user?.plan?.toLowerCase() === planId.toLowerCase();

  const handlePlanSelect = async (planId: string) => {
    setError(null);
    setStatusMsg(null);
    if (!user) {
      router.push('/signup');
      return;
    }
    try {
      setSwitchingPlan(planId);
      const res = await upgradePlan(planId, isAnnual ? 'annual' : 'monthly');
      setLocalUser(res.user);
      setUser(res.user);
      setStatusMsg(res.message);
    } catch (err: any) {
      setError(err?.message || 'Failed to update plan');
    } finally {
      setSwitchingPlan(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#11120e] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 text-[#d4fa4a] animate-spin" />
          <p className="text-gray-300 text-sm">Loading plans...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f4f1e8] text-[#141611]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-10">
          <Link
            href={user ? '/dashboard' : '/'}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#5a5c50] hover:text-[#141611] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            {user ? 'Back to Home' : 'Back to Landing'}
          </Link>
          {user && (
            <div className="text-xs px-4 py-1.5 rounded-full bg-[#141611] text-white font-medium">
              Plan: <span className="font-bold capitalize text-[#d4fa4a]">{user.plan}</span> ·{' '}
              <span className="font-bold">{user.credits ?? 0} credits</span>
            </div>
          )}
        </div>

        {/* Header */}
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#141611] text-[#d4fa4a] text-xs font-bold uppercase tracking-wider mb-5">
            <Sparkles className="w-3.5 h-3.5" />
            Simple SaaS Plans
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold text-[#141611] tracking-tight mb-4">
            Choose Your Plan
          </h1>
          <p className="text-base sm:text-lg text-[#66685c] max-w-2xl mx-auto">
            Start free with 10 credits, or upgrade to Pro for 1080p watermark-free exports and higher limits.
          </p>
        </div>

        {/* Billing Toggle */}
        <div className="flex items-center justify-center gap-4 mb-10">
          <span className={`text-sm font-bold ${!isAnnual ? 'text-[#141611]' : 'text-[#7c7f72]'}`}>
            Monthly
          </span>
          <button
            onClick={() => setIsAnnual(!isAnnual)}
            className={`relative w-14 h-7 rounded-full transition-all duration-300 ${
              isAnnual ? 'bg-[#141611]' : 'bg-[#d8d3c3]'
            }`}
          >
            <span
              className={`absolute top-0.5 w-6 h-6 rounded-full shadow-md transition-all duration-300 ${
                isAnnual ? 'left-7 bg-[#d4fa4a]' : 'left-0.5 bg-white'
              }`}
            />
          </button>
          <span className={`text-sm font-bold ${isAnnual ? 'text-[#141611]' : 'text-[#7c7f72]'}`}>
            Annual
          </span>
          {isAnnual && (
            <span className="text-xs font-bold text-[#233600] bg-[#d4fa4a] px-3 py-1 rounded-full">
              Save 20%
            </span>
          )}
        </div>

        {statusMsg && (
          <div className="bg-[#d4fa4a]/35 border border-[#84cc16]/40 rounded-2xl p-4 mb-8 flex items-center gap-3 max-w-2xl mx-auto">
            <CheckCircle2 className="w-5 h-5 text-[#4d7c0f] flex-shrink-0" />
            <p className="text-[#233600] font-semibold text-sm">{statusMsg}</p>
          </div>
        )}

        {error && (
          <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 mb-8 flex items-center gap-3 max-w-2xl mx-auto">
            <AlertTriangle className="w-5 h-5 text-rose-600 flex-shrink-0" />
            <p className="text-rose-700 text-sm font-medium">{error}</p>
          </div>
        )}

        {/* Plan Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-16">
          {plans.map((plan) => {
            const planKey = plan.id.toLowerCase();
            const isPro = planKey === 'pro';
            const price = getPrice(plan.price);
            const current = isCurrentPlan(planKey);
            const busy = switchingPlan === planKey;

            return (
              <div
                key={plan.id}
                className={`relative rounded-[28px] transition-all duration-300 ${
                  isPro
                    ? 'cf-dark-card text-white scale-[1.02] shadow-2xl border-2 border-[#d4fa4a]/40'
                    : 'cf-card text-[#141611]'
                }`}
              >
                {isPro && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                    <span className="cf-lime-btn text-xs font-extrabold px-4 py-1.5 rounded-full">
                      Most Popular
                    </span>
                  </div>
                )}

                <div className="p-8">
                  <div className="flex items-center gap-3 mb-4">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center ${
                        isPro
                          ? 'bg-[#d4fa4a] text-[#141611]'
                          : planKey === 'business'
                          ? 'bg-[#141611] text-[#d4fa4a]'
                          : 'bg-[#f1ede1] text-[#141611]'
                      }`}
                    >
                      {planIcons[planKey] || <Zap className="w-6 h-6" />}
                    </div>
                    <h3 className="text-xl font-extrabold">{plan.name}</h3>
                  </div>

                  <div className="mb-6">
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-extrabold">${price}</span>
                      <span className={isPro ? 'text-[#a5a99b]' : 'text-[#66685c]'}>/mo</span>
                    </div>
                    {isAnnual && plan.price > 0 && (
                      <p className={`text-sm mt-1 ${isPro ? 'text-[#8f9286]' : 'text-[#7c7f72]'}`}>
                        <span className="line-through">${plan.price}</span>
                        <span className="text-[#84cc16] font-semibold ml-1.5">
                          Save ${plan.price - price}/mo
                        </span>
                      </p>
                    )}
                  </div>

                  <ul className="space-y-3 mb-8">
                    {plan.features.map((feature, idx) => (
                      <li key={idx} className="flex items-start gap-3">
                        <Check
                          className={`w-4 h-4 mt-0.5 flex-shrink-0 ${
                            isPro ? 'text-[#d4fa4a]' : 'text-[#4d7c0f]'
                          }`}
                        />
                        <span className={`text-sm ${isPro ? 'text-[#e5e8db]' : 'text-[#3c3f34]'}`}>
                          {feature}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {current ? (
                    <button
                      disabled
                      className={`w-full px-6 py-3 rounded-full font-bold text-sm cursor-not-allowed ${
                        isPro ? 'bg-white/10 text-gray-300' : 'bg-[#f1ede1] text-[#66685c]'
                      }`}
                    >
                      Current Plan
                    </button>
                  ) : (
                    <button
                      onClick={() => handlePlanSelect(planKey)}
                      disabled={busy}
                      className={`w-full px-6 py-3 rounded-full font-bold text-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 ${
                        isPro
                          ? 'cf-lime-btn'
                          : 'bg-[#141611] hover:bg-[#26291f] text-white'
                      }`}
                    >
                      {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                      {user
                        ? `Switch to ${plan.name}`
                        : plan.price === 0
                        ? 'Get Started Free'
                        : `Start ${plan.name}`}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Feature Comparison Table */}
        <div className="mb-16">
          <h2 className="text-3xl font-extrabold text-[#141611] text-center tracking-tight mb-8">
            Feature Comparison
          </h2>
          <div className="cf-card rounded-3xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[#141611]/10 bg-[#f1ede1]">
                    <th className="text-left text-xs font-bold uppercase tracking-wider text-[#5a5c50] px-6 py-4 w-1/3">
                      Feature
                    </th>
                    <th className="text-center text-xs font-bold uppercase tracking-wider text-[#5a5c50] px-6 py-4">
                      Free
                    </th>
                    <th className="text-center text-xs font-bold uppercase tracking-wider text-[#4d7c0f] px-6 py-4">
                      Pro
                    </th>
                    <th className="text-center text-xs font-bold uppercase tracking-wider text-[#141611] px-6 py-4">
                      Business
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comparisonFeatures.map((feature, idx) => (
                    <tr
                      key={idx}
                      className="border-b border-[#141611]/8 last:border-0 hover:bg-[#f7f4ec] transition-colors"
                    >
                      <td className="text-sm font-medium text-[#141611] px-6 py-4">{feature.name}</td>
                      {(['free', 'pro', 'business'] as const).map((planKey) => {
                        const value = feature[planKey];
                        return (
                          <td key={planKey} className="text-center px-6 py-4">
                            {typeof value === 'boolean' ? (
                              value ? (
                                <Check className="w-5 h-5 text-[#4d7c0f] mx-auto" />
                              ) : (
                                <X className="w-5 h-5 text-[#b1b3a6] mx-auto" />
                              )
                            ) : (
                              <span className="text-sm text-[#141611] font-bold">{value}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* FAQ */}
        <div className="max-w-3xl mx-auto">
          <h2 className="text-3xl font-extrabold text-[#141611] text-center tracking-tight mb-8">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {faqItems.map((item, idx) => (
              <div key={idx} className="cf-card rounded-2xl overflow-hidden">
                <button
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full flex items-center justify-between px-6 py-4 text-left hover:bg-[#f7f4ec] transition-colors"
                >
                  <span className="text-sm font-bold text-[#141611]">{item.question}</span>
                  {openFaq === idx ? (
                    <ChevronUp className="w-5 h-5 text-[#66685c] flex-shrink-0" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-[#66685c] flex-shrink-0" />
                  )}
                </button>
                {openFaq === idx && (
                  <div className="px-6 pb-4">
                    <p className="text-sm text-[#66685c] leading-relaxed">{item.answer}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
