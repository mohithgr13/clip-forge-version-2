import type { CSSProperties } from 'react';
import type {
  AspectRatio,
  CaptionTemplate,
  SubtitleAnimation,
  SubtitleFont,
  SubtitleOutline,
  SubtitlePosition,
} from '@/types';

export interface CaptionStyleMeta {
  id: CaptionTemplate;
  name: string;
  desc: string;
  platformTag: string;
  defaultFont: string;
  textColor: string;
  highlightColor: string;
  bgColor: string;
  outlineColor: string;
  outlineWidth: number;
  shadowDepth: number;
  uppercase?: boolean;
  italic?: boolean;
  bold?: boolean;
  boxed?: boolean;
  marginVVert: number;
  marginVLand: number;
  defaultAnimation: Exclude<SubtitleAnimation, 'auto'>;
}

export const CAPTION_STYLE_OPTIONS: CaptionStyleMeta[] = [
  {
    id: 'karaoke',
    name: 'Karaoke Gold',
    desc: 'Crisp bold text with gold active word highlight',
    platformTag: 'YouTube Shorts',
    defaultFont: 'Arial',
    textColor: '#FFFFFF',
    highlightColor: '#FFD700',
    bgColor: 'transparent',
    outlineColor: '#000000',
    outlineWidth: 3,
    shadowDepth: 2,
    bold: true,
    marginVVert: 180,
    marginVLand: 68,
    defaultAnimation: 'none',
  },
  {
    id: 'bold_pop',
    name: 'Bold Pop',
    desc: 'Heavy uppercase Impact letters with magenta punch',
    platformTag: 'TikTok Viral',
    defaultFont: 'Impact',
    textColor: '#FFFFFF',
    highlightColor: '#FF80FF',
    bgColor: 'transparent',
    outlineColor: '#000000',
    outlineWidth: 4,
    shadowDepth: 2,
    uppercase: true,
    bold: true,
    marginVVert: 190,
    marginVLand: 72,
    defaultAnimation: 'pop',
  },
  {
    id: 'hormozi',
    name: 'Creator Viral',
    desc: 'High-energy creator look with thick dark stroke',
    platformTag: 'Reels & Shorts',
    defaultFont: 'Impact',
    textColor: '#FFFFFF',
    highlightColor: '#FFE500',
    bgColor: 'transparent',
    outlineColor: '#000000',
    outlineWidth: 5,
    shadowDepth: 3,
    uppercase: true,
    bold: true,
    marginVVert: 200,
    marginVLand: 76,
    defaultAnimation: 'pop',
  },
  {
    id: 'neon_glow',
    name: 'Neon Cyber',
    desc: 'Electric cyan highlight with glowing shadow aura',
    platformTag: 'Gaming & Tech',
    defaultFont: 'Trebuchet MS',
    textColor: '#FFFFFF',
    highlightColor: '#00FFFF',
    bgColor: 'transparent',
    outlineColor: '#004499',
    outlineWidth: 4,
    shadowDepth: 3,
    bold: true,
    marginVVert: 180,
    marginVLand: 68,
    defaultAnimation: 'none',
  },
  {
    id: 'cinematic_serif',
    name: 'Cinematic Serif',
    desc: 'Editorial italic serif styling for storytelling',
    platformTag: 'Podcast & Film',
    defaultFont: 'Georgia',
    textColor: '#F2F2F2',
    highlightColor: '#FFF4D8',
    bgColor: 'transparent',
    outlineColor: '#121212',
    outlineWidth: 2,
    shadowDepth: 2,
    italic: true,
    bold: false,
    marginVVert: 155,
    marginVLand: 60,
    defaultAnimation: 'fade',
  },
  {
    id: 'minimal',
    name: 'Minimal Clean',
    desc: 'Clean translucent dark pill for subtle readability',
    platformTag: 'Reels Clean',
    defaultFont: 'Segoe UI',
    textColor: '#DCDCDC',
    highlightColor: '#FFFFFF',
    bgColor: 'rgba(0,0,0,0.56)',
    outlineColor: '#000000',
    outlineWidth: 0,
    shadowDepth: 0,
    bold: false,
    boxed: true,
    marginVVert: 145,
    marginVLand: 56,
    defaultAnimation: 'fade',
  },
  {
    id: 'boxed',
    name: 'Dark Pill Box',
    desc: 'Solid high-contrast pill box with gold accent',
    platformTag: 'YouTube Shorts',
    defaultFont: 'Arial',
    textColor: '#FFFFFF',
    highlightColor: '#FFD700',
    bgColor: 'rgba(0,0,0,0.84)',
    outlineColor: '#000000',
    outlineWidth: 0,
    shadowDepth: 0,
    bold: true,
    boxed: true,
    marginVVert: 175,
    marginVLand: 68,
    defaultAnimation: 'none',
  },
  {
    id: 'typewriter',
    name: 'Terminal Mono',
    desc: 'Monospace tech aesthetic with phosphor green pop',
    platformTag: 'Dev & Explainer',
    defaultFont: 'Consolas',
    textColor: '#F0F0F0',
    highlightColor: '#96FF78',
    bgColor: 'rgba(12,16,8,0.82)',
    outlineColor: '#000000',
    outlineWidth: 0,
    shadowDepth: 0,
    bold: true,
    boxed: true,
    marginVVert: 165,
    marginVLand: 64,
    defaultAnimation: 'none',
  },
];

export const SUBTITLE_FONTS: { id: SubtitleFont; label: string; css: string }[] = [
  { id: 'auto', label: 'Auto (Preset Default)', css: 'inherit' },
  { id: 'Arial', label: 'Arial Bold', css: 'Arial, Helvetica, sans-serif' },
  { id: 'Impact', label: 'Impact (Viral Heavy)', css: 'Impact, "Arial Black", sans-serif' },
  { id: 'Segoe UI', label: 'Segoe UI Clean', css: '"Segoe UI", Inter, sans-serif' },
  { id: 'Trebuchet MS', label: 'Trebuchet MS', css: '"Trebuchet MS", sans-serif' },
  { id: 'Verdana', label: 'Verdana Wide', css: 'Verdana, Geneva, sans-serif' },
  { id: 'Georgia', label: 'Georgia Serif', css: 'Georgia, "Times New Roman", serif' },
  { id: 'Consolas', label: 'Consolas Mono', css: 'Consolas, "Courier New", monospace' },
];

export const FONT_SIZE_PRESETS: { label: string; size: number }[] = [
  { label: 'Small', size: 32 },
  { label: 'Medium', size: 44 },
  { label: 'Large', size: 56 },
  { label: 'XL', size: 68 },
];

export const SUBTITLE_LANGUAGES: { id: string; label: string }[] = [
  { id: 'en', label: 'English (Default)' },
  { id: 'original', label: 'Original Spoken Language' },
  { id: 'hi', label: 'Hindi' },
  { id: 'kn', label: 'Kannada' },
  { id: 'es', label: 'Spanish' },
  { id: 'fr', label: 'French' },
  { id: 'de', label: 'German' },
  { id: 'pt', label: 'Portuguese' },
  { id: 'ja', label: 'Japanese' },
  { id: 'ko', label: 'Korean' },
  { id: 'ar', label: 'Arabic' },
];

const EXTRA_LANG_NAMES: Record<string, string> = {
  ur: 'Urdu',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  mr: 'Marathi',
  bn: 'Bengali',
  gu: 'Gujarati',
  pa: 'Punjabi',
  it: 'Italian',
  zh: 'Chinese',
  ru: 'Russian',
  tr: 'Turkish',
  id: 'Indonesian',
};

export function formatSubtitleLangLabel(code?: string | null): string {
  const norm = (code || 'en').trim().toLowerCase().split('-')[0];
  const found = SUBTITLE_LANGUAGES.find((l) => l.id === norm);
  if (found) return found.label.replace(' (Default)', '');
  return EXTRA_LANG_NAMES[norm] || norm.toUpperCase();
}

export const ASPECT_RATIO_OPTIONS: { id: AspectRatio; name: string; desc: string; dims: string }[] = [
  { id: '9:16', name: '9:16 Vertical', desc: 'Shorts / Reels / TikTok', dims: '1080x1920' },
  { id: '1:1', name: '1:1 Square', desc: 'Instagram / LinkedIn Feed', dims: '1080x1080' },
  { id: '16:9', name: '16:9 Widescreen', desc: 'YouTube / Desktop', dims: '1920x1080' },
];

export const SUBTITLE_OUTLINE_OPTIONS: { id: SubtitleOutline; label: string }[] = [
  { id: 'auto', label: 'Preset Default' },
  { id: 'thin', label: 'Thin Stroke' },
  { id: 'thick', label: 'Heavy Stroke' },
  { id: 'shadow', label: 'Soft Shadow' },
  { id: 'none', label: 'Clean (No Stroke)' },
];

export const SUBTITLE_POSITION_OPTIONS: { id: SubtitlePosition; label: string }[] = [
  { id: 'bottom', label: 'Bottom' },
  { id: 'middle', label: 'Middle' },
  { id: 'top', label: 'Top' },
];

export const SUBTITLE_ANIMATION_OPTIONS: { id: SubtitleAnimation; label: string }[] = [
  { id: 'auto', label: 'Preset Default' },
  { id: 'pop', label: 'Pop Bounce' },
  { id: 'fade', label: 'Soft Fade' },
  { id: 'slide', label: 'Slide Reveal' },
  { id: 'none', label: 'Instant' },
];

export const SUBTITLE_TEXT_COLOR_SWATCHES: { label: string; value: string }[] = [
  { label: 'Auto', value: '' },
  { label: 'White', value: '#FFFFFF' },
  { label: 'Cream', value: '#F5EFE0' },
  { label: 'Yellow', value: '#FFE500' },
  { label: 'Cyan', value: '#00FFFF' },
  { label: 'Mint', value: '#96FF78' },
];

export const SUBTITLE_HIGHLIGHT_SWATCHES: { label: string; value: string }[] = [
  { label: 'Auto', value: '' },
  { label: 'Gold', value: '#FFD700' },
  { label: 'Yellow', value: '#FFE500' },
  { label: 'Cyan', value: '#00FFFF' },
  { label: 'Magenta', value: '#FF80FF' },
  { label: 'Green', value: '#78FF96' },
  { label: 'Orange', value: '#FF8A00' },
];

export const SUBTITLE_BG_PRESETS: { label: string; value: string }[] = [
  { label: 'Auto', value: '' },
  { label: 'None', value: 'transparent' },
  { label: 'Soft Dark', value: 'rgba(0,0,0,0.62)' },
  { label: 'Solid Black', value: 'rgba(0,0,0,0.88)' },
  { label: 'Indigo Pill', value: 'rgba(30,27,75,0.84)' },
  { label: 'Warm Pill', value: 'rgba(146,64,14,0.84)' },
];

export interface SubtitleCustomizationOverrides {
  textColor?: string | null;
  highlightColor?: string | null;
  bgColor?: string | null;
  outline?: SubtitleOutline | string | null;
  position?: SubtitlePosition | string | null;
  animation?: SubtitleAnimation | string | null;
  wordHighlight?: boolean;
  aspectRatio?: AspectRatio | string;
}

export function resolvePreviewFontCss(font: string | undefined, styleMeta: CaptionStyleMeta): string {
  const target = !font || font === 'auto' ? styleMeta.defaultFont : font;
  const match = SUBTITLE_FONTS.find((f) => f.id === target);
  return match ? match.css : `${target}, sans-serif`;
}

function buildTextShadow(outlineColor: string, outlineW: number, shadowD: number): string {
  if (outlineW <= 0 && shadowD <= 0) return 'none';
  const shadows: string[] = [];
  if (outlineW > 0) {
    const px = Math.max(1, Math.min(4, Math.round(outlineW * 0.55)));
    shadows.push(
      `${-px}px ${-px}px 0 ${outlineColor}`,
      `${px}px ${-px}px 0 ${outlineColor}`,
      `${-px}px ${px}px 0 ${outlineColor}`,
      `${px}px ${px}px 0 ${outlineColor}`,
      `0 ${px}px 0 ${outlineColor}`,
      `0 ${-px}px 0 ${outlineColor}`
    );
  }
  if (shadowD > 0) {
    const blur = Math.max(2, shadowD * 2);
    shadows.push(`0 ${Math.max(1, shadowD)}px ${blur}px rgba(0,0,0,0.82)`);
  }
  return shadows.join(', ');
}

export function getSubtitlePreviewStyle(
  template: CaptionTemplate | string,
  font: string | undefined,
  fontSize = 44,
  scale = 0.45,
  overrides: SubtitleCustomizationOverrides = {}
): {
  container: CSSProperties;
  base: CSSProperties;
  active: CSSProperties;
  positionStyle: CSSProperties;
  uppercase: boolean;
  wordHighlight: boolean;
  animation: Exclude<SubtitleAnimation, 'auto'>;
  position: SubtitlePosition;
} {
  const meta =
    CAPTION_STYLE_OPTIONS.find((c) => c.id === template) || CAPTION_STYLE_OPTIONS[0];
  const fontCss = resolvePreviewFontCss(font, meta);
  const clampedFs = Math.max(20, Math.min(84, Number(fontSize) || 44));
  const scaledPx = Math.max(10, Math.round(clampedFs * scale));

  const baseColor =
    overrides.textColor && overrides.textColor.trim() ? overrides.textColor.trim() : meta.textColor;
  const wordHighlight = overrides.wordHighlight !== false;
  const rawHighlight =
    overrides.highlightColor && overrides.highlightColor.trim()
      ? overrides.highlightColor.trim()
      : meta.highlightColor;
  const activeColor = wordHighlight ? rawHighlight : baseColor;

  let effectiveBg = meta.bgColor;
  let isBoxed = Boolean(meta.boxed);
  const bgOverride = (overrides.bgColor || '').trim();
  if (bgOverride && bgOverride.toLowerCase() !== 'auto' && bgOverride.toLowerCase() !== 'default') {
    if (bgOverride.toLowerCase() === 'transparent' || bgOverride.toLowerCase() === 'none') {
      effectiveBg = 'transparent';
      isBoxed = false;
    } else {
      effectiveBg = bgOverride;
      isBoxed = true;
    }
  }

  let outW = isBoxed ? 0 : meta.outlineWidth;
  let shadD = isBoxed ? 0 : meta.shadowDepth;
  const outMode = (overrides.outline || 'auto').toLowerCase();
  if (!isBoxed && outMode !== 'auto') {
    if (outMode === 'none') {
      outW = 0;
      shadD = 0;
    } else if (outMode === 'thin') {
      outW = 2;
      shadD = 1;
    } else if (outMode === 'thick') {
      outW = 4.5;
      shadD = 2;
    } else if (outMode === 'shadow') {
      outW = 1;
      shadD = 4;
    }
  } else if (!isBoxed && outMode === 'auto' && meta.boxed && effectiveBg === 'transparent') {
    outW = 3;
    shadD = 2;
  }

  const posRaw = (overrides.position || 'bottom').toLowerCase();
  const position: SubtitlePosition =
    posRaw === 'top' || posRaw === 'middle' ? posRaw : 'bottom';
  const ar = overrides.aspectRatio || '9:16';
  const isVertical = ar !== '16:9';
  const mvBottom = isVertical ? meta.marginVVert : meta.marginVLand;

  let positionStyle: CSSProperties;
  if (position === 'top') {
    positionStyle = {
      top: `${((135 / 1280) * 100).toFixed(2)}%`,
      left: '50%',
      transform: 'translateX(-50%)',
      width: '89%',
    };
  } else if (position === 'middle') {
    positionStyle = {
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      width: '89%',
    };
  } else {
    positionStyle = {
      bottom: `${((mvBottom / 1280) * 100).toFixed(2)}%`,
      left: '50%',
      transform: 'translateX(-50%)',
      width: '89%',
    };
  }

  const animRaw = (overrides.animation || 'auto').toLowerCase();
  const animation: Exclude<SubtitleAnimation, 'auto'> =
    animRaw === 'pop' || animRaw === 'fade' || animRaw === 'slide' || animRaw === 'none'
      ? animRaw
      : meta.defaultAnimation;

  const textShadow = buildTextShadow(meta.outlineColor, outW, shadD);

  return {
    container: {
      fontFamily: fontCss,
      fontSize: `${scaledPx}px`,
      fontWeight: meta.bold === false ? 500 : 800,
      fontStyle: meta.italic ? 'italic' : 'normal',
      textTransform: meta.uppercase ? 'uppercase' : 'none',
      letterSpacing: meta.id === 'typewriter' ? '0.03em' : meta.uppercase ? '0.02em' : 'normal',
      lineHeight: 1.24,
      backgroundColor: isBoxed ? effectiveBg : 'transparent',
      padding: isBoxed ? '0.2em 0.48em' : '0',
      borderRadius: isBoxed ? '0.28em' : '0',
      textShadow,
      display: 'inline-block',
      maxWidth: '100%',
      wordBreak: 'break-word',
      boxDecorationBreak: 'clone',
    },
    base: {
      color: baseColor,
    },
    active: {
      color: activeColor,
      textShadow: wordHighlight
        ? `${textShadow !== 'none' ? textShadow + ', ' : ''}0 0 8px ${activeColor}55`
        : textShadow,
    },
    positionStyle,
    uppercase: Boolean(meta.uppercase),
    wordHighlight,
    animation,
    position,
  };
}
