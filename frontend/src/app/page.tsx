"use client";

import Link from "next/link";
import {
  Sparkles,
  Captions,
  Crop,
  Share2,
  TrendingUp,
  Layers,
  Upload,
  Brain,
  Download,
  Check,
  Star,
  Play,
  ArrowRight,
  Menu,
  X,
} from "lucide-react";
import { useState } from "react";

/* ═══════════════════════════════════════════
   NAV BAR
   ═══════════════════════════════════════════ */
function LandingNavbar() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <nav className="fixed top-0 left-0 right-0 z-50 border-b border-white/10 bg-[#11120e]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#d4fa4a] text-[#11120e] transition-transform duration-300 group-hover:scale-105 shadow-md shadow-[#d4fa4a]/25">
            <Play className="h-4 w-4 fill-current ml-0.5" />
          </div>
          <span className="text-xl font-extrabold tracking-tight text-white">
            Clip<span className="text-[#d4fa4a]">Forge</span>
          </span>
        </Link>

        <div className="hidden items-center gap-8 md:flex">
          <a href="#features" className="text-sm font-medium text-[#aeb2a4] transition-colors hover:text-white">
            Features
          </a>
          <a href="#how-it-works" className="text-sm font-medium text-[#aeb2a4] transition-colors hover:text-white">
            How It Works
          </a>
          <a href="#pricing" className="text-sm font-medium text-[#aeb2a4] transition-colors hover:text-white">
            Pricing
          </a>
        </div>

        <div className="hidden items-center gap-3 md:flex">
          <Link
            href="/login"
            className="rounded-full px-4 py-2 text-sm font-semibold text-[#e5e8db] transition-colors hover:text-white"
          >
            Login
          </Link>
          <Link
            href="/signup"
            className="rounded-full cf-lime-btn px-5 py-2 text-sm font-bold"
          >
            Start Free
          </Link>
        </div>

        <button
          className="md:hidden text-gray-300 hover:text-white"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label="Toggle Menu"
        >
          {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-white/10 bg-[#11120e]/95 backdrop-blur-xl md:hidden animate-fade-in">
          <div className="flex flex-col gap-4 px-6 py-6">
            <a href="#features" className="text-gray-300 hover:text-white" onClick={() => setMobileOpen(false)}>Features</a>
            <a href="#how-it-works" className="text-gray-300 hover:text-white" onClick={() => setMobileOpen(false)}>How It Works</a>
            <a href="#pricing" className="text-gray-300 hover:text-white" onClick={() => setMobileOpen(false)}>Pricing</a>
            <hr className="border-white/10" />
            <Link href="/login" className="text-gray-300 hover:text-white">Login</Link>
            <Link href="/signup" className="rounded-full cf-lime-btn px-5 py-2.5 text-center text-sm font-bold">Sign Up</Link>
          </div>
        </div>
      )}
    </nav>
  );
}

/* ═══════════════════════════════════════════
   HERO
   ═══════════════════════════════════════════ */
function Hero({ onOpenDemo }: { onOpenDemo: () => void }) {
  return (
    <section className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#11120e] text-white px-6 pt-20">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/4 top-1/4 h-[520px] w-[520px] rounded-full bg-[#d4fa4a]/14 blur-[140px] animate-pulse-glow" />
        <div className="absolute right-1/4 bottom-1/4 h-[420px] w-[420px] rounded-full bg-[#84cc16]/12 blur-[140px] animate-pulse-glow [animation-delay:2s]" />
      </div>

      <div className="relative z-10 mx-auto max-w-5xl text-center animate-fade-in">
        <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-[#d4fa4a]/30 bg-[#d4fa4a]/10 px-4 py-1.5 text-xs font-bold text-[#d4fa4a]">
          <Sparkles className="h-3.5 w-3.5" />
          <span>AI-Powered Video Clipping Platform</span>
        </div>

        <h1 className="mb-6 text-5xl font-extrabold leading-tight tracking-tight sm:text-6xl lg:text-7xl">
          Your Long Videos.{" "}
          <span className="gradient-text-dark">Our AI.</span>
          <br />
          Endless Shorts.
        </h1>

        <p className="mx-auto mb-10 max-w-2xl text-lg text-[#aeb2a4] sm:text-xl">
          Upload any long-form video or YouTube link and let ClipForge automatically find high-impact moments, reframe speakers to 9:16, and sync word-highlighted subtitles.
        </p>

        <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
          <Link
            href="/signup"
            className="group flex items-center gap-2 rounded-full cf-lime-btn px-8 py-4 text-base font-bold"
          >
            Start Clipping Free
            <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
          </Link>
          <button
            onClick={onOpenDemo}
            className="flex items-center gap-2 rounded-full border border-white/15 bg-white/8 px-8 py-4 text-base font-semibold text-white transition-all duration-300 hover:bg-white/15"
          >
            <Play className="h-4 w-4 text-[#d4fa4a]" />
            How It Works
          </button>
        </div>

        <p className="mt-12 text-sm text-[#8f9286]">
          Built for <span className="text-white font-semibold">YouTube Shorts</span>,{" "}
          <span className="text-white font-semibold">Instagram Reels</span> &amp;{" "}
          <span className="text-white font-semibold">TikTok</span> creators
        </p>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   FEATURES GRID (Warm Ivory Canvas)
   ═══════════════════════════════════════════ */
const features = [
  {
    icon: Sparkles,
    title: "AI Highlight Detection",
    desc: "Scans transcripts and audio peaks to score hooks, emotion, curiosity, and story arcs (0–100).",
  },
  {
    icon: Captions,
    title: "Word-Synced Subtitles",
    desc: "Accurate word-level karaoke highlighting, custom colors/boxes, and instant ON/OFF export control.",
  },
  {
    icon: Crop,
    title: "Smart Speaker Framing",
    desc: "Intelligent subject & face tracking centers active speakers cleanly for 9:16, 1:1, and 16:9.",
  },
  {
    icon: Share2,
    title: "Multi-Format Exports",
    desc: "Export polished MP4 clips tailored for Shorts, Reels, TikTok, and widescreen feeds in seconds.",
  },
  {
    icon: TrendingUp,
    title: "Pre-Delivery Quality Checks",
    desc: "Automated audio loudness normalization (-16 LUFS), black-frame, and subtitle sync verification.",
  },
  {
    icon: Layers,
    title: "5-Hour Long-Form Support",
    desc: "Import long podcasts, streams, and YouTube videos up to 5 hours directly into clips.",
  },
];

function Features() {
  return (
    <section id="features" className="bg-[#f4f1e8] text-[#141611] px-6 py-24">
      <div className="mx-auto max-w-7xl">
        <div className="mb-14 text-center">
          <span className="inline-block mb-3 px-3.5 py-1 rounded-full bg-[#141611] text-[#d4fa4a] text-xs font-bold uppercase tracking-widest">
            Features
          </span>
          <h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
            Everything you need to <span className="gradient-text">clip smarter</span>
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-[#66685c]">
            Powerful AI studio workflows that turn hours of footage into polished, scroll-stopping shorts.
          </p>
        </div>

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div
              key={f.title}
              className="cf-card group rounded-3xl p-7 transition-all duration-300 hover:border-[#84cc16]/60 hover:shadow-xl"
            >
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141611] text-[#d4fa4a] transition-transform duration-300 group-hover:scale-105">
                <f.icon className="h-5 w-5" />
              </div>
              <h3 className="mb-2 text-lg font-extrabold text-[#141611]">{f.title}</h3>
              <p className="text-sm leading-relaxed text-[#66685c]">{f.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   HOW IT WORKS
   ═══════════════════════════════════════════ */
const steps = [
  { icon: Upload, num: "01", title: "Upload or Paste URL", desc: "Drop an MP4/MOV file or paste a public YouTube link up to 5 hours." },
  { icon: Brain, num: "02", title: "AI Analyzes & Reframe", desc: "Whisper word-timings, viral moment scoring, and smart camera tracking." },
  { icon: Download, num: "03", title: "Customize & Export HD", desc: "Toggle subtitles ON/OFF, tweak crop framing live, and download MP4." },
];

function HowItWorks() {
  return (
    <section id="how-it-works" className="bg-[#eae5d7] text-[#141611] px-6 py-24 border-y border-[#141611]/10">
      <div className="mx-auto max-w-5xl">
        <div className="mb-14 text-center">
          <span className="inline-block mb-3 px-3.5 py-1 rounded-full bg-[#141611] text-[#d4fa4a] text-xs font-bold uppercase tracking-widest">
            How It Works
          </span>
          <h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
            Three steps to <span className="gradient-text">viral clips</span>
          </h2>
        </div>

        <div className="relative grid gap-8 md:grid-cols-3 md:gap-6">
          {steps.map((s) => (
            <div key={s.num} className="cf-card rounded-3xl p-7 flex flex-col items-center text-center">
              <div className="mb-5 flex h-20 w-20 flex-col items-center justify-center rounded-2xl bg-[#141611] text-[#d4fa4a] shadow-lg">
                <span className="text-[10px] font-bold tracking-widest opacity-80">{s.num}</span>
                <s.icon className="mt-1 h-7 w-7" />
              </div>
              <h3 className="mb-2 text-lg font-extrabold text-[#141611]">{s.title}</h3>
              <p className="text-sm text-[#66685c]">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   PRICING PREVIEW
   ═══════════════════════════════════════════ */
const plans = [
  {
    name: "Free",
    price: "$0",
    period: "forever",
    desc: "Get started with core AI clipping.",
    features: ["3 videos / month", "720p exports", "AI clip detection & subtitles", "Smart 9:16 framing"],
    cta: "Get Started Free",
    highlighted: false,
  },
  {
    name: "Pro",
    price: "$29",
    period: "/month",
    desc: "For creators scaling Shorts, Reels & TikTok.",
    features: [
      "25 uploads / month",
      "1080p watermark-free exports",
      "Up to 15 clips per video",
      "Word-by-word subtitle studio",
      "Priority pipeline",
    ],
    cta: "Start Pro",
    highlighted: true,
  },
  {
    name: "Business",
    price: "$79",
    period: "/month",
    desc: "For teams and agencies at scale.",
    features: [
      "Unlimited uploads",
      "Up to 30 clips per video",
      "1080p / 4K exports",
      "No watermark",
      "Dedicated credits",
    ],
    cta: "View Plans",
    highlighted: false,
  },
];

function Pricing() {
  return (
    <section id="pricing" className="bg-[#f4f1e8] text-[#141611] px-6 py-24">
      <div className="mx-auto max-w-6xl">
        <div className="mb-14 text-center">
          <span className="inline-block mb-3 px-3.5 py-1 rounded-full bg-[#141611] text-[#d4fa4a] text-xs font-bold uppercase tracking-widest">
            Pricing
          </span>
          <h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
            Simple, <span className="gradient-text">transparent</span> pricing
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-[#66685c]">
            Start free with 10 credits. Upgrade whenever you need higher limits.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {plans.map((plan) => (
            <div
              key={plan.name}
              className={`relative flex flex-col rounded-[28px] p-8 transition-all duration-300 ${
                plan.highlighted
                  ? "cf-dark-card text-white border-2 border-[#d4fa4a]/40 shadow-2xl scale-[1.02]"
                  : "cf-card text-[#141611]"
              }`}
            >
              {plan.highlighted && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full cf-lime-btn px-4 py-1 text-xs font-extrabold">
                  Most Popular
                </div>
              )}

              <h3 className="text-lg font-extrabold">{plan.name}</h3>
              <p className={`mt-1 text-sm ${plan.highlighted ? "text-[#aeb2a4]" : "text-[#66685c]"}`}>{plan.desc}</p>

              <div className="mt-6 flex items-baseline gap-1">
                <span className="text-5xl font-extrabold tracking-tight">{plan.price}</span>
                <span className={`text-sm ${plan.highlighted ? "text-[#8f9286]" : "text-[#7c7f72]"}`}>{plan.period}</span>
              </div>

              <ul className="mt-8 flex-1 space-y-3">
                {plan.features.map((ft) => (
                  <li key={ft} className={`flex items-start gap-3 text-sm ${plan.highlighted ? "text-[#e5e8db]" : "text-[#3c3f34]"}`}>
                    <Check className={`mt-0.5 h-4 w-4 shrink-0 ${plan.highlighted ? "text-[#d4fa4a]" : "text-[#4d7c0f]"}`} />
                    {ft}
                  </li>
                ))}
              </ul>

              <Link
                href={plan.highlighted ? "/pricing" : "/signup"}
                className={`mt-8 block rounded-full py-3.5 text-center text-sm font-bold transition-all ${
                  plan.highlighted ? "cf-lime-btn" : "bg-[#141611] text-white hover:bg-[#26291f]"
                }`}
              >
                {plan.cta}
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   TESTIMONIALS
   ═══════════════════════════════════════════ */
const testimonials = [
  {
    name: "Sarah Chen",
    role: "YouTube Creator, 1.2M subs",
    avatar: "SC",
    text: "ClipForge cut my editing time by 80%. Going from raw podcasts to framed, captioned shorts takes minutes instead of hours.",
    stars: 5,
  },
  {
    name: "Marcus Johnson",
    role: "Social Media Lead @ TrendCo",
    avatar: "MJ",
    text: "Smart AI reframing keeps speakers centered automatically, and the subtitle customization saves our team every week.",
    stars: 5,
  },
  {
    name: "Emily Rodriguez",
    role: "Podcast Host",
    avatar: "ER",
    text: "I paste our full episodes and get clean, engaging vertical clips with accurate subtitles in one dashboard.",
    stars: 5,
  },
];

function Testimonials() {
  return (
    <section className="bg-[#eae5d7] text-[#141611] px-6 py-24 border-t border-[#141611]/10">
      <div className="mx-auto max-w-6xl">
        <div className="mb-14 text-center">
          <span className="inline-block mb-3 px-3.5 py-1 rounded-full bg-[#141611] text-[#d4fa4a] text-xs font-bold uppercase tracking-widest">
            Testimonials
          </span>
          <h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
            Loved by <span className="gradient-text">creators</span>
          </h2>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {testimonials.map((t) => (
            <div key={t.name} className="cf-card rounded-3xl p-7">
              <div className="mb-4 flex gap-1">
                {Array.from({ length: t.stars }).map((_, i) => (
                  <Star key={i} className="h-4 w-4 fill-[#a3d418] text-[#84cc16]" />
                ))}
              </div>
              <p className="mb-6 text-sm leading-relaxed text-[#3c3f34]">&ldquo;{t.text}&rdquo;</p>
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#141611] text-xs font-extrabold text-[#d4fa4a]">
                  {t.avatar}
                </div>
                <div>
                  <p className="text-sm font-bold text-[#141611]">{t.name}</p>
                  <p className="text-xs text-[#66685c]">{t.role}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   FOOTER
   ═══════════════════════════════════════════ */
const footerLinks = [
  {
    heading: "Product",
    links: [
      { label: "Features", href: "#features" },
      { label: "Pricing", href: "/pricing" },
      { label: "How It Works", href: "#how-it-works" },
      { label: "Create Clips", href: "/upload" },
    ],
  },
  {
    heading: "Account",
    links: [
      { label: "Sign Up", href: "/signup" },
      { label: "Log In", href: "/login" },
      { label: "Dashboard", href: "/dashboard" },
      { label: "Settings", href: "/settings" },
    ],
  },
  {
    heading: "Legal",
    links: [
      { label: "Privacy Policy", href: "/privacy" },
      { label: "Terms of Service", href: "/terms" },
    ],
  },
];

function Footer() {
  return (
    <footer className="bg-[#11120e] text-white px-6 py-16">
      <div className="mx-auto max-w-7xl">
        <div className="grid gap-10 md:grid-cols-5">
          <div className="md:col-span-2">
            <Link href="/" className="flex items-center gap-2.5 mb-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#d4fa4a] text-[#11120e]">
                <Play className="h-4 w-4 fill-current ml-0.5" />
              </div>
              <span className="text-lg font-extrabold tracking-tight text-white">
                Clip<span className="text-[#d4fa4a]">Forge</span>
              </span>
            </Link>
            <p className="max-w-xs text-sm text-[#8f9286] leading-relaxed">
              AI-powered video clipping platform that identifies engaging moments and exports framed, captioned shorts.
            </p>
          </div>

          {footerLinks.map((col) => (
            <div key={col.heading}>
              <h4 className="mb-4 text-sm font-bold text-white">{col.heading}</h4>
              <ul className="space-y-2.5">
                {col.links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href} className="text-sm text-[#8f9286] transition-colors hover:text-[#d4fa4a]">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-14 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-8 sm:flex-row">
          <p className="text-xs text-[#6e7165]">&copy; 2026 ClipForge AI. All rights reserved.</p>
          <div className="flex gap-6">
            <Link href="/privacy" className="text-xs text-[#6e7165] hover:text-[#aeb2a4]">Privacy</Link>
            <Link href="/terms" className="text-xs text-[#6e7165] hover:text-[#aeb2a4]">Terms</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

export default function LandingPage() {
  const [demoOpen, setDemoOpen] = useState(false);

  return (
    <main className="min-h-screen bg-[#11120e]">
      <LandingNavbar />
      <Hero onOpenDemo={() => setDemoOpen(true)} />
      <Features />
      <HowItWorks />
      <Pricing />
      <Testimonials />
      <Footer />

      {demoOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-3xl cf-dark-card text-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-lg font-extrabold">How ClipForge AI Pipeline Works</h3>
              <button onClick={() => setDemoOpen(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <ol className="space-y-3 text-sm text-[#d9dcd0]">
              <li><span className="text-[#d4fa4a] font-bold">1. Ingest:</span> Upload MP4/MOV/MKV or paste an authorized YouTube URL (up to 5h).</li>
              <li><span className="text-[#d4fa4a] font-bold">2. Transcribe &amp; Score:</span> Whisper word-timings &amp; caption parsing feed 6-metric narrative scoring (0–100).</li>
              <li><span className="text-[#d4fa4a] font-bold">3. Smart Edit:</span> Speaker tracking reframes cleanly, normalizes loudness, and syncs animated subtitles.</li>
              <li><span className="text-[#d4fa4a] font-bold">4. Quality Check:</span> Automated framing, audio, and subtitle sync verification before HD MP4 export.</li>
            </ol>
            <div className="flex justify-end gap-3 pt-2">
              <button onClick={() => setDemoOpen(false)} className="px-4 py-2 rounded-full bg-white/10 text-xs font-bold text-gray-200">
                Close
              </button>
              <Link href="/signup" className="px-5 py-2 rounded-full cf-lime-btn text-xs font-bold">
                Try It Now
              </Link>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
