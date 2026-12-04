import { describe, expect, it } from "vitest";
import { addCut, defaultEdit, type EditState } from "./editModel";
import { laneState, nextPlayhead, outputTimeMs } from "./playback";

describe("laneState", () => {
  it("maps timeline time to a lane's own media time using its offset", () => {
    expect(laneState(5000, 200, 0, null)).toEqual({ mediaTimeMs: 4800, active: true });
    expect(laneState(5000, -300, 0, null)).toEqual({ mediaTimeMs: 5300, active: true });
  });

  it("is inactive before the lane has started (negative media time)", () => {
    expect(laneState(100, 500, 0, null).active).toBe(false);
  });

  it("is inactive outside its trim window", () => {
    expect(laneState(500, 0, 1000, 4000).active).toBe(false);
    expect(laneState(2000, 0, 1000, 4000).active).toBe(true);
    expect(laneState(4000, 0, 1000, 4000).active).toBe(false);
  });
});

describe("nextPlayhead", () => {
  const dur = 10_000;

  it("continues inside a kept section", () => {
    expect(nextPlayhead(2000, defaultEdit(), dur)).toEqual({ kind: "ok" });
  });

  it("jumps over a cut", () => {
    const e = addCut(defaultEdit(), 3000, 5000);
    expect(nextPlayhead(3000, e, dur)).toEqual({ kind: "jump", toMs: 5000 });
    expect(nextPlayhead(4000, e, dur)).toEqual({ kind: "jump", toMs: 5000 });
    expect(nextPlayhead(2999, e, dur)).toEqual({ kind: "ok" });
    expect(nextPlayhead(5000, e, dur)).toEqual({ kind: "ok" });
  });

  it("jumps forward to the trim start", () => {
    const e: EditState = { ...defaultEdit(), timeline: { trimStartMs: 2000, trimEndMs: null } };
    expect(nextPlayhead(500, e, dur)).toEqual({ kind: "jump", toMs: 2000 });
  });

  it("stops at the trim end and at the recording end", () => {
    const e: EditState = { ...defaultEdit(), timeline: { trimStartMs: 0, trimEndMs: 6000 } };
    expect(nextPlayhead(6000, e, dur)).toEqual({ kind: "stop", atMs: 6000 });
    expect(nextPlayhead(10_000, defaultEdit(), dur)).toEqual({ kind: "stop", atMs: 10_000 });
  });

  it("stops at the end of the last piece when a cut reaches the end", () => {
    const e = addCut(defaultEdit(), 8000, 10_000);
    expect(nextPlayhead(8500, e, dur)).toEqual({ kind: "stop", atMs: 8000 });
  });

  it("stops at 0 when nothing is left", () => {
    expect(nextPlayhead(100, addCut(defaultEdit(), 0, 10_000), dur)).toEqual({ kind: "stop", atMs: 0 });
  });
});

describe("outputTimeMs", () => {
  const e = addCut(defaultEdit(), 3000, 5000);

  it("counts only kept time before the playhead", () => {
    expect(outputTimeMs(2000, e, 10_000)).toBe(2000);
    expect(outputTimeMs(5000, e, 10_000)).toBe(3000);
    expect(outputTimeMs(7000, e, 10_000)).toBe(5000);
  });

  it("is frozen at the start of a cut while inside it", () => {
    expect(outputTimeMs(4000, e, 10_000)).toBe(3000);
  });

  it("accounts for the trim start", () => {
    const t: EditState = { ...defaultEdit(), timeline: { trimStartMs: 2000, trimEndMs: null } };
    expect(outputTimeMs(3000, t, 10_000)).toBe(1000);
  });
});
