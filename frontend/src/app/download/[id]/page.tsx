'use client';

import { useEffect, useState, Suspense } from 'react';
import { useRouter, useParams } from 'next/navigation';
import {
  Download,
  ArrowLeft,
  Check,
  Clock,
  Tag,
  BarChart3,
  Film,
  Scissors,
  Loader2,
  AlertTriangle,
  Pencil,
  Share2,
  Captions,
  Maximize,
  Play,
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import api, { getMediaUrl } from '@/lib/api';
import StatusBadge from '@/components/StatusBadge';
import CategoryBadge from '@/components/CategoryBadge';
import type { Clip } from '@/types';

function DownloadContent() {
  const router = useRouter();
  const params = useParams();
  const clipId = params.id as string;

  const [clip, setClip] = useState<Clip | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [mediaBust, setMediaBust] = useState<number>(() => Date.now());

  useEffect(() => {
    const fetchClip = async () => {
      try {
        const { data } = await api.get<Clip>(`/clips/${clipId}`);
        setClip(data);
        setMediaBust(Date.now());
      } catch (err: any) {
        setError(err?.response?.data?.detail || 'Failed to load clip');
      } finally {
        setLoading(false);
      }
    };
    if (clipId) fetchClip();
  }, [clipId]);

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatTimestamp = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleDownload = async () => {
    if (!clip?.video_url) return;
    setDownloading(true);
    const fullUrl = getMediaUrl(clip.video_url);
    const freshUrl = `${fullUrl}${fullUrl.includes('?') ? '&' : '?'}v=${Date.now()}`;
    try {
      const response = await fetch(freshUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error('Download failed');
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(clip.title || 'clip').replace(/[^a-zA-Z0-9_-]/g, '_')}.mp4`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch {
      window.open(fullUrl, '_blank');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyLink = async () => {
    const shareUrl = window.location.href;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textArea = document.createElement('textarea');
      textArea.value = shareUrl;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-[#3f7a0b]';
    if (score >= 60) return 'text-[#65a30d]';
    if (score >= 40) return 'text-amber-600';
    return 'text-rose-600';
  };

  const getScoreBarColor = (score: number) => {
    if (score >= 80) return 'from-[#84cc16] to-[#4d7c0f]';
    if (score >= 60) return 'from-[#a3e635] to-[#65a30d]';
    if (score >= 40) return 'from-amber-400 to-amber-600';
    return 'from-rose-500 to-orange-500';
  };

  if (loading) {
    return (
      <div className="cf-app-shell items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-white">
          <Loader2 className="w-8 h-8 text-[#d4fa4a] animate-spin" />
          <p className="text-gray-300">Loading clip...</p>
        </div>
      </div>
    );
  }

  if (error || !clip) {
    return (
      <div className="cf-app-shell items-center justify-center p-4">
        <div className="cf-card rounded-3xl p-8 max-w-md text-center">
          <AlertTriangle className="w-12 h-12 text-rose-500 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-[#141611] mb-2">Clip Not Found</h2>
          <p className="text-[#66685c] mb-6">{error || 'The requested clip could not be found.'}</p>
          <button
            onClick={() => router.push('/dashboard')}
            className="px-6 py-2.5 rounded-full cf-lime-btn font-bold text-sm"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="cf-app-shell">
      <Sidebar />
      <main className="cf-main-canvas overflow-y-auto px-4 sm:px-6 lg:px-10 py-8 pl-16 lg:pl-10">
        <div className="max-w-5xl mx-auto">
          {/* Navigation */}
          <div className="flex items-center justify-between mb-8">
            <button
              onClick={() => router.back()}
              className="flex items-center gap-2 text-[#5a5c50] hover:text-[#141611] transition-colors text-sm font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Clips
            </button>
            <button
              onClick={() => router.push(`/editor/${clip.id}`)}
              className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#141611] text-[#d4fa4a] hover:bg-[#26291f] transition-colors text-xs font-bold"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit This Clip
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-7">
            {/* Video Preview */}
            <div className="lg:col-span-2">
              <div className="cf-card rounded-3xl overflow-hidden">
                <div className="relative aspect-video bg-[#11120e]">
                  {clip.video_url ? (
                    <video
                      key={mediaBust}
                      src={`${getMediaUrl(clip.video_url)}?v=${mediaBust}`}
                      controls
                      className="w-full h-full object-contain"
                      poster={clip.thumbnail_url ? `${getMediaUrl(clip.thumbnail_url)}?v=${mediaBust}` : undefined}
                    />
                  ) : clip.thumbnail_url ? (
                    <div className="relative w-full h-full">
                      <img
                        src={getMediaUrl(clip.thumbnail_url)}
                        alt={clip.title}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                        <div className="w-16 h-16 rounded-full bg-[#d4fa4a] text-[#11120e] flex items-center justify-center shadow-lg">
                          <Play className="w-7 h-7 fill-current ml-1" />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <div className="text-center">
                        <Film className="w-16 h-16 text-gray-500 mx-auto mb-3" />
                        <p className="text-gray-400 text-sm">
                          {clip.status === 'completed'
                            ? 'Video preview unavailable'
                            : 'Video is still processing...'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Title & Description */}
                <div className="p-6">
                  <div className="flex items-start justify-between gap-4 mb-3">
                    <h1 className="text-2xl font-extrabold text-[#141611] tracking-tight">
                      {clip.title}
                    </h1>
                    <StatusBadge status={clip.status} />
                  </div>
                  {(clip.reasoning || clip.description) && (
                    <p className="text-[#66685c] text-sm leading-relaxed">
                      {clip.reasoning || clip.description}
                    </p>
                  )}
                  {clip.quality_report?.summary && (
                    <p
                      className={`text-xs font-semibold mt-3 ${
                        clip.quality_report.passed ? 'text-[#3f7a0b]' : 'text-amber-700'
                      }`}
                    >
                      Quality Check: {clip.quality_report.summary}
                    </p>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-3 mt-5">
                <button
                  onClick={handleDownload}
                  disabled={!clip.video_url || downloading || clip.status !== 'completed'}
                  className="flex-1 flex items-center justify-center gap-3 px-8 py-4 rounded-full cf-lime-btn font-bold text-base transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {downloading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Download className="w-5 h-5" />
                  )}
                  {downloading ? 'Downloading...' : 'Download Clip (MP4)'}
                </button>

                <button
                  onClick={handleCopyLink}
                  className="flex items-center justify-center gap-2 px-6 py-4 bg-white border border-[#141611]/10 hover:bg-[#f1ede1] text-[#141611] rounded-full font-semibold transition-all shadow-sm"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-[#4d7c0f]" />
                      <span className="text-[#4d7c0f]">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-4 h-4" />
                      Copy Link
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Sidebar Details */}
            <div className="space-y-5">
              <div className="cf-card rounded-3xl p-6">
                <h2 className="text-base font-bold text-[#141611] mb-4">Clip Details</h2>
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[#66685c] text-sm">
                      <Tag className="w-4 h-4" /> Category
                    </div>
                    <CategoryBadge category={clip.category} />
                  </div>

                  <div className="h-px bg-[#141611]/8" />

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[#66685c] text-sm">
                      <Clock className="w-4 h-4" /> Duration
                    </div>
                    <span className="text-[#141611] font-bold text-sm">
                      {formatDuration(clip.duration)}
                    </span>
                  </div>

                  <div className="h-px bg-[#141611]/8" />

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[#66685c] text-sm">
                      <Scissors className="w-4 h-4" /> Time Range
                    </div>
                    <span className="text-[#141611] font-semibold text-sm font-mono">
                      {formatTimestamp(clip.start_time)}–{formatTimestamp(clip.end_time)}
                    </span>
                  </div>

                  <div className="h-px bg-[#141611]/8" />

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[#66685c] text-sm">
                      <Film className="w-4 h-4" /> Preset
                    </div>
                    <span className="text-[#141611] font-semibold text-sm capitalize">{clip.preset}</span>
                  </div>

                  <div className="h-px bg-[#141611]/8" />

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[#66685c] text-sm">
                      <Maximize className="w-4 h-4" /> Aspect Ratio
                    </div>
                    <span className="text-[#141611] font-bold text-sm">{clip.aspect_ratio}</span>
                  </div>

                  <div className="h-px bg-[#141611]/8" />

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[#66685c] text-sm">
                      <Captions className="w-4 h-4" /> Captions
                    </div>
                    <span
                      className={`text-sm font-bold ${
                        clip.has_captions ? 'text-[#3f7a0b]' : 'text-[#7c7f72]'
                      }`}
                    >
                      {clip.has_captions ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="cf-card rounded-3xl p-6">
                <h2 className="text-base font-bold text-[#141611] mb-4 flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-[#65a30d]" />
                  Engagement Score
                </h2>
                <div className="text-center mb-4">
                  <span className={`text-5xl font-extrabold ${getScoreColor(clip.engagement_score)}`}>
                    {clip.engagement_score}
                  </span>
                  <span className="text-[#7c7f72] text-lg">/100</span>
                </div>
                <div className="w-full h-3 bg-[#f1ede1] rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${getScoreBarColor(
                      clip.engagement_score
                    )} transition-all duration-500`}
                    style={{ width: `${clip.engagement_score}%` }}
                  />
                </div>
                <p className="text-xs text-[#66685c] mt-3 text-center">
                  {clip.engagement_score >= 80
                    ? 'Excellent potential for engagement'
                    : clip.engagement_score >= 60
                    ? 'Good engagement potential'
                    : clip.engagement_score >= 40
                    ? 'Moderate engagement potential'
                    : 'Lower engagement potential'}
                </p>
              </div>

              <div className="cf-card rounded-3xl p-6">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-[#66685c]">Created</span>
                  <span className="text-sm font-semibold text-[#141611]">
                    {new Date(clip.created_at).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function DownloadPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#11120e] flex items-center justify-center text-gray-300">
          Loading download...
        </div>
      }
    >
      <DownloadContent />
    </Suspense>
  );
}
