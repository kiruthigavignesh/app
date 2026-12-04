import { describe, expect, it } from "vitest";
import { blit, dragRect, drawCursor, isScreenshotName, screenshotFileName, toPixels } from "./geometry";

describe("dragRect", () => {
  it("is the same whichever way you drag", () => {
    expect(dragRect(10, 20, 110, 70, 500, 500)).toEqual({ x: 10, y: 20, width: 100, height: 50 });
    expect(dragRect(110, 70, 10, 20, 500, 500)).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });
  it("stays inside the screen", () => {
    expect(dragRect(-30, -5, 700, 900, 500, 400)).toEqual({ x: 0, y: 0, width: 500, height: 400 });
  });
  it("is empty for a click without a drag", () => {
    const r = dragRect(40, 40, 40, 40, 500, 500);
    expect(r.width).toBe(0);
    expect(r.height).toBe(0);
  });
});

describe("toPixels", () => {
  it("scales a screen rectangle to image pixels", () => {
    expect(toPixels({ x: 10, y: 20, width: 100, height: 50 }, 1.5, 3000, 2000)).toEqual({ x: 15, y: 30, width: 150, height: 75 });
  });
  it("never goes outside the image", () => {
    const r = toPixels({ x: 900, y: 500, width: 400, height: 400 }, 2, 2000, 1200);
    expect(r).toBeDefined();
    expect((r?.x ?? 0) + (r?.width ?? 0)).toBeLessThanOrEqual(2000);
    expect((r?.y ?? 0) + (r?.height ?? 0)).toBeLessThanOrEqual(1200);
  });
  it("gives nothing for an empty or bad rectangle", () => {
    expect(toPixels({ x: 5, y: 5, width: 0, height: 10 }, 1, 100, 100)).toBeUndefined();
    expect(toPixels({ x: 5, y: 5, width: 10, height: 10 }, 0, 100, 100)).toBeUndefined();
    expect(toPixels({ x: 500, y: 500, width: 10, height: 10 }, 1, 100, 100)).toBeUndefined();
  });
});

describe("screenshot names", () => {
  it("uses date and time", () => {
    expect(screenshotFileName(new Date(2026, 9, 18, 16, 30, 45))).toBe("Screenshot-20261018-163045.png");
  });
  it("adds a number when the name is taken", () => {
    const taken = new Set(["screenshot-20261018-163045.png", "screenshot-20261018-163045-2.png"]);
    expect(screenshotFileName(new Date(2026, 9, 18, 16, 30, 45), taken)).toBe("Screenshot-20261018-163045-3.png");
  });
  it("only accepts this app's own names", () => {
    expect(isScreenshotName("Screenshot-20261018-163045.png")).toBe(true);
    expect(isScreenshotName("Screenshot-20261018-163045-2.png")).toBe(true);
    expect(isScreenshotName("..\\secret.png")).toBe(false);
    expect(isScreenshotName("Screenshot-1.png")).toBe(false);
    expect(isScreenshotName("Screenshot-20261018-163045.png.exe")).toBe(false);
  });
});

describe("drawCursor", () => {
  it("draws a black and white arrow with its tip at the point", () => {
    const w = 40;
    const h = 40;
    const bmp = new Uint8Array(w * h * 4);
    drawCursor(bmp, w, h, 10, 10, 1);
    const at = (x: number, y: number) => bmp[(y * w + x) * 4] ?? -1;
    expect(at(10, 10)).toBe(0); // the tip is outline
    expect(at(12, 13)).toBe(255); // inside is white
    expect(bmp[(10 * w + 10) * 4 + 3]).toBe(255);
    expect(bmp[0 + 3]).toBe(0); // far away is untouched
  });
  it("does not crash or write outside the image near an edge", () => {
    const w = 8;
    const h = 8;
    const bmp = new Uint8Array(w * h * 4);
    expect(() => drawCursor(bmp, w, h, 6, 6, 2)).not.toThrow();
    expect(() => drawCursor(bmp, w, h, -50, -50, 1)).not.toThrow();
    expect(bmp.length).toBe(w * h * 4);
  });
});

describe("blit", () => {
  const make = (w: number, h: number, value: number) => new Uint8Array(w * h * 4).fill(value);
  it("places a picture at an offset", () => {
    const dst = make(4, 3, 0);
    blit(dst, 4, 3, make(2, 2, 9), 2, 2, 1, 1);
    expect(dst[(1 * 4 + 1) * 4]).toBe(9);
    expect(dst[(2 * 4 + 2) * 4]).toBe(9);
    expect(dst[0]).toBe(0);
    expect(dst[(1 * 4 + 3) * 4]).toBe(0);
  });
  it("cuts off what falls outside", () => {
    const dst = make(3, 3, 0);
    expect(() => blit(dst, 3, 3, make(4, 4, 7), 4, 4, 2, 2)).not.toThrow();
    expect(dst[(2 * 3 + 2) * 4]).toBe(7);
    expect(dst.length).toBe(3 * 3 * 4);
    expect(() => blit(dst, 3, 3, make(2, 2, 5), 2, 2, -5, -5)).not.toThrow();
    expect(() => blit(dst, 3, 3, make(2, 2, 5), 2, 2, 9, 9)).not.toThrow();
  });
});
