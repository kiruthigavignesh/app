export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The rectangle between two drag points, kept inside a `maxWidth` x `maxHeight` area (whole numbers). */
export const dragRect = (x0: number, y0: number, x1: number, y1: number, maxWidth: number, maxHeight: number): Rect => {
  const left = clamp(Math.round(Math.min(x0, x1)), 0, maxWidth);
  const top = clamp(Math.round(Math.min(y0, y1)), 0, maxHeight);
  const right = clamp(Math.round(Math.max(x0, x1)), 0, maxWidth);
  const bottom = clamp(Math.round(Math.max(y0, y1)), 0, maxHeight);
  return { x: left, y: top, width: right - left, height: bottom - top };
};

/**
 * Turns a rectangle in screen units (what the user dragged) into pixels of the captured image.
 * `scale` is image pixels per screen unit (the display's scale factor). Returns undefined if nothing is left.
 */
export const toPixels = (rect: Rect, scale: number, imageWidth: number, imageHeight: number): Rect | undefined => {
  if (!(scale > 0)) return undefined;
  const x = clamp(Math.floor(rect.x * scale), 0, imageWidth);
  const y = clamp(Math.floor(rect.y * scale), 0, imageHeight);
  const right = clamp(Math.ceil((rect.x + rect.width) * scale), 0, imageWidth);
  const bottom = clamp(Math.ceil((rect.y + rect.height) * scale), 0, imageHeight);
  if (right - x < 1 || bottom - y < 1) return undefined;
  return { x, y, width: right - x, height: bottom - y };
};

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** `Screenshot-20261018-163045.png`, with `-2`, `-3`... when that name is taken. */
export const screenshotFileName = (date: Date, taken: ReadonlySet<string> = new Set()): string => {
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  let name = `Screenshot-${stamp}.png`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `Screenshot-${stamp}-${n}.png`;
  return name;
};

/** True for the names this app gives its screenshots (used to keep file access inside the screenshots folder). */
export const isScreenshotName = (name: string): boolean => /^Screenshot-\d{8}-\d{6}(-\d+)?\.png$/.test(name);

// A small mouse arrow, 12 x 19 cells: 1 = black outline, 2 = white fill.
const ARROW = [
  "1...........",
  "11..........",
  "121.........",
  "1221........",
  "12221.......",
  "122221......",
  "1222221.....",
  "12222221....",
  "122222221...",
  "1222222221..",
  "12222222221.",
  "122222211111",
  "1221222211..",
  "121.1222211.",
  "11..1222211.",
  "1....122221.",
  ".....122221.",
  "......1221..",
  "......111...",
];

/**
 * Draws an arrow into a BGRA image buffer with its tip at (x, y) (image pixels). `scale` enlarges it on high-DPI screens.
 * This is a stand-in for the real cursor (Electron cannot capture the cursor image), so its shape is always an arrow.
 */
export const drawCursor = (bitmap: Uint8Array, width: number, height: number, x: number, y: number, scale: number): void => {
  const s = Math.max(1, Math.round(scale));
  ARROW.forEach((row, cy) => {
    for (let cx = 0; cx < row.length; cx++) {
      const cell = row[cx];
      if (cell !== "1" && cell !== "2") continue;
      const value = cell === "1" ? 0 : 255;
      for (let dy = 0; dy < s; dy++) {
        for (let dx = 0; dx < s; dx++) {
          const px = Math.round(x) + cx * s + dx;
          const py = Math.round(y) + cy * s + dy;
          if (px < 0 || py < 0 || px >= width || py >= height) continue;
          const i = (py * width + px) * 4;
          bitmap[i] = value;
          bitmap[i + 1] = value;
          bitmap[i + 2] = value;
          bitmap[i + 3] = 255;
        }
      }
    }
  });
};

/** Copies a BGRA picture into a bigger one at (dx, dy), cutting off whatever falls outside. */
export const blit = (
  dst: Uint8Array,
  dstWidth: number,
  dstHeight: number,
  src: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  dx: number,
  dy: number,
): void => {
  for (let y = 0; y < srcHeight; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dstHeight) continue;
    const fromX = Math.max(0, -dx);
    const toX = Math.min(srcWidth, dstWidth - dx);
    if (toX <= fromX) continue;
    const from = (y * srcWidth + fromX) * 4;
    const to = (y * srcWidth + toX) * 4;
    dst.set(src.subarray(from, to), (ty * dstWidth + dx + fromX) * 4);
  }
};
