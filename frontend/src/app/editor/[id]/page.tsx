'use client';

import { useEffect, useState, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import {
  ArrowLeft,
  Download,
  Save,
  Sparkles,
  Captions,
  Scissors,
  Check,
  Film,
  Volume2,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Crop,
  ZoomIn,
  Move,
  RotateCcw,
  Play,
  Pause,
  Languages,
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import CategoryBadge from '@/components/CategoryBadge';
import api, { getClipSubtitles, getMediaUrl } from '@/lib/api';
import {
  ASPECT_RATIO_OPTIONS,
  CAPTION_STYLE_OPTIONS,
  FONT_SIZE_PRESETS,
  SUBTITLE_ANIMATION_OPTIONS,
  SUBTITLE_BG_PRESETS,
  SUBTITLE_FONTS,
  SUBTITLE_HIGHLIGHT_SWATCHES,
  SUBTITLE_LANGUAGES,
  SUBTITLE_OUTLINE_OPTIONS,
  SUBTITLE_POSITION_OPTIONS,
  SUBTITLE_TEXT_COLOR_SWATCHES,
  formatSubtitleLangLabel,
  getSubtitlePreviewStyle,
} from '@/lib/subtitleStyles';
import type {
  Clip,
  CropKeyframe,
  EditingPreset,
  AspectRatio,
  CaptionTemplate,
  ClipCategory,
  SubtitleAnimation,
  SubtitleCue,
  SubtitleFont,
  SubtitleOutline,
  SubtitlePosition,
  ExportPreset,
  ClipReviewStatus,
} from '@/types';

const PRESETS: { id: EditingPreset; name: string; desc: string }[] = [
  { id: 'podcast', name: 'Podcast', desc: 'Clean balanced framing & speech clarity' },
  { id: 'gaming', name: 'Gaming', desc: 'High saturation, energetic contrast' },
  { id: 'motivational', name: 'Motivational', desc: 'Dramatic contrast & crisp tone' },
  { id: 'cinematic', name: 'Cinematic', desc: 'Warm color grading, film depth' },
  { id: 'funny', name: 'Funny', desc: 'Bright punchy tone & quick pacing' },
  { id: 'educational', name: 'Educational', desc: 'Crisp studio look & readable text' },
];

const POINT_LABELS: Record<string, string> = {
  hook: 'Opening (20)', audience_interest: 'Audience interest (20)', context: 'Context (20)',
  retention: 'Retention (15)', entertainment: 'Entertainment (10)', payoff: 'Payoff (10)', media_quality: 'Media quality (5)',
};

function cueKey(cue: SubtitleCue) {
  return [cue.start.toFixed(3), cue.end.toFixed(3)].join(':');
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function parseResolution(res?: string | null): { w: number; h: number } {
  if (res && res.includes('x')) {
    const [rw, rh] = res.split('x').map((n) => parseInt(n, 10));
    if (rw > 0 && rh > 0) return { w: rw, h: rh };
  }
  return { w: 1280, h: 720 };
}

function getPresetCssFilter(preset: EditingPreset): string {
  switch (preset) {
    case 'cinematic':
      return 'contrast(1.1) brightness(1.02) saturate(1.2)';
    case 'motivational':
      return 'contrast(1.15) brightness(1.03) saturate(1.1)';
    case 'gaming':
      return 'contrast(1.18) saturate(1.28)';
    case 'funny':
      return 'brightness(1.04) saturate(1.12)';
    case 'educational':
      return 'contrast(1.05) saturate(1.05)';
    default:
      return 'none';
  }
}

function evalKeyframesAt(kfs: CropKeyframe[] | null | undefined, tRel: number, fallbackX: number, fallbackY: number): { cx: number; cy: number } {
  if (!kfs || kfs.length === 0) return { cx: fallbackX, cy: fallbackY };
  if (tRel <= kfs[0].t || kfs.length === 1) return { cx: kfs[0].cx, cy: kfs[0].cy };
  for (let i = 1; i < kfs.length; i++) {
    const k0 = kfs[i - 1];
    const k1 = kfs[i];
    if (tRel < k1.t) {
      if (k1.cut || k1.t - k0.t < 1e-4) return { cx: k0.cx, cy: k0.cy };
      const u = clamp01((tRel - k0.t) / (k1.t - k0.t));
      return { cx: k0.cx + u * (k1.cx - k0.cx), cy: k0.cy + u * (k1.cy - k0.cy) };
    }
  }
  const last = kfs[kfs.length - 1];
  return { cx: last.cx, cy: last.cy };
}

function computeCropLayout(
  srcW: number,
  srcH: number,
  aspectRatio: AspectRatio,
  cx: number,
  cy: number,
  zoom: number
) {
  const [tw, th] = aspectRatio === '9:16' ? [720, 1280] : aspectRatio === '1:1' ? [720, 720] : [1280, 720];
  const srcAr = srcW / Math.max(1, srcH);
  const tgtAr = tw / th;
  const safeZoom = Math.max(1.0, Math.min(2.5, zoom || 1.0));

  if (aspectRatio === '16:9' && safeZoom <= 1.001 && srcAr <= tgtAr + 0.03) {
    return { containMode: true, leftPct: 0, topPct: 0, widthPct: 100, heightPct: 100 };
  }

  const baseScale = Math.max(tw / srcW, th / srcH) * safeZoom;
  const scaledW = srcW * baseScale;
  const scaledH = srcH * baseScale;
  const offX = Math.max(0, Math.min(scaledW - tw, clamp01(cx) * scaledW - tw / 2));
  const offY = Math.max(0, Math.min(scaledH - th, clamp01(cy) * scaledH - th / 2));

  return {
    containMode: false,
    leftPct: -(offX / tw) * 100,
    topPct: -(offY / th) * 100,
    widthPct: (scaledW / tw) * 100,
    heightPct: (scaledH / th) * 100,
  };
}

function EditorContent() {
  const params = useParams();
  const clipId = params.id as string;
  const router = useRouter();

  const [clip, setClip] = useState<Clip | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);

  // Editor State
  const [title, setTitle] = useState('');
  const [exportPreset, setExportPreset] = useState<ExportPreset>('custom');
  const [reviewStatus, setReviewStatus] = useState<ClipReviewStatus>('pending');
  const [hookText, setHookText] = useState('');
  const [backgroundMusic, setBackgroundMusic] = useState(false);
  const [captionEdits, setCaptionEdits] = useState<Record<string, string>>({});
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(30);
  const [preset, setPreset] = useState<EditingPreset>('podcast');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [captionTemplate, setCaptionTemplate] = useState<CaptionTemplate>('karaoke');
  const [subtitleFontSize, setSubtitleFontSize] = useState(44);
  const [subtitleFont, setSubtitleFont] = useState<SubtitleFont>('auto');
  const [subtitleTextColor, setSubtitleTextColor] = useState('');
  const [subtitleHighlightColor, setSubtitleHighlightColor] = useState('');
  const [subtitleBgColor, setSubtitleBgColor] = useState('');
  const [subtitleOutline, setSubtitleOutline] = useState<SubtitleOutline>('auto');
  const [subtitlePosition, setSubtitlePosition] = useState<SubtitlePosition>('bottom');
  const [subtitleAnimation, setSubtitleAnimation] = useState<SubtitleAnimation>('auto');
  const [subtitleWordHighlight, setSubtitleWordHighlight] = useState(true);
  const [subtitleLanguage, setSubtitleLanguage] = useState('en');
  const [loadingSubtitles, setLoadingSubtitles] = useState(false);
  const [trimmedSubtitleCues, setTrimmedSubtitleCues] = useState<{ key: string; cues: SubtitleCue[] } | null>(null);
  const [viewportHeightPx, setViewportHeightPx] = useState(560);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [zoomEnabled, setZoomEnabled] = useState(true);
  const [removeSilence, setRemoveSilence] = useState(false);
  const [normalizeAudio, setNormalizeAudio] = useState(true);

  // Framing / Manual Crop & Zoom State
  const [cropMode, setCropMode] = useState<'auto' | 'manual'>('auto');
  const [cropX, setCropX] = useState(0.5);
  const [cropY, setCropY] = useState(0.38);
  const [cropZoom, setCropZoom] = useState(1.0);
  const [srcDims, setSrcDims] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  const [previewMode, setPreviewMode] = useState<'auto' | 'source' | 'rendered'>('auto');

  // Live Source Preview playback + drag-to-crop refs
  const viewportRef = useRef<HTMLDivElement>(null);
  const sourceVideoRef = useRef<HTMLVideoElement>(null);
  const [sourcePlaying, setSourcePlaying] = useState(false);
  const [sourceRelTime, setSourceRelTime] = useState(0);
  const [isDraggingCrop, setIsDraggingCrop] = useState(false);
  const dragOriginRef = useRef<{
    clientX: number;
    clientY: number;
    startX: number;
    startY: number;
    scaledW: number;
    scaledH: number;
  } | null>(null);

  useEffect(() => {
    const fetchClip = async () => {
      try {
        setLoading(true);
        const res = await api.get(`/clips/${clipId}`);
        const c: Clip = res.data;
        setClip(c);
        setTitle(c.title || 'Clip');
        setExportPreset(c.editorial?.export_preset ?? 'custom');
        setReviewStatus(c.editorial?.review_status ?? 'pending');
        setHookText(c.editorial?.hook_text ?? '');
        setBackgroundMusic(c.editorial?.background_music ?? false);
        setCaptionEdits(c.editorial?.caption_edits ?? {});
        setStartTime(c.start_time || 0);
        setEndTime(c.end_time || 30);
        setPreset((c.preset as EditingPreset) || 'podcast');
        setAspectRatio((c.aspect_ratio as AspectRatio) || '9:16');
        setCaptionTemplate((c.caption_template as CaptionTemplate) || 'karaoke');
        setSubtitleFontSize(c.subtitle_font_size ?? 44);
        setSubtitleFont(((c.subtitle_font as SubtitleFont) || 'auto'));
        setSubtitleTextColor(c.subtitle_text_color || '');
        setSubtitleHighlightColor(c.subtitle_highlight_color || '');
        setSubtitleBgColor(c.subtitle_bg_color || '');
        setSubtitleOutline(((c.subtitle_outline as SubtitleOutline) || 'auto'));
        setSubtitlePosition(((c.subtitle_position as SubtitlePosition) || 'bottom'));
        setSubtitleAnimation(((c.subtitle_animation as SubtitleAnimation) || 'auto'));
        setSubtitleWordHighlight(c.subtitle_word_highlight ?? true);
        setSubtitleLanguage(c.subtitle_language || 'en');
        setTrimmedSubtitleCues(null);
        setCaptionsEnabled(c.has_captions ?? true);
        setZoomEnabled(c.add_zoom ?? true);
        setRemoveSilence(c.remove_silence ?? false);
        setNormalizeAudio(c.normalize_audio ?? true);
        setCropMode(c.crop_mode === 'manual' ? 'manual' : 'auto');
        setCropX(typeof c.speaker_x_norm === 'number' ? c.speaker_x_norm : 0.5);
        setCropY(typeof c.crop_y_norm === 'number' ? c.crop_y_norm : 0.38);
        setCropZoom(typeof c.crop_zoom === 'number' ? c.crop_zoom : 1.0);
        setSrcDims(parseResolution(c.source_resolution));
      } catch (err) {
        console.error('Failed to load clip details:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchClip();
  }, [clipId]);

  const savedMode = clip?.crop_mode === 'manual' ? 'manual' : 'auto';
  const framingOrTrimDirty = Boolean(
    clip && (
      startTime !== clip.start_time ||
      endTime !== clip.end_time ||
      preset !== clip.preset ||
      aspectRatio !== clip.aspect_ratio ||
      zoomEnabled !== (clip.add_zoom ?? true) ||
      cropMode !== savedMode ||
      (cropMode === 'manual' && (
        Math.abs(cropX - (clip.speaker_x_norm ?? 0.5)) > 0.002 ||
        Math.abs(cropY - (clip.crop_y_norm ?? 0.38)) > 0.002 ||
        Math.abs(cropZoom - (clip.crop_zoom ?? 1.0)) > 0.01
      ))
    )
  );

  const subtitleSettingsDirty = Boolean(
    clip && (
      captionsEnabled !== (clip.has_captions ?? true) ||
      captionTemplate !== (clip.caption_template || 'karaoke') ||
      subtitleFontSize !== (clip.subtitle_font_size ?? 44) ||
      subtitleFont !== ((clip.subtitle_font as SubtitleFont) || 'auto') ||
      subtitleTextColor !== (clip.subtitle_text_color || '') ||
      subtitleHighlightColor !== (clip.subtitle_highlight_color || '') ||
      subtitleBgColor !== (clip.subtitle_bg_color || '') ||
      subtitleOutline !== ((clip.subtitle_outline as SubtitleOutline) || 'auto') ||
      subtitlePosition !== ((clip.subtitle_position as SubtitlePosition) || 'bottom') ||
      subtitleAnimation !== ((clip.subtitle_animation as SubtitleAnimation) || 'auto') ||
      subtitleWordHighlight !== (clip.subtitle_word_highlight ?? true) ||
      subtitleLanguage !== (clip.subtitle_language || 'en')
    )
  );

  const captionsEdited = JSON.stringify(captionEdits) !== JSON.stringify(clip?.editorial?.caption_edits ?? {});
  const isDirty = Boolean(
    clip && (
      framingOrTrimDirty ||
      subtitleSettingsDirty ||
      title !== (clip.title || '') ||
      exportPreset !== (clip.editorial?.export_preset ?? 'custom') ||
      reviewStatus !== (clip.editorial?.review_status ?? 'pending') ||
      hookText !== (clip.editorial?.hook_text ?? '') ||
      backgroundMusic !== (clip.editorial?.background_music ?? false) ||
      captionsEdited ||
      removeSilence !== (clip.remove_silence ?? false) ||
      normalizeAudio !== (clip.normalize_audio ?? true)
    )
  );

  const canUseSourcePreview = Boolean(clip?.source_video_url);
  const showLiveSourcePreview = Boolean(
    canUseSourcePreview && (
      previewMode === 'source' ||
      (previewMode === 'auto' && (framingOrTrimDirty || subtitleSettingsDirty || captionsEdited || cropMode === 'manual' || !clip?.video_url))
    )
  );

  useEffect(() => {
    const vid = sourceVideoRef.current;
    if (!vid || !showLiveSourcePreview) return;
    if (vid.readyState >= 1 && (vid.currentTime < startTime || vid.currentTime > endTime)) {
      vid.currentTime = startTime;
      setSourceRelTime(0);
    }
  }, [showLiveSourcePreview, startTime, endTime]);

  useEffect(() => {
    if (!showLiveSourcePreview || !sourcePlaying) return;
    let rafId = 0;
    const tick = () => {
      const vid = sourceVideoRef.current;
      if (vid && !vid.paused) {
        if (vid.currentTime >= endTime) {
          vid.currentTime = startTime;
          setSourceRelTime(0);
        } else {
          setSourceRelTime(Math.max(0, vid.currentTime - startTime));
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [showLiveSourcePreview, sourcePlaying, startTime, endTime]);

  const hasLoadedClip = Boolean(clip);
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateHeight = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 40) setViewportHeightPx(h);
    };
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, aspectRatio, hasLoadedClip]);

  const trimCueKey = clip
    ? `${clip.id}:${startTime.toFixed(2)}:${endTime.toFixed(2)}:${aspectRatio}:${subtitleLanguage}`
    : '';
  const savedCueKey = clip
    ? `${clip.id}:${clip.start_time.toFixed(2)}:${clip.end_time.toFixed(2)}:${clip.aspect_ratio}:${clip.subtitle_language || 'en'}`
    : '';
  const hasSavedCues = Boolean(clip?.has_captions && Array.isArray(clip?.subtitle_cues) && clip.subtitle_cues.length > 0);
  const baseSubtitleCues: SubtitleCue[] = !clip || !captionsEnabled
    ? []
    : trimCueKey === savedCueKey && hasSavedCues
    ? (clip.subtitle_cues || [])
    : trimmedSubtitleCues?.key === trimCueKey
    ? trimmedSubtitleCues.cues
    : (Array.isArray(clip.subtitle_cues) ? clip.subtitle_cues : []);
  const subtitleCues = baseSubtitleCues.map((cue) => {
    const text = captionEdits[cueKey(cue)]?.trim();
    return text && text !== cue.text ? { ...cue, text, words: [] } : cue;
  });

  useEffect(() => {
    if (!clip || !captionsEnabled || endTime <= startTime) return;
    if (trimCueKey === savedCueKey && hasSavedCues) return;
    if (trimmedSubtitleCues?.key === trimCueKey) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        setLoadingSubtitles(true);
        const res = await getClipSubtitles(clip.id, {
          start_time: startTime,
          end_time: endTime,
          aspect_ratio: aspectRatio,
          subtitle_language: subtitleLanguage,
        });
        if (!cancelled && Array.isArray(res?.cues)) {
          setTrimmedSubtitleCues({ key: trimCueKey, cues: res.cues });
        }
      } catch {
        // Keep last valid cues if request aborted/transient
      } finally {
        if (!cancelled) setLoadingSubtitles(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [clip, captionsEnabled, startTime, endTime, aspectRatio, subtitleLanguage, trimCueKey, savedCueKey, hasSavedCues, trimmedSubtitleCues]);

  const handleSave = async (forceRender = false) => {
    if (endTime <= startTime) {
      alert('End time must be greater than start time.');
      return;
    }
    try {
      setSaving(true);
      setSavedSuccess(false);
      const payload: Record<string, any> = {
        title,
        force_render: forceRender,
        start_time: startTime,
        end_time: endTime,
        preset,
        aspect_ratio: aspectRatio,
        caption_template: captionTemplate,
        subtitle_font_size: subtitleFontSize,
        subtitle_font: subtitleFont,
        subtitle_text_color: subtitleTextColor.trim() || null,
        subtitle_highlight_color: subtitleHighlightColor.trim() || null,
        subtitle_bg_color: subtitleBgColor.trim() || null,
        subtitle_outline: subtitleOutline,
        subtitle_position: subtitlePosition,
        subtitle_animation: subtitleAnimation,
        subtitle_word_highlight: subtitleWordHighlight,
        subtitle_language: subtitleLanguage,
        add_captions: captionsEnabled,
        add_zoom: zoomEnabled,
        remove_silence: removeSilence,
        normalize_audio: normalizeAudio,
        crop_mode: cropMode,
      };
      if (exportPreset !== (clip?.editorial?.export_preset ?? 'custom')) payload.export_preset = exportPreset;
      if (reviewStatus !== (clip?.editorial?.review_status ?? 'pending')) payload.review_status = reviewStatus;
      if (hookText !== (clip?.editorial?.hook_text ?? '')) payload.hook_text = hookText;
      if (backgroundMusic !== (clip?.editorial?.background_music ?? false)) payload.background_music = backgroundMusic;
      if (captionsEdited) {
        const activeKeys = new Set(baseSubtitleCues.map(cueKey));
        payload.caption_edits = Object.fromEntries(Object.entries(captionEdits).filter(
          ([key, text]) => activeKeys.has(key) && text.trim(),
        ));
      }
      if (cropMode === 'manual') {
        payload.speaker_x_norm = Number(cropX.toFixed(4));
        payload.crop_y_norm = Number(cropY.toFixed(4));
        payload.crop_zoom = Number(cropZoom.toFixed(2));
      }
      const res = await api.put(`/clips/${clipId}`, payload);
      const updated: Clip = res.data;
      setClip(updated);
      setExportPreset(updated.editorial?.export_preset ?? 'custom');
      setReviewStatus(updated.editorial?.review_status ?? 'pending');
      setHookText(updated.editorial?.hook_text ?? '');
      setBackgroundMusic(updated.editorial?.background_music ?? false);
      setCaptionEdits(updated.editorial?.caption_edits ?? {});
      setAspectRatio(updated.aspect_ratio);
      setCropMode(updated.crop_mode === 'manual' ? 'manual' : 'auto');
      setCropX(typeof updated.speaker_x_norm === 'number' ? updated.speaker_x_norm : cropX);
      setCropY(typeof updated.crop_y_norm === 'number' ? updated.crop_y_norm : cropY);
      setCropZoom(typeof updated.crop_zoom === 'number' ? updated.crop_zoom : 1.0);
      setSubtitleTextColor(updated.subtitle_text_color || '');
      setSubtitleHighlightColor(updated.subtitle_highlight_color || '');
      setSubtitleBgColor(updated.subtitle_bg_color || '');
      setSubtitleOutline(((updated.subtitle_outline as SubtitleOutline) || 'auto'));
      setSubtitlePosition(((updated.subtitle_position as SubtitlePosition) || 'bottom'));
      setSubtitleAnimation(((updated.subtitle_animation as SubtitleAnimation) || 'auto'));
      setSubtitleWordHighlight(updated.subtitle_word_highlight ?? true);
      setSubtitleLanguage(updated.subtitle_language || 'en');
      setTrimmedSubtitleCues(null);
      setCaptionsEnabled(updated.has_captions ?? captionsEnabled);
      setPreviewMode('auto');
      setMediaVersion(Date.now());
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err: any) {
      alert(err?.message || 'Failed to save & render clip settings');
    } finally {
      setSaving(false);
    }
  };

  const subtitleScale = viewportHeightPx / (aspectRatio === '16:9' ? 800 : 1280);
  const liveSubtitlePreview = getSubtitlePreviewStyle(
    captionTemplate,
    subtitleFont,
    subtitleFontSize,
    subtitleScale,
    {
      textColor: subtitleTextColor || null,
      highlightColor: subtitleHighlightColor || null,
      bgColor: subtitleBgColor || null,
      outline: subtitleOutline,
      position: subtitlePosition,
      animation: subtitleAnimation,
      wordHighlight: subtitleWordHighlight,
      aspectRatio,
    }
  );
  const activeSubtitleCue = captionsEnabled
    ? subtitleCues.find((c) => sourceRelTime >= c.start && sourceRelTime <= c.end) || null
    : null;
  let activeWordIdx = -1;
  if (activeSubtitleCue && subtitleWordHighlight && activeSubtitleCue.words?.length) {
    for (let i = 0; i < activeSubtitleCue.words.length; i++) {
      if (sourceRelTime >= activeSubtitleCue.words[i].start - 0.02) {
        activeWordIdx = i;
      } else {
        break;
      }
    }
    if (activeWordIdx < 0) activeWordIdx = 0;
  }

  const duration = Math.max(0, endTime - startTime);
  const autoFrame = evalKeyframesAt(clip?.crop_keyframes, sourceRelTime, cropX, cropY);
  const activeCx = cropMode === 'manual' ? cropX : autoFrame.cx;
  const activeCy = cropMode === 'manual' ? cropY : autoFrame.cy;
  const dynZoomBoost =
    zoomEnabled && duration >= 1.5
      ? 1 + 0.05 * clamp01(sourceRelTime / Math.max(1, duration))
      : 1.0;
  const activeZoom = (cropMode === 'manual' ? cropZoom : 1.0) * dynZoomBoost;
  const cropLayout = computeCropLayout(srcDims.w, srcDims.h, aspectRatio, activeCx, activeCy, activeZoom);

  const toggleSourcePlay = () => {
    const vid = sourceVideoRef.current;
    if (!vid) return;
    if (vid.paused) {
      if (vid.currentTime < startTime || vid.currentTime >= endTime - 0.05) {
        vid.currentTime = startTime;
      }
      vid.play().catch(() => {});
      setSourcePlaying(true);
    } else {
      vid.pause();
      setSourcePlaying(false);
    }
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!showLiveSourcePreview || cropLayout.containMode || !viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const scaledW = (cropLayout.widthPct / 100) * rect.width;
    const scaledH = (cropLayout.heightPct / 100) * rect.height;
    setCropMode('manual');
    setIsDraggingCrop(true);
    dragOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: cropMode === 'manual' ? cropX : activeCx,
      startY: cropMode === 'manual' ? cropY : activeCy,
      scaledW,
      scaledH,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const orig = dragOriginRef.current;
    if (!isDraggingCrop || !orig) return;
    const dx = e.clientX - orig.clientX;
    const dy = e.clientY - orig.clientY;
    setCropX(clamp01(orig.startX - dx / Math.max(1, orig.scaledW)));
    setCropY(clamp01(orig.startY - dy / Math.max(1, orig.scaledH)));
  };

  const handleViewportPointerEnd = () => {
    setIsDraggingCrop(false);
    dragOriginRef.current = null;
  };

  if (loading) {
    return (
      <div className="cf-app-shell items-center justify-center text-gray-300">
        <RefreshCw className="w-6 h-6 animate-spin mr-2 text-[#d4fa4a]" />
        Loading editor studio...
      </div>
    );
  }

  return (
    <div className="cf-app-shell">
      <Sidebar />
      <style>{`
        @keyframes clipforgeSubPop {
          0% { opacity: 0.7; transform: scale(0.88); }
          55% { opacity: 1; transform: scale(1.04); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes clipforgeSubFade {
          0% { opacity: 0; }
          100% { opacity: 1; }
        }
        @keyframes clipforgeSubSlide {
          0% { opacity: 0; transform: translateY(8px); }
          100% { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      <main className="cf-main-canvas p-6 lg:p-8 pl-16 lg:pl-8 overflow-y-auto">
        <div className="max-w-7xl mx-auto flex flex-col">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.back()}
              className="p-2 rounded-full bg-white border border-[#141611]/10 text-[#3c3f34] hover:bg-[#f1ede1] shadow-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#141611] text-[#d4fa4a]">
                  AI Studio Editor
                </span>
                {clip?.category && (
                  <CategoryBadge category={clip.category as ClipCategory} />
                )}
                {isDirty && (
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 border border-amber-500/30">
                    Unsaved edits
                  </span>
                )}
              </div>
              <h1 className="text-xl font-extrabold tracking-tight text-[#141611] mt-1">
                {title || 'Clip Customizer'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#141611] hover:bg-[#272a20] font-bold text-xs text-white shadow-md transition-all disabled:opacity-50"
            >
              {saving ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#d4fa4a]" />
                  Saving…
                </>
              ) : savedSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#d4fa4a]" />
                  Saved
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5 text-[#d4fa4a]" />
                  Save
                </>
              )}
            </button>

            <Link
              href={`/download/${clipId}`}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full cf-lime-btn font-bold text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              Export HD
            </Link>
          </div>
        </div>

        {/* Main Editor Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 flex-1">
          {/* Left: Dark Studio Viewport + QC Status */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            <div className="flex flex-col items-center justify-center p-6 rounded-3xl cf-dark-card text-white">
              {!canUseSourcePreview && clip?.video_url && (
                <div className="w-full mb-3 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-[11px] text-[#cfd3c6] flex items-center justify-between gap-2">
                  <span>Source file was removed after clipping — playing finished clip from outputs/.</span>
                </div>
              )}
              {canUseSourcePreview && (
                <div className="w-full flex items-center justify-between gap-2 mb-3">
                  <span className="text-[11px] font-semibold text-[#aeb2a4]">
                    {showLiveSourcePreview
                      ? captionsEnabled
                        ? 'Live Preview (Matches Export)'
                        : 'Live Preview — Subtitles OFF (Clean Video)'
                      : clip?.has_captions
                      ? 'Final Rendered Clip'
                      : 'Final Rendered Clip (No Subtitles)'}
                  </span>
                  <div className="inline-flex rounded-full bg-white/10 border border-white/15 p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('source')}
                      className={`px-2.5 py-1 rounded-full font-bold transition-colors ${
                        showLiveSourcePreview ? 'bg-[#d4fa4a] text-[#141611]' : 'text-gray-300 hover:text-white'
                      }`}
                    >
                      Live Preview
                    </button>
                    {clip?.video_url && (
                      <button
                        type="button"
                        onClick={() => {
                          setSourcePlaying(false);
                          setPreviewMode('rendered');
                        }}
                        className={`px-2.5 py-1 rounded-full font-bold transition-colors ${
                          !showLiveSourcePreview ? 'bg-[#d4fa4a] text-[#141611]' : 'text-gray-300 hover:text-white'
                        }`}
                      >
                        Rendered
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div
                ref={viewportRef}
                onPointerDown={showLiveSourcePreview ? handleViewportPointerDown : undefined}
                onPointerMove={showLiveSourcePreview ? handleViewportPointerMove : undefined}
                onPointerUp={showLiveSourcePreview ? handleViewportPointerEnd : undefined}
                onPointerCancel={showLiveSourcePreview ? handleViewportPointerEnd : undefined}
                className={`relative bg-black rounded-2xl overflow-hidden border border-white/15 shadow-2xl flex items-center justify-center transition-all duration-300 select-none ${
                  aspectRatio === '9:16'
                    ? 'aspect-[9/16] w-full max-w-[280px] sm:max-w-[320px]'
                    : aspectRatio === '1:1'
                    ? 'aspect-square w-full max-w-[360px]'
                    : 'aspect-video w-full max-w-[460px]'
                } ${showLiveSourcePreview && !cropLayout.containMode ? 'cursor-grab active:cursor-grabbing touch-none' : ''}`}
              >
                {showLiveSourcePreview && clip?.source_video_url ? (
                  cropLayout.containMode ? (
                    <video
                      ref={sourceVideoRef}
                      src={getMediaUrl(clip.source_video_url)}
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        const v = e.currentTarget;
                        if (v.videoWidth > 0 && v.videoHeight > 0) {
                          setSrcDims({ w: v.videoWidth, h: v.videoHeight });
                        }
                        if (v.currentTime < startTime || v.currentTime > endTime) {
                          v.currentTime = startTime;
                        }
                      }}
                      onTimeUpdate={(e) => {
                        const v = e.currentTarget;
                        if (v.currentTime >= endTime) {
                          v.currentTime = startTime;
                          setSourceRelTime(0);
                        } else {
                          setSourceRelTime(Math.max(0, v.currentTime - startTime));
                        }
                      }}
                      onEnded={() => setSourcePlaying(false)}
                      style={{ filter: getPresetCssFilter(preset) }}
                      className="w-full h-full object-contain pointer-events-none"
                    />
                  ) : (
                    <div
                      style={{
                        position: 'absolute',
                        left: `${cropLayout.leftPct}%`,
                        top: `${cropLayout.topPct}%`,
                        width: `${cropLayout.widthPct}%`,
                        height: `${cropLayout.heightPct}%`,
                      }}
                      className="pointer-events-none"
                    >
                      <video
                        ref={sourceVideoRef}
                        src={getMediaUrl(clip.source_video_url)}
                        playsInline
                        preload="metadata"
                        onLoadedMetadata={(e) => {
                          const v = e.currentTarget;
                          if (v.videoWidth > 0 && v.videoHeight > 0) {
                            setSrcDims({ w: v.videoWidth, h: v.videoHeight });
                          }
                          if (v.currentTime < startTime || v.currentTime > endTime) {
                            v.currentTime = startTime;
                          }
                        }}
                        onTimeUpdate={(e) => {
                          const v = e.currentTarget;
                          if (v.currentTime >= endTime) {
                            v.currentTime = startTime;
                            setSourceRelTime(0);
                          } else {
                            setSourceRelTime(Math.max(0, v.currentTime - startTime));
                          }
                        }}
                        onEnded={() => setSourcePlaying(false)}
                        style={{ filter: getPresetCssFilter(preset) }}
                        className="w-full h-full max-w-none object-fill"
                      />
                    </div>
                  )
                ) : clip?.video_url ? (
                  <video
                    key={mediaVersion}
                    src={`${getMediaUrl(clip.video_url)}${mediaVersion ? `?v=${mediaVersion}` : ''}`}
                    controls
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="p-6 text-center text-gray-500">
                    <Film className="w-12 h-12 mx-auto mb-2 opacity-40 text-[#d4fa4a]" />
                    <p className="text-xs font-medium">No rendered file yet</p>
                  </div>
                )}

                {showLiveSourcePreview && isDraggingCrop && (
                  <div className="pointer-events-none absolute inset-0 border-2 border-[#d4fa4a]/80">
                    <div className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
                    <div className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
                    <div className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
                    <div className="absolute inset-x-0 top-2/3 h-px bg-white/25" />
                  </div>
                )}

                {(showLiveSourcePreview || (!clip?.has_captions && !clip?.source_video_url)) &&
                  captionsEnabled &&
                  (() => {
                    const previewCue =
                      activeSubtitleCue ||
                      (!sourcePlaying &&
                      subtitleCues.length > 0 &&
                      sourceRelTime < subtitleCues[0].start &&
                      subtitleCues[0].start <= 1.2
                        ? subtitleCues[0]
                        : null);
                    if (!previewCue) return null;
                    const animName =
                      liveSubtitlePreview.animation === 'pop'
                        ? 'clipforgeSubPop 0.17s ease-out'
                        : liveSubtitlePreview.animation === 'fade'
                        ? 'clipforgeSubFade 0.14s ease-out'
                        : liveSubtitlePreview.animation === 'slide'
                        ? 'clipforgeSubSlide 0.14s ease-out'
                        : undefined;
                    return (
                      <div
                        key={`${previewCue.start.toFixed(2)}-${previewCue.text}`}
                        style={{
                          ...liveSubtitlePreview.positionStyle,
                          ...(aspectRatio === '9:16' && subtitlePosition === 'bottom' && exportPreset !== 'custom'
                            ? { bottom: exportPreset === 'instagram_reels' ? '24%' : '18%' }
                            : {}),
                        }}
                        className="pointer-events-none absolute flex flex-col items-center text-center z-20"
                      >
                        {previewCue.speaker && (
                          <span className="mb-1 px-1.5 py-0.5 rounded bg-black/65 text-[10px] font-semibold text-[#d4fa4a] tracking-wide">
                            {previewCue.speaker}
                          </span>
                        )}
                        <span style={{ ...liveSubtitlePreview.container, animation: animName }}>
                          {previewCue.words && previewCue.words.length > 0 ? (
                            previewCue.words.map((w, wi) => {
                              const isHighlighted =
                                Boolean(activeSubtitleCue) &&
                                liveSubtitlePreview.wordHighlight &&
                                wi === activeWordIdx;
                              return (
                                <span
                                  key={`${wi}-${w.start}`}
                                  style={{
                                    ...(isHighlighted ? liveSubtitlePreview.active : liveSubtitlePreview.base),
                                    ...(subtitleWordHighlight && clip?.editorial?.keywords?.includes(
                                      w.word.toLowerCase().replace(/[^\p{L}\p{N}_]/gu, '')
                                    ) ? { fontWeight: 700 } : {}),
                                  }}
                                >
                                  {w.word}
                                  {wi < previewCue.words.length - 1 ? ' ' : ''}
                                </span>
                              );
                            })
                          ) : (
                            <span style={liveSubtitlePreview.base}>{previewCue.text}</span>
                          )}
                        </span>
                      </div>
                    );
                  })()}
              </div>

              {showLiveSourcePreview && clip?.source_video_url && (
                <div className="w-full mt-3.5 flex items-center gap-3 px-1">
                  <button
                    type="button"
                    onClick={toggleSourcePlay}
                    className="p-2 rounded-full cf-lime-btn"
                    title={sourcePlaying ? 'Pause live preview' : 'Play live preview'}
                  >
                    {sourcePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.5, duration)}
                    step={0.1}
                    value={Math.min(duration, sourceRelTime)}
                    onChange={(e) => {
                      const rel = parseFloat(e.target.value);
                      setSourceRelTime(rel);
                      if (sourceVideoRef.current) {
                        sourceVideoRef.current.currentTime = startTime + rel;
                      }
                    }}
                    className="flex-1 accent-[#d4fa4a] cursor-pointer"
                  />
                  <span className="text-[11px] font-mono text-[#aeb2a4] w-14 text-right">
                    {sourceRelTime.toFixed(1)}s
                  </span>
                </div>
              )}

              <p className="text-xs text-[#aeb2a4] mt-3 text-center">
                Range: <span className="text-[#d4fa4a] font-bold">{duration.toFixed(1)}s</span> (
                {startTime.toFixed(1)}s–{endTime.toFixed(1)}s) ·{' '}
                <span className="text-white font-semibold">{aspectRatio}</span> ·{' '}
                <span className="text-[#d4fa4a] font-semibold">
                  {cropMode === 'manual' ? `Manual (${cropZoom.toFixed(2)}x)` : 'Smart AI Track'}
                </span>
              </p>
            </div>

            {/* Quality Checker Report Card */}
            {clip?.quality_report && (
              <div className="cf-card p-5 rounded-3xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5a5c50]">
                    Pre-Delivery Quality Report
                  </h3>
                  {clip.quality_report.passed ? (
                    <span className="inline-flex items-center gap-1 text-xs text-[#3f7a0b] font-bold">
                      <ShieldCheck className="w-3.5 h-3.5" /> Passed
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-amber-700 font-bold">
                      <AlertTriangle className="w-3.5 h-3.5" /> Needs Review
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#3c3f34]">{clip.quality_report.summary}</p>
                {clip.reasoning && (
                  <p className="text-xs text-[#66685c] pt-2 border-t border-[#141611]/10">
                    <span className="text-[#141611] font-bold">AI Reason: </span>
                    {clip.reasoning}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right: Controls Panel */}
          <div className="lg:col-span-7 space-y-5">
            {/* Title Configuration */}
            <div className="cf-card p-5 rounded-3xl">
              <label className="block text-xs font-extrabold uppercase tracking-wider text-[#5a5c50] mb-2">
                Clip Headline
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Give your clip a concise headline..."
                className="w-full px-4 py-2.5 rounded-2xl bg-white border border-[#141611]/10 text-sm text-[#141611] focus:outline-none focus:border-[#84cc16] transition-colors"
              />
            </div>

            <section className="cf-card rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-extrabold text-[#141611]">Editorial review</h2>
                {clip?.editorial?.score_breakdown && (
                  <span className="text-xs font-bold text-[#4d7c0f]">
                    {clip.engagement_score}/100 · {clip.editorial.score_basis === 'model_estimate' ? 'AI estimate' : clip.editorial.score_basis === 'visual_only' ? 'Media checks' : 'Local estimate'}
                  </span>
                )}
              </div>
              {clip?.editorial?.score_breakdown && (
                <details className="text-xs text-[#3c3f34]">
                  <summary className="cursor-pointer font-semibold">Score breakdown</summary>
                  <dl className="mt-2 grid grid-cols-2 gap-2">
                    {Object.entries(clip.editorial.score_breakdown).map(([key, value]) => (
                      <div key={key} className="flex justify-between gap-2">
                        <dt>{POINT_LABELS[key] ?? key}</dt><dd>{value ?? 'Pending'}</dd>
                      </div>
                    ))}
                  </dl>
                  {Boolean(Object.keys(clip.editorial.retention_phases ?? {}).length) && (
                    <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-[#141611]/10 pt-3">
                      {Object.entries(clip.editorial.retention_phases ?? {}).map(([key, value]) => (
                        <div key={key} className="flex justify-between gap-2">
                          <dt>{({ first_3_seconds: 'First 3 seconds', first_5_seconds: 'First 5 seconds', middle: 'Middle', ending: 'Ending' } as Record<string, string>)[key] ?? key}</dt>
                          <dd>{value.toFixed(1)}/10</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </details>
              )}
              {clip?.editorial?.hook_quote && (
                <blockquote className="border-l-2 border-[#84cc16] px-2 text-sm text-[#3c3f34]">
                  {clip.editorial.hook_quote}
                </blockquote>
              )}
              <label className="block text-xs font-semibold text-[#5a5c50]">
                Hook text for review
                <input value={hookText} maxLength={180} onChange={(event) => setHookText(event.target.value)}
                  placeholder={clip?.editorial?.hook_suggestion || 'Optional hook suggestion'}
                  className="mt-1 w-full rounded-xl border border-[#141611]/10 bg-white px-3 py-2" />
              </label>
              {canUseSourcePreview && Boolean(clip?.candidate_moments?.length) && (
                <label className="block text-xs font-semibold text-[#5a5c50]">
                  Alternative moment
                  <select
                    value={clip?.candidate_moments?.findIndex((moment) => moment.start_time === startTime && moment.end_time === endTime) ?? -1}
                    onChange={(event) => {
                      const moment = clip?.candidate_moments?.[Number(event.target.value)];
                      if (!moment) return;
                      setStartTime(moment.start_time);
                      setEndTime(moment.end_time);
                      setTitle(moment.title);
                      setCaptionEdits({});
                      setReviewStatus('pending');
                    }}
                    className="mt-1 w-full rounded-xl border border-[#141611]/10 bg-white px-3 py-2"
                  >
                    <option value={-1}>Current range</option>
                    {clip?.candidate_moments?.map((moment, index) => (
                      <option key={[moment.start_time, moment.end_time].join(':')} value={index}>
                        {moment.start_time.toFixed(1)}–{moment.end_time.toFixed(1)}s · {moment.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-[#5a5c50]">
                  Review status
                  <select value={reviewStatus} onChange={(event) => setReviewStatus(event.target.value as ClipReviewStatus)}
                    className="mt-1 w-full rounded-xl border border-[#141611]/10 bg-white px-3 py-2">
                    <option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-[#5a5c50]">
                  Export format
                  <select value={exportPreset} onChange={(event) => {
                    const next = event.target.value as ExportPreset;
                    setExportPreset(next);
                    if (next !== 'custom') setAspectRatio('9:16');
                  }} className="mt-1 w-full rounded-xl border border-[#141611]/10 bg-white px-3 py-2">
                    <option value="custom">Custom</option>
                    <option value="youtube_shorts">YouTube Shorts · HD plan</option>
                    <option value="instagram_reels">Instagram Reels · HD plan</option>
                  </select>
                </label>
              </div>
              <div className="flex items-center justify-between gap-3 text-xs">
                <label className="flex items-center gap-2" title="Uses the audio track configured on the server">
                  <input type="checkbox" checked={backgroundMusic} onChange={(event) => setBackgroundMusic(event.target.checked)} />
                  Background music
                </label>
                {canUseSourcePreview && (
                  <button type="button" onClick={() => void handleSave(true)} disabled={saving}
                    className="rounded-full border border-[#141611]/15 px-3 py-1.5 font-bold disabled:opacity-50">
                    Re-render clip
                  </button>
                )}
              </div>
              {canUseSourcePreview && baseSubtitleCues.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer font-semibold">Correct caption text</summary>
                  <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                    {baseSubtitleCues.map((cue) => (
                      <label key={cueKey(cue)} className="block">
                        <span className="text-[#66685c]">{cue.start.toFixed(2)}s</span>
                        <input value={captionEdits[cueKey(cue)] ?? cue.text} maxLength={180}
                          onChange={(event) => setCaptionEdits((prior) => ({ ...prior, [cueKey(cue)]: event.target.value }))}
                          className="mt-0.5 block w-full rounded-xl border border-[#141611]/10 bg-white px-3 py-2" />
                      </label>
                    ))}
                  </div>
                </details>
              )}
            </section>

            {/* Trimming & Timestamps */}
            <div className="cf-card p-5 rounded-3xl">
              <div className="flex items-center justify-between mb-3">
                <label className="text-xs font-extrabold uppercase tracking-wider text-[#5a5c50] flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5 text-[#4d7c0f]" />
                  Trim &amp; Range (Seconds)
                </label>
                <span className="text-xs text-[#4d7c0f] font-bold">{duration.toFixed(1)}s length</span>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <span className="text-[11px] font-semibold text-[#66685c] block mb-1">Start Time (sec)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={startTime}
                    onChange={(e) => setStartTime(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full px-3.5 py-2 rounded-2xl bg-white border border-[#141611]/10 text-sm font-medium text-[#141611]"
                  />
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-[#66685c] block mb-1">End Time (sec)</span>
                  <input
                    type="number"
                    min={startTime + 1}
                    step={0.5}
                    value={endTime}
                    onChange={(e) => setEndTime(parseFloat(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-2xl bg-white border border-[#141611]/10 text-sm font-medium text-[#141611]"
                  />
                </div>
              </div>
            </div>

            {/* Framing & Aspect Ratio */}
            <div className="cf-card p-5 rounded-3xl">
              <label className="block text-xs font-extrabold uppercase tracking-wider text-[#5a5c50] mb-3">
                Render Format: 9:16 Vertical vs 16:9 Landscape
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {ASPECT_RATIO_OPTIONS.map((ar) => (
                  <button
                    key={ar.id}
                    type="button"
                    onClick={() => setAspectRatio(ar.id)}
                    className={`p-3 rounded-2xl border text-left transition-all ${
                      aspectRatio === ar.id
                        ? 'bg-[#141611] border-[#141611] text-white shadow-md'
                        : 'bg-[#f7f4ec] border-[#141611]/10 text-[#141611] hover:border-[#84cc16]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold">{ar.name}</p>
                      <span
                        className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${
                          aspectRatio === ar.id ? 'bg-[#d4fa4a] text-[#141611]' : 'bg-white text-[#525449]'
                        }`}
                      >
                        {ar.id}
                      </span>
                    </div>
                    <p className={`text-[10px] mt-0.5 ${aspectRatio === ar.id ? 'text-[#aeb2a4]' : 'text-[#66685c]'}`}>
                      {ar.desc}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Smart AI Framing vs Manual Crop & Zoom */}
            <div className="cf-card p-5 rounded-3xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="text-xs font-extrabold uppercase tracking-wider text-[#5a5c50] flex items-center gap-1.5">
                  <Crop className="w-3.5 h-3.5 text-[#4d7c0f]" />
                  Crop Position &amp; Zoom Framing
                </label>
                <div className="inline-flex rounded-full border border-[#141611]/10 bg-[#f1ede1] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCropMode('auto');
                      setCropZoom(1.0);
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                      cropMode === 'auto'
                        ? 'bg-[#141611] text-[#d4fa4a] shadow-sm'
                        : 'text-[#66685c] hover:text-[#141611]'
                    }`}
                  >
                    Smart AI Track
                  </button>
                  <button
                    type="button"
                    onClick={() => setCropMode('manual')}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                      cropMode === 'manual'
                        ? 'bg-[#141611] text-[#d4fa4a] shadow-sm'
                        : 'text-[#66685c] hover:text-[#141611]'
                    }`}
                  >
                    Manual Crop
                  </button>
                </div>
              </div>

              {cropMode === 'auto' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl cf-subcard px-3.5 py-2.5 text-xs">
                  <span className="text-[#3c3f34]">
                    AI tracks faces, active speakers &amp; scene cuts smoothly
                    {clip?.crop_keyframes && clip.crop_keyframes.length > 0
                      ? ` (${clip.crop_keyframes.length} camera keyframes)`
                      : ''}
                    .
                  </span>
                  <button
                    type="button"
                    onClick={() => setCropMode('manual')}
                    className="text-[#4d7c0f] font-bold hover:underline"
                  >
                    Adjust Manually
                  </button>
                </div>
              ) : (
                <div className="space-y-4 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#66685c]">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Move className="w-3.5 h-3.5 text-[#4d7c0f]" />
                      Drag the preview frame or adjust sliders below
                    </span>
                    <div className="flex items-center gap-1.5">
                      {[
                        { label: 'Left', x: 0.25 },
                        { label: 'Center', x: 0.5 },
                        { label: 'Right', x: 0.75 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            setCropMode('manual');
                            setCropX(p.x);
                          }}
                          className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${
                            Math.abs(cropX - p.x) < 0.04
                              ? 'bg-[#141611] border-[#141611] text-[#d4fa4a]'
                              : 'bg-white border-[#141611]/10 text-[#525449] hover:text-[#141611]'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setCropMode('auto');
                          setCropX(clip?.speaker_x_norm ?? 0.5);
                          setCropY(clip?.crop_y_norm ?? 0.38);
                          setCropZoom(1.0);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-[#141611]/10 text-[10px] font-semibold text-[#525449] hover:text-[#141611]"
                        title="Reset back to Smart AI Auto-Tracking"
                      >
                        <RotateCcw className="w-2.5 h-2.5" /> Reset AI
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <div className="flex justify-between text-[11px] text-[#5a5c50] font-semibold mb-1">
                        <span>Horizontal (X)</span>
                        <span className="text-[#141611] font-mono">{Math.round(cropX * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={cropX}
                        onChange={(e) => {
                          setCropMode('manual');
                          setCropX(parseFloat(e.target.value));
                        }}
                        className="w-full accent-[#65a30d] cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-[#5a5c50] font-semibold mb-1">
                        <span>Vertical (Y)</span>
                        <span className="text-[#141611] font-mono">{Math.round(cropY * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={cropY}
                        onChange={(e) => {
                          setCropMode('manual');
                          setCropY(parseFloat(e.target.value));
                        }}
                        className="w-full accent-[#65a30d] cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-[#5a5c50] font-semibold mb-1">
                        <span className="flex items-center gap-1">
                          <ZoomIn className="w-3 h-3 text-[#4d7c0f]" /> Zoom
                        </span>
                        <span className="text-[#141611] font-mono">{cropZoom.toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={2}
                        step={0.05}
                        value={cropZoom}
                        onChange={(e) => {
                          setCropMode('manual');
                          setCropZoom(parseFloat(e.target.value));
                        }}
                        className="w-full accent-[#65a30d] cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Subtitles On/Off, Preset Styles & Full Customization */}
            <div className="cf-card p-5 rounded-3xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <label className="text-xs font-extrabold uppercase tracking-wider text-[#5a5c50] flex items-center gap-1.5">
                    <Captions className="w-3.5 h-3.5 text-[#4d7c0f]" />
                    Subtitles &amp; Text Styling
                  </label>
                  <p className="text-[11px] text-[#66685c] mt-0.5">
                    {captionsEnabled
                      ? `${subtitleCues.length} synced cue${subtitleCues.length === 1 ? '' : 's'} loaded from transcript`
                      : 'Hidden in preview & excluded from export (transcript cues kept saved)'}
                  </p>
                </div>
                <div className="inline-flex rounded-full border border-[#141611]/10 bg-[#f1ede1] p-1">
                  <button
                    type="button"
                    onClick={() => setCaptionsEnabled(true)}
                    aria-pressed={captionsEnabled}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all ${
                      captionsEnabled
                        ? 'bg-[#141611] text-[#d4fa4a] shadow-sm'
                        : 'text-[#66685c] hover:text-[#141611]'
                    }`}
                  >
                    Subtitles ON
                  </button>
                  <button
                    type="button"
                    onClick={() => setCaptionsEnabled(false)}
                    aria-pressed={!captionsEnabled}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all ${
                      !captionsEnabled
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'text-[#66685c] hover:text-[#141611]'
                    }`}
                  >
                    Subtitles OFF
                  </button>
                </div>
              </div>

              {!captionsEnabled ? (
                <div className="rounded-2xl cf-subcard px-4 py-3 text-xs text-[#5a5c50] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Subtitles are <strong className="text-rose-600">OFF</strong>. Click{' '}
                    <span className="text-[#141611] font-bold">Save &amp; Re-render</span> to export with zero burned-in captions.
                    You can switch subtitles back ON anytime without re-transcribing.
                  </span>
                  <button
                    type="button"
                    onClick={() => setCaptionsEnabled(true)}
                    className="text-[#4d7c0f] font-bold hover:underline"
                  >
                    Re-enable Subtitles
                  </button>
                </div>
              ) : (
                <>
                  {/* Subtitle Language Selector (English Default + Optional Track Switch) */}
                  <div className="rounded-2xl cf-subcard p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-[#141611] flex items-center gap-1.5">
                        <Languages className="w-3.5 h-3.5 text-[#4d7c0f]" />
                        Subtitle Language
                        {loadingSubtitles && (
                          <span className="text-[10px] font-medium text-[#4d7c0f] animate-pulse">
                            updating cues...
                          </span>
                        )}
                      </label>
                      <p className="text-[11px] text-[#66685c] mt-0.5">
                        Defaults to English; non-English speech is translated accurately without mixed scripts.
                        {clip?.detected_language ? (
                          <span className="ml-1 font-semibold text-[#141611]">
                            (Spoken: {formatSubtitleLangLabel(clip.detected_language)})
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <select
                      aria-label="Subtitle language"
                      value={subtitleLanguage}
                      onChange={(e) => setSubtitleLanguage(e.target.value)}
                      className="sm:w-56 px-3.5 py-2 rounded-2xl bg-white border border-[#141611]/10 text-xs font-semibold text-[#141611] focus:outline-none focus:border-[#84cc16]"
                    >
                      {!SUBTITLE_LANGUAGES.some((l) => l.id === subtitleLanguage) && (
                        <option value={subtitleLanguage}>{formatSubtitleLangLabel(subtitleLanguage)}</option>
                      )}
                      {SUBTITLE_LANGUAGES.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 8 Preset Styles */}
                  <div>
                    <p className="text-[11px] font-semibold text-[#5a5c50] mb-2">
                      Preset Styles (YouTube Shorts, Instagram Reels &amp; TikTok)
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {CAPTION_STYLE_OPTIONS.map((t) => {
                        const swatch = getSubtitlePreviewStyle(t.id, subtitleFont, 32, 0.36);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setCaptionTemplate(t.id)}
                            className={`p-2.5 rounded-2xl border text-left transition-all flex flex-col justify-between gap-2 ${
                              captionTemplate === t.id
                                ? 'bg-[#141611] border-[#141611] text-white shadow-md'
                                : 'bg-[#f7f4ec] border-[#141611]/10 text-[#141611] hover:border-[#84cc16]'
                            }`}
                          >
                            <div className="rounded-xl bg-[#191b14] py-1.5 px-2 text-center truncate">
                              <span style={{ ...swatch.container, fontSize: '11px' }}>
                                <span style={swatch.base}>Abc </span>
                                <span style={swatch.active}>Pop</span>
                              </span>
                            </div>
                            <div>
                              <p className="text-xs font-bold truncate">{t.name}</p>
                              <p
                                className={`text-[10px] line-clamp-1 ${
                                  captionTemplate === t.id ? 'text-[#d4fa4a]' : 'text-[#66685c]'
                                }`}
                              >
                                {t.platformTag}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Font Family & Font Size */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#141611]/10">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5a5c50] mb-1.5">
                        Font Family
                      </label>
                      <select
                        value={subtitleFont}
                        onChange={(e) => setSubtitleFont(e.target.value as SubtitleFont)}
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#141611]/10 text-xs text-[#141611] focus:outline-none focus:border-[#84cc16]"
                      >
                        {SUBTITLE_FONTS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-semibold text-[#5a5c50]">
                          Font Size: <span className="text-[#4d7c0f] font-extrabold">{subtitleFontSize}px</span>
                        </label>
                        <div className="flex gap-1">
                          {FONT_SIZE_PRESETS.map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              onClick={() => setSubtitleFontSize(p.size)}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                subtitleFontSize === p.size
                                  ? 'bg-[#141611] text-[#d4fa4a]'
                                  : 'bg-white text-[#525449] hover:text-[#141611] border border-[#141611]/10'
                              }`}
                            >
                              {p.label}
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
                        className="w-full accent-[#65a30d] cursor-pointer mt-1"
                      />
                    </div>
                  </div>

                  {/* Text Color & Active Word Highlight Color */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#141611]/10">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-semibold text-[#5a5c50]">Text Color</label>
                        <input
                          type="color"
                          aria-label="Custom subtitle text color"
                          value={subtitleTextColor.startsWith('#') && subtitleTextColor.length >= 7 ? subtitleTextColor.slice(0, 7) : '#ffffff'}
                          onChange={(e) => setSubtitleTextColor(e.target.value.toUpperCase())}
                          className="w-6 h-5 rounded cursor-pointer bg-transparent border-0"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {SUBTITLE_TEXT_COLOR_SWATCHES.map((s) => (
                          <button
                            key={s.label}
                            type="button"
                            onClick={() => setSubtitleTextColor(s.value)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-bold ${
                              subtitleTextColor === s.value
                                ? 'bg-[#141611] border-[#141611] text-[#d4fa4a]'
                                : 'bg-white border-[#141611]/10 text-[#525449] hover:text-[#141611]'
                            }`}
                          >
                            {s.value && (
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-black/20"
                                style={{ backgroundColor: s.value }}
                              />
                            )}
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-semibold text-[#5a5c50]">Active Highlight</label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSubtitleWordHighlight(!subtitleWordHighlight)}
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              subtitleWordHighlight
                                ? 'bg-[#d4fa4a]/50 border-[#84cc16] text-[#233600]'
                                : 'bg-white border-[#141611]/10 text-[#66685c]'
                            }`}
                          >
                            Word Sync: {subtitleWordHighlight ? 'ON' : 'OFF'}
                          </button>
                          <input
                            type="color"
                            aria-label="Custom active word highlight color"
                            value={
                              subtitleHighlightColor.startsWith('#') && subtitleHighlightColor.length >= 7
                                ? subtitleHighlightColor.slice(0, 7)
                                : '#ffd700'
                            }
                            onChange={(e) => setSubtitleHighlightColor(e.target.value.toUpperCase())}
                            className="w-6 h-5 rounded cursor-pointer bg-transparent border-0"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {SUBTITLE_HIGHLIGHT_SWATCHES.map((s) => (
                          <button
                            key={s.label}
                            type="button"
                            disabled={!subtitleWordHighlight}
                            onClick={() => setSubtitleHighlightColor(s.value)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-bold disabled:opacity-40 ${
                              subtitleHighlightColor === s.value
                                ? 'bg-[#141611] border-[#141611] text-[#d4fa4a]'
                                : 'bg-white border-[#141611]/10 text-[#525449] hover:text-[#141611]'
                            }`}
                          >
                            {s.value && (
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-black/20"
                                style={{ backgroundColor: s.value }}
                              />
                            )}
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Background Box Color */}
                  <div className="pt-3 border-t border-[#141611]/10">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-semibold text-[#5a5c50]">
                        Background Box / Pill
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-[#66685c]">Custom Box:</span>
                        <input
                          type="color"
                          aria-label="Custom subtitle background box color"
                          value={
                            subtitleBgColor.startsWith('#') && subtitleBgColor.length >= 7
                              ? subtitleBgColor.slice(0, 7)
                              : '#000000'
                          }
                          onChange={(e) => setSubtitleBgColor(`${e.target.value.toUpperCase()}CC`)}
                          className="w-6 h-5 rounded cursor-pointer bg-transparent border-0"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {SUBTITLE_BG_PRESETS.map((b) => (
                        <button
                          key={b.label}
                          type="button"
                          onClick={() => setSubtitleBgColor(b.value)}
                          className={`px-3 py-1 rounded-full border text-[10px] font-bold ${
                            subtitleBgColor === b.value
                              ? 'bg-[#141611] border-[#141611] text-[#d4fa4a]'
                              : 'bg-white border-[#141611]/10 text-[#525449] hover:text-[#141611]'
                          }`}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Outline/Shadow, Position & Animation */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[#141611]/10">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5a5c50] mb-1.5">
                        Outline / Shadow
                      </label>
                      <select
                        value={subtitleOutline}
                        onChange={(e) => setSubtitleOutline(e.target.value as SubtitleOutline)}
                        className="w-full px-3 py-2 rounded-2xl bg-white border border-[#141611]/10 text-xs text-[#141611] focus:outline-none focus:border-[#84cc16]"
                      >
                        {SUBTITLE_OUTLINE_OPTIONS.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#5a5c50] mb-1.5">
                        Subtitle Position
                      </label>
                      <div className="grid grid-cols-3 gap-1 rounded-full bg-[#f1ede1] border border-[#141611]/10 p-1">
                        {SUBTITLE_POSITION_OPTIONS.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSubtitlePosition(p.id)}
                            className={`py-1 rounded-full text-[11px] font-bold transition-all ${
                              subtitlePosition === p.id
                                ? 'bg-[#141611] text-[#d4fa4a]'
                                : 'text-[#66685c] hover:text-[#141611]'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#5a5c50] mb-1.5">
                        Caption Animation
                      </label>
                      <select
                        value={subtitleAnimation}
                        onChange={(e) => setSubtitleAnimation(e.target.value as SubtitleAnimation)}
                        className="w-full px-3 py-2 rounded-2xl bg-white border border-[#141611]/10 text-xs text-[#141611] focus:outline-none focus:border-[#84cc16]"
                      >
                        {SUBTITLE_ANIMATION_OPTIONS.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {(subtitleTextColor ||
                    subtitleHighlightColor ||
                    subtitleBgColor ||
                    subtitleOutline !== 'auto' ||
                    subtitlePosition !== 'bottom' ||
                    subtitleAnimation !== 'auto' ||
                    !subtitleWordHighlight) && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setSubtitleTextColor('');
                          setSubtitleHighlightColor('');
                          setSubtitleBgColor('');
                          setSubtitleOutline('auto');
                          setSubtitlePosition('bottom');
                          setSubtitleAnimation('auto');
                          setSubtitleWordHighlight(true);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5a5c50] hover:text-[#141611]"
                      >
                        <RotateCcw className="w-3 h-3" /> Reset custom overrides
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Editing Preset Style */}
            <div className="cf-card p-5 rounded-3xl">
              <label className="block text-xs font-extrabold uppercase tracking-wider text-[#5a5c50] mb-3">
                Color &amp; Style Preset
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setPreset(p.id)}
                    className={`p-3 rounded-2xl border text-left transition-all ${
                      preset === p.id
                        ? 'bg-[#141611] border-[#141611] text-white shadow-md'
                        : 'bg-[#f7f4ec] border-[#141611]/10 text-[#141611] hover:border-[#84cc16]'
                    }`}
                  >
                    <p className="text-xs font-bold">{p.name}</p>
                    <p className={`text-[10px] mt-0.5 line-clamp-1 ${preset === p.id ? 'text-[#d4fa4a]' : 'text-[#66685c]'}`}>
                      {p.desc}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Motion & Audio Processing */}
            <div className="cf-card p-5 rounded-3xl space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-[#141611] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#4d7c0f]" />
                    Dynamic Motion Zoom
                  </h4>
                  <p className="text-xs text-[#66685c]">Gradual punch-in across active speakers</p>
                </div>
                <input
                  type="checkbox"
                  checked={zoomEnabled}
                  onChange={(e) => setZoomEnabled(e.target.checked)}
                  className="w-5 h-5 accent-[#65a30d] rounded cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#141611]/10">
                <div>
                  <h4 className="text-sm font-bold text-[#141611] flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-[#4d7c0f]" />
                    Audio Loudness Normalization
                  </h4>
                  <p className="text-xs text-[#66685c]">Consistent EBU R128 broadcast loudness (-16 LUFS)</p>
                </div>
                <input
                  type="checkbox"
                  checked={normalizeAudio}
                  onChange={(e) => setNormalizeAudio(e.target.checked)}
                  className="w-5 h-5 accent-[#65a30d] rounded cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#141611]/10">
                <div>
                  <h4 className="text-sm font-bold text-[#141611] flex items-center gap-2">
                    <Scissors className="w-4 h-4 text-amber-600" />
                    Silence Removal (Synced A/V)
                  </h4>
                  <p className="text-xs text-[#66685c]">Tightens pauses &gt;0.65s while keeping captions in sync</p>
                </div>
                <input
                  type="checkbox"
                  checked={removeSilence}
                  onChange={(e) => setRemoveSilence(e.target.checked)}
                  className="w-5 h-5 accent-[#65a30d] rounded cursor-pointer"
                />
              </div>
            </div>
          </div>
        </div>
        </div>
      </main>
    </div>
  );
}

export default function EditorPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#11120e] flex items-center justify-center text-gray-300">Loading editor studio...</div>}>
      <EditorContent />
    </Suspense>
  );
}
