import { describe, expect, it } from "vitest";
import { buildManifest, type RawTrack } from "./manifest";

const raw = (over: Partial<RawTrack> = {}): RawTrack => ({
  file: "screen.webm",
  mimeType: "video/webm",
  firstStartMs: 100,
  chunks: 3,
  bytes: 1000,
  ...over,
});

describe("buildManifest", () => {
  it("makes the earliest track start at offset 0 and others relative to it", () => {
    const m = buildManifest({
      id: "r1",
      title: "Lesson",
      startedAt: "2026-10-17T10:00:00",
      wallDurationMs: 5000,
      tracks: {
        screen: raw({ firstStartMs: 120 }),
        presenter: raw({ file: "presenter.webm", firstStartMs: 100 }),
        system: raw({ file: "system.webm", firstStartMs: 135 }),
      },
      warnings: [],
    });
    expect(m.tracks.presenter?.startOffsetMs).toBe(0);
    expect(m.tracks.screen?.startOffsetMs).toBe(20);
    expect(m.tracks.system?.startOffsetMs).toBe(35);
  });

  it("omits tracks that were not recorded and flags capabilities", () => {
    const m = buildManifest({
      id: "r2",
      title: "No camera",
      startedAt: "2026-10-17T10:00:00",
      wallDurationMs: 1000,
      tracks: { screen: raw() },
      warnings: ["Camera unavailable"],
    });
    expect(m.tracks.presenter).toBeUndefined();
    expect(m.hasPresenter).toBe(false);
    expect(m.hasSystemAudio).toBe(false);
    expect(m.warnings).toEqual(["Camera unavailable"]);
  });

  it("marks the recording complete and records the schema version", () => {
    const m = buildManifest({
      id: "r3",
      title: "t",
      startedAt: "2026-10-17T10:00:00",
      wallDurationMs: 1,
      tracks: { screen: raw() },
      warnings: [],
    });
    expect(m.complete).toBe(true);
    expect(m.version).toBe(1);
  });

  it("rejects a recording with no tracks", () => {
    expect(() =>
      buildManifest({ id: "r4", title: "t", startedAt: "x", wallDurationMs: 0, tracks: {}, warnings: [] }),
    ).toThrow(/no tracks/i);
  });
});
