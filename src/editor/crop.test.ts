import { describe, expect, it } from "vitest";
import { dragCrop, isFullCrop } from "./crop";
import { croppedSize } from "./layout";

const box = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };

describe("dragCrop", () => {
  it("moves the box but keeps it inside the picture", () => {
    expect(dragCrop(box, "move", 0.1, -0.1)).toEqual({ x: 0.30000000000000004, y: 0.1, w: 0.5, h: 0.5 });
    expect(dragCrop(box, "move", 5, 5)).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expect(dragCrop(box, "move", -5, -5)).toMatchObject({ x: 0, y: 0 });
  });
  it("pulls one edge", () => {
    const r = dragCrop(box, "e", 0.1, 9);
    expect(r.x).toBe(0.2);
    expect(r.w).toBeCloseTo(0.6);
    expect(r.y).toBe(0.2);
    expect(r.h).toBeCloseTo(0.5);
  });
  it("pulls a corner in both directions", () => {
    const r = dragCrop(box, "nw", -0.1, -0.1);
    expect(r).toMatchObject({ x: expect.closeTo(0.1), y: expect.closeTo(0.1) });
    expect(r.w).toBeCloseTo(0.6);
    expect(r.h).toBeCloseTo(0.6);
  });
  it("cannot get smaller than 10% or leave the picture", () => {
    const small = dragCrop(box, "e", -9, 0);
    expect(small.w).toBeCloseTo(0.1);
    const big = dragCrop(box, "se", 9, 9);
    expect(big.x + big.w).toBeCloseTo(1);
    expect(big.y + big.h).toBeCloseTo(1);
  });
  it("knows when nothing is cropped", () => {
    expect(isFullCrop({ x: 0, y: 0, w: 1, h: 1 })).toBe(true);
    expect(isFullCrop(box)).toBe(false);
  });
});

describe("croppedSize", () => {
  it("gives even pixel sizes", () => {
    expect(croppedSize({ width: 1920, height: 1080 }, { x: 0, y: 0, w: 0.5, h: 0.8 })).toEqual({ width: 960, height: 864 });
    const odd = croppedSize({ width: 1366, height: 768 }, { x: 0, y: 0, w: 0.333, h: 0.333 });
    expect(odd.width % 2).toBe(0);
    expect(odd.height % 2).toBe(0);
  });
});
