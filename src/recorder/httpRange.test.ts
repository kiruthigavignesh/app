import { describe, expect, it } from "vitest";
import { parseRange } from "./httpRange";

describe("parseRange", () => {
  it("sends the whole file when there is no Range header", () => {
    expect(parseRange(null, 1000)).toEqual({ kind: "full" });
    expect(parseRange(undefined, 1000)).toEqual({ kind: "full" });
  });
  it("reads an open-ended range (what a video player asks for first)", () => {
    expect(parseRange("bytes=0-", 1000)).toEqual({ kind: "partial", start: 0, end: 999 });
    expect(parseRange("bytes=500-", 1000)).toEqual({ kind: "partial", start: 500, end: 999 });
  });
  it("reads a closed range and clamps the end to the file", () => {
    expect(parseRange("bytes=100-199", 1000)).toEqual({ kind: "partial", start: 100, end: 199 });
    expect(parseRange("bytes=900-5000", 1000)).toEqual({ kind: "partial", start: 900, end: 999 });
  });
  it("reads a suffix range (the last N bytes)", () => {
    expect(parseRange("bytes=-200", 1000)).toEqual({ kind: "partial", start: 800, end: 999 });
    expect(parseRange("bytes=-5000", 1000)).toEqual({ kind: "partial", start: 0, end: 999 });
  });
  it("rejects ranges outside the file", () => {
    expect(parseRange("bytes=1000-", 1000)).toEqual({ kind: "invalid" });
    expect(parseRange("bytes=500-100", 1000)).toEqual({ kind: "invalid" });
    expect(parseRange("bytes=-", 1000)).toEqual({ kind: "invalid" });
    expect(parseRange("bytes=0-", 0)).toEqual({ kind: "invalid" });
  });
  it("ignores forms it does not understand", () => {
    expect(parseRange("bytes=0-10,20-30", 1000)).toEqual({ kind: "full" });
    expect(parseRange("items=0-10", 1000)).toEqual({ kind: "full" });
  });
});
