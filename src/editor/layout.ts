import type { AspectRatio, CropEdit, LookEdit } from "./editModel";

export interface Layout {
  /** Final picture size in pixels (always even). */
  canvas: { width: number; height: number };
  /** Where the screen recording sits on the canvas, in pixels (always even sizes). */
  video: { x: number; y: number; width: number; height: number };
  /** Same box as fractions of the canvas, for the live preview. */
  frac: { x: number; y: number; width: number; height: number };
  /** True when the screen fills the canvas exactly (no background, rounding or shadow needed). */
  plain: boolean;
}

const MAX_SIDE = 3840;
const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

const ratioOf = (aspect: AspectRatio, screen: { width: number; height: number }): number => {
  if (aspect === "original") return screen.width / screen.height;
  const [w, h] = aspect.split(":").map(Number) as [number, number];
  return w / h;
};

/** Works out the canvas and where the screen goes on it. Pure, so the preview and the export agree. */
export const computeLayout = (look: LookEdit, screen: { width: number; height: number }): Layout => {
  const ratio = ratioOf(look.aspect, screen);
  const longSide = Math.min(MAX_SIDE, Math.max(screen.width, screen.height));
  let cw = ratio >= 1 ? longSide : longSide * ratio;
  let ch = ratio >= 1 ? longSide / ratio : longSide;
  if (look.aspect === "original") {
    cw = Math.min(MAX_SIDE, screen.width);
    ch = cw / ratio;
  }
  const canvas = { width: even(cw), height: even(ch) };

  const pad = (Math.min(canvas.width, canvas.height) * look.padding) / 200;
  const availW = Math.max(2, canvas.width - 2 * pad);
  const availH = Math.max(2, canvas.height - 2 * pad);
  const screenRatio = screen.width / screen.height;
  const scale = Math.min(availW / screen.width, availH / screen.height);
  const width = Math.min(canvas.width, even(screen.width * scale));
  const height = Math.min(canvas.height, even(width / screenRatio));
  const x = Math.floor((canvas.width - width) / 2 / 2) * 2;
  const y = Math.floor((canvas.height - height) / 2 / 2) * 2;

  const plain =
    width === canvas.width && height === canvas.height && look.roundness === 0 && look.shadow === 0;
  return {
    canvas,
    video: { x, y, width, height },
    frac: { x: x / canvas.width, y: y / canvas.height, width: width / canvas.width, height: height / canvas.height },
    plain,
  };
};

/** Size of the screen picture after cropping (even numbers, never smaller than 2). */
export const croppedSize = (screen: { width: number; height: number }, crop: CropEdit): { width: number; height: number } => ({
  width: even(screen.width * crop.w),
  height: even(screen.height * crop.h),
});
