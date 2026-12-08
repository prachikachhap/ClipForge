import React, { useEffect, useState } from "react";
import { CheckCircle2, Cpu, Database, HardDrive, RefreshCw, XCircle } from "lucide-react";
import { api } from "../api/client";
import type { SystemStatus } from "../types";

export function SettingsPage() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    api
      .systemStatus()
      .then((data) => {
        setStatus(data);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load status"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="p-10 max-w-4xl mx-auto space-y-6">
      <div className="flex items-end justify-between border-b border-stone-200 pb-6">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-amber-700">
            Diagnostics
          </span>
          <h1 className="font-serif-display text-4xl text-zinc-900 mt-1">
            Settings & System Status
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Local AI models, media processing engines, and storage health.
          </p>
        </div>
        <button onClick={load} className="btn-outline-stone px-4 py-2 text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {status && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <Database className="w-4 h-4 text-amber-700" />
              PostgreSQL Database
            </div>
            <div className="flex items-center gap-2 text-sm">
              {status.database === "connected" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <XCircle className="w-4 h-4 text-red-600" />
              )}
              <span className="text-zinc-700 capitalize font-mono text-xs">{status.database}</span>
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <Cpu className="w-4 h-4 text-amber-700" />
              FFmpeg & faster-whisper
            </div>
            <div className="space-y-1.5 text-sm">
              <div className="flex items-center gap-2">
                {status.ffmpeg_available ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-600" />
                )}
                <span className="text-zinc-700 text-xs font-mono">
                  FFmpeg {status.ffmpeg_available ? "Available" : "Not Found"}
                </span>
              </div>
              <p className="text-xs text-zinc-500">
                Whisper Model: <span className="text-zinc-900 font-mono">{status.whisper_model}</span>
              </p>
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3 md:col-span-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                <Cpu className="w-4 h-4 text-amber-700" />
                Ollama Local LLM
              </div>
              <span
                className={`px-3 py-0.5 rounded-full text-xs font-mono font-medium ${
                  status.ollama_available
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-amber-50 text-amber-700 border border-amber-200"
                }`}
              >
                {status.ollama_available ? "Connected" : "Unavailable"}
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              Endpoint: <span className="font-mono text-zinc-800">{status.ollama_url}</span> ·
              Configured Model: <span className="font-mono text-zinc-900">{status.ollama_model}</span>
            </p>
            {status.available_models.length > 0 ? (
              <div>
                <p className="text-xs text-zinc-500 mb-1.5">Available Local Models:</p>
                <div className="flex flex-wrap gap-1.5">
                  {status.available_models.map((m) => (
                    <span
                      key={m}
                      className="px-3 py-1 rounded-full bg-stone-100 border border-stone-200 text-xs font-mono text-zinc-800"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-amber-700">
                No Ollama models detected. Pull a model with{" "}
                <code className="bg-stone-100 px-1.5 py-0.5 rounded border border-stone-200">
                  docker compose exec ollama ollama pull {status.ollama_model}
                </code>{" "}
                to enable AI clip suggestions and natural-language editing.
              </p>
            )}
          </div>

          <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-2 md:col-span-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <HardDrive className="w-4 h-4 text-amber-700" />
              Local Media Storage
            </div>
            <p className="text-xs text-zinc-500 font-mono">{status.storage_dir}</p>
          </div>
        </div>
      )}
    </div>
  );
}
