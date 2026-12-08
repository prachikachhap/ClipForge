import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthPage } from "../pages/AuthPage";
import { AuthProvider } from "../context/AuthContext";
import { Timeline } from "../components/Timeline";
import type { Clip } from "../types";

const sampleClips: Clip[] = [
  {
    id: "clip-1",
    project_id: "proj-1",
    media_id: "media-1",
    title: "Opening Hook",
    description: null,
    reason: null,
    hook: null,
    source_start: 5,
    source_end: 25,
    timeline_position: 0,
    is_ai_suggested: true,
    status: "ready",
    editing_config: null,
    created_at: "2026-12-08T00:00:00Z",
    updated_at: "2026-12-08T00:00:00Z",
  },
];

describe("AuthPage", () => {
  it("renders sign in and switches to create account", () => {
    render(
      <AuthProvider>
        <AuthPage />
      </AuthProvider>
    );
    expect(screen.getByText("ClipForge")).toBeInTheDocument();
    expect(screen.getByText("Sign In to Workspace")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Create Account"));
    expect(screen.getByText("Create Workspace Account")).toBeInTheDocument();
  });
});

describe("Timeline", () => {
  it("renders clips and triggers boundary and delete callbacks", () => {
    const onSelectClip = vi.fn();
    const onSeek = vi.fn();
    const onUpdateClipBounds = vi.fn();
    const onReorderClip = vi.fn();
    const onDeleteClip = vi.fn();

    render(
      <Timeline
        clips={sampleClips}
        selectedClipId="clip-1"
        currentTime={10}
        mediaDuration={120}
        scenes={[]}
        onSelectClip={onSelectClip}
        onSeek={onSeek}
        onUpdateClipBounds={onUpdateClipBounds}
        onReorderClip={onReorderClip}
        onDeleteClip={onDeleteClip}
      />
    );

    expect(screen.getByText("Opening Hook")).toBeInTheDocument();
    expect(screen.getByText("1 clip · Total output 0:20.0")).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Zoom in"));
    expect(screen.getByText("1.5x")).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Remove clip"));
    expect(onDeleteClip).toHaveBeenCalledWith("clip-1");
  });
});
