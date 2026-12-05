'use client';

import {
  Activity,
  Cpu,
  Film,
  Gauge,
  HardDrive,
  Layers,
  Timer,
  UploadCloud,
  Zap,
} from 'lucide-react';
import type { AdminPerformanceResponse } from '@/lib/api';
import { KpiMetricCard } from './AdminCharts';
import { formatDateTime } from './formatters';

function fmtMs(ms?: number | null): string {
  const v = Number(ms || 0);
  if (v <= 0) return '0.0s';
  if (v < 1000) return `${Math.round(v)}ms`;
  return `${(v / 1000).toFixed(1)}s`;
}

export default function AdminPerformancePanel({
  data,
}: {
  data: AdminPerformanceResponse | null;
}) {
  if (!data) {
    return (
      <div className="cf-card rounded-3xl p-10 text-center text-sm text-[#6c6f60]">
        Loading performance telemetry &amp; hardware probe diagnostics...
      </div>
    );
  }

  const { hardware, resources, queue, summary, runs } = data;
  const stageBreakdown = [
    { label: 'Queue Wait', ms: summary.avg_queue_wait_ms, color: 'bg-amber-500' },
    { label: 'Video Ingestion', ms: summary.avg_ingestion_ms, color: 'bg-sky-500' },
    { label: 'Audio Extraction', ms: summary.avg_audio_extract_ms, color: 'bg-teal-500' },
    { label: 'Transcription', ms: summary.avg_transcription_ms, color: 'bg-[#8ec816]' },
    { label: 'AI Analysis', ms: summary.avg_analysis_ms, color: 'bg-violet-500' },
    { label: 'FFmpeg Rendering', ms: summary.avg_render_ms, color: 'bg-[#141611]' },
    { label: 'Output Commit', ms: summary.avg_upload_ms, color: 'bg-emerald-600' },
  ];
  const maxStageMs = Math.max(...stageBreakdown.map((s) => s.ms), 1);

  return (
    <div className="space-y-6">
      {/* Live Host & Hardware Acceleration KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiMetricCard
          label="Active HW Encoder"
          value={hardware.selected_encoder}
          sublabel={`${hardware.selected_label} · Decode: ${hardware.hw_decode || 'cpu'}`}
          icon={Zap}
          highlight
          badge={hardware.hardware_accelerated ? 'GPU / HW Active' : 'CPU Fallback'}
        />
        <KpiMetricCard
          label="CPU / GPU Utilization"
          value={`${resources.cpu_percent}% / ${resources.gpu_percent}%`}
          sublabel={`${hardware.cpu_count} CPU cores · Render workers: ${hardware.render_workers}`}
          icon={Cpu}
        />
        <KpiMetricCard
          label="RAM Usage"
          value={`${(resources.ram_used_mb / 1024).toFixed(1)} GB`}
          sublabel={`${resources.ram_percent}% of ${(resources.ram_total_mb / 1024).toFixed(1)} GB host RAM`}
          icon={HardDrive}
        />
        <KpiMetricCard
          label="Avg First Clip Ready"
          value={fmtMs(summary.avg_first_clip_ready_ms)}
          sublabel={`${summary.sub_5min_rate_pct}% runs under 5m target · ${summary.completed_runs} completed`}
          icon={Timer}
          badge="< 5m Target"
        />
      </section>

      {/* Queue State + Stage Latency Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="cf-card rounded-3xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-[#141611]">Smart Priority Queue</h3>
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#e9f8a6] text-[#355400]">
              {queue.backend}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="cf-subcard rounded-2xl p-3.5">
              <div className="text-xs text-[#6c6f60]">Running / Workers</div>
              <div className="text-2xl font-bold text-[#141611] mt-1">
                {queue.running_count} / {queue.max_workers}
              </div>
            </div>
            <div className="cf-subcard rounded-2xl p-3.5">
              <div className="text-xs text-[#6c6f60]">Queued / Live Priority</div>
              <div className="text-2xl font-bold text-[#141611] mt-1">
                {queue.queued_count} / {queue.active_live_jobs}
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-xs font-bold uppercase tracking-wider text-[#5f6253]">
              Hardware Encoder Probes
            </div>
            {Object.entries(hardware.probes || {}).map(([name, info]) => (
              <div
                key={name}
                className="cf-subcard rounded-2xl px-3 py-2 flex items-center justify-between text-xs"
              >
                <span className="font-semibold text-[#141611]">{name}</span>
                <span
                  className={`font-bold px-2 py-0.5 rounded-full text-[10px] ${
                    info.available
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {info.available ? 'READY' : 'UNAVAILABLE'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 cf-card rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-[#141611]">
                Average Stage Processing Timings
              </h3>
              <p className="text-xs text-[#6c6f60] mt-0.5">
                Measured end-to-end latency across {summary.completed_runs} completed pipeline run(s)
              </p>
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#141611] text-[#d4fa4a] text-xs font-bold">
              <Gauge className="w-3.5 h-3.5" />
              Avg Total: {fmtMs(summary.avg_total_ms)}
            </div>
          </div>

          <div className="mt-5 space-y-3.5">
            {stageBreakdown.map((st) => {
              const widthPct = st.ms > 0 ? Math.max(4, Math.round((st.ms / maxStageMs) * 100)) : 2;
              return (
                <div key={st.label}>
                  <div className="flex items-center justify-between text-xs font-semibold mb-1">
                    <span className="text-[#141611]">{st.label}</span>
                    <span className="text-[#45473c] font-mono">{fmtMs(st.ms)}</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#e9e4d5] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${st.color}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Recent Runs Telemetry Table */}
      <section className="cf-card rounded-3xl overflow-hidden">
        <div className="p-5 border-b border-[#141611]/10 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-[#141611]">Pipeline Run Telemetry</h3>
            <p className="text-xs text-[#6c6f60]">
              Exact stage measurements, encoder, and hardware usage per job
            </p>
          </div>
          <span className="text-xs font-semibold text-[#5f6253]">
            Showing latest {runs.length} run(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#141611]/10 bg-[#f1ede1]/70 text-[10px] font-bold uppercase tracking-wider text-[#5f6253]">
                <th className="py-3 px-4">Project</th>
                <th className="py-3 px-2">Type / Enc</th>
                <th className="py-3 px-2 text-right">Queue</th>
                <th className="py-3 px-2 text-right">Ingest</th>
                <th className="py-3 px-2 text-right">Transcribe</th>
                <th className="py-3 px-2 text-right">AI</th>
                <th className="py-3 px-2 text-right">Render</th>
                <th className="py-3 px-2 text-right">Upload</th>
                <th className="py-3 px-2 text-right">1st Clip</th>
                <th className="py-3 px-2 text-right">Total</th>
                <th className="py-3 px-3 text-right">CPU / GPU / RAM</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141611]/8">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-[#6c6f60]">
                    No pipeline runs recorded yet. Process a video or live stream to populate telemetry.
                  </td>
                </tr>
              ) : (
                runs.map((r) => (
                  <tr key={r.id} className="hover:bg-[#f4f0e4]/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#141611] truncate max-w-[180px]">
                        {r.project_title || r.project_id.slice(0, 8)}
                      </div>
                      <div className="text-[10px] text-[#6c6f60]">
                        {r.clips_generated} clips · {Math.round(r.source_duration_sec)}s src · {formatDateTime(r.created_at)}
                      </div>
                    </td>
                    <td className="py-3 px-2 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full bg-[#141611] text-[#d4fa4a] font-bold uppercase text-[10px]">
                        {r.job_type} · {r.encoder_used}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-right font-mono">{fmtMs(r.queue_wait_ms)}</td>
                    <td className="py-3 px-2 text-right font-mono">{fmtMs(r.ingestion_ms)}</td>
                    <td className="py-3 px-2 text-right font-mono">{fmtMs(r.transcription_ms)}</td>
                    <td className="py-3 px-2 text-right font-mono">{fmtMs(r.analysis_ms)}</td>
                    <td className="py-3 px-2 text-right font-mono">{fmtMs(r.render_ms)}</td>
                    <td className="py-3 px-2 text-right font-mono">{fmtMs(r.upload_ms)}</td>
                    <td className="py-3 px-2 text-right font-mono font-bold text-emerald-700">
                      {fmtMs(r.first_clip_ready_ms)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono font-bold text-[#141611]">
                      {fmtMs(r.total_ms)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono whitespace-nowrap text-[#45473c]">
                      {r.cpu_percent}% / {r.gpu_percent}% / {r.ram_percent}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
