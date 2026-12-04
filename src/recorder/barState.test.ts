import { describe, expect, it } from "vitest";
import { elapsedAt, formatTimer, sanitizeBarControl, sanitizeBarOptions, sanitizeRecState } from "./barState";

describe("formatTimer", () => {
  it("shows minutes, seconds and hundredths", () => {
    expect(formatTimer(0)).toBe("00:00:00");
    expect(formatTimer(1234)).toBe("00:01:23");
    expect(formatTimer(61_050)).toBe("01:01:05");
    expect(formatTimer(3_599_990)).toBe("59:59:99");
  });
  it("never shows negative or odd values", () => {
    expect(formatTimer(-5)).toBe("00:00:00");
    expect(formatTimer(Number.NaN)).toBe("00:00:00");
  });
});

describe("elapsedAt", () => {
  it("keeps counting while recording", () => {
    expect(elapsedAt({ phase: "recording", elapsedMs: 5000 }, 700)).toBe(5700);
  });
  it("stands still when paused or in any other phase", () => {
    expect(elapsedAt({ phase: "paused", elapsedMs: 5000 }, 700)).toBe(5000);
    expect(elapsedAt({ phase: "saving", elapsedMs: 5000 }, 700)).toBe(5000);
  });
  it("ignores a clock that went backwards", () => {
    expect(elapsedAt({ phase: "recording", elapsedMs: 5000 }, -300)).toBe(5000);
  });
});

describe("sanitising what comes over IPC", () => {
  it("turns junk into idle", () => {
    expect(sanitizeRecState(null)).toEqual({ phase: "idle", elapsedMs: 0 });
    expect(sanitizeRecState({ phase: "explode", elapsedMs: "x" })).toEqual({ phase: "idle", elapsedMs: 0 });
  });
  it("keeps valid fields and trims long errors", () => {
    expect(sanitizeRecState({ phase: "countdown", elapsedMs: 0, countdown: 2.4 })).toEqual({ phase: "countdown", elapsedMs: 0, countdown: 2 });
    expect(sanitizeRecState({ phase: "idle", elapsedMs: 1, error: "x".repeat(1000) }).error?.length).toBe(300);
  });
  it("defaults the bar options to everything on", () => {
    expect(sanitizeBarOptions(undefined)).toEqual({ systemAudio: true, camera: true, countdown: true, sourceId: "" });
    expect(sanitizeBarOptions({ camera: false, sourceId: "screen:0:0" })).toEqual({ systemAudio: true, camera: false, countdown: true, sourceId: "screen:0:0" });
  });
  it("accepts only the four known controls", () => {
    expect(sanitizeBarControl("stop")).toBe("stop");
    expect(sanitizeBarControl("abort")).toBe("abort");
    expect(sanitizeBarControl("format-disk")).toBeUndefined();
  });
});
