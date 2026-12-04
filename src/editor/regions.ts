import { MIN_ZOOM_MS, normalizeRegions } from "./editModel";

/** Helpers for timed regions that must not overlap (speed regions; zooms have their own copies with extra fields). */
type Region = { startMs: number; endMs: number };

/** Adds a 2 s region at `atMs` in the free time there, or selects the one already under it. */
export const addRegion = <T extends Region>(
  regions: readonly T[],
  atMs: number,
  durationMs: number,
  make: (startMs: number, endMs: number) => T,
): { regions: T[]; index: number } | undefined => {
  const sorted = normalizeRegions(regions);
  const inside = sorted.findIndex((r) => atMs >= r.startMs && atMs < r.endMs);
  if (inside >= 0) return { regions: sorted, index: inside };
  const next = sorted.find((r) => r.startMs > atMs);
  const startMs = Math.round(atMs);
  const endMs = Math.round(Math.min(durationMs, next ? next.startMs : durationMs, startMs + 2000));
  if (endMs - startMs < MIN_ZOOM_MS) return undefined;
  const added = normalizeRegions([...sorted, make(startMs, endMs)]);
  return { regions: added, index: added.findIndex((r) => r.startMs === startMs) };
};

/** Changes a region's start and/or end, keeping it between its neighbours and the video, and at least the minimum length. */
export const resizeRegion = <T extends Region>(
  regions: readonly T[],
  index: number,
  patch: Partial<Region>,
  durationMs: number,
): T[] => {
  const current = regions[index];
  if (!current) return [...regions];
  const prevEnd = regions[index - 1]?.endMs ?? 0;
  const nextStart = regions[index + 1]?.startMs ?? durationMs;
  let startMs = Math.round(Math.max(prevEnd, patch.startMs ?? current.startMs));
  let endMs = Math.round(Math.min(nextStart, durationMs, patch.endMs ?? current.endMs));
  if (endMs - startMs < MIN_ZOOM_MS) {
    if (patch.startMs !== undefined && patch.endMs === undefined) startMs = endMs - MIN_ZOOM_MS;
    else endMs = startMs + MIN_ZOOM_MS;
  }
  startMs = Math.max(prevEnd, startMs);
  endMs = Math.min(nextStart, endMs);
  if (endMs - startMs < MIN_ZOOM_MS) return [...regions];
  return regions.map((r, i) => (i === index ? { ...r, startMs, endMs } : r));
};

/** Moves a whole region by `deltaMs`, sliding until it meets a neighbour or the video edge. */
export const moveRegion = <T extends Region>(regions: readonly T[], index: number, deltaMs: number, durationMs: number): T[] => {
  const r = regions[index];
  if (!r) return [...regions];
  const len = r.endMs - r.startMs;
  const lo = regions[index - 1]?.endMs ?? 0;
  const hi = regions[index + 1]?.startMs ?? durationMs;
  const startMs = Math.round(Math.min(hi - len, Math.max(lo, r.startMs + deltaMs)));
  return regions.map((x, i) => (i === index ? { ...x, startMs, endMs: startMs + len } : x));
};
