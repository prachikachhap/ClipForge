import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Film,
  FolderKanban,
  Plus,
} from "lucide-react";
import { api } from "../api/client";
import type { DashboardStats } from "../types";

export function DashboardPage() {
  const navigate = useNavigate();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);

  const loadStats = () => {
    setLoading(true);
    api
      .dashboardStats()
      .then((data) => {
        setStats(data);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load dashboard"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadStats();
  }, []);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const project = await api.createProject(newName.trim(), newDesc.trim() || undefined);
      setShowModal(false);
      setNewName("");
      setNewDesc("");
      navigate(`/projects/${project.id}/editor`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setCreating(false);
    }
  };

  const statCards = [
    {
      label: "Total Projects",
      value: stats?.total_projects ?? 0,
      icon: FolderKanban,
    },
    {
      label: "Uploaded Videos",
      value: stats?.total_media ?? 0,
      icon: Film,
    },
    {
      label: "Completed Exports",
      value: stats?.completed_exports ?? 0,
      icon: CheckCircle2,
    },
    {
      label: "Active Jobs",
      value: stats?.processing_jobs ?? 0,
      icon: Activity,
    },
  ];

  return (
    <div className="p-10 max-w-6xl mx-auto space-y-8">
      <div className="flex items-end justify-between border-b border-stone-200 pb-6">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-amber-700">
            Studio Overview
          </span>
          <h1 className="font-serif-display text-4xl text-zinc-900 mt-1">
            Editorial Workspace
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Craft short-form cuts with local transcription, scene detection, and precision captions.
          </p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="btn-ink px-5 py-2.5 text-sm"
        >
          <Plus className="w-4 h-4" />
          New Project
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white border border-stone-200 rounded-2xl p-5 hover:border-stone-300 transition-colors"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-[11px] font-mono text-zinc-500 uppercase tracking-wider">
                  {card.label}
                </span>
                <Icon className="w-4 h-4 text-zinc-400" />
              </div>
              <p className="font-serif-display text-4xl text-zinc-900">
                {loading ? "—" : card.value}
              </p>
            </div>
          );
        })}
      </div>

      <div className="bg-white border border-stone-200 rounded-2xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-serif-display text-2xl text-zinc-900">Recent Projects</h2>
          <button
            onClick={() => navigate("/projects")}
            className="btn-outline-stone px-3.5 py-1.5 text-xs"
          >
            View all <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loading ? (
          <p className="text-sm text-zinc-500 py-6">Loading projects...</p>
        ) : !stats?.recent_projects.length ? (
          <div className="text-center py-12 border border-dashed border-stone-300 rounded-2xl bg-stone-50/50">
            <FolderKanban className="w-8 h-8 text-zinc-400 mx-auto mb-2" />
            <p className="text-sm text-zinc-800 font-medium">No projects yet</p>
            <p className="text-xs text-zinc-500 mt-1 mb-4">
              Create your first project to upload a video and begin editing.
            </p>
            <button
              onClick={() => setShowModal(true)}
              className="btn-ink px-4 py-2 text-xs"
            >
              Create First Project
            </button>
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {stats.recent_projects.map((p) => (
              <div
                key={p.id}
                onClick={() => navigate(`/projects/${p.id}/editor`)}
                className="py-4 flex items-center justify-between hover:bg-stone-50 px-3 -mx-3 rounded-xl transition-colors cursor-pointer group"
              >
                <div>
                  <p className="text-sm font-semibold text-zinc-900">{p.name}</p>
                  {p.description && (
                    <p className="text-xs text-zinc-500 mt-0.5 line-clamp-1">{p.description}</p>
                  )}
                </div>
                <span className="btn-outline-stone px-3 py-1 text-xs group-hover:border-zinc-900">
                  Open Studio <ArrowUpRight className="w-3.5 h-3.5" />
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-zinc-950/35 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-stone-200 rounded-3xl w-full max-w-md p-7 shadow-2xl">
            <h3 className="font-serif-display text-2xl text-zinc-900 mb-4">
              Create New Project
            </h3>
            <form onSubmit={handleCreateProject} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Project Name
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Podcast Episode #42 Shorts"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200 text-zinc-900 text-sm focus:outline-none focus:border-zinc-900 focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Description (optional)
                </label>
                <textarea
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Key highlights for YouTube Shorts and Reels"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200 text-zinc-900 text-sm focus:outline-none focus:border-zinc-900 focus:bg-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn-outline-stone px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="btn-ink px-5 py-2 text-xs"
                >
                  {creating ? "Creating..." : "Create & Open Editor"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
