import React, { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Minus,
  Plus,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Clip, Scene } from "../types";

interface TimelineProps {
  clips: Clip[];
  selectedClipId: string | null;
  currentTime: number;
  mediaDuration: number;
  scenes: Scene[];
  onSelectClip: (clip: Clip) => void;
  onSeek: (time: number) => void;
  onUpdateClipBounds: (clipId: string, sourceStart: number, sourceEnd: number) => void;
  onReorderClip: (clipId: string, direction: "left" | "right") => void;
  onDeleteClip: (clipId: string) => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

export function Timeline({
  clips,
  selectedClipId,
  currentTime,
  mediaDuration,
  scenes,
  onSelectClip,
  onSeek,
  onUpdateClipBounds,
  onReorderClip,
  onDeleteClip,
}: TimelineProps) {
  const [zoom, setZoom] = useState(1);

  const totalClipDuration = clips.reduce(
    (acc, c) => acc + Math.max(1, c.source_end - c.source_start),
    0
  );
  const safeDuration = Math.max(mediaDuration || 60, 1);

  return (
    <div className="h-52 bg-white border-t border-stone-200 flex flex-col select-none">
      {/* Timeline toolbar */}
      <div className="h-9 px-4 border-b border-stone-200 flex items-center justify-between bg-stone-50">
        <div className="flex items-center gap-4">
          <span className="text-[11px] font-mono font-medium text-zinc-900 uppercase tracking-[0.18em]">
            Timeline
          </span>
          <span className="text-xs text-zinc-700 flex items-center gap-1.5 font-mono">
            <Clock className="w-3.5 h-3.5 text-amber-700" />
            {formatTime(currentTime)} <span className="text-zinc-400">/</span> {formatTime(mediaDuration)}
          </span>
          <span className="text-xs font-mono text-zinc-500">
            {clips.length} {clips.length === 1 ? "clip" : "clips"} · Total output {formatTime(totalClipDuration)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
            className="p-1 rounded-full hover:bg-stone-200 text-zinc-600 hover:text-zinc-900 cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono text-zinc-800 w-10 text-center">{zoom}x</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(5, Number((z + 0.5).toFixed(1))))}
            className="p-1 rounded-full hover:bg-stone-200 text-zinc-600 hover:text-zinc-900 cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable tracks */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden p-3 space-y-2.5 bg-[#fafaf9]">
        <div style={{ width: `${Math.max(100, zoom * 100)}%` }} className="space-y-2.5 min-w-full">
          {/* Source Scrubber & Architectural Ruler */}
          <div
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onSeek(Number((ratio * safeDuration).toFixed(2)));
            }}
            className="relative h-7 bg-white nle-ruler-light border border-stone-200 rounded-lg cursor-pointer overflow-hidden"
            title="Click anywhere to seek source video"
          >
            {scenes.map((scene) => {
              const leftPct = (scene.start_time / safeDuration) * 100;
              return (
                <div
                  key={scene.id}
                  style={{ left: `${leftPct}%` }}
                  className="absolute top-0 bottom-0 w-px bg-amber-600/45"
                  title={`Scene boundary at ${scene.start_time.toFixed(1)}s`}
                />
              );
            })}

            {/* Ink Playhead */}
            <div
              style={{ left: `${Math.min(100, (currentTime / safeDuration) * 100)}%` }}
              className="absolute top-0 bottom-0 w-0.5 bg-zinc-900 z-10 pointer-events-none"
            >
              <div className="w-2.5 h-2.5 bg-zinc-900 rotate-45 -translate-x-1 -translate-y-1" />
            </div>
            <span className="absolute left-2.5 top-1.5 text-[10px] font-mono text-zinc-400 pointer-events-none">
              SOURCE RULER {scenes.length > 0 ? `// ${scenes.length} SCENES` : ""}
            </span>
          </div>

          {/* Clips Track */}
          {clips.length === 0 ? (
            <div className="h-20 border border-dashed border-stone-300 rounded-xl bg-white flex items-center justify-center text-xs font-mono text-zinc-400">
              TIMELINE EMPTY — SELECT AN AI CLIP OR CLICK "+ NEW CLIP"
            </div>
          ) : (
            <div className="flex items-stretch gap-2 h-24">
              {clips.map((clip, idx) => {
                const dur = Math.max(0.5, clip.source_end - clip.source_start);
                const isSelected = clip.id === selectedClipId;
                const widthPx = Math.max(195, dur * 10 * zoom);

                return (
                  <div
                    key={clip.id}
                    style={{ width: `${widthPx}px` }}
                    onClick={() => onSelectClip(clip)}
                    className={`shrink-0 rounded-xl border p-2.5 flex flex-col justify-between transition-all cursor-pointer relative overflow-hidden ${
                      isSelected
                        ? "bg-white border-zinc-900 shadow-sm"
                        : "bg-white border-stone-200 hover:border-stone-400"
                    }`}
                  >
                    {isSelected && (
                      <>
                        <div className="absolute left-0 top-0 bottom-0 w-1 bg-zinc-900" />
                        <div className="absolute right-0 top-0 bottom-0 w-1 bg-zinc-900" />
                      </>
                    )}

                    <div className="flex items-start justify-between gap-2 pl-1">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 truncate">{clip.title}</p>
                        <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                          {formatTime(clip.source_start)} → {formatTime(clip.source_end)} ({dur.toFixed(1)}s)
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-stone-100 border border-stone-200 text-[10px] font-mono text-zinc-700 shrink-0">
                        {clip.editing_config?.aspect_ratio || "9:16"}
                      </span>
                    </div>

                    <div
                      className="flex items-center justify-between gap-1 pt-1 border-t border-stone-100 pl-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateClipBounds(
                              clip.id,
                              Math.max(0, Number((clip.source_start - 1).toFixed(2))),
                              clip.source_end
                            )
                          }
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 cursor-pointer"
                          title="Start 1s earlier"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateClipBounds(
                              clip.id,
                              Math.min(clip.source_end - 0.5, Number((clip.source_start + 1).toFixed(2))),
                              clip.source_end
                            )
                          }
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 cursor-pointer"
                          title="Start 1s later"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onReorderClip(clip.id, "left")}
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
                          title="Move left"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === clips.length - 1}
                          onClick={() => onReorderClip(clip.id, "right")}
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
                          title="Move right"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteClip(clip.id)}
                          className="p-1 rounded-full hover:bg-red-50 text-zinc-400 hover:text-red-600 cursor-pointer"
                          title="Remove clip"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateClipBounds(
                              clip.id,
                              clip.source_start,
                              Math.max(clip.source_start + 0.5, Number((clip.source_end - 1).toFixed(2)))
                            )
                          }
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 cursor-pointer"
                          title="End 1s earlier"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateClipBounds(
                              clip.id,
                              clip.source_start,
                              Math.min(safeDuration, Number((clip.source_end + 1).toFixed(2)))
                            )
                          }
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 cursor-pointer"
                          title="End 1s later"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
