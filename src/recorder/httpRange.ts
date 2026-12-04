export type RangeResult =
  | { kind: "full" }
  | { kind: "partial"; start: number; end: number }
  | { kind: "invalid" };

/**
 * Reads an HTTP `Range: bytes=...` header for a file of `size` bytes. Browsers need this to seek inside a video:
 * without it the player cannot jump to a time and always falls back to the start.
 */
export const parseRange = (header: string | null | undefined, size: number): RangeResult => {
  if (!header) return { kind: "full" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return { kind: "full" }; // unknown form (or several ranges): just send the whole file
  const [, a = "", b = ""] = m;
  if (a === "" && b === "") return { kind: "invalid" };
  if (size <= 0) return { kind: "invalid" };
  if (a === "") {
    // "bytes=-N": the last N bytes
    const n = Number(b);
    if (n <= 0) return { kind: "invalid" };
    return { kind: "partial", start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(a);
  const end = b === "" ? size - 1 : Math.min(Number(b), size - 1);
  if (start >= size || end < start) return { kind: "invalid" };
  return { kind: "partial", start, end };
};
