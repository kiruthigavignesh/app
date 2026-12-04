import { outputPieces, type EditState } from "./editModel";
import { keptSegments } from "./editModel";

export interface LaneState {
  /** Where to be in the lane's own file (ms) when the screen is at the given timeline time. */
  mediaTimeMs: number;
  /** False before the lane's file has started, or outside its trim window. */
  active: boolean;
}

export const laneState = (timelineMs: number, offsetMs: number, trimStartMs: number, trimEndMs: number | null): LaneState => {
  const mediaTimeMs = timelineMs - offsetMs;
  const inWindow = timelineMs >= trimStartMs && (trimEndMs === null || timelineMs < trimEndMs);
  return { mediaTimeMs, active: inWindow && mediaTimeMs >= 0 };
};

export type PlayheadAction = { kind: "ok" } | { kind: "jump"; toMs: number } | { kind: "stop"; atMs: number };

/** What preview playback should do at timeline time `tMs`: keep going, skip a cut, or stop. */
export const nextPlayhead = (tMs: number, edit: EditState, durationMs: number): PlayheadAction => {
  const segments = keptSegments(durationMs, edit);
  const last = segments[segments.length - 1];
  if (!last) return { kind: "stop", atMs: 0 };
  if (tMs >= last.endMs) return { kind: "stop", atMs: last.endMs };
  for (const s of segments) {
    if (tMs >= s.startMs && tMs < s.endMs) return { kind: "ok" };
    if (tMs < s.startMs) return { kind: "jump", toMs: s.startMs };
  }
  return { kind: "stop", atMs: last.endMs };
};

/** Position in the finished video (cuts and trim removed, speed applied) for a timeline time. */
export const outputTimeMs = (tMs: number, edit: EditState, durationMs: number): number => {
  let total = 0;
  for (const p of outputPieces(durationMs, edit)) {
    if (tMs >= p.endMs) total += (p.endMs - p.startMs) / p.rate;
    else if (tMs > p.startMs) total += (tMs - p.startMs) / p.rate;
  }
  return total;
};

/** Playback speed at a timeline time (1 outside any speed region). */
export const rateAt = (tMs: number, edit: EditState): number => {
  for (const sp of edit.speeds) if (tMs >= sp.startMs && tMs < sp.endMs) return sp.rate;
  return 1;
};
