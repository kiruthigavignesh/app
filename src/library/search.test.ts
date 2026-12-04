import { describe, expect, it } from "vitest";
import { applyFilter, createLatestOnly, type Recording } from "./search";

const rec = (over: Partial<Recording> & { id: string }): Recording => ({
  title: "Untitled",
  tags: [],
  notes: "",
  createdAt: "2026-10-10T12:00:00",
  durationMs: 60_000,
  favorite: false,
  hasPresenter: true,
  hasSystemAudio: true,
  ...over,
});

const library: Recording[] = [
  rec({ id: "a", title: "Algebra lesson 1", tags: ["math"], createdAt: "2026-10-01T12:00:00" }),
  rec({ id: "b", title: "Algebra lesson 2", tags: ["math", "homework"], createdAt: "2026-10-05T12:00:00", favorite: true }),
  rec({ id: "c", title: "Intro to Python", tags: ["code"], createdAt: "2026-10-09T12:00:00", hasPresenter: false }),
  rec({ id: "d", title: "Python loops", notes: "for and while", tags: ["code", "homework"], createdAt: "2026-10-12T12:00:00", hasSystemAudio: false }),
];

const ids = (rs: Recording[]) => rs.map((r) => r.id);

describe("applyFilter", () => {
  it("returns everything newest first when no filter is set", () => {
    expect(ids(applyFilter(library, {}))).toEqual(["d", "c", "b", "a"]);
  });

  it("matches title case-insensitively as a substring", () => {
    expect(ids(applyFilter(library, { text: "ALGEBRA" }))).toEqual(["b", "a"]);
  });

  it("matches tags and notes as well as title", () => {
    expect(ids(applyFilter(library, { text: "homework" }))).toEqual(["d", "b"]);
    expect(ids(applyFilter(library, { text: "while" }))).toEqual(["d"]);
  });

  it("supports * and ? wildcards", () => {
    expect(ids(applyFilter(library, { text: "alg*1" }))).toEqual(["a"]);
    expect(ids(applyFilter(library, { text: "lesson ?" }))).toEqual(["b", "a"]);
  });

  it("treats other regex characters literally", () => {
    expect(applyFilter(library, { text: "(" })).toEqual([]);
    expect(applyFilter(library, { text: "[a-z]+" })).toEqual([]);
  });

  it("ANDs multiple words, each matching title, tag or notes", () => {
    expect(ids(applyFilter(library, { text: "python homework" }))).toEqual(["d"]);
    expect(ids(applyFilter(library, { text: "python math" }))).toEqual([]);
  });

  it("ignores surrounding whitespace and blank text", () => {
    expect(ids(applyFilter(library, { text: "   " }))).toHaveLength(4);
    expect(ids(applyFilter(library, { text: "  python  " }))).toEqual(["d", "c"]);
  });

  it("filters by inclusive date range", () => {
    expect(ids(applyFilter(library, { dateFrom: "2026-10-05", dateTo: "2026-10-09" }))).toEqual(["c", "b"]);
    expect(ids(applyFilter(library, { dateFrom: "2026-10-10" }))).toEqual(["d"]);
    expect(ids(applyFilter(library, { dateTo: "2026-10-01" }))).toEqual(["a"]);
  });

  it("filters by favorites AND combines it with text (unlike ShareX)", () => {
    expect(ids(applyFilter(library, { favoritesOnly: true }))).toEqual(["b"]);
    expect(ids(applyFilter(library, { favoritesOnly: true, text: "python" }))).toEqual([]);
  });

  it("filters by component availability", () => {
    expect(ids(applyFilter(library, { hasPresenter: true }))).toEqual(["d", "b", "a"]);
    expect(ids(applyFilter(library, { hasSystemAudio: true }))).toEqual(["c", "b", "a"]);
  });

  it("filters by an exact tag", () => {
    expect(ids(applyFilter(library, { tag: "Code" }))).toEqual(["d", "c"]);
  });

  it("does not mutate its input", () => {
    const copy = [...library];
    applyFilter(library, { text: "python" });
    expect(library).toEqual(copy);
  });
});

describe("createLatestOnly", () => {
  it("drops results from superseded runs", async () => {
    const applied: string[] = [];
    const latest = createLatestOnly<string>((v) => applied.push(v));
    const slow = latest.run(() => new Promise<string>((r) => setTimeout(() => r("old"), 30)));
    const fast = latest.run(() => Promise.resolve("new"));
    await Promise.all([slow, fast]);
    expect(applied).toEqual(["new"]);
  });

  it("applies a run that is still the latest", async () => {
    const applied: number[] = [];
    const latest = createLatestOnly<number>((v) => applied.push(v));
    await latest.run(() => Promise.resolve(1));
    await latest.run(() => Promise.resolve(2));
    expect(applied).toEqual([1, 2]);
  });
});
