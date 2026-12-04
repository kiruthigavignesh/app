import { describe, expect, it } from "vitest";
import { createSilenceWatch, levelFromTimeDomain } from "./levels";

describe("levelFromTimeDomain", () => {
  it("is 0 for a flat (silent) signal centered on 128", () => {
    expect(levelFromTimeDomain(new Uint8Array(256).fill(128))).toBe(0);
  });

  it("is about 1 for a full-scale square wave", () => {
    const data = new Uint8Array(256);
    data.forEach((_, i) => (data[i] = i % 2 === 0 ? 0 : 255));
    expect(levelFromTimeDomain(data)).toBeGreaterThan(0.95);
  });

  it("is 0 for empty input", () => {
    expect(levelFromTimeDomain(new Uint8Array(0))).toBe(0);
  });

  it("grows with amplitude", () => {
    const quiet = new Uint8Array(256).map((_, i) => (i % 2 === 0 ? 124 : 132));
    const loud = new Uint8Array(256).map((_, i) => (i % 2 === 0 ? 64 : 192));
    expect(levelFromTimeDomain(loud)).toBeGreaterThan(levelFromTimeDomain(quiet));
  });
});

describe("createSilenceWatch", () => {
  it("is not silent before enough time has passed", () => {
    const w = createSilenceWatch({ windowMs: 3000, threshold: 0.01 });
    expect(w.update(0, 0)).toBe(false);
    expect(w.update(0, 2900)).toBe(false);
  });

  it("reports silence once the window passes with no sound", () => {
    const w = createSilenceWatch({ windowMs: 3000, threshold: 0.01 });
    w.update(0, 0);
    expect(w.update(0, 3000)).toBe(true);
  });

  it("resets when sound is heard", () => {
    const w = createSilenceWatch({ windowMs: 3000, threshold: 0.01 });
    w.update(0, 0);
    w.update(0.2, 2000);
    expect(w.update(0, 4000)).toBe(false);
    expect(w.update(0, 5000)).toBe(true);
  });

  it("stays quiet (not silent) once any sound was heard recently", () => {
    const w = createSilenceWatch({ windowMs: 3000, threshold: 0.01 });
    w.update(0.5, 0);
    expect(w.update(0, 1000)).toBe(false);
  });
});
