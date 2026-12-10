import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Clapperboard,
  Download,
  Film,
  Loader2,
  MessageSquareText,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { api } from "../api/client";
import { Timeline, type RgbCurve } from "../components/Timeline";
import type {
  AspectRatio,
  CaptionStyle,
  Clip,
  ExportItem,
  MediaAsset,
  ProcessingJob,
  Project,
  Scene,
  TranscriptSegment,
} from "../types";

declare global {
  interface Window {
    clipforgeDesktop?: {
      pickVideo?: (allowMultiple: boolean) => Promise<Array<{ name: string; buffer: Uint8Array }>>;
    };
    showOpenFilePicker?: (options?: {
      id?: string;
      startIn?: string;
      multiple?: boolean;
      types?: Array<{ description?: string; accept: Record<string, string[]> }>;
    }) => Promise<Array<{ getFile: () => Promise<File> }>>;
  }
}

const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  font_size: 42,
  text_color: "#FFFFFF",
  bg_color: "#000000",
  bg_opacity: 0.65,
  outline_color: "#000000",
  outline_width: 2,
  position: "bottom",
  emphasis: "bold",
};

export function EditorPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceFileInputRef = useRef<HTMLInputElement | null>(null);
  const [replaceTargetMediaId, setReplaceTargetMediaId] = useState<string | null>(null);

  const [project, setProject] = useState<Project | null>(null);
  const [mediaList, setMediaList] = useState<MediaAsset[]>([]);
  const [activeMedia, setActiveMedia] = useState<MediaAsset | null>(null);
  const [transcriptSegments, setTranscriptSegments] = useState<TranscriptSegment[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [exportsList, setExportsList] = useState<ExportItem[]>([]);
  const [activeJob, setActiveJob] = useState<ProcessingJob | null>(null);

  const [leftTab, setLeftTab] = useState<"media" | "transcript" | "ai" | "scenes">("media");
  const [rightTab, setRightTab] = useState<"clip" | "captions" | "ai_edit" | "exports">("clip");

  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingTimeline, setSavingTimeline] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [loopClip, setLoopClip] = useState(true);

  const [nlInstruction, setNlInstruction] = useState("");
  const [nlLoading, setNlLoading] = useState(false);

  const [transcriptDirty, setTranscriptDirty] = useState(false);

  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) || null,
    [clips, selectedClipId]
  );

  const mediaById = useMemo(
    () => Object.fromEntries(mediaList.map((m) => [m.id, m])),
    [mediaList]
  );

  // Poll media list if any uploaded video is still extracting metadata/thumbnail
  useEffect(() => {
    if (!projectId || !mediaList.some((m) => m.status === "processing")) {
      return;
    }
    const timer = setInterval(async () => {
      try {
        const updated = await api.listProjectMedia(projectId);
        setMediaList(updated);
        if (activeMedia) {
          const match = updated.find((m) => m.id === activeMedia.id);
          if (match) setActiveMedia(match);
        }
      } catch {
        // ignore transient polling error
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [projectId, mediaList, activeMedia]);

  const loadMediaDetails = useCallback(async (media: MediaAsset) => {
    setActiveMedia(media);
    try {
      const tr = await api.getTranscript(media.id);
      setTranscriptSegments(tr.segments);
      setTranscriptDirty(false);
    } catch {
      setTranscriptSegments([]);
    }
    try {
      const sc = await api.getScenes(media.id);
      setScenes(sc);
    } catch {
      setScenes([]);
    }
  }, []);

  const refreshProjectData = useCallback(async () => {
    if (!projectId) return;
    try {
      const [proj, media, projClips, projExports] = await Promise.all([
        api.getProject(projectId),
        api.listProjectMedia(projectId),
        api.listClips(projectId),
        api.listExports(projectId),
      ]);
      setProject(proj);
      setMediaList(media);
      setClips(projClips);
      setExportsList(projExports);

      if (projClips.length > 0 && !selectedClipId) {
        setSelectedClipId(projClips[0].id);
      }
      if (media.length > 0) {
        const target = activeMedia ? media.find((m) => m.id === activeMedia.id) || media[0] : media[0];
        await loadMediaDetails(target);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load project workspace");
    }
  }, [projectId, activeMedia, selectedClipId, loadMediaDetails]);

  useEffect(() => {
    refreshProjectData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    if (!activeJob || activeJob.status === "completed" || activeJob.status === "failed") {
      return;
    }
    const timer = setInterval(async () => {
      try {
        const updated = await api.getJob(activeJob.id);
        setActiveJob(updated);
        if (updated.status === "completed") {
          setNotice(`${updated.job_type.replace(/_/g, " ")} completed.`);
          await refreshProjectData();
        } else if (updated.status === "failed") {
          setError(updated.error_message || `${updated.job_type} failed`);
          await refreshProjectData();
        }
      } catch {
        // ignore transient polling error
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [activeJob, refreshProjectData]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const onTimeUpdate = () => {
      setCurrentTime(vid.currentTime);
      if (loopClip && selectedClip && !vid.paused) {
        if (vid.currentTime >= selectedClip.source_end) {
          vid.currentTime = selectedClip.source_start;
        }
      }
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    vid.addEventListener("timeupdate", onTimeUpdate);
    vid.addEventListener("play", onPlay);
    vid.addEventListener("pause", onPause);
    return () => {
      vid.removeEventListener("timeupdate", onTimeUpdate);
      vid.removeEventListener("play", onPlay);
      vid.removeEventListener("pause", onPause);
    };
  }, [loopClip, selectedClip]);

  const seekTo = (time: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = Math.max(0, time);
      setCurrentTime(time);
    }
  };

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      if (selectedClip && (vid.currentTime < selectedClip.source_start || vid.currentTime >= selectedClip.source_end)) {
        vid.currentTime = selectedClip.source_start;
      }
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  };

  const uploadFiles = async (files: File[]) => {
    if (files.length === 0 || !projectId) return;
    setError(null);
    setNotice(null);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const prefix = files.length > 1 ? `(${i + 1}/${files.length}) ` : "";
        setUploadProgress(`${prefix}0%`);
        const res = await api.uploadMedia(projectId, file, (pct) =>
          setUploadProgress(`${prefix}${pct}%`)
        );
        setActiveJob(res.job);
        setMediaList((prev) => [res.media, ...prev]);
        setActiveMedia(res.media);
      }
      setUploadProgress(null);
      if (files.length > 1) {
        setNotice(`Uploaded ${files.length} videos.`);
      }
    } catch (err) {
      setUploadProgress(null);
      setError(err instanceof Error ? err.message : "Upload failed");
    }
  };

  const replaceMediaWithFile = async (targetId: string, file: File) => {
    setError(null);
    setNotice(null);
    setUploadProgress("Replacing 0%");
    try {
      const res = await api.replaceMediaFile(targetId, file, (pct) =>
        setUploadProgress(`Replacing ${pct}%`)
      );
      setUploadProgress(null);
      setActiveJob(res.job);
      setMediaList((prev) => prev.map((m) => (m.id === targetId ? res.media : m)));
      if (activeMedia?.id === targetId) {
        setActiveMedia(res.media);
        setTranscriptSegments([]);
        setScenes([]);
      }
      setNotice(`Replaced video with "${res.media.original_filename}".`);
    } catch (err) {
      setUploadProgress(null);
      setError(err instanceof Error ? err.message : "Failed to replace video");
    }
  };

  const pickVideoFiles = async (multiple: boolean): Promise<File[] | null> => {
    // 1. Electron desktop dialog (remembers exact last folder on Windows)
    if (window.clipforgeDesktop?.pickVideo) {
      const picked = await window.clipforgeDesktop.pickVideo(multiple);
      return picked.map(
        (item) => new File([new Uint8Array(item.buffer)], item.name, { type: "video/mp4" })
      );
    }

    // 2. Chrome/Edge File System Access API (remembers last folder per id across Upload & Replace)
    if (window.showOpenFilePicker) {
      try {
        const handles = await window.showOpenFilePicker({
          id: "clipforge-video",
          startIn: "downloads",
          multiple,
          types: [
            {
              description: "Video Files",
              accept: {
                "video/*": [".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"],
              },
            },
          ],
        });
        return await Promise.all(handles.map((h) => h.getFile()));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return [];
        }
        // Fall through to standard <input type="file">
      }
    }
    return null;
  };

  const handleOpenUploadPicker = async () => {
    const picked = await pickVideoFiles(true);
    if (picked !== null) {
      await uploadFiles(picked);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleOpenReplacePicker = async (mediaId: string) => {
    const picked = await pickVideoFiles(false);
    if (picked !== null) {
      if (picked[0]) {
        await replaceMediaWithFile(mediaId, picked[0]);
      }
      return;
    }
    setReplaceTargetMediaId(mediaId);
    replaceFileInputRef.current?.click();
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    await uploadFiles(files);
  };

  const handleTriggerJob = async (type: "transcribe" | "scenes" | "suggest") => {
    if (!activeMedia) return;
    setError(null);
    setNotice(null);
    try {
      const job =
        type === "transcribe"
          ? await api.transcribeMedia(activeMedia.id)
          : type === "scenes"
          ? await api.detectScenes(activeMedia.id)
          : await api.suggestClips(activeMedia.id);
      setActiveJob(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start job");
    }
  };

  const handleCreateManualClip = async (start?: number, end?: number, title?: string) => {
    if (!projectId || !activeMedia) return;
    const dur = activeMedia.duration || 30;
    const s = start ?? Math.max(0, Number(currentTime.toFixed(2)));
    const e = end ?? Math.min(dur, Number((s + 15).toFixed(2)));
    if (e <= s) return;
    try {
      const created = await api.createClip(projectId, {
        media_id: activeMedia.id,
        title: title || `Clip ${clips.length + 1}`,
        source_start: s,
        source_end: e,
        timeline_position: clips.length,
        aspect_ratio: "9:16",
        caption_enabled: true,
      });
      setClips((prev) => [...prev, created]);
      setSelectedClipId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create clip");
    }
  };

  const handleUpdateClipBounds = (clipId: string, sourceStart: number, sourceEnd: number) => {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, source_start: sourceStart, source_end: sourceEnd } : c))
    );
  };

  const handleReorderClip = (clipId: string, direction: "left" | "right") => {
    setClips((prev) => {
      const idx = prev.findIndex((c) => c.id === clipId);
      if (idx === -1) return prev;
      const targetIdx = direction === "left" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[targetIdx]] = [copy[targetIdx], copy[idx]];
      return copy.map((c, i) => ({ ...c, timeline_position: i }));
    });
  };

  const handleMoveClip = (sourceClipId: string, targetClipId: string) => {
    setClips((prev) => {
      const fromIdx = prev.findIndex((c) => c.id === sourceClipId);
      const toIdx = prev.findIndex((c) => c.id === targetClipId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy.map((c, i) => ({ ...c, timeline_position: i }));
    });
    setNotice("Clip order updated. Click Save Timeline to persist.");
  };

  const handleReplaceMediaFromSystem = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = replaceTargetMediaId;
    e.target.value = "";
    setReplaceTargetMediaId(null);
    if (!file || !targetId) return;
    await replaceMediaWithFile(targetId, file);
  };

  const handleDeleteMedia = async (mediaId: string) => {
    setError(null);
    try {
      await api.deleteMedia(mediaId);
      const remaining = mediaList.filter((m) => m.id !== mediaId);
      setMediaList(remaining);
      setClips((prev) => prev.filter((c) => c.media_id !== mediaId));
      if (activeMedia?.id === mediaId) {
        if (remaining.length > 0) {
          await loadMediaDetails(remaining[0]);
        } else {
          setActiveMedia(null);
          setTranscriptSegments([]);
          setScenes([]);
        }
      }
      setNotice("Video deleted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete video");
    }
  };

  const handleDeleteClip = async (clipId: string) => {
    try {
      await api.deleteClip(clipId);
      setClips((prev) => prev.filter((c) => c.id !== clipId));
      if (selectedClipId === clipId) {
        setSelectedClipId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete clip");
    }
  };

  const handleDuplicateClip = async (clip: Clip) => {
    if (!projectId) return;
    setError(null);
    try {
      const created = await api.createClip(projectId, {
        media_id: clip.media_id,
        title: `${clip.title} (Copy)`,
        source_start: clip.source_start,
        source_end: clip.source_end,
        timeline_position: clips.length,
        aspect_ratio: clip.editing_config?.aspect_ratio || "9:16",
        caption_enabled: clip.editing_config?.caption_enabled ?? true,
      });
      setClips((prev) => [...prev, created]);
      setSelectedClipId(created.id);
      setNotice("Clip duplicated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to duplicate clip");
    }
  };

  const handleToggleLock = async (clip: Clip) => {
    const existing = clip.editing_config?.configuration_json || {};
    const nextLocked = !Boolean(existing.locked);
    try {
      const updated = await api.updateClip(clip.id, {
        editing_config: {
          configuration_json: { ...existing, locked: nextLocked },
        },
      });
      setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setNotice(nextLocked ? "Clip locked." : "Clip unlocked.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to toggle lock");
    }
  };

  const handleReplaceClip = async (clip: Clip, newMediaId: string) => {
    const targetMedia = mediaById[newMediaId];
    const maxDur = targetMedia?.duration ?? clip.source_end;
    const newStart = clip.source_start >= maxDur ? 0 : clip.source_start;
    const newEnd = Math.min(maxDur, Math.max(newStart + 0.5, clip.source_end));
    try {
      const updated = await api.updateClip(clip.id, {
        media_id: newMediaId,
        source_start: newStart,
        source_end: newEnd,
      });
      setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (targetMedia) {
        await loadMediaDetails(targetMedia);
      }
      setNotice("Clip source replaced.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to replace clip source");
    }
  };

  const handleAddKeyframe = async (clip: Clip, time: number) => {
    const existing = clip.editing_config?.configuration_json || {};
    const currentKfs = Array.isArray(existing.keyframes) ? (existing.keyframes as number[]) : [];
    const existsIdx = currentKfs.findIndex((k) => Math.abs(k - time) < 0.2);
    const nextKfs =
      existsIdx >= 0
        ? currentKfs.filter((_, i) => i !== existsIdx)
        : [...currentKfs, time].sort((a, b) => a - b);
    try {
      const updated = await api.updateClip(clip.id, {
        editing_config: {
          configuration_json: { ...existing, keyframes: nextKfs },
        },
      });
      setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setNotice(existsIdx >= 0 ? `Removed keyframe at ${time}s.` : `Added keyframe at ${time}s.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update keyframe");
    }
  };

  const handleUpdateRgbCurve = async (clip: Clip, curve: RgbCurve) => {
    const existing = clip.editing_config?.configuration_json || {};
    try {
      const updated = await api.updateClip(clip.id, {
        editing_config: {
          configuration_json: { ...existing, rgb_curve: curve },
        },
      });
      setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update RGB curve");
    }
  };

  const handleSaveTimeline = async () => {
    if (!projectId) return;
    setSavingTimeline(true);
    setError(null);
    try {
      const payload = clips.map((c, idx) => ({
        clip_id: c.id,
        source_start: c.source_start,
        source_end: c.source_end,
        timeline_position: idx,
      }));
      const res = await api.saveTimeline(projectId, payload);
      setClips(res.clips);
      setNotice("Timeline saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save timeline");
    } finally {
      setSavingTimeline(false);
    }
  };

  const handlePatchSelectedClip = async (patch: Record<string, unknown>) => {
    if (!selectedClip) return;
    try {
      const updated = await api.updateClip(selectedClip.id, patch);
      setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update clip");
    }
  };

  const handleApplyNlEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClip || !nlInstruction.trim()) return;
    setNlLoading(true);
    setError(null);
    try {
      const res = await api.applyEditInstruction(selectedClip.id, nlInstruction.trim());
      setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
      setNotice(res.summary);
      setNlInstruction("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI edit failed");
    } finally {
      setNlLoading(false);
    }
  };

  const handleExport = async (clipOnly: boolean) => {
    if (!projectId) return;
    setError(null);
    try {
      const aspect = selectedClip?.editing_config?.aspect_ratio || "9:16";
      const res = await api.createExport(projectId, {
        clip_id: clipOnly && selectedClip ? selectedClip.id : null,
        aspect_ratio: aspect,
      });
      setExportsList((prev) => [res.export, ...prev]);
      setActiveJob(res.job);
      setRightTab("exports");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start export");
    }
  };

  const handleSaveTranscript = async () => {
    if (!activeMedia) return;
    try {
      await api.updateTranscript(activeMedia.id, transcriptSegments);
      setTranscriptDirty(false);
      setNotice("Transcript edits saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save transcript");
    }
  };

  const activeCaptionText = useMemo(() => {
    if (!selectedClip?.editing_config?.caption_enabled) return null;
    const seg = transcriptSegments.find(
      (s) => currentTime >= s.start && currentTime <= s.end
    );
    if (!seg) return null;
    const emphasis = selectedClip.editing_config.caption_style?.emphasis || "bold";
    return emphasis === "uppercase" ? seg.text.toUpperCase() : seg.text;
  }, [selectedClip, transcriptSegments, currentTime]);

  const captionStyle = selectedClip?.editing_config?.caption_style || DEFAULT_CAPTION_STYLE;
  const aspectRatio: AspectRatio = selectedClip?.editing_config?.aspect_ratio || "9:16";

  return (
    <div className="h-screen flex flex-col bg-[#fafaf9] text-zinc-900 overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 shrink-0 px-4 bg-white border-b border-stone-200 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/projects")}
            className="p-2 rounded-full text-zinc-500 hover:text-zinc-900 hover:bg-stone-100 cursor-pointer"
            title="Back to Projects"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-7 h-7 rounded-full bg-zinc-900 flex items-center justify-center">
            <Clapperboard className="w-3.5 h-3.5 text-white" />
          </div>
          <div>
            <h1 className="font-serif-display text-xl text-zinc-900 leading-none">
              {project?.name || "Loading Suite..."}
            </h1>
            {activeJob && (activeJob.status === "pending" || activeJob.status === "processing") && (
              <div className="flex items-center gap-1.5 text-[10px] font-mono text-amber-700 mt-0.5">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span className="uppercase">
                  {activeJob.job_type.replace(/_/g, " ")} // {activeJob.progress}%
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {notice && (
            <span className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
              {notice}
            </span>
          )}
          {error && (
            <span className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-1 rounded-full max-w-md truncate">
              {error}
            </span>
          )}

          <button
            onClick={handleSaveTimeline}
            disabled={savingTimeline}
            className="btn-outline-stone px-4 py-1.5 text-xs"
          >
            <Save className="w-3.5 h-3.5" />
            {savingTimeline ? "Saving..." : "Save Timeline"}
          </button>

          <button
            onClick={() => handleExport(Boolean(selectedClip))}
            className="btn-ink px-4 py-1.5 text-xs"
          >
            <Download className="w-3.5 h-3.5" />
            {selectedClip ? "Export Selected Clip" : "Export Timeline"}
          </button>
        </div>
      </header>

      {/* Main 3-Column Workstation */}
      <div className="flex-1 flex min-h-0">
        {/* LEFT PANEL */}
        <aside className="w-80 shrink-0 bg-white border-r border-stone-200 flex flex-col">
          <div className="flex border-b border-stone-200 text-xs font-medium px-2 pt-2 gap-1">
            {[
              { id: "media", label: "Media" },
              { id: "transcript", label: "Transcript" },
              { id: "ai", label: "AI Clips" },
              { id: "scenes", label: "Scenes" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setLeftTab(t.id as typeof leftTab)}
                className={`flex-1 py-2 text-center rounded-t-lg border-b-2 transition-colors cursor-pointer ${
                  leftTab === t.id
                    ? "border-zinc-900 text-zinc-900 font-semibold"
                    : "border-transparent text-zinc-400 hover:text-zinc-700"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {leftTab === "media" && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="video/mp4,video/quicktime,video/x-matroska,video/webm,.mp4,.mov,.mkv,.webm"
                  onChange={handleUpload}
                  className="hidden"
                />
                <button
                  onClick={handleOpenUploadPicker}
                  className="btn-outline-stone w-full py-2.5 px-3 text-xs border-dashed"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadProgress !== null ? `Uploading ${uploadProgress}` : "Upload Source Video(s)"}
                </button>

                {activeMedia && (
                  <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200 space-y-2.5">
                    <p className="text-[10px] font-mono font-medium text-zinc-500 uppercase tracking-widest">
                      Pipeline Actions
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => handleTriggerJob("transcribe")}
                        className="btn-outline-stone px-2.5 py-1.5 text-[11px]"
                      >
                        <MessageSquareText className="w-3 h-3 text-amber-700" /> Transcribe
                      </button>
                      <button
                        onClick={() => handleTriggerJob("scenes")}
                        className="btn-outline-stone px-2.5 py-1.5 text-[11px]"
                      >
                        <Film className="w-3 h-3 text-amber-700" /> Scenes
                      </button>
                      <button
                        onClick={() => handleTriggerJob("suggest")}
                        className="btn-ink px-2.5 py-1.5 text-[11px]"
                      >
                        <Sparkles className="w-3 h-3" /> AI Suggest
                      </button>
                      <button
                        onClick={() => handleCreateManualClip()}
                        className="btn-outline-stone px-2.5 py-1.5 text-[11px]"
                      >
                        <Plus className="w-3 h-3" /> New Clip
                      </button>
                    </div>
                  </div>
                )}

                <input
                  ref={replaceFileInputRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/x-matroska,video/webm,.mp4,.mov,.mkv,.webm"
                  onChange={handleReplaceMediaFromSystem}
                  className="hidden"
                />

                <div className="grid grid-cols-3 gap-2 pt-2">
                  {mediaList.map((m, idx) => {
                    const isSelectedMedia = activeMedia?.id === m.id;
                    const colAlign =
                      idx % 3 === 0
                        ? "left-0"
                        : idx % 3 === 2
                        ? "right-0"
                        : "left-1/2 -translate-x-1/2";

                    return (
                      <div key={m.id} className="relative group">
                        {/* Floating glass-pill options anchored smoothly over the clicked thumbnail */}
                        {isSelectedMedia && (
                          <div
                            className={`absolute -top-3 ${colAlign} z-20 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white/95 backdrop-blur-sm border border-stone-200 shadow-[0_6px_20px_rgba(24,24,27,0.14)] whitespace-nowrap transition-all duration-150`}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenReplacePicker(m.id);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-zinc-800 hover:bg-stone-100 transition-colors cursor-pointer"
                              title="Replace with a video from your computer"
                            >
                              <RefreshCw className="w-2.5 h-2.5" /> Replace
                            </button>
                            <span className="w-px h-3 bg-stone-200" />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteMedia(m.id);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                              title="Delete this video"
                            >
                              <Trash2 className="w-2.5 h-2.5" /> Delete
                            </button>
                          </div>
                        )}

                        <div
                          onClick={() => loadMediaDetails(m)}
                          title={m.original_filename}
                          className={`relative aspect-video w-full rounded-lg border overflow-hidden cursor-pointer transition-all duration-150 bg-zinc-950 flex items-center justify-center ${
                            isSelectedMedia
                              ? "border-zinc-900 ring-2 ring-zinc-900/20 shadow-sm"
                              : "border-stone-200 hover:border-stone-400 hover:-translate-y-0.5 hover:shadow-xs"
                          }`}
                        >
                          {m.has_thumbnail ? (
                            <img
                              src={api.thumbnailUrl(m.id)}
                              alt={m.original_filename}
                              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <Film className="w-4 h-4 text-zinc-500" />
                          )}
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-full bg-black/80 text-[9px] font-mono text-white leading-none">
                            {m.duration ? `${m.duration.toFixed(1)}s` : "..."}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {leftTab === "transcript" && (
              <div className="space-y-2">
                {transcriptSegments.length === 0 ? (
                  <p className="text-xs text-zinc-400 text-center py-8">
                    No transcript yet. Run "Transcribe" from the Media tab.
                  </p>
                ) : (
                  <>
                    {transcriptDirty && (
                      <button
                        onClick={handleSaveTranscript}
                        className="btn-ink w-full py-2 text-xs"
                      >
                        <Check className="w-3.5 h-3.5" /> Save Transcript Edits
                      </button>
                    )}
                    {transcriptSegments.map((seg, idx) => (
                      <div
                        key={seg.id}
                        className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <button
                            onClick={() => seekTo(seg.start)}
                            className="text-[11px] font-mono text-amber-700 hover:underline cursor-pointer"
                          >
                            {seg.start.toFixed(1)}s – {seg.end.toFixed(1)}s
                          </button>
                          <button
                            onClick={() =>
                              handleCreateManualClip(
                                seg.start,
                                Math.min(activeMedia?.duration || seg.end + 10, seg.end + 5),
                                seg.text.slice(0, 40)
                              )
                            }
                            className="text-[10px] font-mono text-zinc-500 hover:text-zinc-900 cursor-pointer"
                          >
                            + CLIP
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={seg.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTranscriptSegments((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, text: val } : s))
                            );
                            setTranscriptDirty(true);
                          }}
                          className="w-full bg-transparent text-xs text-zinc-800 focus:outline-none resize-none"
                        />
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}

            {leftTab === "ai" && (
              <div className="space-y-2">
                {clips.filter((c) => c.is_ai_suggested).length === 0 ? (
                  <p className="text-xs text-zinc-400 text-center py-8">
                    No AI suggestions yet. Transcribe a video and click "AI Suggest".
                  </p>
                ) : (
                  clips
                    .filter((c) => c.is_ai_suggested)
                    .map((c) => (
                      <div
                        key={c.id}
                        onClick={() => {
                          setSelectedClipId(c.id);
                          seekTo(c.source_start);
                        }}
                        className={`p-3 rounded-xl border cursor-pointer space-y-1 ${
                          selectedClipId === c.id
                            ? "bg-stone-100 border-zinc-900"
                            : "bg-white border-stone-200 hover:border-stone-300"
                        }`}
                      >
                        <p className="text-xs font-semibold text-zinc-900">{c.title}</p>
                        <p className="text-[10px] font-mono text-amber-700">
                          {c.source_start.toFixed(1)}s – {c.source_end.toFixed(1)}s
                        </p>
                        {c.hook && <p className="text-[11px] text-zinc-700">Hook: {c.hook}</p>}
                        {c.reason && <p className="text-[11px] text-zinc-500">{c.reason}</p>}
                      </div>
                    ))
                )}
              </div>
            )}

            {leftTab === "scenes" && (
              <div className="space-y-1.5">
                {scenes.length === 0 ? (
                  <p className="text-xs text-zinc-400 text-center py-8">
                    No scenes detected yet. Click "Scenes" in the Media tab.
                  </p>
                ) : (
                  scenes.map((s, idx) => (
                    <button
                      key={s.id}
                      onClick={() => seekTo(s.start_time)}
                      className="w-full p-2.5 rounded-xl bg-stone-50 border border-stone-200 hover:border-zinc-900 flex items-center justify-between text-xs cursor-pointer"
                    >
                      <span className="text-zinc-800 font-medium">Scene {idx + 1}</span>
                      <span className="font-mono text-amber-700">
                        {s.start_time.toFixed(1)}s – {s.end_time.toFixed(1)}s
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>

        {/* CENTER PANEL: Gallery Stage & Cinema Frame */}
        <section className="flex-1 bg-[#f4f4f2] flex flex-col items-center justify-center p-6 min-w-0">
          {activeMedia ? (
            <div className="w-full max-w-3xl flex flex-col items-center gap-4">
              <div className="relative bg-zinc-950 rounded-2xl overflow-hidden border border-stone-300 shadow-[0_16px_40px_rgba(24,24,27,0.12)] max-h-[52vh] flex items-center justify-center">
                <video
                  ref={videoRef}
                  src={api.streamUrl(activeMedia.id)}
                  className="max-h-[52vh] w-auto object-contain"
                  controls={false}
                />

                <span className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-white/95 text-[10px] font-mono text-zinc-900 shadow-sm">
                  {aspectRatio}
                </span>

                {activeCaptionText && (
                  <div
                    className={`absolute left-4 right-4 flex justify-center pointer-events-none ${
                      captionStyle.position === "top"
                        ? "top-6"
                        : captionStyle.position === "center"
                        ? "top-1/2 -translate-y-1/2"
                        : "bottom-6"
                    }`}
                  >
                    <span
                      style={{
                        color: captionStyle.text_color,
                        backgroundColor: captionStyle.bg_color,
                        fontSize: `${Math.max(13, Math.round(captionStyle.font_size * 0.42))}px`,
                      }}
                      className="px-3 py-1 rounded text-center font-bold shadow-lg"
                    >
                      {activeCaptionText}
                    </span>
                  </div>
                )}
              </div>

              {/* Transport pill */}
              <div className="flex items-center gap-4 bg-white border border-stone-200 rounded-full px-4 py-1.5 shadow-xs">
                <button
                  onClick={togglePlay}
                  className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white flex items-center justify-center cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <span className="text-xs font-mono text-zinc-800">
                  {currentTime.toFixed(2)}s <span className="text-zinc-400">/</span> {(activeMedia.duration || 0).toFixed(2)}s
                </span>
                <label className="flex items-center gap-1.5 text-xs text-zinc-600 cursor-pointer pr-1">
                  <input
                    type="checkbox"
                    checked={loopClip}
                    onChange={(e) => setLoopClip(e.target.checked)}
                    className="accent-zinc-900"
                  />
                  Loop clip
                </label>
              </div>
            </div>
          ) : (
            <div className="text-center text-zinc-500 space-y-2">
              <Clapperboard className="w-10 h-10 mx-auto text-zinc-300" />
              <p className="font-serif-display text-2xl text-zinc-700">Program Monitor Empty</p>
              <p className="text-xs text-zinc-500">Upload a source video in the Media panel to start editing.</p>
            </div>
          )}
        </section>

        {/* RIGHT PANEL */}
        <aside className="w-80 shrink-0 bg-white border-l border-stone-200 flex flex-col">
          <div className="flex border-b border-stone-200 text-xs font-medium px-2 pt-2 gap-1">
            {[
              { id: "clip", label: "Clip" },
              { id: "captions", label: "Captions" },
              { id: "ai_edit", label: "AI Edit" },
              { id: "exports", label: "Exports" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setRightTab(t.id as typeof rightTab)}
                className={`flex-1 py-2 text-center rounded-t-lg border-b-2 transition-colors cursor-pointer ${
                  rightTab === t.id
                    ? "border-zinc-900 text-zinc-900 font-semibold"
                    : "border-transparent text-zinc-400 hover:text-zinc-700"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {rightTab === "clip" && (
              selectedClip ? (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1">Clip Title</label>
                    <input
                      type="text"
                      value={selectedClip.title}
                      onChange={(e) => {
                        const title = e.target.value;
                        setClips((prev) =>
                          prev.map((c) => (c.id === selectedClip.id ? { ...c, title } : c))
                        );
                      }}
                      onBlur={() => handlePatchSelectedClip({ title: selectedClip.title })}
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900 focus:bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 mb-1">Start (s)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={selectedClip.source_start}
                        onChange={(e) =>
                          handleUpdateClipBounds(
                            selectedClip.id,
                            Math.max(0, Number(e.target.value)),
                            selectedClip.source_end
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-zinc-900 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 mb-1">End (s)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0.5}
                        value={selectedClip.source_end}
                        onChange={(e) =>
                          handleUpdateClipBounds(
                            selectedClip.id,
                            selectedClip.source_start,
                            Math.max(selectedClip.source_start + 0.5, Number(e.target.value))
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-zinc-900 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1.5">Aspect Ratio</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(["9:16", "16:9", "1:1", "original"] as AspectRatio[]).map((ar) => (
                        <button
                          key={ar}
                          onClick={() =>
                            handlePatchSelectedClip({ editing_config: { aspect_ratio: ar } })
                          }
                          className={`py-2 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                            aspectRatio === ar
                              ? "bg-zinc-900 border-zinc-900 text-white"
                              : "bg-white border-stone-200 text-zinc-600 hover:border-zinc-900"
                          }`}
                        >
                          {ar === "9:16"
                            ? "9:16 Vertical"
                            : ar === "16:9"
                            ? "16:9 Horizontal"
                            : ar === "1:1"
                            ? "1:1 Square"
                            : "Original"}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1">
                      Horizontal Crop Offset ({selectedClip.editing_config?.crop_configuration?.x_offset ?? 0})
                    </label>
                    <input
                      type="range"
                      min={-1}
                      max={1}
                      step={0.1}
                      value={selectedClip.editing_config?.crop_configuration?.x_offset ?? 0}
                      onChange={(e) =>
                        handlePatchSelectedClip({
                          editing_config: {
                            crop_configuration: {
                              mode: "custom",
                              x_offset: Number(e.target.value),
                              y_offset: selectedClip.editing_config?.crop_configuration?.y_offset ?? 0,
                            },
                          },
                        })
                      }
                      className="w-full accent-zinc-900"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-xs text-zinc-400">Select a clip on the timeline to edit its properties.</p>
              )
            )}

            {rightTab === "captions" && (
              selectedClip ? (
                <div className="space-y-4">
                  <label className="flex items-center justify-between p-3 rounded-2xl bg-stone-50 border border-stone-200 cursor-pointer">
                    <span className="text-xs font-medium text-zinc-900 flex items-center gap-2">
                      <Subtitles className="w-4 h-4 text-amber-700" />
                      Enable Burned-In Captions
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedClip.editing_config?.caption_enabled)}
                      onChange={(e) =>
                        handlePatchSelectedClip({
                          editing_config: { caption_enabled: e.target.checked },
                        })
                      }
                      className="accent-zinc-900"
                    />
                  </label>

                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1">
                      Font Size ({captionStyle.font_size}px)
                    </label>
                    <input
                      type="range"
                      min={20}
                      max={80}
                      value={captionStyle.font_size}
                      onChange={(e) =>
                        handlePatchSelectedClip({
                          editing_config: {
                            caption_style: { ...captionStyle, font_size: Number(e.target.value) },
                          },
                        })
                      }
                      className="w-full accent-zinc-900"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 mb-1">Text Color</label>
                      <input
                        type="color"
                        value={captionStyle.text_color}
                        onChange={(e) =>
                          handlePatchSelectedClip({
                            editing_config: {
                              caption_style: { ...captionStyle, text_color: e.target.value },
                            },
                          })
                        }
                        className="w-full h-9 rounded-xl bg-stone-50 border border-stone-200 cursor-pointer"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 mb-1">Background</label>
                      <input
                        type="color"
                        value={captionStyle.bg_color}
                        onChange={(e) =>
                          handlePatchSelectedClip({
                            editing_config: {
                              caption_style: { ...captionStyle, bg_color: e.target.value },
                            },
                          })
                        }
                        className="w-full h-9 rounded-xl bg-stone-50 border border-stone-200 cursor-pointer"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1">Position</label>
                    <select
                      value={captionStyle.position}
                      onChange={(e) =>
                        handlePatchSelectedClip({
                          editing_config: {
                            caption_style: {
                              ...captionStyle,
                              position: e.target.value as CaptionStyle["position"],
                            },
                          },
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs text-zinc-900"
                    >
                      <option value="bottom">Bottom</option>
                      <option value="center">Center</option>
                      <option value="top">Top</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1">Emphasis</label>
                    <select
                      value={captionStyle.emphasis}
                      onChange={(e) =>
                        handlePatchSelectedClip({
                          editing_config: {
                            caption_style: {
                              ...captionStyle,
                              emphasis: e.target.value as CaptionStyle["emphasis"],
                            },
                          },
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs text-zinc-900"
                    >
                      <option value="normal">Normal</option>
                      <option value="bold">Bold</option>
                      <option value="uppercase">Uppercase Bold</option>
                    </select>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-zinc-400">Select a clip to configure captions.</p>
              )
            )}

            {rightTab === "ai_edit" && (
              selectedClip ? (
                <div className="space-y-4">
                  <p className="text-xs text-zinc-500">
                    Describe an edit in plain English. Ollama translates it into validated timeline changes.
                  </p>
                  <form onSubmit={handleApplyNlEdit} className="space-y-2.5">
                    <textarea
                      rows={3}
                      value={nlInstruction}
                      onChange={(e) => setNlInstruction(e.target.value)}
                      placeholder='e.g. "Make this video vertical and add captions"'
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900 focus:bg-white"
                    />
                    <button
                      type="submit"
                      disabled={nlLoading || !nlInstruction.trim()}
                      className="btn-ink w-full py-2 text-xs"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      {nlLoading ? "Applying..." : "Apply AI Instruction"}
                    </button>
                  </form>

                  <div className="space-y-1.5">
                    <p className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">Quick prompts</p>
                    {[
                      "Make this clip 30 seconds long",
                      "Make this video vertical",
                      "Add captions",
                      "Remove the first 5 seconds",
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        onClick={() => setNlInstruction(prompt)}
                        className="w-full text-left px-3 py-1.5 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200 text-[11px] text-zinc-700 cursor-pointer"
                      >
                        "{prompt}"
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-zinc-400">Select a clip to use AI editing.</p>
              )
            )}

            {rightTab === "exports" && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handleExport(true)}
                    disabled={!selectedClip}
                    className="btn-ink py-2 px-2 text-[11px]"
                  >
                    Export Clip
                  </button>
                  <button
                    onClick={() => handleExport(false)}
                    disabled={clips.length === 0}
                    className="btn-outline-stone py-2 px-2 text-[11px]"
                  >
                    Export All ({clips.length})
                  </button>
                </div>

                <div className="space-y-2">
                  {exportsList.length === 0 ? (
                    <p className="text-xs text-zinc-400 text-center py-6">No exports yet.</p>
                  ) : (
                    exportsList.map((exp) => (
                      <div
                        key={exp.id}
                        className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-medium text-zinc-900 uppercase">
                            {exp.format} · {exp.aspect_ratio}
                          </span>
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded-full capitalize ${
                              exp.status === "completed"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : exp.status === "failed"
                                ? "bg-red-50 text-red-700 border border-red-200"
                                : "bg-amber-50 text-amber-700 border border-amber-200"
                            }`}
                          >
                            {exp.status}
                          </span>
                        </div>
                        {exp.resolution && (
                          <p className="text-[11px] font-mono text-zinc-500">
                            {exp.resolution} · {exp.duration?.toFixed(1)}s
                          </p>
                        )}
                        {exp.error_message && (
                          <p className="text-[11px] text-red-600">{exp.error_message}</p>
                        )}
                        {exp.status === "completed" && (
                          <a
                            href={api.exportDownloadUrl(exp.id)}
                            download
                            className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-900 hover:underline font-medium pt-1"
                          >
                            <Download className="w-3.5 h-3.5" /> Download MP4
                          </a>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* BOTTOM PANEL */}
      <Timeline
        clips={clips}
        selectedClipId={selectedClipId}
        currentTime={currentTime}
        mediaDuration={activeMedia?.duration || 60}
        scenes={scenes}
        mediaById={mediaById}
        activeMediaId={activeMedia?.has_thumbnail ? activeMedia.id : null}
        onSelectClip={(c) => {
          setSelectedClipId(c.id);
          const clipMedia = mediaList.find((m) => m.id === c.media_id);
          if (clipMedia && clipMedia.id !== activeMedia?.id) {
            loadMediaDetails(clipMedia);
          }
          seekTo(c.source_start);
        }}
        onSeek={seekTo}
        onUpdateClipBounds={handleUpdateClipBounds}
        onReorderClip={handleReorderClip}
        onMoveClip={handleMoveClip}
        onDeleteClip={handleDeleteClip}
        onDuplicateClip={handleDuplicateClip}
        onToggleLock={handleToggleLock}
        onReplaceClip={handleReplaceClip}
        onAddKeyframe={handleAddKeyframe}
        onUpdateRgbCurve={handleUpdateRgbCurve}
      />
    </div>
  );
}
