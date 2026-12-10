import React, { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Diamond,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Clip, MediaAsset, Scene } from "../types";
import { api } from "../api/client";

export interface RgbCurve {
  r: number;
  g: number;
  b: number;
}

interface TimelineProps {
  clips: Clip[];
  selectedClipId: string | null;
  currentTime: number;
  mediaDuration: number;
  scenes: Scene[];
  mediaById?: Record<string, MediaAsset>;
  activeMediaId?: string | null;
  onSelectClip: (clip: Clip) => void;
  onSeek: (time: number) => void;
  onUpdateClipBounds: (clipId: string, sourceStart: number, sourceEnd: number) => void;
  onReorderClip: (clipId: string, direction: "left" | "right") => void;
  onMoveClip?: (sourceClipId: string, targetClipId: string) => void;
  onDeleteClip: (clipId: string) => void;
  onDuplicateClip?: (clip: Clip) => void;
  onToggleLock?: (clip: Clip) => void;
  onReplaceClip?: (clip: Clip, newMediaId: string) => void;
  onAddKeyframe?: (clip: Clip, time: number) => void;
  onUpdateRgbCurve?: (clip: Clip, curve: RgbCurve) => void;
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
  mediaById,
  activeMediaId,
  onSelectClip,
  onSeek,
  onUpdateClipBounds,
  onReorderClip,
  onMoveClip,
  onDeleteClip,
  onDuplicateClip,
  onToggleLock,
  onReplaceClip,
  onAddKeyframe,
  onUpdateRgbCurve,
}: TimelineProps) {
  const [zoom, setZoom] = useState(1);
  const [showReplaceMenu, setShowReplaceMenu] = useState(false);
  const [showCurveMenu, setShowCurveMenu] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [draggedClipId, setDraggedClipId] = useState<string | null>(null);
  const [dragOverClipId, setDragOverClipId] = useState<string | null>(null);

  const selectedClip = clips.find((c) => c.id === selectedClipId) || null;
  const selectedCfg = (selectedClip?.editing_config?.configuration_json || {}) as {
    locked?: boolean;
    keyframes?: number[];
    rgb_curve?: RgbCurve;
  };
  const isSelectedLocked = Boolean(selectedCfg.locked);
  const selectedKeyframes = Array.isArray(selectedCfg.keyframes) ? selectedCfg.keyframes : [];
  const selectedCurve: RgbCurve = selectedCfg.rgb_curve || { r: 1.0, g: 1.0, b: 1.0 };

  const mediaOptions = mediaById ? Object.values(mediaById) : [];

  const totalClipDuration = clips.reduce(
    (acc, c) => acc + Math.max(1, c.source_end - c.source_start),
    0
  );
  const safeDuration = Math.max(mediaDuration || 60, 1);

  return (
    <div className="bg-white border-t border-stone-200 flex flex-col select-none relative">
      {/* Timeline toolbar */}
      <div className="h-9 px-4 border-b border-stone-200 flex items-center justify-between bg-stone-50 gap-3">
        <div className="flex items-center gap-4 shrink-0">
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

        <div className="flex items-center gap-1.5 shrink-0">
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

      {/* Dedicated Selected Clip Action Bar */}
      {selectedClip && (
        <div className="px-4 py-1.5 bg-stone-100/80 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 relative">
          <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-zinc-500">
            Clip Actions
          </span>

          <div className="flex flex-wrap items-center gap-1.5 relative">
            <button
              type="button"
              disabled={isSelectedLocked}
              onClick={() => {
                setShowReplaceMenu((v) => !v);
                setShowCurveMenu(false);
              }}
              className="btn-outline-stone px-3 py-1 text-[11px]"
              title="Replace source video"
            >
              <RefreshCw className="w-3 h-3" /> Replace
            </button>

            <button
              type="button"
              disabled={isSelectedLocked}
              onClick={() => onAddKeyframe?.(selectedClip, Number(currentTime.toFixed(2)))}
              className="btn-outline-stone px-3 py-1 text-[11px]"
              title="Add or toggle keyframe at playhead"
            >
              <Diamond className="w-3 h-3 text-amber-700" />
              Keyframe{selectedKeyframes.length > 0 ? ` (${selectedKeyframes.length})` : ""}
            </button>

            <button
              type="button"
              disabled={isSelectedLocked}
              onClick={() => {
                setShowCurveMenu((v) => !v);
                setShowReplaceMenu(false);
              }}
              className="btn-outline-stone px-3 py-1 text-[11px]"
              title="Adjust RGB color curve"
            >
              <SlidersHorizontal className="w-3 h-3" /> Curve (RGB)
            </button>

            <button
              type="button"
              onClick={() => onToggleLock?.(selectedClip)}
              className={`px-3 py-1 rounded-full text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                isSelectedLocked
                  ? "bg-zinc-900 text-white"
                  : "bg-white border border-stone-300 text-zinc-800 hover:border-zinc-900"
              }`}
              title={isSelectedLocked ? "Unlock clip" : "Lock clip"}
            >
              {isSelectedLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              {isSelectedLocked ? "Locked" : "Lock"}
            </button>

            <button
              type="button"
              onClick={() => onDuplicateClip?.(selectedClip)}
              className="btn-outline-stone px-3 py-1 text-[11px]"
              title="Duplicate clip"
            >
              <Copy className="w-3 h-3" /> Duplicate
            </button>

            <button
              type="button"
              disabled={isSelectedLocked}
              onClick={() => onDeleteClip(selectedClip.id)}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-red-200 text-[11px] font-medium text-red-600 hover:bg-red-50 hover:border-red-400 disabled:opacity-40 cursor-pointer"
              title="Remove clip"
            >
              <Trash2 className="w-3 h-3" /> Delete
            </button>

            {/* Replace Source Popover */}
            {showReplaceMenu && (
              <div className="absolute bottom-9 left-0 w-64 bg-white border border-stone-200 rounded-2xl shadow-xl p-2 z-30 space-y-1">
                <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 px-2 py-1">
                  Replace Clip Source
                </p>
                {mediaOptions.length === 0 ? (
                  <p className="text-xs text-zinc-500 px-2 py-1">No other videos uploaded.</p>
                ) : (
                  mediaOptions.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onReplaceClip?.(selectedClip, m.id);
                        setShowReplaceMenu(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center gap-2 cursor-pointer ${
                        m.id === selectedClip.media_id
                          ? "bg-stone-100 font-semibold text-zinc-900"
                          : "hover:bg-stone-50 text-zinc-700"
                      }`}
                    >
                      {m.has_thumbnail && (
                        <img
                          src={api.thumbnailUrl(m.id)}
                          alt={m.original_filename}
                          className="w-8 h-5 rounded object-cover shrink-0"
                        />
                      )}
                      <span className="truncate">{m.original_filename}</span>
                    </button>
                  ))
                )}
              </div>
            )}

            {/* Curve (RGB) Popover */}
            {showCurveMenu && (
              <div className="absolute bottom-9 right-0 w-64 bg-white border border-stone-200 rounded-2xl shadow-xl p-3.5 z-30 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Curve (RGB)
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateRgbCurve?.(selectedClip, { r: 1.0, g: 1.0, b: 1.0 })}
                    className="text-[10px] font-mono text-zinc-500 hover:text-zinc-900 cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
                {(["r", "g", "b"] as const).map((ch) => (
                  <div key={ch} className="space-y-0.5">
                    <div className="flex justify-between text-[11px] font-mono text-zinc-700">
                      <span className="uppercase">{ch === "r" ? "Red" : ch === "g" ? "Green" : "Blue"}</span>
                      <span>{selectedCurve[ch].toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.05}
                      value={selectedCurve[ch]}
                      onChange={(e) =>
                        onUpdateRgbCurve?.(selectedClip, {
                          ...selectedCurve,
                          [ch]: Number(e.target.value),
                        })
                      }
                      className="w-full accent-zinc-900"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Scrollable tracks */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden p-3 space-y-2.5 bg-[#fafaf9]">
        <div style={{ width: `${Math.max(100, zoom * 100)}%` }} className="space-y-2.5 min-w-full">
          {/* Source Scrubber & Architectural Ruler */}
          <div
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setIsScrubbing(true);
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onSeek(Number((ratio * safeDuration).toFixed(2)));
            }}
            onPointerMove={(e) => {
              if (!isScrubbing) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onSeek(Number((ratio * safeDuration).toFixed(2)));
            }}
            onPointerUp={() => setIsScrubbing(false)}
            onPointerCancel={() => setIsScrubbing(false)}
            className="relative h-11 bg-white nle-ruler-light border border-stone-200 rounded-lg cursor-ew-resize overflow-hidden"
            title="Click or drag anywhere to scrub source video"
          >
            {activeMediaId && (
              <img
                src={api.filmstripUrl(activeMediaId)}
                alt="Video filmstrip"
                draggable={false}
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
                className="absolute inset-0 w-full h-full object-fill opacity-75 pointer-events-none select-none"
              />
            )}

            {/* Selected clip [source_start -> source_end] highlight window */}
            {selectedClip && (
              <div
                style={{
                  left: `${Math.max(0, Math.min(100, (selectedClip.source_start / safeDuration) * 100))}%`,
                  width: `${Math.max(
                    0.5,
                    Math.min(100, ((selectedClip.source_end - selectedClip.source_start) / safeDuration) * 100)
                  )}%`,
                }}
                className="absolute top-0 bottom-0 bg-amber-500/20 border-x border-amber-700/60 pointer-events-none"
                title={`Selected clip: ${formatTime(selectedClip.source_start)} → ${formatTime(selectedClip.source_end)}`}
              />
            )}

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

            {/* Keyframe markers for selected clip */}
            {selectedKeyframes.map((kf) => (
              <div
                key={kf}
                style={{ left: `${Math.min(100, (kf / safeDuration) * 100)}%` }}
                className="absolute top-1.5 w-2 h-2 bg-amber-600 rotate-45 -translate-x-1 pointer-events-none"
                title={`Keyframe at ${kf}s`}
              />
            ))}

            {/* Ink Playhead */}
            <div
              style={{ left: `${Math.min(100, (currentTime / safeDuration) * 100)}%` }}
              className="absolute top-0 bottom-0 w-0.5 bg-zinc-900 z-10 pointer-events-none"
            >
              <div className="w-2.5 h-2.5 bg-zinc-900 rotate-45 -translate-x-1 -translate-y-1" />
            </div>
            <span className="absolute left-2 top-1 px-1.5 py-0.5 rounded bg-white/85 text-[9px] font-mono text-zinc-700 pointer-events-none shadow-2xs">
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
                const cfg = (clip.editing_config?.configuration_json || {}) as { locked?: boolean };
                const isLocked = Boolean(cfg.locked);
                const widthPx = Math.max(200, dur * 10 * zoom);

                return (
                  <div
                    key={clip.id}
                    draggable={!isLocked}
                    onDragStart={(e) => {
                      if (isLocked) return;
                      setDraggedClipId(clip.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", clip.id);
                    }}
                    onDragOver={(e) => {
                      if (!draggedClipId || draggedClipId === clip.id) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dragOverClipId !== clip.id) {
                        setDragOverClipId(clip.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverClipId === clip.id) {
                        setDragOverClipId(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const sourceId = draggedClipId || e.dataTransfer.getData("text/plain");
                      if (sourceId && sourceId !== clip.id) {
                        onMoveClip?.(sourceId, clip.id);
                      }
                      setDraggedClipId(null);
                      setDragOverClipId(null);
                    }}
                    onDragEnd={() => {
                      setDraggedClipId(null);
                      setDragOverClipId(null);
                    }}
                    style={{ width: `${widthPx}px` }}
                    onClick={() => onSelectClip(clip)}
                    className={`shrink-0 rounded-xl border p-2.5 flex flex-col justify-between transition-all relative overflow-hidden ${
                      isLocked ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
                    } ${
                      draggedClipId === clip.id
                        ? "opacity-50 scale-[0.98] border-stone-400"
                        : dragOverClipId === clip.id
                        ? "bg-amber-50/60 border-amber-700 ring-2 ring-amber-600/30"
                        : isSelected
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
                      <div className="flex items-center gap-2 min-w-0">
                        {mediaById?.[clip.media_id]?.has_thumbnail && (
                          <img
                            src={api.thumbnailUrl(clip.media_id)}
                            alt={clip.title}
                            className="w-11 h-7 rounded-md object-cover bg-zinc-950 border border-stone-200 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-zinc-900 truncate flex items-center gap-1">
                            {isLocked && <Lock className="w-3 h-3 text-zinc-500 shrink-0" />}
                            <span className="truncate">{clip.title}</span>
                          </p>
                          <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                            {formatTime(clip.source_start)} → {formatTime(clip.source_end)} ({dur.toFixed(1)}s)
                          </p>
                        </div>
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
                          disabled={isLocked}
                          onClick={() =>
                            onUpdateClipBounds(
                              clip.id,
                              Math.max(0, Number((clip.source_start - 1).toFixed(2))),
                              clip.source_end
                            )
                          }
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
                          title="Start 1s earlier"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() =>
                            onUpdateClipBounds(
                              clip.id,
                              Math.min(clip.source_end - 0.5, Number((clip.source_start + 1).toFixed(2))),
                              clip.source_end
                            )
                          }
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
                          title="Start 1s later"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0 || isLocked}
                          onClick={() => onReorderClip(clip.id, "left")}
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
                          title="Move left"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === clips.length - 1 || isLocked}
                          onClick={() => onReorderClip(clip.id, "right")}
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
                          title="Move right"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() =>
                            onUpdateClipBounds(
                              clip.id,
                              clip.source_start,
                              Math.max(clip.source_start + 0.5, Number((clip.source_end - 1).toFixed(2)))
                            )
                          }
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
                          title="End 1s earlier"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() =>
                            onUpdateClipBounds(
                              clip.id,
                              clip.source_start,
                              Math.min(safeDuration, Number((clip.source_end + 1).toFixed(2)))
                            )
                          }
                          className="p-1 rounded-full hover:bg-stone-100 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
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
