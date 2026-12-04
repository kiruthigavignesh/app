import { describe, expect, it } from "vitest";
import type { ProjectManifest } from "../recorder/manifest";
import { buildStats } from "./stats";

const m = (over: Partial<ProjectManifest>): ProjectManifest =>
  ({
    version: 1,
    complete: true,
    id: "a",
    title: "t",
    startedAt: "2026-01-01T10:00:00.000Z",
    wallDurationMs: 60_000,
    tags: [],
    notes: "",
    favorite: false,
    hasPresenter: false,
    hasSystemAudio: false,
    tracks: {},
    warnings: [],
    ...over,
  }) as ProjectManifest;

describe("buildStats", () => {
  it("says so when there is nothing", () => {
    expect(buildStats([])).toBe("No recordings yet.");
  });

  it("counts recordings, favorites, camera, sound and total length", () => {
    const text = buildStats([
      m({ id: "1", favorite: true, hasPresenter: true, wallDurationMs: 60_000 }),
      m({ id: "2", hasSystemAudio: true, wallDurationMs: 120_000 }),
    ]);
    expect(text).toContain("Recordings: 2");
    expect(text).toContain("Favorites: 1");
    expect(text).toContain("With camera: 1");
    expect(text).toContain("With system sound: 1");
    expect(text).toContain("Total length: 3:00");
  });

  it("lists the most used tags first", () => {
    const text = buildStats([m({ tags: ["math", "algebra"] }), m({ id: "2", tags: ["math"] })]);
    expect(text.indexOf("math: 2")).toBeLessThan(text.indexOf("algebra: 1"));
    expect(text).toContain("Tags: 2");
  });
});
