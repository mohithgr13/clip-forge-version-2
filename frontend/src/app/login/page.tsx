'use client';

import { useState, FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Mail, Lock, Play, Eye, EyeOff, AlertCircle, Loader2 } from 'lucide-react';
import { login } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const validate = (): boolean => {
    if (!email.trim()) { setError('Email is required'); return false; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter a valid email'); return false; }
    if (!password) { setError('Password is required'); return false; }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return false; }
    return true;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!validate()) return;

    setLoading(true);
    try {
      const res = await login(email, password);
      localStorage.setItem('clipforge_token', res.access_token);
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#11120e] flex items-center justify-center px-4 relative overflow-hidden">
      <div className="pointer-events-none absolute top-1/4 -left-32 w-96 h-96 bg-[#d4fa4a]/15 rounded-full blur-[128px]" />
      <div className="pointer-events-none absolute bottom-1/4 -right-32 w-96 h-96 bg-[#84cc16]/12 rounded-full blur-[128px]" />

      <div className="w-full max-w-md relative z-10">
        <Link href="/" className="flex items-center justify-center gap-2.5 mb-7">
          <div className="w-10 h-10 rounded-xl bg-[#d4fa4a] text-[#11120e] flex items-center justify-center shadow-lg shadow-[#d4fa4a]/25">
            <Play className="w-5 h-5 fill-current ml-0.5" />
          </div>
          <div>
            <span className="text-2xl font-extrabold text-white tracking-tight block leading-none">
              ClipForge
            </span>
            <span className="text-[11px] text-[#8f9286]">Clip. Automate. Grow.</span>
          </div>
        </Link>

        <div className="bg-[#f7f4ec] text-[#141611] border border-white/20 rounded-[28px] p-8 shadow-2xl">
          <div className="text-center mb-7">
            <h1 className="text-2xl font-extrabold tracking-tight">Welcome back</h1>
            <p className="text-[#66685c] text-sm mt-1.5">Sign in to your workspace to continue</p>
          </div>

          {error && (
            <div className="flex items-center gap-2 bg-rose-500/10 border border-rose-500/20 rounded-2xl p-3 mb-5">
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
              <p className="text-sm text-rose-700 font-medium">{error}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-semibold text-[#5a5c50] mb-1.5">
                Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7c7f72]" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                  placeholder="you@example.com"
                  className="w-full bg-white border border-[#141611]/10 rounded-2xl pl-10 pr-4 py-3 text-sm text-[#141611] placeholder-[#8f9184] focus:outline-none focus:border-[#84cc16]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold text-[#5a5c50] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7c7f72]" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(''); }}
                  placeholder="••••••••"
                  className="w-full bg-white border border-[#141611]/10 rounded-2xl pl-10 pr-12 py-3 text-sm text-[#141611] placeholder-[#8f9184] focus:outline-none focus:border-[#84cc16]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#7c7f72] hover:text-[#141611]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex justify-end">
              <Link href="/forgot-password" className="text-xs font-semibold text-[#4d7c0f] hover:underline">
                Forgot password?
              </Link>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full cf-lime-btn font-bold text-sm py-3.5 rounded-full disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                'Log In'
              )}
            </button>
          </form>
        </div>

        <p className="text-center text-[#9a9c91] text-sm mt-6">
          Don&apos;t have an account?{' '}
          <Link href="/signup" className="text-[#d4fa4a] hover:underline font-semibold">
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
}
