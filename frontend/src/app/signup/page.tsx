'use client';

import { useState, FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Mail, Lock, User, Play, Eye, EyeOff, AlertCircle, Loader2, Check } from 'lucide-react';
import { signup } from '@/lib/api';

export default function SignupPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const validate = (): boolean => {
    if (!fullName.trim()) { setError('Full name is required'); return false; }
    if (!email.trim()) { setError('Email is required'); return false; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter a valid email'); return false; }
    if (!password) { setError('Password is required'); return false; }
    if (password.length < 8) { setError('Password must be at least 8 characters'); return false; }
    if (password !== confirmPassword) { setError('Passwords do not match'); return false; }
    if (!agreedToTerms) { setError('You must agree to the Terms of Service'); return false; }
    return true;
  };

  const getPasswordStrength = (): { label: string; color: string; width: string } => {
    if (!password) return { label: '', color: '', width: '0%' };
    let score = 0;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;

    if (score <= 1) return { label: 'Weak', color: 'bg-rose-500', width: '25%' };
    if (score === 2) return { label: 'Fair', color: 'bg-amber-500', width: '50%' };
    if (score === 3) return { label: 'Good', color: 'bg-[#84cc16]', width: '75%' };
    return { label: 'Strong', color: 'bg-[#4d7c0f]', width: '100%' };
  };

  const strength = getPasswordStrength();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!validate()) return;

    setLoading(true);
    try {
      const res = await signup(email, password, fullName);
      localStorage.setItem('clipforge_token', res.access_token);
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#11120e] flex items-center justify-center px-4 py-12 relative overflow-hidden">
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
            <h1 className="text-2xl font-extrabold tracking-tight">Create your account</h1>
            <p className="text-[#66685c] text-sm mt-1.5">Start creating viral clips in minutes</p>
          </div>

          {error && (
            <div className="flex items-center gap-2 bg-rose-500/10 border border-rose-500/20 rounded-2xl p-3 mb-5">
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
              <p className="text-sm text-rose-700 font-medium">{error}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="fullName" className="block text-xs font-semibold text-[#5a5c50] mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7c7f72]" />
                <input
                  id="fullName"
                  type="text"
                  value={fullName}
                  onChange={(e) => { setFullName(e.target.value); setError(''); }}
                  placeholder="John Doe"
                  className="w-full bg-white border border-[#141611]/10 rounded-2xl pl-10 pr-4 py-3 text-sm text-[#141611] placeholder-[#8f9184] focus:outline-none focus:border-[#84cc16]"
                />
              </div>
            </div>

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
                  placeholder="Min. 8 characters"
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
              {password && (
                <div className="mt-2">
                  <div className="h-1.5 bg-[#e6e1d3] rounded-full overflow-hidden">
                    <div
                      className={`h-full ${strength.color} rounded-full transition-all duration-500`}
                      style={{ width: strength.width }}
                    />
                  </div>
                  <p className="text-xs text-[#66685c] mt-1">{strength.label}</p>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="confirmPassword" className="block text-xs font-semibold text-[#5a5c50] mb-1.5">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7c7f72]" />
                <input
                  id="confirmPassword"
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => { setConfirmPassword(e.target.value); setError(''); }}
                  placeholder="••••••••"
                  className="w-full bg-white border border-[#141611]/10 rounded-2xl pl-10 pr-12 py-3 text-sm text-[#141611] placeholder-[#8f9184] focus:outline-none focus:border-[#84cc16]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(!showConfirm)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#7c7f72] hover:text-[#141611]"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {confirmPassword && password !== confirmPassword && (
                <p className="text-xs text-rose-600 mt-1">Passwords do not match</p>
              )}
              {confirmPassword && password === confirmPassword && (
                <p className="text-xs text-[#4d7c0f] mt-1 flex items-center gap-1 font-semibold">
                  <Check className="w-3 h-3" /> Passwords match
                </p>
              )}
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <div className="relative mt-0.5">
                <input
                  type="checkbox"
                  checked={agreedToTerms}
                  onChange={(e) => { setAgreedToTerms(e.target.checked); setError(''); }}
                  className="sr-only peer"
                />
                <div className="w-5 h-5 border border-[#141611]/20 rounded-md bg-white peer-checked:bg-[#141611] peer-checked:border-[#141611] transition-all flex items-center justify-center">
                  {agreedToTerms && <Check className="w-3 h-3 text-[#d4fa4a]" />}
                </div>
              </div>
              <span className="text-xs text-[#5a5c50] leading-relaxed">
                I agree to the{' '}
                <Link href="/terms" className="text-[#141611] font-bold hover:underline">
                  Terms of Service
                </Link>{' '}
                and{' '}
                <Link href="/privacy" className="text-[#141611] font-bold hover:underline">
                  Privacy Policy
                </Link>
              </span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full cf-lime-btn font-bold text-sm py-3.5 rounded-full disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creating account...
                </>
              ) : (
                'Create Account'
              )}
            </button>
          </form>
        </div>

        <p className="text-center text-[#9a9c91] text-sm mt-6">
          Already have an account?{' '}
          <Link href="/login" className="text-[#d4fa4a] hover:underline font-semibold">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
