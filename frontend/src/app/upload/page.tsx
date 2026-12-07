'use client';

import { useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Upload,
  FileVideo,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  HardDrive,
  Link,
  Sliders,
  Captions,
  Sparkles,
  Volume2,
  Scissors,
  Trash2,
} from 'lucide-react';
import api from '@/lib/api';
import {
  ASPECT_RATIO_OPTIONS,
  CAPTION_STYLE_OPTIONS,
  FONT_SIZE_PRESETS,
  SUBTITLE_FONTS,
  SUBTITLE_LANGUAGES,
  getSubtitlePreviewStyle,
} from '@/lib/subtitleStyles';
import type { Project, AspectRatio, EditingPreset, CaptionTemplate, SubtitleFont, ExportPreset } from '@/types';
import { YouTubeIcon } from '@/components/Icons';
import Sidebar from '@/components/Sidebar';

const ACCEPTED_TYPES = ['.mp4', '.mov', '.avi', '.mkv', '.webm', '.flv'];
const ACCEPTED_MIME = [
  'video/mp4',
  'video/quicktime',
  'video/x-msvideo',
  'video/x-matroska',
  'video/webm',
  'video/x-flv',
];
const MAX_SIZE = 4096 * 1024 * 1024; // Matches backend MAX_UPLOAD_SIZE_MB=4096 (4 GB)

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function extractYouTubeId(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?(?:.*&)?v=)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

function isLiveUrlHint(url: string): boolean {
  const u = (url || '').trim().toLowerCase();
  if (!u) return false;
  return (
    u.includes('.m3u8') ||
    u.startsWith('rtmp://') ||
    u.startsWith('rtmps://') ||
    u.startsWith('srt://') ||
    u.includes('/live/') ||
    u.includes('twitch.tv/') ||
    u.includes('kick.com/') ||
    u.includes('live=1')
  );
}

function isSupportedStreamUrl(url: string): boolean {
  const u = (url || '').trim().toLowerCase();
  return u.startsWith('http://') || u.startsWith('https://') || u.startsWith('rtmp://') || u.startsWith('rtmps://') || u.startsWith('srt://');
}

export default function UploadPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [fileTitle, setFileTitle] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [fileError, setFileError] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [maxDurationMinutes, setMaxDurationMinutes] = useState(300);
  const [forceLiveMode, setForceLiveMode] = useState(false);
  const [isSubmittingYt, setIsSubmittingYt] = useState(false);
  const [ytError, setYtError] = useState('');

  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [preset, setPreset] = useState<EditingPreset>('podcast');
  const [captionTemplate, setCaptionTemplate] = useState<CaptionTemplate>('karaoke');
  const [subtitleFontSize, setSubtitleFontSize] = useState(44);
  const [subtitleFont, setSubtitleFont] = useState<SubtitleFont>('auto');
  const [subtitleLanguage, setSubtitleLanguage] = useState('en');
  const [maxClips, setMaxClips] = useState(5);
  const [exportPreset, setExportPreset] = useState<ExportPreset>('custom');
  const [preRoll, setPreRoll] = useState(0.2);
  const [postRoll, setPostRoll] = useState(0.35);
  const [backgroundMusic, setBackgroundMusic] = useState(false);
  const [addCaptions, setAddCaptions] = useState(true);
  const [addZoom, setAddZoom] = useState(true);
  const [normalizeAudio, setNormalizeAudio] = useState(true);
  const [removeSilence, setRemoveSilence] = useState(false);
  const [deleteSourceAfterClipping, setDeleteSourceAfterClipping] = useState(false);

  const detectedVideoId = youtubeUrl ? extractYouTubeId(youtubeUrl) : null;
  const detectedLiveUrl = youtubeUrl ? isLiveUrlHint(youtubeUrl) : false;
  const isLiveSubmission = forceLiveMode || detectedLiveUrl;
  const isValidUrlSubmission = Boolean(detectedVideoId) || (isLiveSubmission && isSupportedStreamUrl(youtubeUrl));
  const captionPreview = getSubtitlePreviewStyle(captionTemplate, subtitleFont, subtitleFontSize, 0.45);

  const generationPrefs = () => ({
    aspect_ratio: aspectRatio,
    preset,
    caption_template: captionTemplate,
    subtitle_font_size: subtitleFontSize,
    subtitle_font: subtitleFont,
    subtitle_language: subtitleLanguage,
    max_clips: maxClips,
    export_preset: exportPreset,
    pre_roll_seconds: preRoll,
    post_roll_seconds: postRoll,
    background_music: backgroundMusic,
    add_captions: addCaptions,
    add_zoom: addZoom,
    normalize_audio: normalizeAudio,
    remove_silence: removeSilence,
    delete_source_after_clipping: deleteSourceAfterClipping,
  });

  const saveGenerationPrefs = (projectId: string) => {
    try {
      sessionStorage.setItem(
        `clipforge_gen_config_${projectId}`,
        JSON.stringify({ project_id: projectId, ...generationPrefs() })
      );
    } catch {
      // Storage may be disabled by the browser.
    }
  };

  const validateFile = useCallback((f: File): string | null => {
    if (!ACCEPTED_MIME.includes(f.type) && !ACCEPTED_TYPES.some((ext) => f.name.toLowerCase().endsWith(ext))) {
      return `Unsupported format. Accepted: ${ACCEPTED_TYPES.join(', ')}`;
    }
    if (f.size > MAX_SIZE) {
      return `File too large. Maximum size is ${formatBytes(MAX_SIZE)}.`;
    }
    return null;
  }, []);

  const handleFileSelect = useCallback(
    (f: File) => {
      setFileError('');
      const err = validateFile(f);
      if (err) {
        setFileError(err);
        return;
      }
      setFile(f);
      if (!fileTitle) {
        setFileTitle(f.name.replace(/\.[^.]+$/, ''));
      }
    },
    [validateFile, fileTitle]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const dropped = e.dataTransfer.files[0];
      if (dropped) handleFileSelect(dropped);
    },
    [handleFileSelect]
  );

  const handleUpload = async () => {
    if (!file) return;
    setIsUploading(true);
    setUploadProgress(0);
    setFileError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      if (fileTitle) formData.append('title', fileTitle);

      const { data } = await api.post<Project & { project_id?: string }>('/projects/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total) {
            const pct = Math.round((progressEvent.loaded * 100) / progressEvent.total);
            setUploadProgress(pct);
          }
        },
      });
      const pid = data.project_id || data.id;
      saveGenerationPrefs(pid);
      router.push(`/processing/${pid}`);
    } catch (err: any) {
      const msg = err?.response?.data?.detail || (err instanceof Error ? err.message : 'Upload failed. Please try again.');
      setFileError(msg);
      setIsUploading(false);
    }
  };

  const handleYouTubeSubmit = async () => {
    if (!isValidUrlSubmission) {
      setYtError('Please enter a valid YouTube or live stream URL (YouTube, HLS .m3u8, Twitch, RTMP).');
      return;
    }
    setIsSubmittingYt(true);
    setYtError('');
    try {
      const { data } = await api.post<Project & { project_id?: string }>('/projects/youtube', {
        url: youtubeUrl,
        title: youtubeTitle || undefined,
        max_duration_minutes: isLiveSubmission ? maxDurationMinutes : undefined,
        is_live: isLiveSubmission,
        subtitle_language: subtitleLanguage,
        generation: isLiveSubmission ? undefined : generationPrefs(),
      });
      const pid = data.project_id || data.id;
      saveGenerationPrefs(pid);
      router.push(`/processing/${pid}`);
    } catch (err: any) {
      const msg = err?.response?.data?.detail || (err instanceof Error ? err.message : 'Failed to process stream URL.');
      setYtError(msg);
      setIsSubmittingYt(false);
    }
  };

  return (
    <div className="cf-app-shell">
      <Sidebar />
      <main className="cf-main-canvas overflow-y-auto px-6 py-7 pl-16 lg:px-10 lg:py-8">
        <div className="mx-auto max-w-7xl space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141611] text-[#d4fa4a] text-[11px] font-bold mb-2">
                <Sparkles className="w-3 h-3" />
                AI Clipping Studio
              </span>
              <h1 className="text-3xl font-extrabold tracking-tight text-[#141611]">
                Create Viral Clips
              </h1>
              <p className="mt-1 text-sm text-[#66685c]">
                Upload a video file or paste a YouTube URL (up to 5 hours) to auto-detect highlights and render shorts
              </p>
            </div>
          </div>

          {/* AI & Editing Preferences Card */}
          <div className="cf-card rounded-3xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#141611] text-[#d4fa4a] flex items-center justify-center">
                  <Sliders className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-[#141611]">Smart Clipping &amp; Render Settings</h2>
              </div>

              {/* Explicit Subtitle ON / OFF Button */}
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-semibold text-[#5a5c50] flex items-center gap-1.5">
                  <Captions className="w-4 h-4 text-[#4d7c0f]" />
                  Subtitles
                </span>
                <div className="inline-flex rounded-full border border-[#141611]/10 bg-[#f1ede1] p-1">
                  <button
                    type="button"
                    onClick={() => setAddCaptions(true)}
                    className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all ${addCaptions
                      ? 'bg-[#141611] text-[#d4fa4a] shadow-sm'
                      : 'text-[#66685c] hover:text-[#141611]'
                      }`}
                  >
                    ON
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddCaptions(false)}
                    className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all ${!addCaptions
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-[#66685c] hover:text-[#141611]'
                      }`}
                  >
                    OFF
                  </button>
                </div>
              </div>
            </div>

            {/* Aspect Ratio Selector Buttons */}
            <div>
              <label className="block text-xs font-semibold text-[#5a5c50] mb-2">
                Render Aspect Ratio (9:16 Vertical vs 16:9 Landscape)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {ASPECT_RATIO_OPTIONS.map((ar) => (
                  <button
                    key={ar.id}
                    type="button"
                    onClick={() => setAspectRatio(ar.id)}
                    className={`p-3.5 rounded-2xl border text-left transition-all flex items-center justify-between ${aspectRatio === ar.id
                      ? 'bg-[#141611] border-[#141611] text-white shadow-md'
                      : 'bg-[#f7f4ec] border-[#141611]/10 text-[#141611] hover:border-[#84cc16]'
                      }`}
                  >
                    <div>
                      <p className="text-xs font-bold">{ar.name}</p>
                      <p className={`text-[11px] ${aspectRatio === ar.id ? 'text-[#a5a99b]' : 'text-[#66685c]'}`}>
                        {ar.desc}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full ${aspectRatio === ar.id ? 'bg-[#d4fa4a] text-[#141611]' : 'bg-white text-[#525449]'
                        }`}
                    >
                      {ar.id}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Editing Preset</label>
                <select
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as EditingPreset)}
                  className="w-full rounded-2xl border border-[#141611]/10 bg-white px-3.5 py-2.5 text-sm text-[#141611] outline-none focus:border-[#84cc16]"
                >
                  <option value="podcast">Podcast &amp; Conversation</option>
                  <option value="cinematic">Cinematic Contrast</option>
                  <option value="motivational">Motivational Drama</option>
                  <option value="gaming">Gaming High-Energy</option>
                  <option value="funny">Comedy &amp; Reactions</option>
                  <option value="educational">Educational Crisp</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Subtitle Text Style</label>
                <select
                  value={captionTemplate}
                  disabled={!addCaptions}
                  onChange={(e) => setCaptionTemplate(e.target.value as CaptionTemplate)}
                  className="w-full rounded-2xl border border-[#141611]/10 bg-white px-3.5 py-2.5 text-sm text-[#141611] outline-none focus:border-[#84cc16] disabled:opacity-45"
                >
                  {CAPTION_STYLE_OPTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Subtitle Font Family</label>
                <select
                  value={subtitleFont}
                  disabled={!addCaptions}
                  onChange={(e) => setSubtitleFont(e.target.value as SubtitleFont)}
                  className="w-full rounded-2xl border border-[#141611]/10 bg-white px-3.5 py-2.5 text-sm text-[#141611] outline-none focus:border-[#84cc16] disabled:opacity-45"
                >
                  {SUBTITLE_FONTS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Subtitle Language</label>
                <select
                  value={subtitleLanguage}
                  disabled={!addCaptions}
                  onChange={(e) => setSubtitleLanguage(e.target.value)}
                  className="w-full rounded-2xl border border-[#141611]/10 bg-white px-3.5 py-2.5 text-sm text-[#141611] outline-none focus:border-[#84cc16] disabled:opacity-45"
                >
                  {SUBTITLE_LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5a5c50] mb-1.5">Target Clips (plan limit)</label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={maxClips}
                  onChange={(e) => setMaxClips(Math.max(1, Math.min(15, parseInt(e.target.value || '5', 10))))}
                  className="w-full rounded-2xl border border-[#141611]/10 bg-white px-3.5 py-2.5 text-sm text-[#141611] outline-none focus:border-[#84cc16]"
                />
              </div>
            </div>

            {/* Subtitle Font Size & Live Style Preview */}
            {addCaptions && (
              <div className="rounded-2xl cf-subcard p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#141611]">
                      Subtitle Font Size: <span className="text-[#4d7c0f] font-extrabold">{subtitleFontSize}px</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      {FONT_SIZE_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setSubtitleFontSize(p.size)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${subtitleFontSize === p.size
                            ? 'bg-[#141611] text-[#d4fa4a]'
                            : 'bg-white border border-[#141611]/10 text-[#525449] hover:text-[#141611]'
                            }`}
                        >
                          {p.label} ({p.size})
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={24}
                    max={80}
                    step={2}
                    value={subtitleFontSize}
                    onChange={(e) => setSubtitleFontSize(Number(e.target.value))}
                    className="w-full accent-[#65a30d] cursor-pointer"
                  />
                </div>

                <div className="lg:w-80 rounded-2xl bg-[#141611] px-4 py-3 text-center flex items-center justify-center min-h-[64px]">
                  <span style={captionPreview.container}>
                    <span style={captionPreview.base}>This clip is </span>
                    <span style={captionPreview.active}>actually insane</span>
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="text-xs font-semibold text-[#5a5c50]">
                Export format
                <select
                  value={exportPreset}
                  onChange={(event) => {
                    const next = event.target.value as ExportPreset;
                    setExportPreset(next);
                    if (next !== 'custom') setAspectRatio('9:16');
                  }}
                  className="mt-1 block w-full rounded-xl border border-[#141611]/10 bg-white px-3 py-2"
                >
                  <option value="custom">Custom</option>
                  <option value="youtube_shorts">YouTube Shorts · 1080 × 1920 (HD plan)</option>
                  <option value="instagram_reels">Instagram Reels · 1080 × 1920 (HD plan)</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-[#5a5c50]">
                Pre-roll (seconds)
                <input type="number" min={0} max={3} step={0.05} value={preRoll}
                  onChange={(event) => setPreRoll(Math.max(0, Math.min(3, Number(event.target.value))))}
                  className="mt-1 block w-full rounded-xl border border-[#141611]/10 bg-white px-3 py-2" />
              </label>
              <label className="text-xs font-semibold text-[#5a5c50]">
                Post-roll (seconds)
                <input type="number" min={0} max={3} step={0.05} value={postRoll}
                  onChange={(event) => setPostRoll(Math.max(0, Math.min(3, Number(event.target.value))))}
                  className="mt-1 block w-full rounded-xl border border-[#141611]/10 bg-white px-3 py-2" />
              </label>
            </div>

            <div className="flex flex-wrap gap-5 pt-3 border-t border-[#141611]/10 text-xs font-medium text-[#3c3f34]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={addZoom} onChange={(e) => setAddZoom(e.target.checked)} className="accent-[#65a30d] w-4 h-4" />
                <Sparkles className="w-3.5 h-3.5 text-[#4d7c0f]" />
                Dynamic Motion Zoom
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={normalizeAudio} onChange={(e) => setNormalizeAudio(e.target.checked)} className="accent-[#65a30d] w-4 h-4" />
                <Volume2 className="w-3.5 h-3.5 text-[#4d7c0f]" />
                Audio Loudness Normalization
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer" title="Requires an audio file configured on the server">
                <input type="checkbox" checked={backgroundMusic} onChange={(event) => setBackgroundMusic(event.target.checked)} className="accent-[#65a30d]" />
                Background music
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={removeSilence} onChange={(e) => setRemoveSilence(e.target.checked)} className="accent-[#65a30d] w-4 h-4" />
                <Scissors className="w-3.5 h-3.5 text-amber-600" />
                Tighten Long Silences
              </label>
              <label
                className="inline-flex items-center gap-2 cursor-pointer"
                title="Remove uploads/<project_id>/ after rendering finishes while keeping finished clips in outputs/"
              >
                <input
                  type="checkbox"
                  checked={deleteSourceAfterClipping}
                  onChange={(e) => setDeleteSourceAfterClipping(e.target.checked)}
                  className="accent-rose-600 w-4 h-4"
                />
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>Delete source after clipping</span>
                <span className="text-[11px] text-[#66685c] font-normal">(keep finished clips only)</span>
              </label>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* ── File Upload Card ── */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="cf-card rounded-3xl p-7"
            >
              <div className="mb-5 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#d4fa4a] text-[#141611]">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xl font-extrabold tracking-tight text-[#141611]">
                    File Upload
                  </h2>
                  <p className="text-xs text-[#66685c]">MP4, MOV, AVI, MKV, WebM, FLV · Up to 5 hours</p>
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`relative cursor-pointer rounded-2xl border-2 border-dashed p-9 text-center transition-all duration-300 ${isDragging
                  ? 'border-[#84cc16] bg-[#d4fa4a]/15'
                  : file
                    ? 'border-[#65a30d] bg-[#d4fa4a]/10'
                    : 'border-[#141611]/15 bg-[#f7f4ec] hover:border-[#84cc16]'
                  }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_TYPES.join(',')}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileSelect(f);
                  }}
                />

                <AnimatePresence mode="wait">
                  {file ? (
                    <motion.div
                      key="file-info"
                      initial={{ opacity: 0, scale: 0.94 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.94 }}
                      className="flex flex-col items-center gap-3"
                    >
                      <FileVideo className="h-12 w-12 text-[#4d7c0f]" />
                      <div>
                        <p className="font-bold text-[#141611]">{file.name}</p>
                        <p className="mt-1 text-xs text-[#66685c]">
                          {formatBytes(file.size)} · {file.type || 'video'}
                        </p>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setFile(null);
                          setUploadProgress(0);
                          setFileError('');
                        }}
                        className="mt-1 flex items-center gap-1 text-xs font-semibold text-[#66685c] hover:text-rose-600"
                      >
                        <X className="h-4 w-4" /> Remove
                      </button>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="dropzone"
                      initial={{ opacity: 0, scale: 0.94 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.94 }}
                      className="flex flex-col items-center gap-3"
                    >
                      <div className="rounded-full bg-[#141611] text-[#d4fa4a] p-4 shadow-md">
                        <Upload className="h-7 w-7" />
                      </div>
                      <div>
                        <p className="font-bold text-[#141611]">Drag &amp; drop your video here</p>
                        <p className="mt-1 text-xs text-[#66685c]">
                          or click to browse · Max 4 GB (up to 5 hours)
                        </p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <AnimatePresence>
                {fileError && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mt-4 flex items-center gap-2 rounded-2xl bg-rose-500/10 border border-rose-500/20 px-4 py-3 text-sm text-rose-700"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {fileError}
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="mt-5">
                <label className="mb-1.5 block text-xs font-semibold text-[#5a5c50]">
                  Project Title
                </label>
                <input
                  type="text"
                  value={fileTitle}
                  onChange={(e) => setFileTitle(e.target.value)}
                  placeholder="Enter a title for your project"
                  className="w-full rounded-2xl border border-[#141611]/10 bg-white px-4 py-3 text-sm text-[#141611] placeholder-[#8f9184] outline-none focus:border-[#84cc16]"
                />
              </div>

              <AnimatePresence>
                {isUploading && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mt-5"
                  >
                    <div className="mb-2 flex justify-between text-xs font-semibold">
                      <span className="text-[#66685c]">Uploading video...</span>
                      <span className="text-[#4d7c0f]">{uploadProgress}%</span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-[#e5e0d0]">
                      <motion.div
                        className="h-full rounded-full bg-[#84cc16]"
                        initial={{ width: 0 }}
                        animate={{ width: `${uploadProgress}%` }}
                        transition={{ duration: 0.25 }}
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                onClick={handleUpload}
                disabled={!file || isUploading}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-full cf-lime-btn px-6 py-3.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <ArrowRight className="h-4 w-4" />
                    Start Processing
                  </>
                )}
              </button>
            </motion.div>

            {/* ── YouTube URL Card ── */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.08 }}
              className="cf-card rounded-3xl p-7"
            >
              <div className="mb-5 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#141611] text-[#ff4f4f]">
                  <YouTubeIcon className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xl font-extrabold tracking-tight text-[#141611]">
                    YouTube URL
                  </h2>
                  <p className="text-xs text-[#66685c]">
                    Paste a public YouTube link (up to 5 hours) you are authorized to clip
                  </p>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#5a5c50]">Video URL</label>
                <div className="relative">
                  <Link className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7c7f72]" />
                  <input
                    type="url"
                    value={youtubeUrl}
                    onChange={(e) => {
                      setYoutubeUrl(e.target.value);
                      setYtError('');
                    }}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full rounded-2xl border border-[#141611]/10 bg-white py-3 pl-11 pr-4 text-sm text-[#141611] placeholder-[#8f9184] outline-none focus:border-[#84cc16]"
                  />
                </div>
              </div>

              <AnimatePresence>
                {youtubeUrl && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mt-3 space-y-2"
                  >
                    {isLiveSubmission && isSupportedStreamUrl(youtubeUrl) ? (
                      <div className="flex items-center gap-2 rounded-2xl bg-[#141611] text-[#d4fa4a] px-4 py-2.5 text-xs font-semibold">
                        <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                        Live Stream Priority Rolling Capture Enabled
                      </div>
                    ) : null}
                    {detectedVideoId ? (
                      <div className="flex items-center gap-2 rounded-2xl bg-[#d4fa4a]/30 border border-[#84cc16]/40 px-4 py-2.5 text-xs font-semibold text-[#233600]">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4d7c0f]" />
                        Video ID detected:{' '}
                        <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs">
                          {detectedVideoId}
                        </code>
                      </div>
                    ) : !isLiveSubmission ? (
                      <div className="flex items-center gap-2 rounded-2xl bg-amber-500/15 border border-amber-500/25 px-4 py-2.5 text-xs font-medium text-amber-800">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        Could not detect a YouTube ID (or enable Live Stream mode below for .m3u8/RTMP/Twitch)
                      </div>
                    ) : null}
                  </motion.div>
                )}
              </AnimatePresence>

              <label className="mt-4 flex items-center gap-2.5 text-xs font-semibold text-[#45473c] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={forceLiveMode || detectedLiveUrl}
                  onChange={(e) => setForceLiveMode(e.target.checked)}
                  className="rounded border-[#141611]/25 accent-[#65a30d] w-4 h-4"
                />
                Process as Live Stream (rolling 35s windows with boundary overlap &amp; instant clip delivery)
              </label>

              <div className="mt-5">
                <label className="mb-1.5 block text-xs font-semibold text-[#5a5c50]">
                  Project Title (optional)
                </label>
                <input
                  type="text"
                  value={youtubeTitle}
                  onChange={(e) => setYoutubeTitle(e.target.value)}
                  placeholder="Custom title for the project"
                  className="w-full rounded-2xl border border-[#141611]/10 bg-white px-4 py-3 text-sm text-[#141611] placeholder-[#8f9184] outline-none focus:border-[#84cc16]"
                />
              </div>

              <div className="mt-4">
                <label className="mb-1.5 block text-xs font-semibold text-[#5a5c50]">
                  Max Import Video Length
                </label>
                <select
                  value={maxDurationMinutes}
                  onChange={(e) => setMaxDurationMinutes(Number(e.target.value))}
                  className="w-full rounded-2xl border border-[#141611]/10 bg-white px-4 py-3 text-sm text-[#141611] outline-none focus:border-[#84cc16]"
                >
                  <option value={60}>Up to 1 hour (60 min)</option>
                  <option value={120}>Up to 2 hours (120 min)</option>
                  <option value={180}>Up to 3 hours (180 min)</option>
                  <option value={300}>Up to 5 hours (300 min)</option>
                </select>
              </div>

              <AnimatePresence>
                {detectedVideoId && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    className="mt-5 overflow-hidden rounded-2xl border border-[#141611]/10"
                  >
                    <img
                      src={`https://img.youtube.com/vi/${detectedVideoId}/mqdefault.jpg`}
                      alt="Video thumbnail"
                      className="w-full object-cover"
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence>
                {ytError && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mt-4 flex items-center gap-2 rounded-2xl bg-rose-500/10 border border-rose-500/20 px-4 py-3 text-sm text-rose-700"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {ytError}
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                onClick={handleYouTubeSubmit}
                disabled={!isValidUrlSubmission || isSubmittingYt}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[#141611] hover:bg-[#26291f] px-6 py-3.5 text-sm font-bold text-[#d4fa4a] transition-all disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSubmittingYt ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Starting...
                  </>
                ) : (
                  <>
                    <YouTubeIcon className="h-4 w-4 text-[#ff4f4f]" />
                    {isLiveSubmission ? 'Start Live Stream Clipping' : 'Analyze YouTube Video'}
                  </>
                )}
              </button>
            </motion.div>
          </div>
        </div>
      </main>
    </div>
  );
}
