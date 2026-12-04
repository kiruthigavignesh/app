import { describe, expect, it } from "vitest";
import { parsePrefs } from "./barPrefs";

describe("parsePrefs", () => {
  it("defaults everything to on", () => {
    const all = { systemAudio: true, camera: true, countdown: true };
    expect(parsePrefs(null)).toEqual(all);
    expect(parsePrefs("")).toEqual(all);
    expect(parsePrefs("not json")).toEqual(all);
    expect(parsePrefs("null")).toEqual(all);
  });
  it("keeps what was switched off", () => {
    expect(parsePrefs('{"camera":false,"countdown":false}')).toEqual({ systemAudio: true, camera: false, countdown: false });
  });
});
