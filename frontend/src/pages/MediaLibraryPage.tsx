import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUpRight, Film, Trash2 } from "lucide-react";
import { api } from "../api/client";
import type { MediaAsset } from "../types";

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(sec: number | null): string {
  if (sec == null) return "—";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function MediaLibraryPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listAllMedia()
      .then(setItems)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load media"))
      .finally(() => setLoading(false));
  }, []);

  const handleDelete = async (id: string) => {
    try {
      await api.deleteMedia(id);
      setItems((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete media");
    }
  };

  return (
    <div className="p-10 max-w-6xl mx-auto space-y-6">
      <div className="border-b border-stone-200 pb-6">
        <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-amber-700">
          Archive
        </span>
        <h1 className="font-serif-display text-4xl text-zinc-900 mt-1">Media Library</h1>
        <p className="text-sm text-zinc-500 mt-1">
          All original source videos across your projects (stored non-destructively).
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-zinc-500">Loading media...</p>
      ) : items.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-12 text-center">
          <Film className="w-10 h-10 text-zinc-400 mx-auto mb-3" />
          <p className="text-zinc-800 font-medium">No videos uploaded yet</p>
          <p className="text-xs text-zinc-500 mt-1">
            Open any project editor to upload source videos.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((m) => (
            <div
              key={m.id}
              className="bg-white border border-stone-200 rounded-2xl overflow-hidden flex flex-col hover:border-stone-300 transition-colors"
            >
              <div className="aspect-video bg-zinc-950 relative flex items-center justify-center">
                {m.has_thumbnail ? (
                  <img
                    src={api.thumbnailUrl(m.id)}
                    alt={m.original_filename}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Film className="w-8 h-8 text-zinc-600" />
                )}
                <span className="absolute bottom-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-white/95 text-[11px] font-mono text-zinc-900 shadow-sm">
                  {formatDuration(m.duration)}
                </span>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 truncate">
                    {m.original_filename}
                  </h3>
                  <p className="text-xs font-mono text-zinc-500 mt-1">
                    {m.width && m.height ? `${m.width}×${m.height}` : "—"} ·{" "}
                    {formatBytes(m.file_size)} · {m.status}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                  <button
                    onClick={() => handleDelete(m.id)}
                    className="p-2 rounded-full text-zinc-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                    title="Delete media"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => navigate(`/projects/${m.project_id}/editor`)}
                    className="btn-outline-stone px-3.5 py-1.5 text-xs"
                  >
                    Open in Studio <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
