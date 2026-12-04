import type { EditState } from "../editor/editModel";

export type TrackName = "screen" | "presenter" | "system";

/** What the recorder measured for one track while recording. */
export interface RawTrack {
  file: string;
  mimeType: string;
  /** Time (ms, shared monotonic clock) at which this track's recorder actually started. */
  firstStartMs: number;
  chunks: number;
  bytes: number;
}

export interface SessionResult {
  id: string;
  title: string;
  /** ISO timestamp, local time. */
  startedAt: string;
  wallDurationMs: number;
  tracks: Partial<Record<TrackName, RawTrack>>;
  warnings: string[];
}

export interface ManifestTrack {
  file: string;
  mimeType: string;
  /** Start of this track relative to the earliest track (ms). */
  startOffsetMs: number;
  chunks: number;
  bytes: number;
}

/** Contents of project.json. Written at the end of a recording; a folder without `complete` crashed mid-recording. */
export interface ProjectManifest {
  version: 1;
  complete: true;
  id: string;
  title: string;
  startedAt: string;
  wallDurationMs: number;
  tags: string[];
  notes: string;
  favorite: boolean;
  hasPresenter: boolean;
  hasSystemAudio: boolean;
  tracks: Partial<Record<TrackName, ManifestTrack>>;
  warnings: string[];
  /** Non-destructive edit list. Absent until the recording has been edited. */
  edit?: EditState;
}

export const buildManifest = (result: SessionResult): ProjectManifest => {
  const entries = Object.entries(result.tracks) as [TrackName, RawTrack][];
  if (entries.length === 0) throw new Error("Cannot build a manifest with no tracks");
  const earliest = Math.min(...entries.map(([, t]) => t.firstStartMs));
  const tracks: Partial<Record<TrackName, ManifestTrack>> = {};
  for (const [name, t] of entries) {
    tracks[name] = {
      file: t.file,
      mimeType: t.mimeType,
      startOffsetMs: Math.round(t.firstStartMs - earliest),
      chunks: t.chunks,
      bytes: t.bytes,
    };
  }
  return {
    version: 1,
    complete: true,
    id: result.id,
    title: result.title,
    startedAt: result.startedAt,
    wallDurationMs: result.wallDurationMs,
    tags: [],
    notes: "",
    favorite: false,
    hasPresenter: tracks.presenter !== undefined,
    hasSystemAudio: tracks.system !== undefined,
    tracks,
    warnings: result.warnings,
  };
};
