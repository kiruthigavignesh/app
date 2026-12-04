import { describe, expect, it } from "vitest";
import type { ProjectManifest } from "../recorder/manifest";
import { applyPatch, sanitizePatch } from "./patch";
import { formatDuration, toRecording } from "./recording";

const manifest = (over: Partial<ProjectManifest> = {}): ProjectManifest => ({
  version: 1,
  complete: true,
  id: "rec-1",
  title: "Lesson",
  startedAt: "2026-10-17T09:44:04.019Z",
  wallDurationMs: 7129,
  tags: ["math"],
  notes: "",
  favorite: false,
  hasPresenter: true,
  hasSystemAudio: false,
  tracks: {},
  warnings: [],
  ...over,
});

describe("toRecording", () => {
  it("maps a manifest to a searchable recording", () => {
    expect(toRecording(manifest())).toEqual({
      id: "rec-1",
      title: "Lesson",
      tags: ["math"],
      notes: "",
      createdAt: "2026-10-17T09:44:04.019Z",
      durationMs: 7129,
      favorite: false,
      hasPresenter: true,
      hasSystemAudio: false,
    });
  });
});

describe("formatDuration", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(7129)).toBe("0:07");
    expect(formatDuration(65_000)).toBe("1:05");
    expect(formatDuration(3_725_000)).toBe("1:02:05");
  });
});

describe("sanitizePatch", () => {
  it("keeps only known fields with the right types", () => {
    expect(sanitizePatch({ title: "New", favorite: true, evil: "x", id: "other" })).toEqual({ title: "New", favorite: true });
  });

  it("trims the title and rejects an empty one", () => {
    expect(sanitizePatch({ title: "  Hi  " })).toEqual({ title: "Hi" });
    expect(() => sanitizePatch({ title: "   " })).toThrow(/title/i);
  });

  it("cleans tags: trims, drops blanks, removes duplicates ignoring case", () => {
    expect(sanitizePatch({ tags: [" Math ", "math", "", "Code"] })).toEqual({ tags: ["Math", "Code"] });
  });

  it("limits sizes", () => {
    expect(() => sanitizePatch({ title: "x".repeat(201) })).toThrow(/title/i);
    expect(() => sanitizePatch({ notes: "x".repeat(5001) })).toThrow(/notes/i);
    expect(() => sanitizePatch({ tags: Array.from({ length: 51 }, (_, i) => `t${i}`) })).toThrow(/tags/i);
  });

  it("ignores wrongly typed values", () => {
    expect(sanitizePatch({ favorite: "yes", tags: "math", notes: 5 })).toEqual({});
  });

  it("rejects non-object input", () => {
    expect(() => sanitizePatch(null)).toThrow();
    expect(() => sanitizePatch("x")).toThrow();
  });
});

describe("applyPatch", () => {
  it("changes only the patched fields and never the identity or tracks", () => {
    const m = manifest({ tracks: { screen: { file: "screen.webm", mimeType: "video/webm", startOffsetMs: 0, chunks: 1, bytes: 1 } } });
    const out = applyPatch(m, { title: "Renamed", favorite: true });
    expect(out.title).toBe("Renamed");
    expect(out.favorite).toBe(true);
    expect(out.id).toBe("rec-1");
    expect(out.tracks).toEqual(m.tracks);
    expect(out.tags).toEqual(["math"]);
  });

  it("does not mutate the original", () => {
    const m = manifest();
    applyPatch(m, { title: "Other" });
    expect(m.title).toBe("Lesson");
  });
});
