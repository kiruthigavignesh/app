/** The part of the timeline that is on screen: where it starts and how much time it spans. */
export interface TimelineView {
  startMs: number;
  spanMs: number;
}

const MIN_SPAN_MS = 500;

export const fullView = (durationMs: number): TimelineView => ({ startMs: 0, spanMs: Math.max(1, durationMs) });

const fit = (v: TimelineView, durationMs: number): TimelineView => {
  const spanMs = Math.min(Math.max(1, durationMs), Math.max(Math.min(MIN_SPAN_MS, durationMs), v.spanMs));
  return { spanMs, startMs: Math.min(Math.max(0, durationMs - spanMs), Math.max(0, v.startMs)) };
};

/** Zooms the timeline in (factor < 1) or out (> 1), keeping the time under `anchor` (0..1 across the view) where it is. */
export const zoomView = (v: TimelineView, anchor: number, factor: number, durationMs: number): TimelineView => {
  const spanMs = v.spanMs * factor;
  const anchorMs = v.startMs + anchor * v.spanMs;
  return fit({ startMs: anchorMs - anchor * spanMs, spanMs }, durationMs);
};

/** Slides the view by a fraction of its width. */
export const panView = (v: TimelineView, deltaFraction: number, durationMs: number): TimelineView =>
  fit({ startMs: v.startMs + deltaFraction * v.spanMs, spanMs: v.spanMs }, durationMs);

/** Where a time is across the view, as a percentage (outside 0..100 when it is off screen). */
export const viewPercent = (v: TimelineView, ms: number): number => ((ms - v.startMs) / v.spanMs) * 100;

/** The time at a position across the view (0..1), kept inside the video. */
export const viewTime = (v: TimelineView, fraction: number, durationMs: number): number =>
  Math.min(durationMs, Math.max(0, v.startMs + fraction * v.spanMs));

/** A tick spacing (ms) that gives about a dozen labels or fewer across the view. */
export const tickStepMs = (spanMs: number): number => {
  const steps = [100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000];
  return steps.find((s) => spanMs / s <= 12) ?? 600_000;
};
