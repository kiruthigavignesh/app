export interface CaptureSettings {
  /** Seconds to wait before a screenshot (0..10). */
  delaySec: number;
  /** Draw a mouse arrow into screenshots. */
  showCursor: boolean;
  /** After capture tasks. */
  copyToClipboard: boolean;
  saveToFile: boolean;
  showInFolder: boolean;
  copyPath: boolean;
  /** The last region chosen (screen units on one display), for "Last region". */
  lastRegion?: { displayId: number; x: number; y: number; width: number; height: number };
}

/** Settings the main process keeps in settings.json (the recording defaults live in the browser storage, shared with the recorder bar). */
export interface AppSettings {
  /** Where recordings are saved. Missing = the default (Videos\TeachingRecorder). */
  recordingsRoot?: string;
  /** Where screenshots are saved. Missing = Pictures\TeachingRecorder\Screenshots. */
  screenshotsRoot?: string;
  capture?: CaptureSettings;
}

export interface SettingsInfo {
  /** The folder recordings are saved in right now. */
  root: string;
  defaultRoot: string;
  /** True when the user chose a folder (root differs from the default). */
  custom: boolean;
  screenshotsRoot: string;
  defaultScreenshotsRoot: string;
  screenshotsCustom: boolean;
  capture: CaptureSettings;
}

export const defaultCapture = (): CaptureSettings => ({
  delaySec: 0,
  showCursor: false,
  copyToClipboard: true,
  saveToFile: true,
  showInFolder: false,
  copyPath: false,
});

const isFolder = (v: unknown): v is string => {
  if (typeof v !== "string") return false;
  const t = v.trim();
  const absolute = /^[A-Za-z]:[\\/]/.test(t) || t.startsWith("\\\\") || t.startsWith("/");
  return absolute && t.length <= 500 && !t.includes("\0");
};

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export const sanitizeCapture = (input: unknown): CaptureSettings => {
  const d = defaultCapture();
  const r = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const out: CaptureSettings = {
    delaySec: Math.min(10, Math.max(0, Math.round(num(r.delaySec) ?? d.delaySec))),
    showCursor: bool(r.showCursor, d.showCursor),
    copyToClipboard: bool(r.copyToClipboard, d.copyToClipboard),
    saveToFile: bool(r.saveToFile, d.saveToFile),
    showInFolder: bool(r.showInFolder, d.showInFolder),
    copyPath: bool(r.copyPath, d.copyPath),
  };
  const lr = typeof r.lastRegion === "object" && r.lastRegion !== null ? (r.lastRegion as Record<string, unknown>) : undefined;
  const [id, x, y, w, h] = [num(lr?.displayId), num(lr?.x), num(lr?.y), num(lr?.width), num(lr?.height)];
  if (id !== undefined && x !== undefined && y !== undefined && w !== undefined && h !== undefined && w >= 1 && h >= 1 && x >= 0 && y >= 0) {
    out.lastRegion = { displayId: Math.round(id), x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
  }
  return out;
};

/** Checks a value read from disk or sent over IPC: only reasonable folders and known options are kept. */
export const sanitizeSettings = (input: unknown): AppSettings => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return {};
  const r = input as Record<string, unknown>;
  const out: AppSettings = {};
  if (isFolder(r.recordingsRoot)) out.recordingsRoot = r.recordingsRoot.trim();
  if (isFolder(r.screenshotsRoot)) out.screenshotsRoot = r.screenshotsRoot.trim();
  if (r.capture !== undefined) out.capture = sanitizeCapture(r.capture);
  return out;
};
