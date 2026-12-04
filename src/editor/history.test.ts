import { describe, expect, it } from "vitest";
import { canRedo, canUndo, createHistory, push, redo, undo } from "./history";

describe("history", () => {
  it("starts with the initial value and nothing to undo or redo", () => {
    const h = createHistory("a");
    expect(h.present).toBe("a");
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
  });

  it("push records the old value so it can be undone and redone", () => {
    let h = push(createHistory("a"), "b");
    h = push(h, "c");
    expect(h.present).toBe("c");
    h = undo(h);
    expect(h.present).toBe("b");
    h = undo(h);
    expect(h.present).toBe("a");
    expect(canUndo(h)).toBe(false);
    h = redo(h);
    expect(h.present).toBe("b");
    expect(canRedo(h)).toBe(true);
  });

  it("a new push clears the redo stack", () => {
    let h = push(push(createHistory("a"), "b"), "c");
    h = undo(h);
    h = push(h, "x");
    expect(canRedo(h)).toBe(false);
    expect(h.present).toBe("x");
  });

  it("ignores a push of the identical value", () => {
    const h = createHistory("a");
    expect(push(h, "a")).toBe(h);
  });

  it("undo and redo at the ends do nothing", () => {
    const h = createHistory("a");
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it("limits how much history is kept", () => {
    let h = createHistory(0, 3);
    for (let i = 1; i <= 10; i++) h = push(h, i);
    let steps = 0;
    while (canUndo(h)) {
      h = undo(h);
      steps++;
    }
    expect(steps).toBe(3);
  });
});
