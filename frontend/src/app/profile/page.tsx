'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  User,
  Mail,
  Calendar,
  Video,
  Scissors,
  Crown,
  Shield,
  Trash2,
  Save,
  Loader2,
  AlertTriangle,
  Link as LinkIcon,
  Coins,
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import { deleteAccount, getCredits, getMe } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import type { CreditStatus, UserProfile } from '@/lib/api';
import api from '@/lib/api';

export default function ProfilePage() {
  const router = useRouter();
  const { setUser: setStoreUser } = useAuthStore();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [creditInfo, setCreditInfo] = useState<CreditStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  const [fullName, setFullName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const [data, creds] = await Promise.all([getMe(), getCredits().catch(() => null)]);
        setUser(data);
        setStoreUser(data);
        setFullName(data.full_name || '');
        setAvatarUrl(data.avatar_url || '');
        if (creds) setCreditInfo(creds);
      } catch (err: any) {
        setError(err?.message || 'Failed to load profile');
      } finally {
        setLoading(false);
      }
    };
    fetchUser();
  }, [setStoreUser]);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    setSaveSuccess(false);
    setError(null);
    try {
      const { data } = await api.put('/auth/me', {
        full_name: fullName,
        avatar_url: avatarUrl || '',
      });
      setUser(data);
      setStoreUser(data);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      setError(err?.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') return;
    setDeleting(true);
    try {
      await deleteAccount();
      localStorage.removeItem('clipforge_token');
      setStoreUser(null);
      router.push('/signup');
    } catch (err: any) {
      setError(err?.message || 'Failed to delete account');
      setDeleting(false);
    }
  };

  const getInitials = (name?: string, email?: string) => {
    if (name) {
      return name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);
    }
    return (email?.[0] || 'U').toUpperCase();
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return 'N/A';
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const planColors: Record<string, string> = {
    free: 'bg-[#f1ede1] text-[#3c3f34] border-[#141611]/15',
    pro: 'bg-[#d4fa4a] text-[#141611] border-[#84cc16]',
    business: 'bg-[#141611] text-[#d4fa4a] border-[#141611]',
  };

  if (loading) {
    return (
      <div className="cf-app-shell items-center justify-center">
        <Loader2 className="w-8 h-8 text-[#d4fa4a] animate-spin" />
      </div>
    );
  }

  const creditsLeft = creditInfo?.credits ?? user?.credits ?? user?.credits_remaining ?? 0;

  return (
    <div className="cf-app-shell">
      <Sidebar />
      <main className="cf-main-canvas overflow-y-auto px-4 sm:px-6 lg:px-10 py-8 pl-16 lg:pl-10">
        <div className="max-w-5xl mx-auto">
          {/* Profile Header */}
          <div className="cf-card rounded-3xl p-7 mb-6">
            <div className="flex flex-wrap items-center gap-6">
              {user?.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.full_name || 'Avatar'}
                  className="w-20 h-20 rounded-full object-cover ring-4 ring-[#d4fa4a]/60"
                />
              ) : (
                <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#d4fa4a] to-[#84cc16] text-[#141611] flex items-center justify-center ring-4 ring-[#d4fa4a]/40 font-extrabold text-2xl">
                  {getInitials(user?.full_name, user?.email)}
                </div>
              )}

              <div className="flex-1 min-w-0">
                <h1 className="text-2xl font-extrabold text-[#141611] tracking-tight">
                  {user?.full_name || 'ClipForge Creator'}
                </h1>
                <p className="text-[#66685c] mt-0.5 text-sm">{user?.email}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2.5">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border capitalize ${
                      planColors[user?.plan?.toLowerCase() || 'free'] || planColors.free
                    }`}
                  >
                    <Crown className="w-3 h-3" />
                    {user?.plan || 'Free'} Plan
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-[#233600] bg-[#d4fa4a]/40 border border-[#84cc16]/40 px-3 py-1 rounded-full">
                    <Coins className="w-3 h-3 text-[#4d7c0f]" />
                    {creditsLeft} credits
                  </span>
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 mb-6 flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 flex-shrink-0" />
              <p className="text-rose-700 text-sm font-medium">{error}</p>
            </div>
          )}

          {saveSuccess && (
            <div className="bg-[#d4fa4a]/35 border border-[#84cc16]/40 rounded-2xl p-4 mb-6">
              <p className="text-[#233600] font-semibold text-sm">Profile updated successfully!</p>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="cf-card rounded-3xl p-6">
                <h2 className="text-lg font-bold text-[#141611] mb-5 flex items-center gap-2">
                  <User className="w-5 h-5 text-[#4d7c0f]" />
                  Edit Profile
                </h2>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Full Name</label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter your full name"
                      className="w-full px-4 py-3 bg-white border border-[#141611]/10 rounded-2xl text-sm text-[#141611] placeholder-[#8f9184] focus:outline-none focus:border-[#84cc16]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Email Address</label>
                    <div className="relative">
                      <input
                        type="email"
                        value={user?.email || ''}
                        disabled
                        className="w-full px-4 py-3 bg-[#f1ede1] border border-[#141611]/10 rounded-2xl text-sm text-[#6d6f63] cursor-not-allowed"
                      />
                      <Mail className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8f9184]" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Avatar URL</label>
                    <div className="relative">
                      <input
                        type="url"
                        value={avatarUrl}
                        onChange={(e) => setAvatarUrl(e.target.value)}
                        placeholder="https://example.com/avatar.jpg"
                        className="w-full px-4 py-3 bg-white border border-[#141611]/10 rounded-2xl text-sm text-[#141611] placeholder-[#8f9184] focus:outline-none focus:border-[#84cc16]"
                      />
                      <LinkIcon className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8f9184]" />
                    </div>
                  </div>

                  <button
                    onClick={handleSave}
                    disabled={saving}
                    className="flex items-center gap-2 px-6 py-3 rounded-full cf-lime-btn text-sm font-bold disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>

              {creditInfo && creditInfo.transactions.length > 0 && (
                <div className="cf-card rounded-3xl p-6">
                  <h2 className="text-lg font-bold text-[#141611] mb-4">Credit Activity</h2>
                  <div className="space-y-2.5 max-h-60 overflow-y-auto">
                    {creditInfo.transactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between text-xs py-2.5 px-3.5 rounded-2xl cf-subcard"
                      >
                        <div>
                          <p className="text-[#141611] font-bold">{tx.reason}</p>
                          <p className="text-[#66685c]">{formatDate(tx.created_at)}</p>
                        </div>
                        <div className="text-right">
                          <span className={tx.delta >= 0 ? 'text-[#3f7a0b] font-bold' : 'text-rose-600 font-bold'}>
                            {tx.delta >= 0 ? `+${tx.delta}` : tx.delta}
                          </span>
                          <p className="text-[#66685c]">bal: {tx.balance_after}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="cf-card border-rose-500/25 rounded-3xl p-6">
                <h2 className="text-lg font-bold text-rose-600 mb-2 flex items-center gap-2">
                  <Shield className="w-5 h-5" />
                  Danger Zone
                </h2>
                <p className="text-[#66685c] text-sm mb-4">
                  Permanently delete your account, persisted projects, clips, and generated media files.
                </p>
                <button
                  onClick={() => setShowDeleteModal(true)}
                  className="flex items-center gap-2 px-5 py-2.5 bg-rose-500/10 border border-rose-500/30 text-rose-700 hover:bg-rose-500/20 rounded-full text-xs font-bold transition-all"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete Account
                </button>
              </div>
            </div>

            <div className="space-y-6">
              <div className="cf-card rounded-3xl p-6">
                <h2 className="text-base font-bold text-[#141611] mb-5">Account Stats</h2>
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#f1ede1] flex items-center justify-center">
                        <Video className="w-4 h-4 text-[#141611]" />
                      </div>
                      <span className="text-sm text-[#66685c]">Videos Processed</span>
                    </div>
                    <span className="text-[#141611] font-extrabold">{user?.videos_processed ?? 0}</span>
                  </div>
                  <div className="h-px bg-[#141611]/10" />
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#f1ede1] flex items-center justify-center">
                        <Scissors className="w-4 h-4 text-[#4d7c0f]" />
                      </div>
                      <span className="text-sm text-[#66685c]">Clips Generated</span>
                    </div>
                    <span className="text-[#141611] font-extrabold">{user?.clips_generated ?? 0}</span>
                  </div>
                  <div className="h-px bg-[#141611]/10" />
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#f1ede1] flex items-center justify-center">
                        <Calendar className="w-4 h-4 text-[#4d7c0f]" />
                      </div>
                      <span className="text-sm text-[#66685c]">Member Since</span>
                    </div>
                    <span className="text-[#141611] font-bold text-xs">{formatDate(user?.created_at)}</span>
                  </div>
                </div>
              </div>

              <div className="cf-dark-card rounded-3xl p-6 text-white">
                <h2 className="text-base font-bold mb-4">Current Plan</h2>
                <div className="bg-white/8 border border-white/10 rounded-2xl p-4 mb-4">
                  <div className="flex items-center gap-2 mb-1">
                    <Crown className="w-5 h-5 text-[#d4fa4a]" />
                    <span className="font-bold capitalize">{user?.plan || 'Free'} Plan</span>
                  </div>
                  <p className="text-sm text-[#aeb2a4]">{creditsLeft} credits remaining</p>
                  {creditInfo && (
                    <p className="text-xs text-[#8f9286] mt-1">
                      Monthly uploads: {creditInfo.monthly_uploads_used} /{' '}
                      {creditInfo.monthly_uploads_limit < 0 ? '∞' : creditInfo.monthly_uploads_limit}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => router.push('/pricing')}
                  className="w-full px-4 py-2.5 rounded-full cf-lime-btn font-bold text-xs"
                >
                  {user?.plan?.toLowerCase() === 'free' ? 'Upgrade Plan' : 'Manage Plan'}
                </button>
              </div>
            </div>
          </div>

          {showDeleteModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
              <div className="cf-card rounded-3xl p-8 max-w-md w-full">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-12 h-12 rounded-full bg-rose-500/15 flex items-center justify-center">
                    <AlertTriangle className="w-6 h-6 text-rose-600" />
                  </div>
                  <div>
                    <h3 className="text-lg font-extrabold text-[#141611]">Delete Account</h3>
                    <p className="text-xs text-[#66685c]">This action cannot be undone</p>
                  </div>
                </div>
                <p className="text-[#5a5c50] text-sm mb-4">
                  Type <span className="text-rose-600 font-mono font-bold">DELETE</span> to confirm permanent removal.
                </p>
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="Type DELETE to confirm"
                  className="w-full px-4 py-3 bg-white border border-rose-500/30 rounded-2xl text-sm text-[#141611] mb-5"
                />
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowDeleteModal(false);
                      setDeleteConfirmText('');
                    }}
                    className="flex-1 px-4 py-2.5 bg-[#f1ede1] text-[#141611] rounded-full text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleDeleteAccount}
                    disabled={deleteConfirmText !== 'DELETE' || deleting}
                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-full text-xs font-bold disabled:opacity-50"
                  >
                    {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    {deleting ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
