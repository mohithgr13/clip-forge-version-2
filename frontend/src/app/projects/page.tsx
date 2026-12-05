'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Film,
  Upload,
  Trash2,
  RefreshCw,
  Search,
  Plus,
  Scissors,
  ArrowRight,
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import StatusBadge from '@/components/StatusBadge';
import { YouTubeIcon } from '@/components/Icons';
import api from '@/lib/api';
import type { Project, ProcessingStatus } from '@/types';

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const fetchProjects = async () => {
    try {
      setLoading(true);
      const res = await api.get('/projects');
      const list = Array.isArray(res.data) ? res.data : res.data.projects || [];
      setProjects(list);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();
  }, []);

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this project?')) return;
    try {
      await api.delete(`/projects/${id}`);
      setProjects(projects.filter((p) => p.id !== id));
    } catch {
      alert('Failed to delete project');
    }
  };

  const filtered = projects.filter((p) =>
    p.title?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="cf-app-shell">
      <Sidebar />

      <main className="cf-main-canvas p-6 lg:p-10 pl-16 lg:pl-10 overflow-y-auto">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-[#141611]">
                My Clips &amp; Projects
              </h1>
              <p className="text-[#66685c] mt-1 text-sm">
                Manage and open all your processed long-form videos and generated shorts
              </p>
            </div>

            <Link
              href="/upload"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full cf-lime-btn font-bold text-sm"
            >
              <Plus className="w-4 h-4" />
              Create New Clips
            </Link>
          </div>

          <div className="flex items-center justify-between gap-4 mb-6">
            <div className="relative w-full max-w-md">
              <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-[#727468]" />
              <input
                type="text"
                placeholder="Search projects by title..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-11 pr-4 py-2.5 rounded-full bg-white border border-[#141611]/10 text-sm text-[#141611] placeholder-[#828478] shadow-sm focus:outline-none focus:border-[#9ec918]"
              />
            </div>

            <button
              onClick={fetchProjects}
              aria-label="Refresh projects"
              className="p-2.5 rounded-full bg-white border border-[#141611]/10 text-[#3c3f34] hover:bg-[#f1ede1] shadow-sm transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {loading ? (
            <div className="py-20 text-center">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[#65a30d] mb-3" />
              <p className="text-[#66685c] text-sm">Loading projects...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-20 text-center border border-dashed border-[#141611]/15 rounded-3xl cf-card">
              <Film className="w-12 h-12 text-[#8f9184] mx-auto mb-3" />
              <h3 className="font-bold text-lg text-[#141611] mb-1">No projects found</h3>
              <p className="text-[#66685c] text-sm mb-6">
                Get started by uploading a video or pasting a YouTube link.
              </p>
              <Link
                href="/upload"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full cf-lime-btn text-sm font-bold"
              >
                <Upload className="w-4 h-4" />
                Upload Video
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filtered.map((p) => (
                <div
                  key={p.id}
                  className="cf-card rounded-3xl p-5 flex flex-col justify-between transition-all duration-300 group hover:border-[#84cc16]/60 hover:shadow-lg"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3.5">
                      <StatusBadge status={p.status as ProcessingStatus} />
                      <button
                        onClick={() => handleDelete(p.id)}
                        className="p-1.5 rounded-xl text-[#828478] hover:text-rose-600 hover:bg-rose-500/10 transition-colors"
                        title="Delete project"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <h3 className="font-bold text-lg text-[#141611] line-clamp-1 mb-2 group-hover:text-[#4d7c0f] transition-colors">
                      {p.title || 'Untitled Project'}
                    </h3>

                    <div className="flex items-center gap-3 text-xs text-[#66685c] mb-5">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#f1ede1] font-medium text-[#141611]">
                        {p.source_type === 'youtube' ? (
                          <>
                            <YouTubeIcon className="w-3.5 h-3.5 text-red-500" /> YouTube
                          </>
                        ) : (
                          <>
                            <Upload className="w-3.5 h-3.5 text-[#4d7c0f]" /> Upload
                          </>
                        )}
                      </span>
                      <span className="flex items-center gap-1 font-medium">
                        <Scissors className="w-3.5 h-3.5 text-[#65a30d]" /> {p.clips_count || 0} clips
                      </span>
                      <span className="font-mono text-[#7c7f72]">
                        {p.duration ? `${Math.round(p.duration)}s` : '--'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[#141611]/10 flex items-center justify-between">
                    <span className="text-xs text-[#7c7f72]">
                      {p.created_at ? new Date(p.created_at).toLocaleDateString() : 'Recent'}
                    </span>

                    <Link
                      href={
                        p.status === 'completed'
                          ? `/clips/${p.id}`
                          : `/processing/${p.id}`
                      }
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold transition-all ${
                        p.status === 'completed'
                          ? 'cf-lime-btn'
                          : 'bg-[#141611] text-white hover:bg-[#272a20]'
                      }`}
                    >
                      {p.status === 'completed' ? 'Open Clips' : 'Track Status'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
