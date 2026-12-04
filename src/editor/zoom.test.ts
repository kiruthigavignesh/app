import { describe, expect, it } from "vitest";
import { defaultEdit, normalizeZooms, sanitizeEdit, type ZoomRegion } from "./editModel";
import { addZoom, moveZoom, removeZoom, updateZoom, viewWindow, zoomAt } from "./zoom";

const z = (startMs: number, endMs: number, level = 2, cx = 0.5, cy = 0.5): ZoomRegion => ({ startMs, endMs, level, cx, cy });

describe("zoomAt", () => {
  it("is 1 outside any region", () => {
    expect(zoomAt(500, [z(1000, 4000)]).zoom).toBe(1);
    expect(zoomAt(5000, [z(1000, 4000)]).zoom).toBe(1);
  });
  it("eases in to the full level, holds, and eases out", () => {
    const zs = [z(1000, 5000, 3)];
    expect(zoomAt(1000, zs).zoom).toBeCloseTo(1);
    expect(zoomAt(1200, zs).zoom).toBeGreaterThan(1);
    expect(zoomAt(1200, zs).zoom).toBeLessThan(3);
    expect(zoomAt(3000, zs).zoom).toBeCloseTo(3);
    expect(zoomAt(5000, zs).zoom).toBeCloseTo(1);
  });
  it("never goes above the level and rises steadily", () => {
    const zs = [z(0, 2000, 2.2)];
    let prev = 1;
    for (let t = 0; t <= 400; t += 20) {
      const v = zoomAt(t, zs).zoom;
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(v).toBeLessThanOrEqual(2.2 + 1e-9);
      prev = v;
    }
  });
  it("uses a shorter ramp for very short regions", () => {
    expect(zoomAt(250, [z(0, 500, 2)]).zoom).toBeCloseTo(2);
  });
});

describe("viewWindow", () => {
  it("is the whole picture at zoom 1", () => {
    expect(viewWindow(1, 0.3, 0.7)).toEqual({ left: 0, top: 0, size: 1 });
  });
  it("centres on the spot when there is room", () => {
    const w = viewWindow(2, 0.5, 0.5);
    expect(w.left).toBeCloseTo(0.25);
    expect(w.size).toBe(0.5);
  });
  it("never leaves the picture", () => {
    const w = viewWindow(4, 1, 0);
    expect(w.left + w.size).toBeCloseTo(1);
    expect(w.top).toBe(0);
  });
});

describe("editing regions", () => {
  it("adds a region at the playhead, ending before the next one", () => {
    const r = addZoom([z(5000, 6000)], 4000, 10_000);
    expect(r?.zooms[r.index]).toMatchObject({ startMs: 4000, endMs: 5000 });
  });
  it("selects the region the playhead is already in instead of adding", () => {
    const r = addZoom([z(1000, 3000)], 2000, 10_000);
    expect(r?.zooms).toHaveLength(1);
    expect(r?.index).toBe(0);
  });
  it("refuses when there is no room", () => {
    expect(addZoom([z(1000, 3000)], 9900, 10_000)).toBeUndefined();
  });
  it("stops resizing at the neighbour and the video end", () => {
    const zs = [z(1000, 2000), z(3000, 4000)];
    expect(updateZoom(zs, 0, { endMs: 3500 }, 10_000)[0]?.endMs).toBe(3000);
    expect(updateZoom(zs, 1, { endMs: 99_000 }, 10_000)[1]?.endMs).toBe(10_000);
    expect(updateZoom(zs, 1, { startMs: 1500 }, 10_000)[1]?.startMs).toBe(2000);
  });
  it("keeps a minimum length", () => {
    const out = updateZoom([z(1000, 2000)], 0, { endMs: 1010 }, 10_000)[0];
    expect((out?.endMs ?? 0) - (out?.startMs ?? 0)).toBeGreaterThanOrEqual(300);
  });
  it("clamps level and focus", () => {
    const out = updateZoom([z(1000, 2000)], 0, { level: 99, cx: -3, cy: 7 }, 10_000)[0];
    expect(out).toMatchObject({ level: 5, cx: 0, cy: 1 });
  });
  it("moves a region without overlapping or leaving the video", () => {
    const zs = [z(1000, 2000), z(3000, 4000)];
    expect(moveZoom(zs, 0, 5000, 10_000)[0]).toMatchObject({ startMs: 2000, endMs: 3000 });
    expect(moveZoom(zs, 1, -9000, 10_000)[1]).toMatchObject({ startMs: 2000, endMs: 3000 });
    expect(moveZoom(zs, 1, 99_000, 10_000)[1]).toMatchObject({ startMs: 9000, endMs: 10_000 });
  });
  it("removes a region", () => {
    expect(removeZoom([z(0, 1000), z(2000, 3000)], 0)).toEqual([z(2000, 3000)]);
  });
});

describe("zoom sanitising", () => {
  it("drops overlaps and junk and clamps values", () => {
    const e = sanitizeEdit({
      zooms: [
        { startMs: 0, endMs: 2000, level: 9, cx: 2, cy: -1 },
        { startMs: 1000, endMs: 3000, level: 2 },
        { startMs: 5, endMs: 5 },
        "x",
      ],
    });
    expect(e.zooms).toEqual([
      { startMs: 0, endMs: 2000, level: 5, cx: 1, cy: 0 },
      { startMs: 2000, endMs: 3000, level: 2, cx: 0.5, cy: 0.5 },
    ]);
  });
  it("defaults to no zooms for older projects", () => {
    expect(sanitizeEdit({ version: 1 }).zooms).toEqual([]);
    expect(defaultEdit().zooms).toEqual([]);
    expect(normalizeZooms([])).toEqual([]);
  });
});
