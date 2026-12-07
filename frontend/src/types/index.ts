export type ProcessingStatus =
  | 'pending'
  | 'uploading'
  | 'downloading'
  | 'extracting_audio'
  | 'transcribing'
  | 'analyzing'
  | 'generating_clips'
  | 'rendering'
  | 'completed'
  | 'failed';

export type ClipCategory =
  | 'thrilling'
  | 'funny'
  | 'emotional'
  | 'surprising'
  | 'informative'
  | 'powerful'
  | 'hook';

export type EditingPreset =
  | 'podcast'
  | 'gaming'
  | 'motivational'
  | 'cinematic'
  | 'funny'
  | 'educational';

export type AspectRatio = '9:16' | '1:1' | '16:9';

export type CaptionTemplate =
  | 'karaoke'
  | 'bold_pop'
  | 'hormozi'
  | 'neon_glow'
  | 'cinematic_serif'
  | 'minimal'
  | 'boxed'
  | 'typewriter';

export type SubtitleFont =
  | 'auto'
  | 'Arial'
  | 'Impact'
  | 'Segoe UI'
  | 'Trebuchet MS'
  | 'Verdana'
  | 'Georgia'
  | 'Consolas';

export type SubtitleOutline = 'auto' | 'none' | 'thin' | 'thick' | 'shadow';
export type SubtitlePosition = 'bottom' | 'middle' | 'top';
export type SubtitleAnimation = 'auto' | 'pop' | 'fade' | 'slide' | 'none';

export interface SubtitleWord {
  word: string;
  start: number;
  end: number;
  dur?: number;
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
  speaker?: string;
  words: SubtitleWord[];
}

export interface User {
  id: string;
  email: string;
  full_name?: string;
  avatar_url?: string;
  plan: string;
  role?: string;
  status?: string;
  credits: number;
  credits_remaining?: number;
  videos_processed: number;
  clips_generated: number;
  login_count?: number;
  created_at?: string;
  last_login_at?: string;
  last_active_at?: string;
}

export interface Project {
  id: string;
  user_id: string;
  title: string;
  source_type: string;
  source_url?: string;
  duration?: number;
  resolution?: string;
  status: ProcessingStatus;
  progress?: number;
  current_step?: string;
  message?: string;
  clips_count: number;
  clips_ready?: number;
  is_live?: boolean;
  first_clip_ready_ms?: number | null;
  perf_summary?: Record<string, any> | null;
  created_at: string;
  updated_at?: string;
}

export interface QualityReport {
  passed: boolean;
  checks?: Record<string, boolean>;
  failures?: string[];
  actual_duration?: number;
  resolution?: string;
  mean_volume_db?: number | null;
  retries_used?: number;
  summary?: string;
}

export interface CropKeyframe {
  t: number;
  cx: number;
  cy: number;
  z?: number;
  cut?: boolean;
}

export type ExportPreset = 'custom' | 'youtube_shorts' | 'instagram_reels';
export type ClipReviewStatus = 'pending' | 'approved' | 'rejected';

export interface ClipEditorial {
  score_basis?: 'model_estimate' | 'local_estimate' | 'manual_edit' | 'visual_only';
  score_breakdown?: Record<string, number | null>;
  retention_phases?: Record<string, number>;
  keywords?: string[];
  hook_quote?: string;
  hook_suggestion?: string;
  hook_text?: string;
  review_status?: ClipReviewStatus;
  export_preset?: ExportPreset;
  background_music?: boolean;
  caption_edits?: Record<string, string>;
}

export interface ClipMoment {
  start_time: number;
  end_time: number;
  title: string;
  engagement_score: number;
}

export interface Clip {
  id: string;
  project_id: string;
  title: string;
  description: string;
  category: ClipCategory;
  start_time: number;
  end_time: number;
  duration: number;
  engagement_score: number;
  hook_strength?: number;
  emotional_intensity?: number;
  curiosity?: number;
  story_completeness?: number;
  visual_engagement?: number;
  shareability?: number;
  surprise_factor?: number;
  information_value?: number;
  reasoning?: string;
  transcript_excerpt?: string;
  quality_report?: QualityReport | null;
  editorial?: ClipEditorial | null;
  candidate_moments?: ClipMoment[];
  preset: EditingPreset;
  aspect_ratio: AspectRatio;
  caption_template?: CaptionTemplate;
  subtitle_font_size?: number;
  subtitle_font?: SubtitleFont | string;
  has_captions: boolean;
  add_zoom?: boolean;
  remove_silence?: boolean;
  normalize_audio?: boolean;
  speaker_x_norm?: number;
  crop_y_norm?: number;
  crop_zoom?: number;
  crop_mode?: 'auto' | 'manual' | string;
  crop_keyframes?: CropKeyframe[] | null;
  source_video_url?: string | null;
  source_resolution?: string | null;
  subtitle_text_color?: string | null;
  subtitle_highlight_color?: string | null;
  subtitle_bg_color?: string | null;
  subtitle_outline?: SubtitleOutline | string;
  subtitle_position?: SubtitlePosition | string;
  subtitle_animation?: SubtitleAnimation | string;
  subtitle_word_highlight?: boolean;
  subtitle_language?: string;
  detected_language?: string | null;
  subtitle_cues?: SubtitleCue[] | null;
  video_url?: string;
  thumbnail_url?: string;
  status: ProcessingStatus;
  created_at: string;
}

export interface DashboardStats {
  total_videos: number;
  total_clips: number;
  credits_remaining: number;
  plan: string;
  recent_projects: Project[];
}

export interface PlanInfo {
  id: string;
  name: string;
  price: number;
  interval?: string;
  credits?: number;
  features: string[];
  limits?: Record<string, any>;
}

export interface CreditTransaction {
  id: string;
  delta: number;
  balance_after: number;
  reason: string;
  project_id?: string | null;
  created_at: string;
}

export interface CreditStatus {
  credits: number;
  credits_remaining: number;
  plan: string;
  limits: Record<string, any>;
  monthly_uploads_used: number;
  monthly_uploads_limit: number;
  transactions: CreditTransaction[];
}
