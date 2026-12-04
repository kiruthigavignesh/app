import { describe, expect, it } from "vitest";
import { addCut, defaultEdit, keptSegments, outputDurationMs, removeCut, sanitizeEdit } from "./editModel";

describe("defaultEdit", () => {
  it("starts untouched: nothing trimmed or cut, face visible bottom-right", () => {
    const e = defaultEdit();
    expect(e.cuts).toEqual([]);
    expect(e.timeline).toEqual({ trimStartMs: 0, trimEndMs: null });
    expect(e.presenter).toMatchObject({ muted: false, volume: 1, offsetMs: 0 });
    expect(e.face).toMatchObject({ visible: true, shape: "circle", x: 1, y: 1 });
  });
});

describe("keptSegments", () => {
  it("keeps everything by default", () => {
    expect(keptSegments(10_000, defaultEdit())).toEqual([{ startMs: 0, endMs: 10_000 }]);
  });

  it("applies the global trim", () => {
    const e = { ...defaultEdit(), timeline: { trimStartMs: 2000, trimEndMs: 8000 } };
    expect(keptSegments(10_000, e)).toEqual([{ startMs: 2000, endMs: 8000 }]);
  });

  it("removes cut sections, leaving the pieces around them", () => {
    const e = addCut(defaultEdit(), 3000, 5000);
    expect(keptSegments(10_000, e)).toEqual([
      { startMs: 0, endMs: 3000 },
      { startMs: 5000, endMs: 10_000 },
    ]);
  });

  it("handles a cut touching the start or end", () => {
    expect(keptSegments(10_000, addCut(defaultEdit(), 0, 2000))).toEqual([{ startMs: 2000, endMs: 10_000 }]);
    expect(keptSegments(10_000, addCut(defaultEdit(), 8000, 10_000))).toEqual([{ startMs: 0, endMs: 8000 }]);
  });

  it("combines trim and cuts", () => {
    const e = { ...addCut(defaultEdit(), 4000, 6000), timeline: { trimStartMs: 1000, trimEndMs: 9000 } };
    expect(keptSegments(10_000, e)).toEqual([
      { startMs: 1000, endMs: 4000 },
      { startMs: 6000, endMs: 9000 },
    ]);
  });

  it("returns nothing when everything is cut", () => {
    expect(keptSegments(10_000, addCut(defaultEdit(), 0, 10_000))).toEqual([]);
  });

  it("clamps a trim end beyond the recording", () => {
    const e = { ...defaultEdit(), timeline: { trimStartMs: 0, trimEndMs: 99_000 } };
    expect(keptSegments(10_000, e)).toEqual([{ startMs: 0, endMs: 10_000 }]);
  });
});

describe("outputDurationMs", () => {
  it("sums the kept segments", () => {
    expect(outputDurationMs(10_000, addCut(defaultEdit(), 3000, 5000))).toBe(8000);
  });
});

describe("addCut / removeCut", () => {
  it("orders a backwards range", () => {
    expect(addCut(defaultEdit(), 5000, 3000).cuts).toEqual([{ startMs: 3000, endMs: 5000 }]);
  });

  it("ignores empty or tiny ranges", () => {
    expect(addCut(defaultEdit(), 1000, 1000).cuts).toEqual([]);
    expect(addCut(defaultEdit(), 1000, 1050).cuts).toEqual([]);
  });

  it("merges overlapping and touching cuts, kept sorted", () => {
    let e = addCut(defaultEdit(), 6000, 7000);
    e = addCut(e, 1000, 2000);
    e = addCut(e, 1500, 3000);
    e = addCut(e, 3000, 3500);
    expect(e.cuts).toEqual([
      { startMs: 1000, endMs: 3500 },
      { startMs: 6000, endMs: 7000 },
    ]);
  });

  it("removes a cut by index and does not mutate", () => {
    const e = addCut(addCut(defaultEdit(), 1000, 2000), 5000, 6000);
    const after = removeCut(e, 0);
    expect(after.cuts).toEqual([{ startMs: 5000, endMs: 6000 }]);
    expect(e.cuts).toHaveLength(2);
  });
});

describe("sanitizeEdit", () => {
  it("returns defaults for an empty object", () => {
    expect(sanitizeEdit({})).toEqual(defaultEdit());
  });

  it("clamps out-of-range values", () => {
    const e = sanitizeEdit({
      presenter: { volume: 9, offsetMs: 999_999, trimStartMs: -5 },
      system: { volume: -1 },
      face: { x: 5, y: -2, widthPct: 90 },
    });
    expect(e.presenter.volume).toBe(2);
    expect(e.presenter.offsetMs).toBe(10_000);
    expect(e.presenter.trimStartMs).toBe(0);
    expect(e.system.volume).toBe(0);
    expect(e.face).toMatchObject({ x: 1, y: 0, widthPct: 50 });
  });

  it("rejects bad shapes and wrong types, keeping defaults", () => {
    const e = sanitizeEdit({ face: { shape: "triangle", visible: "yes" }, presenter: { muted: 1 } });
    expect(e.face.shape).toBe("circle");
    expect(e.face.visible).toBe(true);
    expect(e.presenter.muted).toBe(false);
  });

  it("keeps valid cuts, sorted and merged, and drops invalid ones", () => {
    const e = sanitizeEdit({
      cuts: [
        { startMs: 5000, endMs: 6000 },
        { startMs: 1000, endMs: 2000 },
        { startMs: 9, endMs: 3 },
        { startMs: "a", endMs: 1 },
        "nope",
      ],
    });
    expect(e.cuts).toEqual([
      { startMs: 1000, endMs: 2000 },
      { startMs: 5000, endMs: 6000 },
    ]);
  });

  it("keeps a null trim end and a numeric one", () => {
    expect(sanitizeEdit({ timeline: { trimEndMs: null } }).timeline.trimEndMs).toBeNull();
    expect(sanitizeEdit({ timeline: { trimEndMs: 4000 } }).timeline.trimEndMs).toBe(4000);
  });

  it("rejects non-object input", () => {
    expect(() => sanitizeEdit(null)).toThrow();
    expect(() => sanitizeEdit("x")).toThrow();
  });
});

describe("look and output settings", () => {
  it("fills in defaults for older saved edits", () => {
    const e = sanitizeEdit({ version: 1 });
    expect(e.look.padding).toBe(0);
    expect(e.output).toEqual({ format: "mp4", quality: "medium" });
  });

  it("clamps look sliders and rejects unknown values", () => {
    const e = sanitizeEdit({ look: { padding: 999, roundness: -5, shadow: 70.4, aspect: "7:3", background: { kind: "preset", id: "nope" } }, output: { format: "avi", quality: "high" } });
    expect(e.look).toMatchObject({ padding: 50, roundness: 0, shadow: 70, aspect: "original" });
    expect(e.look.background).toEqual(defaultEdit().look.background);
    expect(e.output).toEqual({ format: "mp4", quality: "high" });
  });

  it("only accepts a safe background picture name and valid colours", () => {
    expect(sanitizeEdit({ look: { background: { kind: "image", file: "../../secret.png" } } }).look.background.kind).toBe("preset");
    expect(sanitizeEdit({ look: { background: { kind: "image", file: "bg.jpg" } } }).look.background).toEqual({ kind: "image", file: "bg.jpg" });
    expect(sanitizeEdit({ look: { background: { kind: "color", color: "red" } } }).look.background.kind).toBe("preset");
    expect(sanitizeEdit({ look: { background: { kind: "gradient", from: "#000000", to: "#ffffff", angle: 400 } } }).look.background).toEqual({ kind: "gradient", from: "#000000", to: "#ffffff", angle: 360 });
  });
});
