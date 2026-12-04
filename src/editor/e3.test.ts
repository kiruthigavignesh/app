import { describe, expect, it } from "vitest";
import { defaultEdit, normalizeRegions, outputDurationMs, outputPieces, sanitizeCrop, sanitizeEdit, type EditState, type SpeedRegion } from "./editModel";
import { outputTimeMs, rateAt } from "./playback";
import { addRegion, moveRegion, resizeRegion } from "./regions";
import { fullView, panView, tickStepMs, viewPercent, viewTime, zoomView } from "./timelineView";

const sp = (startMs: number, endMs: number, rate = 2): SpeedRegion => ({ startMs, endMs, rate });
const withSpeeds = (speeds: SpeedRegion[], extra: Partial<EditState> = {}): EditState => ({ ...defaultEdit(), speeds, ...extra });

describe("speed regions in the output", () => {
  it("leaves the length alone with no regions", () => {
    expect(outputDurationMs(10_000, defaultEdit())).toBe(10_000);
    expect(outputPieces(10_000, defaultEdit())).toEqual([{ startMs: 0, endMs: 10_000, rate: 1 }]);
  });
  it("splits the timeline where the speed changes", () => {
    expect(outputPieces(10_000, withSpeeds([sp(2000, 6000, 2)]))).toEqual([
      { startMs: 0, endMs: 2000, rate: 1 },
      { startMs: 2000, endMs: 6000, rate: 2 },
      { startMs: 6000, endMs: 10_000, rate: 1 },
    ]);
  });
  it("makes fast parts shorter and slow parts longer", () => {
    expect(outputDurationMs(10_000, withSpeeds([sp(0, 4000, 2)]))).toBe(8000);
    expect(outputDurationMs(10_000, withSpeeds([sp(0, 4000, 0.5)]))).toBe(14_000);
  });
  it("respects cuts and trim: removed time never counts", () => {
    const e = withSpeeds([sp(1000, 5000, 2)], { cuts: [{ startMs: 2000, endMs: 3000 }], timeline: { trimStartMs: 0, trimEndMs: 8000 } });
    expect(outputPieces(10_000, e)).toEqual([
      { startMs: 0, endMs: 1000, rate: 1 },
      { startMs: 1000, endMs: 2000, rate: 2 },
      { startMs: 3000, endMs: 5000, rate: 2 },
      { startMs: 5000, endMs: 8000, rate: 1 },
    ]);
    expect(outputDurationMs(10_000, e)).toBe(1000 + 500 + 1000 + 3000);
  });
  it("maps a timeline time to the finished video with speed applied", () => {
    const e = withSpeeds([sp(2000, 6000, 2)]);
    expect(outputTimeMs(1000, e, 10_000)).toBe(1000);
    expect(outputTimeMs(4000, e, 10_000)).toBe(2000 + 1000);
    expect(outputTimeMs(10_000, e, 10_000)).toBe(8000);
  });
  it("reports the playback rate at a time", () => {
    const e = withSpeeds([sp(2000, 6000, 1.5)]);
    expect(rateAt(1999, e)).toBe(1);
    expect(rateAt(2000, e)).toBe(1.5);
    expect(rateAt(6000, e)).toBe(1);
  });
});

describe("sanitising speeds and crop", () => {
  it("clamps rate, drops overlaps and junk", () => {
    const e = sanitizeEdit({ speeds: [{ startMs: 0, endMs: 2000, rate: 9 }, { startMs: 1000, endMs: 3000, rate: 0.5 }, { startMs: 4, endMs: 4 }, 5] });
    expect(e.speeds).toEqual([sp(0, 2000, 2), sp(2000, 3000, 0.5)]);
  });
  it("defaults to the full picture", () => {
    expect(sanitizeEdit({}).crop).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it("keeps the crop box inside the picture and not tiny", () => {
    expect(sanitizeCrop({ x: 0.9, y: -1, w: 0.5, h: 0.01 })).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.1 });
    expect(sanitizeCrop("x")).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it("normalizeRegions sorts and trims", () => {
    expect(normalizeRegions([sp(3000, 5000), sp(0, 2000)])).toEqual([sp(0, 2000), sp(3000, 5000)]);
  });
});

describe("generic regions", () => {
  it("adds, resizes and moves without overlap", () => {
    const made = addRegion([sp(5000, 6000)], 4000, 10_000, (s, e) => sp(s, e));
    expect(made?.regions[made.index]).toMatchObject({ startMs: 4000, endMs: 5000 });
    const list = [sp(1000, 2000), sp(3000, 4000)];
    expect(resizeRegion(list, 0, { endMs: 3500 }, 10_000)[0]?.endMs).toBe(3000);
    expect(moveRegion(list, 1, -9000, 10_000)[1]).toMatchObject({ startMs: 2000, endMs: 3000 });
    expect(addRegion([sp(1000, 3000)], 9900, 10_000, (s, e) => sp(s, e))).toBeUndefined();
  });
});

describe("timeline view", () => {
  it("starts showing everything", () => {
    expect(fullView(10_000)).toEqual({ startMs: 0, spanMs: 10_000 });
  });
  it("zooms in around the pointer and keeps that time in place", () => {
    const v = zoomView(fullView(10_000), 0.5, 0.5, 10_000);
    expect(v.spanMs).toBe(5000);
    expect(v.startMs + 0.5 * v.spanMs).toBeCloseTo(5000);
  });
  it("cannot zoom out past the whole video or in past a minimum", () => {
    expect(zoomView(fullView(10_000), 0.5, 3, 10_000)).toEqual({ startMs: 0, spanMs: 10_000 });
    expect(zoomView({ startMs: 0, spanMs: 600 }, 0.5, 0.1, 10_000).spanMs).toBe(500);
  });
  it("pans but stays inside the video", () => {
    const v = { startMs: 1000, spanMs: 2000 };
    expect(panView(v, 0.5, 10_000).startMs).toBe(2000);
    expect(panView(v, -5, 10_000).startMs).toBe(0);
    expect(panView(v, 99, 10_000).startMs).toBe(8000);
  });
  it("converts between time and position", () => {
    const v = { startMs: 2000, spanMs: 4000 };
    expect(viewPercent(v, 4000)).toBe(50);
    expect(viewTime(v, 0.5, 10_000)).toBe(4000);
    expect(viewTime(v, 5, 10_000)).toBe(10_000);
  });
  it("picks a tick step that gives about 12 labels or fewer", () => {
    for (const span of [800, 5000, 60_000, 3_600_000]) expect(span / tickStepMs(span)).toBeLessThanOrEqual(12 + 1e-9);
  });
});
