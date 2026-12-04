export type FaceShape = "rect" | "circle";

/** Settings for a lane that sits on top of the screen timeline (camera or system sound). */
export interface LaneEdit {
  muted: boolean;
  /** 0..2 (1 = unchanged). */
  volume: number;
  /** Shifts this lane later (+) or earlier (-) relative to the screen, to fix sync. */
  offsetMs: number;
  /** The lane is only heard/seen between these timeline times. trimEndMs null = until the end. */
  trimStartMs: number;
  trimEndMs: number | null;
}

export interface FaceEdit {
  visible: boolean;
  shape: FaceShape;
  /** 0 = flush left, 1 = flush right (fraction of the free space, so the face never leaves the screen). */
  x: number;
  /** 0 = flush top, 1 = flush bottom. */
  y: number;
  /** Width of the face as a percentage of the screen width. */
  widthPct: number;
}

export interface CutRange {
  startMs: number;
  endMs: number;
}

/** The screen zooms in on a spot for a while (times are on the screen timeline, before cuts). */
export interface ZoomRegion {
  startMs: number;
  endMs: number;
  /** 1.25..5 */
  level: number;
  /** Centre of the zoomed view as a fraction of the picture (0..1). Kept inside the picture when zoomed. */
  cx: number;
  cy: number;
}

/** Part of the screen timeline that plays faster or slower (the sound follows, with the pitch kept). */
export interface SpeedRegion {
  startMs: number;
  endMs: number;
  /** 0.25..2 */
  rate: number;
}

/** The part of the screen picture that is kept, as fractions of the whole picture. */
export interface CropEdit {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type AspectRatio = "original" | "16:9" | "9:16" | "1:1" | "4:3";
export const ASPECTS: readonly AspectRatio[] = ["original", "16:9", "9:16", "1:1", "4:3"];

export type Background =
  | { kind: "color"; color: string }
  | { kind: "gradient"; from: string; to: string; angle: number }
  /** A wallpaper-style multi-colour blend (built in, no image file needed). */
  | { kind: "preset"; id: string }
  /** A picture the user uploaded; the file `bg.<ext>` lives in the recording's folder. */
  | { kind: "image"; file: string };

/** How the screen sits on the final canvas. */
export interface LookEdit {
  aspect: AspectRatio;
  /** 0..50: empty space around the screen (50 = a quarter of the shorter side on every edge). */
  padding: number;
  /** 0..60: corner roundness (1 unit = 0.1% of the canvas width). */
  roundness: number;
  /** 0..100: drop-shadow strength. */
  shadow: number;
  background: Background;
}

export type ExportFormat = "mp4" | "gif";
export type ExportQuality = "low" | "medium" | "high";

/**
 * Non-destructive edit list stored in project.json. The screen defines the timeline: `timeline` trims it and
 * `cuts` remove sections from every lane. The original recordings are never modified.
 */
export interface EditState {
  version: 1;
  timeline: { trimStartMs: number; trimEndMs: number | null };
  cuts: CutRange[];
  zooms: ZoomRegion[];
  speeds: SpeedRegion[];
  crop: CropEdit;
  presenter: LaneEdit;
  system: LaneEdit;
  face: FaceEdit;
  look: LookEdit;
  output: { format: ExportFormat; quality: ExportQuality };
}

/** Built-in wallpaper-style blends (colours are our own, not copied from any app). */
export const PRESETS: Record<string, { colors: string[]; angle: number }> = {
  sunset: { colors: ["#ff7a18", "#af002d", "#319197"], angle: 135 },
  aurora: { colors: ["#00c9a7", "#845ec2", "#2c73d2"], angle: 120 },
  ocean: { colors: ["#0f2027", "#203a43", "#2c5364"], angle: 160 },
  candy: { colors: ["#ff9a9e", "#fad0c4", "#a18cd1"], angle: 45 },
  forest: { colors: ["#134e5e", "#71b280", "#c9e4a5"], angle: 60 },
  dusk: { colors: ["#232526", "#414345", "#6a3093"], angle: 150 },
  peach: { colors: ["#ffecd2", "#fcb69f", "#ff6a88"], angle: 90 },
  midnight: { colors: ["#0f0c29", "#302b63", "#24243e"], angle: 135 },
  mint: { colors: ["#d4fc79", "#96e6a1", "#00b09b"], angle: 30 },
  fire: { colors: ["#f12711", "#f5af19", "#ffe259"], angle: 200 },
  berry: { colors: ["#4b134f", "#c94b4b", "#f9d423"], angle: 110 },
  steel: { colors: ["#bdc3c7", "#6c7a89", "#2c3e50"], angle: 70 },
};

export const defaultLook = (): LookEdit => ({
  aspect: "original",
  padding: 0,
  roundness: 0,
  shadow: 0,
  background: { kind: "preset", id: "sunset" },
});

/** What a brand-new recording starts with in the editor (screen floating on a wallpaper). */
export const styledLook = (): LookEdit => ({ ...defaultLook(), padding: 8, roundness: 12, shadow: 40 });

const MIN_CUT_MS = 100;
const MAX_OFFSET_MS = 10_000;

const defaultLane = (): LaneEdit => ({ muted: false, volume: 1, offsetMs: 0, trimStartMs: 0, trimEndMs: null });

export const defaultEdit = (): EditState => ({
  version: 1,
  timeline: { trimStartMs: 0, trimEndMs: null },
  cuts: [],
  zooms: [],
  speeds: [],
  crop: { x: 0, y: 0, w: 1, h: 1 },
  presenter: defaultLane(),
  system: defaultLane(),
  face: { visible: true, shape: "circle", x: 1, y: 1, widthPct: 20 },
  look: defaultLook(),
  output: { format: "mp4", quality: "medium" },
});

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const num = (v: unknown, min: number, max: number, fallback: number) => (isNum(v) ? clamp(v, min, max) : fallback);
const rec = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Sorts cuts and merges any that overlap or touch. */
const normalizeCuts = (cuts: readonly CutRange[]): CutRange[] => {
  const sorted = [...cuts].sort((a, b) => a.startMs - b.startMs);
  const merged: CutRange[] = [];
  for (const cut of sorted) {
    const last = merged[merged.length - 1];
    if (last && cut.startMs <= last.endMs) last.endMs = Math.max(last.endMs, cut.endMs);
    else merged.push({ ...cut });
  }
  return merged;
};

export const addCut = (edit: EditState, aMs: number, bMs: number): EditState => {
  const startMs = Math.round(Math.min(aMs, bMs));
  const endMs = Math.round(Math.max(aMs, bMs));
  if (endMs - startMs < MIN_CUT_MS) return edit;
  return { ...edit, cuts: normalizeCuts([...edit.cuts, { startMs, endMs }]) };
};

export const removeCut = (edit: EditState, index: number): EditState => ({
  ...edit,
  cuts: edit.cuts.filter((_, i) => i !== index),
});

/** The parts of the screen timeline that survive trimming and cutting, in order. */
export const keptSegments = (durationMs: number, edit: EditState): CutRange[] => {
  const start = Math.max(0, edit.timeline.trimStartMs);
  const end = Math.min(durationMs, edit.timeline.trimEndMs ?? durationMs);
  if (end <= start) return [];
  const out: CutRange[] = [];
  let cursor = start;
  for (const cut of normalizeCuts(edit.cuts)) {
    if (cut.endMs <= cursor) continue;
    if (cut.startMs >= end) break;
    if (cut.startMs > cursor) out.push({ startMs: cursor, endMs: cut.startMs });
    cursor = Math.max(cursor, cut.endMs);
  }
  if (cursor < end) out.push({ startMs: cursor, endMs: end });
  return out;
};

/** One stretch of the screen timeline that ends up in the final video, with the speed it plays at. */
export interface Piece {
  startMs: number;
  endMs: number;
  rate: number;
}

/** The kept parts of the timeline, split wherever the speed changes. */
export const outputPieces = (durationMs: number, edit: EditState): Piece[] => {
  const out: Piece[] = [];
  for (const seg of keptSegments(durationMs, edit)) {
    let cursor = seg.startMs;
    for (const sp of edit.speeds) {
      if (sp.endMs <= cursor) continue;
      if (sp.startMs >= seg.endMs) break;
      if (sp.startMs > cursor) out.push({ startMs: cursor, endMs: sp.startMs, rate: 1 });
      const startMs = Math.max(cursor, sp.startMs);
      const endMs = Math.min(seg.endMs, sp.endMs);
      out.push({ startMs, endMs, rate: sp.rate });
      cursor = endMs;
    }
    if (cursor < seg.endMs) out.push({ startMs: cursor, endMs: seg.endMs, rate: 1 });
  }
  return out;
};

/** Length of the finished video in ms (faster parts are shorter, slower parts longer). */
export const outputDurationMs = (durationMs: number, edit: EditState): number =>
  Math.round(outputPieces(durationMs, edit).reduce((sum, p) => sum + (p.endMs - p.startMs) / p.rate, 0));

const sanitizeLane = (input: unknown): LaneEdit => {
  const r = rec(input);
  const d = defaultLane();
  return {
    muted: typeof r.muted === "boolean" ? r.muted : d.muted,
    volume: num(r.volume, 0, 2, d.volume),
    offsetMs: Math.round(num(r.offsetMs, -MAX_OFFSET_MS, MAX_OFFSET_MS, d.offsetMs)),
    trimStartMs: Math.max(0, num(r.trimStartMs, 0, Number.MAX_SAFE_INTEGER, d.trimStartMs)),
    trimEndMs: isNum(r.trimEndMs) ? Math.max(0, r.trimEndMs) : null,
  };
};

export const ZOOM_LEVELS = [1.25, 1.5, 1.8, 2.2, 3.5, 5] as const;
export const MIN_ZOOM_MS = 300;
const MAX_ZOOMS = 200;

export const SPEED_RATES = [0.25, 0.5, 0.75, 1.25, 1.5, 1.75, 2] as const;
const MAX_REGIONS = 200;

/** Keeps timed regions valid: sorted and never overlapping (a later one is trimmed, or dropped if too short). */
export const normalizeRegions = <T extends { startMs: number; endMs: number }>(regions: readonly T[]): T[] => {
  const sorted = [...regions].sort((a, b) => a.startMs - b.startMs);
  const out: T[] = [];
  let cursor = 0;
  for (const r of sorted) {
    const startMs = Math.max(cursor, Math.round(r.startMs));
    const endMs = Math.round(r.endMs);
    if (endMs - startMs < MIN_ZOOM_MS) continue;
    out.push({ ...r, startMs, endMs });
    cursor = endMs;
  }
  return out.slice(0, MAX_REGIONS);
};
export const normalizeZooms = (zooms: readonly ZoomRegion[]): ZoomRegion[] => normalizeRegions(zooms);

const isColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

const sanitizeBackground = (input: unknown): Background => {
  const r = rec(input);
  if (r.kind === "color" && isColor(r.color)) return { kind: "color", color: r.color };
  if (r.kind === "gradient" && isColor(r.from) && isColor(r.to)) {
    return { kind: "gradient", from: r.from, to: r.to, angle: Math.round(num(r.angle, 0, 360, 135)) };
  }
  if (r.kind === "preset" && typeof r.id === "string" && Object.hasOwn(PRESETS, r.id)) return { kind: "preset", id: r.id };
  if (r.kind === "image" && typeof r.file === "string" && /^bg\.(png|jpe?g|webp)$/.test(r.file)) return { kind: "image", file: r.file };
  return defaultLook().background;
};

const sanitizeLook = (input: unknown): LookEdit => {
  const r = rec(input);
  const d = defaultLook();
  return {
    aspect: ASPECTS.includes(r.aspect as AspectRatio) ? (r.aspect as AspectRatio) : d.aspect,
    padding: Math.round(num(r.padding, 0, 50, d.padding)),
    roundness: Math.round(num(r.roundness, 0, 60, d.roundness)),
    shadow: Math.round(num(r.shadow, 0, 100, d.shadow)),
    background: sanitizeBackground(r.background),
  };
};

const sanitizeOutput = (input: unknown): EditState["output"] => {
  const r = rec(input);
  return {
    format: r.format === "gif" ? "gif" : "mp4",
    quality: r.quality === "low" || r.quality === "high" ? r.quality : "medium",
  };
};

const sanitizeZooms = (input: unknown): ZoomRegion[] => {
  if (!Array.isArray(input)) return [];
  const zooms: ZoomRegion[] = [];
  for (const item of input.slice(0, MAX_ZOOMS * 2)) {
    const z = rec(item);
    if (!isNum(z.startMs) || !isNum(z.endMs) || z.startMs < 0 || z.endMs <= z.startMs) continue;
    zooms.push({
      startMs: z.startMs,
      endMs: z.endMs,
      level: num(z.level, 1.25, 5, 1.8),
      cx: num(z.cx, 0, 1, 0.5),
      cy: num(z.cy, 0, 1, 0.5),
    });
  }
  return normalizeZooms(zooms);
};

const sanitizeSpeeds = (input: unknown): SpeedRegion[] => {
  if (!Array.isArray(input)) return [];
  const speeds: SpeedRegion[] = [];
  for (const item of input.slice(0, MAX_REGIONS * 2)) {
    const z = rec(item);
    if (!isNum(z.startMs) || !isNum(z.endMs) || z.startMs < 0 || z.endMs <= z.startMs) continue;
    speeds.push({ startMs: z.startMs, endMs: z.endMs, rate: num(z.rate, 0.25, 2, 1) });
  }
  return normalizeRegions(speeds);
};

const MIN_CROP = 0.1;
export const sanitizeCrop = (input: unknown): CropEdit => {
  const r = rec(input);
  const w = num(r.w, MIN_CROP, 1, 1);
  const h = num(r.h, MIN_CROP, 1, 1);
  return { x: num(r.x, 0, 1 - w, 0), y: num(r.y, 0, 1 - h, 0), w, h };
};

/** Validates untrusted input (from the UI or a hand-edited file) into a safe EditState. Throws on non-objects. */
export const sanitizeEdit = (input: unknown): EditState => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("Edit must be an object");
  const r = input as Record<string, unknown>;
  const d = defaultEdit();
  const face = rec(r.face);
  const timeline = rec(r.timeline);

  const cuts: CutRange[] = [];
  if (Array.isArray(r.cuts)) {
    for (const item of r.cuts) {
      const c = rec(item);
      if (isNum(c.startMs) && isNum(c.endMs) && c.startMs >= 0 && c.endMs > c.startMs) {
        cuts.push({ startMs: Math.round(c.startMs), endMs: Math.round(c.endMs) });
      }
    }
  }

  return {
    version: 1,
    timeline: {
      trimStartMs: Math.max(0, num(timeline.trimStartMs, 0, Number.MAX_SAFE_INTEGER, 0)),
      trimEndMs: isNum(timeline.trimEndMs) ? Math.max(0, timeline.trimEndMs) : null,
    },
    cuts: normalizeCuts(cuts),
    zooms: sanitizeZooms(r.zooms),
    speeds: sanitizeSpeeds(r.speeds),
    crop: sanitizeCrop(r.crop),
    presenter: sanitizeLane(r.presenter),
    system: sanitizeLane(r.system),
    face: {
      visible: typeof face.visible === "boolean" ? face.visible : d.face.visible,
      shape: face.shape === "rect" || face.shape === "circle" ? face.shape : d.face.shape,
      x: num(face.x, 0, 1, d.face.x),
      y: num(face.y, 0, 1, d.face.y),
      widthPct: num(face.widthPct, 5, 50, d.face.widthPct),
    },
    look: sanitizeLook(r.look),
    output: sanitizeOutput(r.output),
  };
};
