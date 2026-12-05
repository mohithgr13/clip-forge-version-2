'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Lock, Coins, Crown, CheckCircle2, AlertTriangle, ArrowRight, Loader2 } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import { changePassword, getCredits, getMe } from '@/lib/api';
import type { CreditStatus, User } from '@/types';

export default function SettingsPage() {
  const [user, setUser] = useState<User | null>(null);
  const [credits, setCredits] = useState<CreditStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwError, setPwError] = useState('');

  useEffect(() => {
    Promise.allSettled([getMe(), getCredits()]).then(([uRes, cRes]) => {
      if (uRes.status === 'fulfilled') setUser(uRes.value);
      if (cRes.status === 'fulfilled') setCredits(cRes.value);
      setLoading(false);
    });
  }, []);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New passwords do not match.');
      return;
    }
    try {
      setPwSaving(true);
      const res = await changePassword(currentPassword, newPassword);
      setPwSuccess(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setPwError(err?.message || 'Failed to change password');
    } finally {
      setPwSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="cf-app-shell items-center justify-center text-white">
        <Loader2 className="w-6 h-6 animate-spin mr-2 text-[#d4fa4a]" />
        <span className="text-gray-300 text-sm">Loading settings...</span>
      </div>
    );
  }

  return (
    <div className="cf-app-shell">
      <Sidebar />
      <main className="cf-main-canvas overflow-y-auto p-6 lg:p-10 pl-16 lg:pl-10">
        <div className="max-w-4xl mx-auto space-y-6">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-[#141611]">Account Settings</h1>
            <p className="text-[#66685c] text-sm mt-1">Manage security, plan limits, and credit usage.</p>
          </div>

          {/* Plan & Quota Card */}
          <div className="cf-card rounded-3xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#141611] text-[#d4fa4a] flex items-center justify-center">
                  <Crown className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-bold text-base text-[#141611] capitalize">{user?.plan || 'Free'} Plan</h2>
                  <p className="text-xs text-[#66685c]">
                    Max resolution: {credits?.limits?.max_resolution || '720p'} · Clips/video: {credits?.limits?.clips_per_video ?? 5}
                  </p>
                </div>
              </div>
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full cf-lime-btn text-xs font-bold"
              >
                Manage Plan
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl cf-subcard flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5a5c50] flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-[#65a30d]" />
                  Remaining Credits
                </span>
                <span className="text-xl font-extrabold text-[#141611]">{credits?.credits ?? user?.credits ?? 0}</span>
              </div>
              <div className="p-4 rounded-2xl cf-subcard flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5a5c50]">Monthly Uploads Used</span>
                <span className="text-xl font-extrabold text-[#141611]">
                  {credits?.monthly_uploads_used ?? 0} /{' '}
                  {(credits?.monthly_uploads_limit ?? 3) < 0 ? '∞' : credits?.monthly_uploads_limit ?? 3}
                </span>
              </div>
            </div>
          </div>

          {/* Password Change */}
          <div className="cf-card rounded-3xl p-6">
            <h2 className="font-bold text-base text-[#141611] mb-4 flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#4d7c0f]" />
              Change Password
            </h2>

            {pwSuccess && (
              <div className="mb-4 p-3 rounded-2xl bg-[#d4fa4a]/30 border border-[#84cc16]/40 text-[#233600] text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#4d7c0f]" />
                {pwSuccess}
              </div>
            )}
            {pwError && (
              <div className="mb-4 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                {pwError}
              </div>
            )}

            <form onSubmit={handlePasswordChange} className="space-y-4 max-w-md">
              <div>
                <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Current Password</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  className="w-full px-4 py-2.5 rounded-2xl bg-white border border-[#141611]/10 text-sm text-[#141611] outline-none focus:border-[#84cc16]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">New Password (min 8 chars)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="w-full px-4 py-2.5 rounded-2xl bg-white border border-[#141611]/10 text-sm text-[#141611] outline-none focus:border-[#84cc16]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Confirm New Password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  className="w-full px-4 py-2.5 rounded-2xl bg-white border border-[#141611]/10 text-sm text-[#141611] outline-none focus:border-[#84cc16]"
                />
              </div>
              <button
                type="submit"
                disabled={pwSaving}
                className="px-6 py-2.5 rounded-full cf-lime-btn text-xs font-bold disabled:opacity-50"
              >
                {pwSaving ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
