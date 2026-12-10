import type {
  AspectRatio,
  Clip,
  DashboardStats,
  ExportItem,
  MediaAsset,
  ProcessingJob,
  Project,
  Scene,
  SystemStatus,
  Transcript,
  TranscriptSegment,
  User,
} from "../types";

const TOKEN_KEY = "clipforge_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (err.detail) {
        message = typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail);
      }
    } catch {
      // ignore JSON parse error
    }
    throw new Error(message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Auth
  register(email: string, password: string, full_name?: string) {
    return request<{ access_token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, full_name }),
    });
  },
  login(email: string, password: string) {
    return request<{ access_token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  me() {
    return request<User>("/api/auth/me");
  },

  // Dashboard & Projects
  dashboardStats() {
    return request<DashboardStats>("/api/dashboard/stats");
  },
  listProjects() {
    return request<Project[]>("/api/projects");
  },
  createProject(name: string, description?: string) {
    return request<Project>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name, description }),
    });
  },
  getProject(id: string) {
    return request<Project>(`/api/projects/${id}`);
  },
  updateProject(id: string, data: { name?: string; description?: string }) {
    return request<Project>(`/api/projects/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },
  deleteProject(id: string) {
    return request<void>(`/api/projects/${id}`, { method: "DELETE" });
  },

  // Media
  listAllMedia() {
    return request<MediaAsset[]>("/api/media-library");
  },
  listProjectMedia(projectId: string) {
    return request<MediaAsset[]>(`/api/projects/${projectId}/media`);
  },
  uploadMedia(
    projectId: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{ media: MediaAsset; job: ProcessingJob }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/projects/${projectId}/media`);
      const token = getToken();
      if (token) {
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      }
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(JSON.parse(xhr.responseText));
        } else {
          try {
            const err = JSON.parse(xhr.responseText);
            reject(new Error(err.detail || `Upload failed (${xhr.status})`));
          } catch {
            reject(new Error(`Upload failed (${xhr.status})`));
          }
        }
      };
      xhr.onerror = () => reject(new Error("Network error during upload"));
      const form = new FormData();
      form.append("file", file);
      xhr.send(form);
    });
  },
  replaceMediaFile(
    mediaId: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{ media: MediaAsset; job: ProcessingJob }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", `/api/media/${mediaId}/replace`);
      const token = getToken();
      if (token) {
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      }
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(JSON.parse(xhr.responseText));
        } else {
          try {
            const err = JSON.parse(xhr.responseText);
            reject(new Error(err.detail || `Replace failed (${xhr.status})`));
          } catch {
            reject(new Error(`Replace failed (${xhr.status})`));
          }
        }
      };
      xhr.onerror = () => reject(new Error("Network error during upload"));
      const form = new FormData();
      form.append("file", file);
      xhr.send(form);
    });
  },
  deleteMedia(mediaId: string) {
    return request<void>(`/api/media/${mediaId}`, { method: "DELETE" });
  },
  getTranscript(mediaId: string) {
    return request<Transcript>(`/api/media/${mediaId}/transcript`);
  },
  updateTranscript(mediaId: string, segments: TranscriptSegment[]) {
    return request<Transcript>(`/api/media/${mediaId}/transcript`, {
      method: "PATCH",
      body: JSON.stringify({ segments }),
    });
  },
  getScenes(mediaId: string) {
    return request<Scene[]>(`/api/media/${mediaId}/scenes`);
  },

  // Processing
  transcribeMedia(mediaId: string) {
    return request<ProcessingJob>(`/api/media/${mediaId}/transcribe`, { method: "POST" });
  },
  detectScenes(mediaId: string) {
    return request<ProcessingJob>(`/api/media/${mediaId}/detect-scenes`, { method: "POST" });
  },
  suggestClips(mediaId: string) {
    return request<ProcessingJob>(`/api/media/${mediaId}/suggest-clips`, { method: "POST" });
  },
  getJob(jobId: string) {
    return request<ProcessingJob>(`/api/jobs/${jobId}`);
  },
  listProjectJobs(projectId: string) {
    return request<ProcessingJob[]>(`/api/projects/${projectId}/jobs`);
  },

  // Clips & Timeline
  listClips(projectId: string) {
    return request<Clip[]>(`/api/projects/${projectId}/clips`);
  },
  createClip(
    projectId: string,
    payload: {
      media_id: string;
      title: string;
      source_start: number;
      source_end: number;
      timeline_position?: number;
      aspect_ratio?: AspectRatio;
      caption_enabled?: boolean;
    }
  ) {
    return request<Clip>(`/api/projects/${projectId}/clips`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateClip(clipId: string, payload: Record<string, unknown>) {
    return request<Clip>(`/api/clips/${clipId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  deleteClip(clipId: string) {
    return request<void>(`/api/clips/${clipId}`, { method: "DELETE" });
  },
  saveTimeline(
    projectId: string,
    clips: Array<{ clip_id: string; source_start: number; source_end: number; timeline_position: number }>
  ) {
    return request<{ project_id: string; clips: Clip[] }>(`/api/projects/${projectId}/timeline`, {
      method: "PUT",
      body: JSON.stringify({ clips }),
    });
  },
  applyEditInstruction(clipId: string, instruction: string) {
    return request<{ clip: Clip; applied_changes: Record<string, unknown>; summary: string }>(
      `/api/clips/${clipId}/edit-instruction`,
      {
        method: "POST",
        body: JSON.stringify({ instruction }),
      }
    );
  },

  // Exports
  listExports(projectId: string) {
    return request<ExportItem[]>(`/api/projects/${projectId}/exports`);
  },
  createExport(projectId: string, payload: { clip_id?: string | null; aspect_ratio: AspectRatio }) {
    return request<{ export: ExportItem; job: ProcessingJob }>(`/api/projects/${projectId}/exports`, {
      method: "POST",
      body: JSON.stringify({ ...payload, format: "mp4" }),
    });
  },

  // System
  systemStatus() {
    return request<SystemStatus>("/api/system/status");
  },

  // Media URLs
  streamUrl(mediaId: string) {
    const token = getToken();
    return `/api/media/${mediaId}/stream${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  },
  thumbnailUrl(mediaId: string) {
    const token = getToken();
    return `/api/media/${mediaId}/thumbnail${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  },
  filmstripUrl(mediaId: string) {
    const token = getToken();
    return `/api/media/${mediaId}/filmstrip${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  },
  exportDownloadUrl(exportId: string) {
    const token = getToken();
    return `/api/exports/${exportId}/download${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  },
};
