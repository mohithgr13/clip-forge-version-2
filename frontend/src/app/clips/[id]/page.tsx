'use client';

import { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Sparkles,
  Scissors,
  Download,
  Sliders,
  Play,
  Film,
  ArrowLeft,
  RefreshCw,
  Clock,
  X,
  ShieldCheck,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import CategoryBadge from '@/components/CategoryBadge';
import api, { deleteClip, getMediaUrl } from '@/lib/api';
import type { Clip, ClipCategory } from '@/types';

const CATEGORIES: { label: string; value: string }[] = [
  { label: 'All Clips', value: 'all' },
  { label: 'Hooks', value: 'hook' },
  { label: 'Thrilling', value: 'thrilling' },
  { label: 'Surprising', value: 'surprising' },
  { label: 'Funny', value: 'funny' },
  { label: 'Emotional', value: 'emotional' },
  { label: 'Powerful', value: 'powerful' },
  { label: 'Informative', value: 'informative' },
];

function ClipsContent() {
  const params = useParams();
  const projectId = params.id as string;

  const [clips, setClips] = useState<Clip[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [sortBy, setSortBy] = useState<'score' | 'duration'>('score');
  const [previewClip, setPreviewClip] = useState<Clip | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchClips = async () => {
    try {
      setLoading(true);
      let res;
      try {
        res = await api.get(`/clips/project/${projectId}`);
      } catch {
        res = await api.get(`/projects/${projectId}/clips`);
      }
      const clipList = Array.isArray(res.data)
        ? res.data
        : res.data.clips || [];
      setClips(clipList);
    } catch (err) {
      console.error('Failed to load clips:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClips();
  }, [projectId]);

  const handleDelete = async (clipId: string) => {
    if (!confirm('Delete this clip permanently?')) return;
    setDeletingId(clipId);
    try {
      await deleteClip(clipId);
      setClips((prev) => prev.filter((c) => c.id !== clipId));
      if (previewClip?.id === clipId) setPreviewClip(null);
    } catch (err: any) {
      alert(err?.message || 'Failed to delete clip');
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = clips
    .filter((c) => selectedCategory === 'all' || c.category === selectedCategory)
    .sort((a, b) => {
      if (sortBy === 'score') {
        return (b.engagement_score || 0) - (a.engagement_score || 0);
      }
      return (b.duration || 0) - (a.duration || 0);
    });

  const getScoreBadgeColor = (score: number) => {
    if (score >= 80) return 'text-[#1c2b00] bg-[#d4fa4a] border-[#a7d41c]';
    if (score >= 60) return 'text-white bg-[#141611]/90 border-[#d4fa4a]/40';
    return 'text-amber-950 bg-amber-300 border-amber-400';
  };

  return (
    <div className="cf-app-shell">
      <Sidebar />

      <main className="cf-main-canvas p-6 lg:p-10 pl-16 lg:pl-10 overflow-y-auto">
        <div className="max-w-7xl mx-auto">
          {/* Top Navigation */}
          <div className="flex items-center gap-3 mb-6">
            <Link
              href="/dashboard"
              className="p-2 rounded-full bg-white border border-[#141611]/10 text-[#3c3f34] hover:bg-[#f1ede1] shadow-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <span className="text-xs font-semibold text-[#66685c]">Back to Home</span>
          </div>

          {/* Page Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-bold px-3 py-1 rounded-full bg-[#141611] text-[#d4fa4a]">
                  AI Selected &amp; Quality Checked
                </span>
                <span className="text-xs font-semibold text-[#66685c]">
                  {clips.length} clips ready
                </span>
              </div>
              <h1 className="text-3xl font-extrabold tracking-tight text-[#141611]">
                Generated Shorts &amp; Clips
              </h1>
              <p className="text-[#66685c] text-sm mt-1 max-w-2xl">
                Scored 0–100 across hook strength, emotion, curiosity, story arc, visuals &amp; shareability.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={fetchClips}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-[#141611]/10 text-sm font-semibold text-[#141611] hover:bg-[#f1ede1] shadow-sm transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <Link
                href={`/processing/${projectId}?reanalyze=1`}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full cf-lime-btn text-sm font-bold"
              >
                <Sparkles className="w-4 h-4" />
                Re-analyze
              </Link>
            </div>
          </div>

          {/* Filter and Sort Bar */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8 pb-4 border-b border-[#141611]/10">
            <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-2 sm:pb-0">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.value}
                  onClick={() => setSelectedCategory(cat.value)}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-200 ${
                    selectedCategory === cat.value
                      ? 'bg-[#141611] text-[#d4fa4a] shadow-md'
                      : 'bg-white border border-[#141611]/10 text-[#5a5c50] hover:text-[#141611] hover:bg-[#f1ede1]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto text-xs text-[#66685c]">
              <span className="font-medium">Sort:</span>
              <button
                onClick={() => setSortBy('score')}
                className={`px-3.5 py-1.5 rounded-full font-semibold transition-all ${
                  sortBy === 'score'
                    ? 'bg-[#d4fa4a] text-[#141611] font-bold shadow-sm'
                    : 'bg-white border border-[#141611]/10 text-[#5a5c50]'
                }`}
              >
                Engagement Score
              </button>
              <button
                onClick={() => setSortBy('duration')}
                className={`px-3.5 py-1.5 rounded-full font-semibold transition-all ${
                  sortBy === 'duration'
                    ? 'bg-[#d4fa4a] text-[#141611] font-bold shadow-sm'
                    : 'bg-white border border-[#141611]/10 text-[#5a5c50]'
                }`}
              >
                Duration
              </button>
            </div>
          </div>

          {/* Clips Grid */}
          {loading ? (
            <div className="py-24 text-center">
              <RefreshCw className="w-10 h-10 animate-spin text-[#65a30d] mx-auto mb-4" />
              <p className="text-[#66685c] text-sm">Fetching generated clips...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-20 text-center rounded-3xl cf-card border-dashed p-8">
              <Scissors className="w-12 h-12 text-[#8f9184] mx-auto mb-3" />
              <h3 className="text-lg font-bold text-[#141611] mb-1">No clips found</h3>
              <p className="text-[#66685c] text-sm max-w-md mx-auto mb-6">
                No clips match this filter, or generation is still finalizing.
              </p>
              <button
                onClick={() => setSelectedCategory('all')}
                className="px-5 py-2.5 rounded-full cf-lime-btn text-sm font-bold"
              >
                Show All Clips
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filtered.map((clip, idx) => {
                const qcPassed = clip.quality_report ? clip.quality_report.passed : true;
                return (
                  <div
                    key={clip.id}
                    className="cf-card rounded-3xl hover:border-[#84cc16]/70 transition-all duration-300 flex flex-col justify-between overflow-hidden group shadow-md"
                  >
                    {/* Media Preview Box */}
                    <div className="relative aspect-[9/16] max-h-72 w-full bg-[#141611] flex items-center justify-center overflow-hidden">
                      {clip.video_url ? (
                        <video
                          src={getMediaUrl(clip.video_url)}
                          poster={getMediaUrl(clip.thumbnail_url)}
                          className="w-full h-full object-cover"
                          preload="metadata"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-white/50 p-6 text-center">
                          <Film className="w-10 h-10 mb-2 opacity-60" />
                          <span className="text-xs">{clip.aspect_ratio} Preview</span>
                        </div>
                      )}

                      <button
                        onClick={() => setPreviewClip(clip)}
                        className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                      >
                        <div className="w-12 h-12 rounded-full bg-[#d4fa4a] text-[#141611] flex items-center justify-center shadow-xl transform group-hover:scale-110 transition-transform">
                          <Play className="w-5 h-5 ml-0.5 fill-current" />
                        </div>
                      </button>

                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        <span
                          title="Estimated Engagement Potential (0-100)"
                          className={`text-xs font-extrabold px-2.5 py-1 rounded-full border backdrop-blur-md ${getScoreBadgeColor(
                            clip.engagement_score ?? 0
                          )}`}
                        >
                          {clip.editorial?.score_basis === 'manual_edit' ? 'Manual trim' : clip.editorial?.score_basis === 'visual_only' ? 'Visual candidate' : `Estimate ${clip.engagement_score ?? 0}/100`}
                        </span>
                        {clip.editorial?.review_status && clip.editorial.review_status !== 'pending' && (
                          <span className="rounded-full bg-[#141611]/85 px-2 py-1 text-[11px] font-semibold capitalize text-white">
                            {clip.editorial.review_status}
                          </span>
                        )}
                      </div>

                      <div className="absolute top-3 right-3">
                        {qcPassed ? (
                          <span
                            title={clip.quality_report?.summary || 'Passed pre-delivery quality checks'}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#141611]/85 border border-[#d4fa4a]/40 text-[#d4fa4a] backdrop-blur-md"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            Verified
                          </span>
                        ) : (
                          <span
                            title={clip.quality_report?.summary || 'Quality check warning'}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-950/90 border border-amber-400/50 text-amber-300 backdrop-blur-md"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            Review
                          </span>
                        )}
                      </div>

                      <div className="absolute bottom-3 right-3">
                        <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-black/80 text-white backdrop-blur-md flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#d4fa4a]" />
                          {Math.round(clip.duration || clip.end_time - clip.start_time)}s
                        </span>
                      </div>
                    </div>

                    {/* Content Details */}
                    <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <CategoryBadge category={clip.category as ClipCategory} />
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#f1ede1] text-[#141611]">
                              {clip.aspect_ratio}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                clip.has_captions
                                  ? 'bg-[#d4fa4a]/45 text-[#223500]'
                                  : 'bg-[#f1ede1] text-[#66685c]'
                              }`}
                            >
                              {clip.has_captions
                                ? `Subtitles ON (${clip.subtitle_font_size ?? 44}px)`
                                : 'Subtitles OFF'}
                            </span>
                            <span className="text-xs text-[#66685c]">
                              {Math.round(clip.start_time)}s–{Math.round(clip.end_time)}s
                            </span>
                          </div>
                          <button
                            onClick={() => handleDelete(clip.id)}
                            disabled={deletingId === clip.id}
                            title="Delete clip"
                            className="p-1.5 rounded-lg text-[#85877b] hover:text-rose-600 hover:bg-rose-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <h3 className="font-bold text-base line-clamp-2 text-[#141611] group-hover:text-[#4d7c0f] transition-colors mb-1.5">
                          {clip.title || `Clip #${idx + 1}`}
                        </h3>

                        <p className="text-xs text-[#66685c] line-clamp-2 mb-3">
                          {clip.reasoning || clip.description}
                        </p>

                        {/* 6-Criteria Engagement Breakdown */}
                        <div className="grid grid-cols-3 gap-1.5 p-2.5 rounded-2xl cf-subcard text-[10px]">
                          <div className="flex justify-between">
                            <span className="text-[#6d6f63]">Hook</span>
                            <span className="font-bold text-[#141611]">{(clip.hook_strength ?? 0).toFixed(1)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#6d6f63]">Emotion</span>
                            <span className="font-bold text-[#141611]">{(clip.emotional_intensity ?? 0).toFixed(1)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#6d6f63]">Curiosity</span>
                            <span className="font-bold text-[#141611]">{(clip.curiosity ?? 0).toFixed(1)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#6d6f63]">Story</span>
                            <span className="font-bold text-[#141611]">{(clip.story_completeness ?? 0).toFixed(1)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#6d6f63]">Visual</span>
                            <span className="font-bold text-[#141611]">{(clip.visual_engagement ?? 0).toFixed(1)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#6d6f63]">Share</span>
                            <span className="font-bold text-[#141611]">{(clip.shareability ?? 0).toFixed(1)}</span>
                          </div>
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="pt-3 border-t border-[#141611]/10 grid grid-cols-2 gap-2.5">
                        <Link
                          href={`/editor/${clip.id}`}
                          className="px-3 py-2.5 rounded-full bg-[#141611] hover:bg-[#2a2d22] text-xs font-bold text-center text-white transition-colors flex items-center justify-center gap-1.5"
                        >
                          <Sliders className="w-3.5 h-3.5 text-[#d4fa4a]" />
                          Edit Clip
                        </Link>

                        <Link
                          href={`/download/${clip.id}`}
                          className="px-3 py-2.5 rounded-full cf-lime-btn text-xs font-bold text-center flex items-center justify-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Video Player Modal */}
          {previewClip && (
            <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
              <div
                className={`relative w-full rounded-3xl cf-dark-card text-white overflow-hidden shadow-2xl ${
                  previewClip.aspect_ratio === '16:9' ? 'max-w-3xl' : 'max-w-lg'
                }`}
              >
                <div className="flex items-center justify-between p-4 border-b border-white/10">
                  <h4 className="font-bold text-sm line-clamp-1">{previewClip.title}</h4>
                  <button
                    onClick={() => setPreviewClip(null)}
                    className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div
                  className={`bg-black flex items-center justify-center ${
                    previewClip.aspect_ratio === '16:9'
                      ? 'aspect-video max-h-[65vh]'
                      : previewClip.aspect_ratio === '1:1'
                      ? 'aspect-square max-h-[60vh]'
                      : 'aspect-[9/16] max-h-[60vh]'
                  }`}
                >
                  {previewClip.video_url ? (
                    <video
                      src={getMediaUrl(previewClip.video_url)}
                      controls
                      autoPlay
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="p-8 text-center text-gray-400 text-sm">
                      Video preview unavailable.
                    </div>
                  )}
                </div>

                {previewClip.reasoning && (
                  <div className="px-4 py-3 bg-[#151711] border-t border-white/10 text-xs text-gray-300 space-y-1">
                    <p>
                      <span className="text-[#d4fa4a] font-semibold">Why selected:</span>{' '}
                      {previewClip.reasoning}
                    </p>
                    {previewClip.quality_report?.summary && (
                      <p className="text-emerald-400">QC: {previewClip.quality_report.summary}</p>
                    )}
                  </div>
                )}

                <div className="p-4 flex items-center justify-between border-t border-white/10">
                  <Link
                    href={`/editor/${previewClip.id}`}
                    className="text-xs font-semibold text-[#d4fa4a] hover:underline"
                  >
                    Customize Captions, Framing &amp; Trim
                  </Link>
                  <Link
                    href={`/download/${previewClip.id}`}
                    className="px-4 py-2 rounded-full cf-lime-btn text-xs font-bold"
                  >
                    Download HD
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

export default function ClipsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#11120e] flex items-center justify-center text-gray-300">
          Loading clips...
        </div>
      }
    >
      <ClipsContent />
    </Suspense>
  );
}
