import type { ProjectManifest } from "../recorder/manifest";
import type { Recording } from "./search";

export const toRecording = (m: ProjectManifest): Recording => ({
  id: m.id,
  title: m.title,
  tags: m.tags,
  notes: m.notes,
  createdAt: m.startedAt,
  durationMs: m.wallDurationMs,
  favorite: m.favorite,
  hasPresenter: m.hasPresenter,
  hasSystemAudio: m.hasSystemAudio,
});

/** 0:07, 1:05, 1:02:05 */
export const formatDuration = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
};
