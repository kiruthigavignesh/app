import { describe, expect, it } from "vitest";
import { defaultLook, type LookEdit } from "./editModel";
import { computeLayout } from "./layout";

const screen = { width: 1920, height: 1080 };
const look = (over: Partial<LookEdit> = {}): LookEdit => ({ ...defaultLook(), ...over });

describe("computeLayout", () => {
  it("is plain when nothing changes the picture", () => {
    const l = computeLayout(look(), screen);
    expect(l.plain).toBe(true);
    expect(l.canvas).toEqual(screen);
    expect(l.video).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
  });

  it("shrinks the screen and centres it when padding is added", () => {
    const l = computeLayout(look({ padding: 20 }), screen);
    expect(l.plain).toBe(false);
    expect(l.video.width).toBeLessThan(1920);
    expect(l.video.x * 2 + l.video.width).toBe(1920);
    expect(l.video.y * 2 + l.video.height).toBe(1080);
    expect(Math.abs(l.video.width / l.video.height - 16 / 9)).toBeLessThan(0.02);
  });

  it("stays not plain for rounding or a shadow even with no padding", () => {
    expect(computeLayout(look({ roundness: 10 }), screen).plain).toBe(false);
    expect(computeLayout(look({ shadow: 10 }), screen).plain).toBe(false);
  });

  it("makes a tall canvas for 9:16 and fits the screen across it", () => {
    const l = computeLayout(look({ aspect: "9:16" }), screen);
    expect(l.canvas.width / l.canvas.height).toBeCloseTo(9 / 16, 2);
    expect(l.video.width).toBe(l.canvas.width);
    expect(l.video.y).toBeGreaterThan(0);
  });

  it("makes a square canvas for 1:1", () => {
    const l = computeLayout(look({ aspect: "1:1" }), screen);
    expect(l.canvas.width).toBe(l.canvas.height);
  });

  it("always returns even sizes and a box inside the canvas", () => {
    for (const aspect of ["original", "16:9", "9:16", "1:1", "4:3"] as const) {
      for (const padding of [0, 7, 33, 50]) {
        const l = computeLayout(look({ aspect, padding }), { width: 1366, height: 768 });
        for (const n of [l.canvas.width, l.canvas.height, l.video.width, l.video.height, l.video.x, l.video.y]) expect(n % 2).toBe(0);
        expect(l.video.x + l.video.width).toBeLessThanOrEqual(l.canvas.width);
        expect(l.video.y + l.video.height).toBeLessThanOrEqual(l.canvas.height);
      }
    }
  });
});
