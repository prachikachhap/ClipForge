export interface User {
  id: string;
  email: string;
  full_name: string | null;
  created_at: string;
}

export interface Project {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface DashboardStats {
  total_projects: number;
  total_media: number;
  completed_exports: number;
  processing_jobs: number;
  recent_projects: Project[];
}

export interface MediaAsset {
  id: string;
  project_id: string;
  original_filename: string;
  duration: number | null;
  width: number | null;
  height: number | null;
  frame_rate: number | null;
  codec: string | null;
  audio_codec: string | null;
  file_size: number;
  status: string;
  error_message: string | null;
  has_thumbnail: boolean;
  has_transcript: boolean;
  scene_count: number;
  created_at: string;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface Transcript {
  id: string;
  media_id: string;
  language: string;
  segments: TranscriptSegment[];
  created_at: string;
  updated_at: string;
}

export interface Scene {
  id: string;
  media_id: string;
  start_time: number;
  end_time: number;
  scene_metadata: Record<string, unknown>;
}

export type AspectRatio = "original" | "9:16" | "16:9" | "1:1";

export interface CaptionStyle {
  font_size: number;
  text_color: string;
  bg_color: string;
  bg_opacity: number;
  outline_color: string;
  outline_width: number;
  position: "bottom" | "center" | "top";
  emphasis: "normal" | "bold" | "uppercase";
}

export interface CropConfiguration {
  mode: "center" | "custom";
  x_offset: number;
  y_offset: number;
}

export interface EditingConfiguration {
  id: string;
  clip_id: string;
  aspect_ratio: AspectRatio;
  caption_enabled: boolean;
  caption_style: CaptionStyle;
  crop_configuration: CropConfiguration;
  configuration_json: Record<string, unknown>;
}

export interface Clip {
  id: string;
  project_id: string;
  media_id: string;
  title: string;
  description: string | null;
  reason: string | null;
  hook: string | null;
  source_start: number;
  source_end: number;
  timeline_position: number;
  is_ai_suggested: boolean;
  status: string;
  editing_config: EditingConfiguration | null;
  created_at: string;
  updated_at: string;
}

export interface ProcessingJob {
  id: string;
  project_id: string;
  media_id: string | null;
  export_id: string | null;
  job_type: string;
  status: "pending" | "processing" | "completed" | "failed";
  progress: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExportItem {
  id: string;
  project_id: string;
  clip_id: string | null;
  format: string;
  resolution: string | null;
  aspect_ratio: AspectRatio;
  duration: number | null;
  file_size: number | null;
  status: "pending" | "processing" | "completed" | "failed";
  error_message: string | null;
  created_at: string;
}

export interface SystemStatus {
  status: string;
  database: string;
  ollama_available: boolean;
  ollama_url: string;
  ollama_model: string;
  available_models: string[];
  whisper_model: string;
  ffmpeg_available: boolean;
  storage_dir: string;
}
