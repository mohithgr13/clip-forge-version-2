'use client';

import { useEffect, useState, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import {
  Sparkles,
  Volume2,
  FileText,
  Brain,
  Scissors,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  Download,
  Sliders,
  StopCircle,
  Zap,
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import api, { getMediaUrl, stopLiveCapture } from '@/lib/api';
import type { Clip } from '@/types';

type StepStatus = 'pending' | 'active' | 'done' | 'failed';

interface Step {
  id: string;
  name: string;
  desc: string;
  icon: any;
  statusKey: string;
}

const PIPELINE_STEPS: Step[] = [
  {
    id: 'download',
    name: 'Video Download',
    desc: 'Downloading video from source (YouTube / upload)',
    icon: Download,
    statusKey: 'downloading',
  },
  {
    id: 'extract',
    name: 'Audio Extraction',
    desc: 'Isolating high-fidelity audio track with FFmpeg',
    icon: Volume2,
    statusKey: 'extracting_audio',
  },
  {
    id: 'transcribe',
    name: 'Whisper Speech-to-Text',
    desc: 'Generating word-level accurate timestamped transcription',
    icon: FileText,
    statusKey: 'transcribing',
  },
  {
    id: 'analyze',
    name: 'AI Context & Hook Detection',
    desc: 'Deep learning semantic analysis to score viral potential (0-100)',
    icon: Brain,
    statusKey: 'analyzing',
  },
  {
    id: 'generate',
    name: 'Short-Form Clip Generation',
    desc: 'Selecting optimal start/end timestamps and preserving context',
    icon: Scissors,
    statusKey: 'generating_clips',
  },
  {
    id: 'render',
    name: 'Smart Framing & Captions',
    desc: 'Reframing to selected aspect ratio and rendering animated subtitles',
    icon: Sparkles,
    statusKey: 'rendering',
  },
];

function ProcessingContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const projectId = params.id as string;
  const router = useRouter();
  const forceRun = searchParams.get('reanalyze') === '1';

  const [status, setStatus] = useState<string>('downloading');
  const [progress, setProgress] = useState(5);
  const [currentStepMsg, setCurrentStepMsg] = useState('Preparing...');
  const [errorMsg, setErrorMsg] = useState('');
  const [projectTitle, setProjectTitle] = useState('Video Project');
  const [readyClips, setReadyClips] = useState<Clip[]>([]);
  const [isLive, setIsLive] = useState(false);
  const [stoppingLive, setStoppingLive] = useState(false);
  const [firstClipMs, setFirstClipMs] = useState<number | null>(null);
  const [perfSummary, setPerfSummary] = useState<Record<string, any> | null>(null);
  const [runKey, setRunKey] = useState(0);
  const generationTriggered = useRef(false);
  const pollErrorsRef = useRef(0);

  const fetchReadyClips = async () => {
    try {
      const cRes = await api.get(`/clips/project/${projectId}`);
      const list: Clip[] = Array.isArray(cRes.data) ? cRes.data : cRes.data?.clips || [];
      if (list.length > 0) {
        setReadyClips(list);
      }
    } catch {
      // Ignore while initializing
    }
  };

  useEffect(() => {
    let intervalId: any;
    let cancelled = false;
    pollErrorsRef.current = 0;

    const getStoredConfig = () => {
      try {
        const raw = sessionStorage.getItem(`clipforge_gen_config_${projectId}`);
        if (raw) {
          return JSON.parse(raw);
        }
      } catch {
        // Ignore storage read failure
      }
      return undefined;
    };

    const triggerGeneration = async (force: boolean) => {
      const cfg = getStoredConfig();
      await api.post(
        `/projects/${projectId}/generate${force ? '?force=true' : ''}`,
        cfg ? { ...cfg, project_id: projectId } : undefined
      );
      try {
        sessionStorage.removeItem(`clipforge_gen_config_${projectId}`);
      } catch {
        // Ignore
      }
    };

    const checkStatus = async () => {
      try {
        const pRes = await api.get(`/projects/${projectId}`);
        const proj = pRes.data;
        if (proj && !cancelled) {
          pollErrorsRef.current = 0;
          setProjectTitle(proj.title || 'Video Project');
          setIsLive(Boolean(proj.is_live));
          if (proj.first_clip_ready_ms) setFirstClipMs(proj.first_clip_ready_ms);
          if (proj.perf_summary) setPerfSummary(proj.perf_summary);
          const st = proj.status || 'pending';
          setStatus(st);
          setProgress(proj.progress ?? getProgressFromStatus(st));
          if (proj.current_step) setCurrentStepMsg(proj.current_step);

          if ((proj.clips_ready || proj.clips_count || 0) > 0) {
            await fetchReadyClips();
          }

          if (
            (st === 'pending' || (forceRun && st === 'completed' && runKey === 0)) &&
            !generationTriggered.current
          ) {
            generationTriggered.current = true;
            setCurrentStepMsg('Starting AI analysis pipeline...');
            try {
              await triggerGeneration(forceRun);
              setStatus('extracting_audio');
            } catch (genErr: any) {
              const code = genErr?.response?.status;
              if (code === 402 || code === 403 || code === 404) {
                setStatus('failed');
                setErrorMsg(genErr?.response?.data?.detail || genErr?.message || 'Project could not be started.');
                clearInterval(intervalId);
              } else {
                generationTriggered.current = false;
              }
            }
          } else if (st === 'completed') {
            setProgress(100);
            setCurrentStepMsg('Complete! Your verified clips are ready.');
            clearInterval(intervalId);
          } else if (st === 'failed') {
            setErrorMsg(proj.message || proj.current_step || 'Processing failed');
            clearInterval(intervalId);
          }
        }
      } catch (err: any) {
        if (err?.response?.status === 401) return;
        try {
          const res = await api.get(`/videos/${projectId}/status`);
          const data = res.data;
          if (data.status && !cancelled) {
            pollErrorsRef.current = 0;
            setStatus(data.status);
            setProgress(data.progress || 20);
            if (data.current_step) setCurrentStepMsg(data.current_step);
            if (data.message) setCurrentStepMsg(data.message);

            if (data.status === 'completed') {
              setProgress(100);
              clearInterval(intervalId);
            } else if (data.status === 'failed') {
              setErrorMsg(data.error || data.message || 'Processing failed');
              clearInterval(intervalId);
            }
          }
        } catch (e: any) {
          if (e?.response?.status === 401) return;
          pollErrorsRef.current += 1;
          if (e?.response?.status === 404 || pollErrorsRef.current >= 4) {
            const msg =
              e?.response?.status === 404
                ? 'Project not found (the server may have restarted). Please submit your video again.'
                : e?.message || 'Unable to reach backend server while checking processing status.';
            setStatus('failed');
            setErrorMsg(msg);
            setCurrentStepMsg('Connection lost');
            clearInterval(intervalId);
          }
        }
      }
    };

    checkStatus();
    intervalId = setInterval(checkStatus, 2500);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [projectId, runKey, forceRun]);

  const handleStopLive = async () => {
    setStoppingLive(true);
    try {
      await stopLiveCapture(projectId);
    } catch {
      // Ignore
    }
  };

  const handleRetry = async () => {
    setErrorMsg('');
    setStatus('extracting_audio');
    setProgress(10);
    setCurrentStepMsg('Retrying AI pipeline...');
    generationTriggered.current = true;
    try {
      await api.post(`/projects/${projectId}/generate?force=true`);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || err?.message || 'Retry failed');
      setStatus('failed');
      return;
    }
    setRunKey((k) => k + 1);
  };

  function getProgressFromStatus(st: string): number {
    const map: Record<string, number> = {
      downloading: 5,
      pending: 10,
      extracting_audio: 20,
      transcribing: 35,
      analyzing: 55,
      generating_clips: 75,
      rendering: 90,
      completed: 100,
      failed: 0,
    };
    return map[st] ?? 15;
  }

  const getStepState = (stepIndex: number): StepStatus => {
    const stepOrder = [
      'downloading',
      'extracting_audio',
      'transcribing',
      'analyzing',
      'generating_clips',
      'rendering',
    ];

    if (status === 'completed') return 'done';
    if (status === 'failed') return 'failed';

    let currentIndex = stepOrder.indexOf(status);
    if (status === 'pending') currentIndex = 0;

    if (currentIndex === -1) {
      return stepIndex === 0 ? 'active' : 'pending';
    }

    if (status === 'pending' && stepIndex === 0) return 'done';
    if (status === 'pending' && stepIndex === 1) return 'active';

    if (stepIndex < currentIndex) return 'done';
    if (stepIndex === currentIndex) return 'active';
    return 'pending';
  };

  return (
    <div className="cf-app-shell">
      <Sidebar />

      <main className="cf-main-canvas overflow-y-auto px-6 py-10 pl-16 lg:px-12 flex flex-col justify-center">
        <div className="max-w-4xl w-full mx-auto">
          {/* Header */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#141611] text-[#d4fa4a] text-xs font-bold uppercase tracking-wider mb-4">
              <Sparkles className="w-3.5 h-3.5 animate-pulse" />
              AI Processing Engine Active
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#141611]">
              Forging Your <span className="gradient-text">Viral Clips</span>
            </h1>
            <p className="text-[#66685c] mt-2 text-sm sm:text-base max-w-lg mx-auto">
              {projectTitle !== 'Video Project' && (
                <span className="text-[#141611] font-bold">{projectTitle} — </span>
              )}
              Scanning sentiment, hooks, speaker framing, and word-synced captions.
            </p>
          </div>

          {/* Card */}
          <div className="cf-card p-7 sm:p-10 rounded-[28px] relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#d4fa4a] via-[#84cc16] to-[#d4fa4a]" />

            <div className="flex items-center justify-between mb-3 text-sm font-bold">
              <span className="text-[#141611] flex items-center gap-2">
                {status === 'completed' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#4d7c0f]" />
                ) : status === 'failed' ? (
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                ) : (
                  <Loader2 className="w-4 h-4 animate-spin text-[#65a30d]" />
                )}
                {currentStepMsg}
              </span>
              <span className="text-[#4d7c0f] text-base font-extrabold">{progress}%</span>
            </div>

            <div className="w-full h-3 rounded-full bg-[#e6e1d3] overflow-hidden mb-8">
              <div
                className="h-full bg-gradient-to-r from-[#d4fa4a] to-[#65a30d] rounded-full transition-all duration-700 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>

            {/* Pipeline Step List */}
            <div className="space-y-3.5 mb-8">
              {PIPELINE_STEPS.map((step, idx) => {
                const state = getStepState(idx);
                const Icon = step.icon;

                return (
                  <div
                    key={step.id}
                    className={`p-4 rounded-2xl border transition-all duration-300 flex items-center justify-between ${
                      state === 'active'
                        ? 'bg-[#141611] border-[#d4fa4a]/40 text-white shadow-lg'
                        : state === 'done'
                        ? 'bg-[#f1ede1] border-[#84cc16]/40 text-[#141611]'
                        : 'bg-[#f7f4ec] border-[#141611]/8 opacity-55'
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                          state === 'active'
                            ? 'bg-[#d4fa4a] text-[#141611] animate-pulse'
                            : state === 'done'
                            ? 'bg-[#65a30d]/20 text-[#3f7a0b]'
                            : 'bg-[#e6e1d3] text-[#7c7f72]'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>

                      <div>
                        <h4 className="text-sm font-bold">{step.name}</h4>
                        <p className={`text-xs ${state === 'active' ? 'text-[#aeb2a4]' : 'text-[#66685c]'}`}>
                          {step.desc}
                        </p>
                      </div>
                    </div>

                    <div>
                      {state === 'done' && (
                        <span className="flex items-center gap-1.5 text-xs text-[#233600] font-bold bg-[#d4fa4a]/50 px-3 py-1 rounded-full">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Done
                        </span>
                      )}
                      {state === 'active' && (
                        <span className="flex items-center gap-1.5 text-xs text-[#d4fa4a] font-bold bg-white/10 px-3 py-1 rounded-full">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Processing...
                        </span>
                      )}
                      {state === 'pending' && (
                        <span className="text-xs text-[#7c7f72] font-semibold px-3 py-1">Queued</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {status !== 'completed' && status !== 'failed' && isLive && (
              <div className="mb-6 flex items-center justify-between gap-3 p-4 rounded-2xl bg-[#141611] text-white">
                <div className="flex items-center gap-2.5 text-xs">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                  <span className="font-bold">Live Stream Capture Active</span>
                  <span className="text-[#b8baa9]">Clips appear below as each rolling window completes.</span>
                </div>
                <button
                  type="button"
                  disabled={stoppingLive}
                  onClick={handleStopLive}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white disabled:opacity-50"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  {stoppingLive ? 'Stopping...' : 'Stop Stream'}
                </button>
              </div>
            )}

            {/* Progressive Clip Delivery Tray (Download Clip #1 while remainder still renders!) */}
            {readyClips.length > 0 && status !== 'completed' && (
              <div className="mb-8 p-5 rounded-3xl bg-[#141611] text-white border border-[#d4fa4a]/30 animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-[#d4fa4a]" />
                    <h3 className="text-sm font-extrabold">
                      Ready Now — {readyClips.length} Clip{readyClips.length === 1 ? '' : 's'} Delivered Progressively
                    </h3>
                  </div>
                  {firstClipMs ? (
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#d4fa4a]/15 text-[#d4fa4a]">
                      First clip in {(firstClipMs / 1000).toFixed(1)}s
                    </span>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {readyClips.map((clip) => (
                    <div
                      key={clip.id}
                      className="rounded-2xl bg-white/5 border border-white/10 p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {clip.title}
                        </div>
                        <div className="text-[11px] text-[#b8baa9] mt-0.5">
                          Score {Math.round(clip.engagement_score)} · {Math.round(clip.duration)}s
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Link
                          href={`/editor/${clip.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white"
                        >
                          <Sliders className="w-3 h-3" /> Edit
                        </Link>
                        {clip.video_url ? (
                          <a
                            href={getMediaUrl(clip.video_url)}
                            download
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#d4fa4a] text-[#11120e] text-[11px] font-bold hover:brightness-105"
                          >
                            <Download className="w-3 h-3" /> Download
                          </a>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {status === 'completed' && (
              <div className="p-6 rounded-3xl cf-dark-card text-white text-center animate-fade-in">
                <CheckCircle2 className="w-12 h-12 text-[#d4fa4a] mx-auto mb-3" />
                <h3 className="text-xl font-extrabold mb-1">Your AI Clips are Ready!</h3>
                <p className="text-sm text-[#aeb2a4] mb-5">
                  High-engagement moments are ready for editing, styling, and HD export.
                  {firstClipMs ? (
                    <span className="block mt-1 text-xs font-semibold text-[#d4fa4a]">
                      First clip ready in {(firstClipMs / 1000).toFixed(1)}s
                      {perfSummary?.total_ms ? ` · Total pipeline ${(Number(perfSummary.total_ms) / 1000).toFixed(1)}s` : ''}
                      {perfSummary?.encoder_used ? ` · ${perfSummary.encoder_used}` : ''}
                    </span>
                  ) : null}
                </p>
                <Link
                  href={`/clips/${projectId}`}
                  className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full cf-lime-btn font-bold text-sm"
                >
                  Browse &amp; Edit Generated Clips
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            )}

            {status === 'failed' && (
              <div className="p-6 rounded-3xl bg-rose-500/10 border border-rose-500/30 text-center animate-fade-in">
                <AlertCircle className="w-10 h-10 text-rose-600 mx-auto mb-2" />
                <h3 className="text-lg font-extrabold text-[#141611] mb-1">Processing Failed</h3>
                <p className="text-sm text-rose-700 mb-5 break-words">{errorMsg}</p>
                <div className="flex flex-wrap justify-center gap-3">
                  <button
                    onClick={handleRetry}
                    className="px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white"
                  >
                    Retry Processing
                  </button>
                  <Link
                    href="/upload"
                    className="px-5 py-2.5 rounded-full cf-lime-btn text-xs font-bold"
                  >
                    Submit New Video
                  </Link>
                  <Link
                    href="/dashboard"
                    className="px-5 py-2.5 rounded-full bg-[#141611] text-xs font-bold text-white"
                  >
                    Back to Dashboard
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default function ProcessingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#11120e] flex items-center justify-center text-gray-300">
          Loading processor...
        </div>
      }
    >
      <ProcessingContent />
    </Suspense>
  );
}
