import axios from "axios";
import type {
  Clip,
  CreditStatus,
  DashboardStats,
  PlanInfo,
  Project,
  User,
} from "@/types";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
export const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, "");

export function getMediaUrl(path?: string | null): string {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${API_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { "Content-Type": "application/json" },
});

// ── Request interceptor: attach Bearer token ──
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("clipforge_token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

// ── Response interceptor: redirect on 401 & surface clear errors ──
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (
      error.response?.status === 401 &&
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/login") &&
      !window.location.pathname.startsWith("/signup")
    ) {
      localStorage.removeItem("clipforge_token");
      window.location.href = "/login";
    }
    if (!error.response) {
      error.message = `Cannot reach backend server at ${API_BASE_URL}. Ensure the FastAPI server is running on port 8000.`;
    } else if (error.response?.data?.detail) {
      error.message =
        typeof error.response.data.detail === "string"
          ? error.response.data.detail
          : JSON.stringify(error.response.data.detail);
    }
    return Promise.reject(error);
  }
);

export type UserProfile = User;
export type { Project, Clip, PlanInfo as Plan, CreditStatus };

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

// ── Auth ──
export const login = async (email: string, password: string): Promise<AuthResponse> => {
  const { data } = await api.post<AuthResponse>("/auth/login", { email, password });
  return data;
};

export const signup = async (
  email: string,
  password: string,
  full_name?: string
): Promise<AuthResponse> => {
  const { data } = await api.post<AuthResponse>("/auth/signup", { email, password, full_name });
  return data;
};

export const getMe = async (): Promise<User> => {
  const { data } = await api.get<User>("/auth/me");
  return data;
};

export const changePassword = async (
  current_password: string,
  new_password: string
): Promise<{ message: string }> => {
  const { data } = await api.put<{ message: string }>("/auth/password", {
    current_password,
    new_password,
  });
  return data;
};

export const deleteAccount = async (): Promise<{ message: string }> => {
  const { data } = await api.delete<{ message: string }>("/auth/me");
  return data;
};

// ── Projects ──
export const getProjects = async (): Promise<Project[]> => {
  const { data } = await api.get<{ projects?: Project[] } | Project[]>("/projects");
  return Array.isArray(data) ? data : data.projects || [];
};

export const getDashboard = async (): Promise<DashboardStats> => {
  const { data } = await api.get<DashboardStats>("/dashboard");
  return data;
};

export const uploadVideo = async (file: File, title?: string): Promise<Project & { project_id?: string }> => {
  const formData = new FormData();
  formData.append("file", file);
  if (title) formData.append("title", title);
  const { data } = await api.post<Project & { project_id?: string }>("/projects/upload", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data;
};

export const submitYouTube = async (url: string, title?: string): Promise<Project & { project_id?: string }> => {
  const { data } = await api.post<Project & { project_id?: string }>("/projects/youtube", { url, title });
  return data;
};

export const getProjectStatus = async (projectId: string): Promise<Project> => {
  const { data } = await api.get<Project>(`/projects/${projectId}`);
  return data;
};

export const deleteProject = async (projectId: string): Promise<void> => {
  await api.delete(`/projects/${projectId}`);
};

// ── Clips ──
export const generateClips = async (
  projectId: string,
  config?: Record<string, any>,
  force = false
): Promise<{ message: string; credits_remaining?: number }> => {
  const { data } = await api.post<{ message: string; credits_remaining?: number }>(
    `/projects/${projectId}/generate${force ? "?force=true" : ""}`,
    config ? { project_id: projectId, ...config } : undefined
  );
  return data;
};

export const getClips = async (projectId: string): Promise<Clip[]> => {
  const { data } = await api.get<Clip[]>(`/projects/${projectId}/clips`);
  return data;
};

export const getClip = async (clipId: string): Promise<Clip> => {
  const { data } = await api.get<Clip>(`/clips/${clipId}`);
  return data;
};

export const getClipSubtitles = async (
  clipId: string,
  params?: { start_time?: number; end_time?: number; aspect_ratio?: string; subtitle_language?: string }
): Promise<{
  clip_id: string;
  start_time: number;
  end_time: number;
  aspect_ratio: string;
  subtitle_language?: string;
  detected_language?: string | null;
  cues: import('@/types').SubtitleCue[];
}> => {
  const { data } = await api.get(`/clips/${clipId}/subtitles`, { params });
  return data;
};

export const updateClip = async (
  clipId: string,
  updates: Partial<{
    title: string;
    start_time: number;
    end_time: number;
    preset: string;
    aspect_ratio: string;
    caption_template: string;
    subtitle_font_size: number;
    subtitle_font: string;
    subtitle_text_color: string | null;
    subtitle_highlight_color: string | null;
    subtitle_bg_color: string | null;
    subtitle_outline: string;
    subtitle_position: string;
    subtitle_animation: string;
    subtitle_word_highlight: boolean;
    subtitle_language: string;
    add_captions: boolean;
    add_zoom: boolean;
    remove_silence: boolean;
    normalize_audio: boolean;
    speaker_x_norm: number;
    crop_y_norm: number;
    crop_zoom: number;
    crop_mode: 'auto' | 'manual';
  }>
): Promise<Clip> => {
  const { data } = await api.put<Clip>(`/clips/${clipId}`, updates);
  return data;
};

export const deleteClip = async (clipId: string): Promise<void> => {
  await api.delete(`/clips/${clipId}`);
};

// ── Plans & Credits ──
export const getPlans = async (): Promise<PlanInfo[]> => {
  const { data } = await api.get<Record<string, any> | PlanInfo[]>("/plans");
  if (Array.isArray(data)) return data;
  return Object.entries(data).map(([id, info]) => ({
    id,
    name: info.name,
    price: info.price,
    interval: "month",
    credits: info.limits?.monthly_credits ?? (id === "business" ? 500 : id === "pro" ? 100 : 10),
    features: info.features || [],
    limits: info.limits || {},
  }));
};

export const getCredits = async (): Promise<CreditStatus> => {
  const { data } = await api.get<CreditStatus>("/users/credits");
  return data;
};

export const upgradePlan = async (
  plan: string,
  billing_cycle: "monthly" | "annual" = "monthly"
): Promise<{ message: string; user: User }> => {
  const { data } = await api.post<{ message: string; user: User }>("/users/upgrade", {
    plan,
    billing_cycle,
  });
  return data;
};

export const logoutSession = async (): Promise<void> => {
  await api.post("/auth/logout");
};

export const pingActivity = async (): Promise<{ status: string; last_active_at?: string }> => {
  const { data } = await api.post<{ status: string; last_active_at?: string }>("/auth/ping");
  return data;
};

// ── Admin Dashboard, Analytics & User Management ──────────────────────────

export interface AdminKpis {
  total_users: number;
  logged_in_users: number;
  currently_active_users: number;
  active_today: number;
  active_7d: number;
  active_30d: number;
  registrations_today: number;
  registrations_this_month: number;
  registrations_last_30d: number;
  registrations_prev_30d: number;
  user_growth_pct: number;
  total_logins: number;
  suspended_users: number;
  admin_users: number;
  active_sessions_count: number;
  total_videos_processed: number;
  completed_videos: number;
  total_clips_generated: number;
  active_window_minutes: number;
  active_definition: string;
  generated_at: string;
}

export interface AdminUserRecord {
  id: string;
  full_name: string;
  email: string;
  avatar_url: string;
  plan: string;
  role: string;
  status: string;
  credits: number;
  login_count: number;
  videos_count: number;
  clips_count: number;
  videos_processed: number;
  clips_generated: number;
  active_sessions: number;
  is_currently_active: boolean;
  created_at: string | null;
  last_login_at: string | null;
  last_active_at: string | null;
}

export interface AdminDailyPoint {
  date: string;
  label: string;
  registrations: number;
  active_users: number;
  logins: number;
}

export interface AdminMonthlyPoint {
  month: string;
  label: string;
  active_users: number;
  registrations: number;
  logins: number;
  videos: number;
  clips: number;
}

export interface AdminPlanBreakdownItem {
  plan: string;
  count: number;
}

export interface AuthActivityEvent {
  id: string;
  user_id: string | null;
  email: string | null;
  event_type: string;
  ip_address?: string;
  user_agent?: string;
  details?: string | null;
  created_at: string;
}

export interface AdminAuditLogItem {
  id: string;
  admin_user_id: string | null;
  admin_email: string | null;
  action: string;
  target_user_id: string | null;
  target_email: string | null;
  details?: Record<string, unknown> | string | null;
  ip_address?: string;
  created_at: string;
}

export interface AdminCreditTransaction {
  id: string;
  user_id: string;
  amount: number;
  balance_after: number;
  description: string;
  created_at: string;
}

export interface AdminOverviewResponse {
  kpis: AdminKpis;
  recent_activity: AuthActivityEvent[];
}

export interface AdminAnalyticsResponse {
  kpis: AdminKpis;
  days: number;
  daily_series: AdminDailyPoint[];
  monthly_series: AdminMonthlyPoint[];
  plan_breakdown: AdminPlanBreakdownItem[];
  most_active_users: AdminUserRecord[];
}

export interface AdminUsersQuery {
  search?: string;
  status?: string;
  plan?: string;
  role?: string;
  sort_by?: string;
  sort_dir?: "asc" | "desc";
  skip?: number;
  limit?: number;
}

export interface AdminUsersResponse {
  users: AdminUserRecord[];
  total: number;
  summary: {
    active: number;
    suspended: number;
    currently_active: number;
    admins: number;
  };
}

export interface AdminUserDetailResponse {
  user: AdminUserRecord;
  events: AuthActivityEvent[];
  credit_transactions: AdminCreditTransaction[];
}

export interface AdminUserUpdatePayload {
  status?: "active" | "suspended";
  role?: "user" | "admin";
  plan?: string;
  credits_delta?: number;
  full_name?: string;
}

export const getAdminOverview = async (): Promise<AdminOverviewResponse> => {
  const { data } = await api.get<AdminOverviewResponse>("/admin/overview");
  return data;
};

export const getAdminAnalytics = async (days = 30): Promise<AdminAnalyticsResponse> => {
  const { data } = await api.get<AdminAnalyticsResponse>("/admin/analytics", {
    params: { days },
  });
  return data;
};

export const getAdminUsers = async (params: AdminUsersQuery = {}): Promise<AdminUsersResponse> => {
  const { data } = await api.get<AdminUsersResponse>("/admin/users", { params });
  return data;
};

export const getAdminUserDetail = async (userId: string): Promise<AdminUserDetailResponse> => {
  const { data } = await api.get<AdminUserDetailResponse>(`/admin/users/${userId}`);
  return data;
};

export const updateAdminUser = async (
  userId: string,
  payload: AdminUserUpdatePayload
): Promise<{ message: string; changes: Record<string, unknown>; user: AdminUserRecord | null }> => {
  const { data } = await api.patch(`/admin/users/${userId}`, payload);
  return data;
};

export const revokeAdminUserSessions = async (
  userId: string
): Promise<{ message: string; revoked_count: number }> => {
  const { data } = await api.post(`/admin/users/${userId}/revoke-sessions`);
  return data;
};

export const getAdminActivity = async (
  limit = 60,
  user_id?: string
): Promise<{ events: AuthActivityEvent[] }> => {
  const { data } = await api.get<{ events: AuthActivityEvent[] }>("/admin/activity", {
    params: { limit, ...(user_id ? { user_id } : {}) },
  });
  return data;
};

export const getAdminAuditLogs = async (
  limit = 60
): Promise<{ logs: AdminAuditLogItem[] }> => {
  const { data } = await api.get<{ logs: AdminAuditLogItem[] }>("/admin/audit-logs", {
    params: { limit },
  });
  return data;
};

export interface PipelineMetricRun {
  id: string;
  project_id: string;
  project_title?: string | null;
  user_id?: string;
  job_type: string;
  source_duration_sec: number;
  clips_generated: number;
  encoder_used: string;
  worker_count: number;
  queue_wait_ms: number;
  ingestion_ms: number;
  audio_extract_ms: number;
  transcription_ms: number;
  analysis_ms: number;
  render_ms: number;
  upload_ms: number;
  first_clip_ready_ms: number;
  total_ms: number;
  cpu_percent: number;
  gpu_percent: number;
  ram_used_mb: number;
  ram_percent: number;
  status: string;
  created_at: string;
}

export interface AdminPerformanceResponse {
  hardware: {
    selected_encoder: string;
    selected_label: string;
    hw_decode?: string | null;
    hardware_accelerated: boolean;
    cpu_count: number;
    render_workers: number;
    transcription_workers: number;
    probe_ms?: number;
    probes: Record<string, { available: boolean; label: string; error?: string }>;
  };
  resources: {
    cpu_percent: number;
    gpu_percent: number;
    ram_used_mb: number;
    ram_total_mb: number;
    ram_percent: number;
  };
  queue: {
    backend: string;
    redis_connected: boolean;
    max_workers: number;
    queued_count: number;
    running_count: number;
    active_live_jobs: number;
    recent_jobs: Array<Record<string, unknown>>;
  };
  summary: {
    total_runs: number;
    completed_runs: number;
    avg_queue_wait_ms: number;
    avg_ingestion_ms: number;
    avg_audio_extract_ms: number;
    avg_transcription_ms: number;
    avg_analysis_ms: number;
    avg_render_ms: number;
    avg_upload_ms: number;
    avg_first_clip_ready_ms: number;
    avg_total_ms: number;
    sub_5min_rate_pct: number;
  };
  runs: PipelineMetricRun[];
}

export const getAdminPerformance = async (limit = 30): Promise<AdminPerformanceResponse> => {
  const { data } = await api.get<AdminPerformanceResponse>("/admin/performance", {
    params: { limit },
  });
  return data;
};

export const stopLiveCapture = async (
  projectId: string
): Promise<{ project_id: string; stop_requested: boolean }> => {
  const { data } = await api.post(`/projects/${projectId}/stop-live`);
  return data;
};

export default api;
