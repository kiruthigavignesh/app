import { MIN_ZOOM_MS, normalizeZooms, type ZoomRegion } from "./editModel";

/** Time spent easing in (and out) of a zoom, at most half of the region. */
export const ZOOM_RAMP_MS = 400;

export const rampFor = (z: ZoomRegion): number => Math.min(ZOOM_RAMP_MS, (z.endMs - z.startMs) / 2);

const smooth = (p: number): number => p * p * (3 - 2 * p);

/** How far in (1 = not zoomed) and which spot at screen-timeline time `t`. */
export const zoomAt = (t: number, zooms: readonly ZoomRegion[]): { zoom: number; cx: number; cy: number } => {
  for (const z of zooms) {
    if (t < z.startMs || t > z.endMs) continue;
    const ramp = rampFor(z);
    const p = ramp <= 0 ? 1 : Math.min(1, (t - z.startMs) / ramp, (z.endMs - t) / ramp);
    return { zoom: 1 + (z.level - 1) * smooth(Math.max(0, p)), cx: z.cx, cy: z.cy };
  }
  return { zoom: 1, cx: 0.5, cy: 0.5 };
};

/** The visible part of the picture, as fractions: top-left corner and side (the window is 1/zoom of the picture). */
export const viewWindow = (zoom: number, cx: number, cy: number): { left: number; top: number; size: number } => {
  const size = 1 / zoom;
  const clamp = (v: number) => Math.min(1 - size, Math.max(0, v));
  return { left: clamp(cx - size / 2), top: clamp(cy - size / 2), size };
};

/** Adds a region starting at `atMs` in the free time there. Returns the new list and which region it is, or undefined if there is no room. */
export const addZoom = (
  zooms: readonly ZoomRegion[],
  atMs: number,
  durationMs: number,
  level = 1.8,
): { zooms: ZoomRegion[]; index: number } | undefined => {
  const sorted = normalizeZooms(zooms);
  const inside = sorted.findIndex((z) => atMs >= z.startMs && atMs < z.endMs);
  if (inside >= 0) return { zooms: sorted, index: inside };
  const next = sorted.find((z) => z.startMs > atMs);
  const startMs = Math.round(atMs);
  const endMs = Math.round(Math.min(durationMs, next ? next.startMs : durationMs, startMs + 2000));
  if (endMs - startMs < MIN_ZOOM_MS) return undefined;
  const added = normalizeZooms([...sorted, { startMs, endMs, level, cx: 0.5, cy: 0.5 }]);
  return { zooms: added, index: added.findIndex((z) => z.startMs === startMs) };
};

/** Changes one region's fields. Times are kept between the neighbours and inside the video. */
export const updateZoom = (
  zooms: readonly ZoomRegion[],
  index: number,
  patch: Partial<ZoomRegion>,
  durationMs: number,
): ZoomRegion[] => {
  const current = zooms[index];
  if (!current) return [...zooms];
  const prevEnd = zooms[index - 1]?.endMs ?? 0;
  const nextStart = zooms[index + 1]?.startMs ?? durationMs;
  const merged = { ...current, ...patch };
  let startMs = Math.round(Math.max(prevEnd, merged.startMs));
  let endMs = Math.round(Math.min(nextStart, durationMs, merged.endMs));
  if (endMs - startMs < MIN_ZOOM_MS) {
    // Keep a minimum length: the edge that was not touched stays put.
    if (patch.startMs !== undefined && patch.endMs === undefined) startMs = endMs - MIN_ZOOM_MS;
    else endMs = startMs + MIN_ZOOM_MS;
  }
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const next: ZoomRegion = {
    startMs: Math.max(prevEnd, startMs),
    endMs: Math.min(nextStart, endMs),
    level: Math.min(5, Math.max(1.25, merged.level)),
    cx: clamp01(merged.cx),
    cy: clamp01(merged.cy),
  };
  if (next.endMs - next.startMs < MIN_ZOOM_MS) return [...zooms];
  return zooms.map((z, i) => (i === index ? next : z));
};

export const removeZoom = (zooms: readonly ZoomRegion[], index: number): ZoomRegion[] => zooms.filter((_, i) => i !== index);

/** Moves a whole region by `deltaMs`, sliding until it meets a neighbour or the video edge. */
export const moveZoom = (zooms: readonly ZoomRegion[], index: number, deltaMs: number, durationMs: number): ZoomRegion[] => {
  const z = zooms[index];
  if (!z) return [...zooms];
  const len = z.endMs - z.startMs;
  const lo = zooms[index - 1]?.endMs ?? 0;
  const hi = zooms[index + 1]?.startMs ?? durationMs;
  const startMs = Math.round(Math.min(hi - len, Math.max(lo, z.startMs + deltaMs)));
  return zooms.map((r, i) => (i === index ? { ...r, startMs, endMs: startMs + len } : r));
};
