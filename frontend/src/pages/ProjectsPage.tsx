import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUpRight, Edit2, FolderKanban, Plus, Trash2 } from "lucide-react";
import { api } from "../api/client";
import type { Project } from "../types";

export function ProjectsPage() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  const load = () => {
    setLoading(true);
    api
      .listProjects()
      .then((data) => {
        setProjects(data);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load projects"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const p = await api.createProject(newName.trim());
      setNewName("");
      setProjects((prev) => [p, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    }
  };

  const handleRename = async (id: string) => {
    if (!editingName.trim()) return;
    try {
      const updated = await api.updateProject(id, { name: editingName.trim() });
      setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename project");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete project");
    }
  };

  return (
    <div className="p-10 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-amber-700">
            Collections
          </span>
          <h1 className="font-serif-display text-4xl text-zinc-900 mt-1">Projects</h1>
          <p className="text-sm text-zinc-500 mt-1">Manage your editorial video suites.</p>
        </div>

        <form onSubmit={handleCreate} className="flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New project name..."
            className="px-4 py-2 rounded-full bg-white border border-stone-300 text-sm text-zinc-900 focus:outline-none focus:border-zinc-900"
          />
          <button type="submit" className="btn-ink px-5 py-2 text-sm">
            <Plus className="w-4 h-4" /> Create
          </button>
        </form>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-zinc-500">Loading projects...</p>
      ) : projects.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-12 text-center">
          <FolderKanban className="w-10 h-10 text-zinc-400 mx-auto mb-3" />
          <p className="text-zinc-800 font-medium">No projects found</p>
          <p className="text-xs text-zinc-500 mt-1">Create a project above to get started.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => (
            <div
              key={p.id}
              className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col justify-between hover:border-stone-300 transition-colors"
            >
              <div>
                {editingId === p.id ? (
                  <div className="flex gap-2 mb-2">
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="flex-1 px-3 py-1 rounded-full bg-stone-50 border border-stone-300 text-sm text-zinc-900"
                    />
                    <button
                      onClick={() => handleRename(p.id)}
                      className="btn-ink px-3 py-1 text-xs"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <h3 className="text-base font-semibold text-zinc-900 truncate">{p.name}</h3>
                )}
                <p className="text-xs text-zinc-500 mt-1 line-clamp-2">
                  {p.description || "No description"}
                </p>
              </div>

              <div className="flex items-center justify-between pt-4 mt-4 border-t border-stone-100">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      setEditingId(p.id);
                      setEditingName(p.name);
                    }}
                    title="Rename"
                    className="p-2 rounded-full text-zinc-400 hover:text-zinc-900 hover:bg-stone-100 cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(p.id)}
                    title="Delete"
                    className="p-2 rounded-full text-zinc-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  onClick={() => navigate(`/projects/${p.id}/editor`)}
                  className="btn-outline-stone px-3.5 py-1.5 text-xs"
                >
                  Open Editor <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
