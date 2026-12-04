import { describe, expect, it } from "vitest";
import { sanitizeCapture, sanitizeSettings } from "./settings";

describe("sanitizeSettings", () => {
  it("keeps an absolute folder", () => {
    expect(sanitizeSettings({ recordingsRoot: "D:\\Lessons\\Rec" })).toEqual({ recordingsRoot: "D:\\Lessons\\Rec" });
    expect(sanitizeSettings({ recordingsRoot: " C:/Videos/x " })).toEqual({ recordingsRoot: "C:/Videos/x" });
    expect(sanitizeSettings({ recordingsRoot: "\\\\server\\share\\rec" })).toEqual({ recordingsRoot: "\\\\server\\share\\rec" });
  });
  it("drops anything that is not a usable absolute path", () => {
    expect(sanitizeSettings({ recordingsRoot: "relative\\folder" })).toEqual({});
    expect(sanitizeSettings({ recordingsRoot: "" })).toEqual({});
    expect(sanitizeSettings({ recordingsRoot: 5 })).toEqual({});
    expect(sanitizeSettings({ recordingsRoot: "C:\\" + "a".repeat(600) })).toEqual({});
    expect(sanitizeSettings({ recordingsRoot: "C:\\bad\0name" })).toEqual({});
  });
  it("survives junk input", () => {
    expect(sanitizeSettings(null)).toEqual({});
    expect(sanitizeSettings("x")).toEqual({});
    expect(sanitizeSettings([1])).toEqual({});
  });
});

describe("capture settings", () => {
  it("has sensible defaults", () => {
    expect(sanitizeCapture(undefined)).toEqual({ delaySec: 0, showCursor: false, copyToClipboard: true, saveToFile: true, showInFolder: false, copyPath: false });
  });
  it("clamps the delay and ignores wrong types", () => {
    expect(sanitizeCapture({ delaySec: 99 }).delaySec).toBe(10);
    expect(sanitizeCapture({ delaySec: -3 }).delaySec).toBe(0);
    expect(sanitizeCapture({ delaySec: "2" }).delaySec).toBe(0);
    expect(sanitizeCapture({ showCursor: "yes" }).showCursor).toBe(false);
    expect(sanitizeCapture({ saveToFile: false }).saveToFile).toBe(false);
  });
  it("keeps a valid last region and drops a broken one", () => {
    expect(sanitizeCapture({ lastRegion: { displayId: 2, x: 10, y: 20, width: 300, height: 200 } }).lastRegion).toEqual({ displayId: 2, x: 10, y: 20, width: 300, height: 200 });
    expect(sanitizeCapture({ lastRegion: { displayId: 2, x: 10, y: 20, width: 0, height: 200 } }).lastRegion).toBeUndefined();
    expect(sanitizeCapture({ lastRegion: { displayId: 2, x: -4, y: 20, width: 10, height: 10 } }).lastRegion).toBeUndefined();
    expect(sanitizeCapture({ lastRegion: "x" }).lastRegion).toBeUndefined();
  });
  it("sanitizes the screenshots folder like the recordings folder", () => {
    expect(sanitizeSettings({ screenshotsRoot: "D:/Shots", capture: { delaySec: 3 } })).toEqual({
      screenshotsRoot: "D:/Shots",
      capture: { delaySec: 3, showCursor: false, copyToClipboard: true, saveToFile: true, showInFolder: false, copyPath: false },
    });
    expect(sanitizeSettings({ screenshotsRoot: "shots" })).toEqual({});
  });
});
