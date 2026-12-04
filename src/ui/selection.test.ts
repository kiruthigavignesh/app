import { describe, expect, it } from "vitest";
import { clearSelection, selectForContextMenu, selectOnClick, type SelectionState } from "./selection";

const ids = ["a", "b", "c", "d", "e"];
const none: SelectionState = { selected: [], anchor: undefined };

describe("selectOnClick", () => {
  it("a plain click selects only that item and sets the anchor", () => {
    const s = selectOnClick({ selected: ["a", "b"], anchor: "a" }, ids, "c", {});
    expect(s).toEqual({ selected: ["c"], anchor: "c" });
  });

  it("ctrl+click toggles an item on and off", () => {
    let s = selectOnClick(none, ids, "b", {});
    s = selectOnClick(s, ids, "d", { ctrl: true });
    expect(s.selected).toEqual(["b", "d"]);
    s = selectOnClick(s, ids, "b", { ctrl: true });
    expect(s.selected).toEqual(["d"]);
  });

  it("shift+click selects the range from the anchor, in either direction", () => {
    const base = selectOnClick(none, ids, "b", {});
    expect(selectOnClick(base, ids, "d", { shift: true }).selected).toEqual(["b", "c", "d"]);
    const back = selectOnClick(selectOnClick(none, ids, "d", {}), ids, "b", { shift: true });
    expect(back.selected).toEqual(["b", "c", "d"]);
  });

  it("shift+click keeps the anchor so the range can be adjusted", () => {
    const base = selectOnClick(none, ids, "b", {});
    const s = selectOnClick(selectOnClick(base, ids, "e", { shift: true }), ids, "c", { shift: true });
    expect(s.selected).toEqual(["b", "c"]);
    expect(s.anchor).toBe("b");
  });

  it("shift+ctrl+click adds the range to what is already selected", () => {
    let s = selectOnClick(none, ids, "a", {});
    s = selectOnClick(s, ids, "c", { ctrl: true });
    s = selectOnClick(s, ids, "e", { ctrl: true, shift: true });
    expect(s.selected).toEqual(["a", "c", "d", "e"]);
  });

  it("shift+click with no anchor just selects the item", () => {
    expect(selectOnClick(none, ids, "c", { shift: true }).selected).toEqual(["c"]);
  });

  it("falls back to a single selection if the anchor is no longer in the list", () => {
    const s = selectOnClick({ selected: ["x"], anchor: "x" }, ids, "c", { shift: true });
    expect(s.selected).toEqual(["c"]);
  });
});

describe("selectForContextMenu", () => {
  it("right-click on an unselected item selects only it", () => {
    expect(selectForContextMenu({ selected: ["a", "b"], anchor: "a" }, "d")).toEqual({ selected: ["d"], anchor: "d" });
  });

  it("right-click on a selected item keeps the whole selection", () => {
    const s: SelectionState = { selected: ["a", "b"], anchor: "a" };
    expect(selectForContextMenu(s, "b")).toBe(s);
  });
});

describe("clearSelection", () => {
  it("empties the selection", () => {
    expect(clearSelection()).toEqual({ selected: [], anchor: undefined });
  });
});
