import type { EditState } from "./editor/editModel";
import type { BarControl, BarOptions, RecState } from "./recorder/barState";
import type { CaptureRequest, CaptureResult } from "../electron/capture";
import type { CaptureSettings, SettingsInfo } from "./settings";
import type { ManifestPatch } from "./library/patch";
import type { ProjectManifest, TrackName } from "./recorder/manifest";

export interface SourceChoice {
  id: string;
  name: string;
  /** data: URL of a small preview image. */
  thumbnail: string;
}

export interface LibraryListing {
  items: ProjectManifest[];
  /** Folders without a finished project.json (a recording that crashed). */
  incomplete: number;
  errors: string[];
}

/** What is inside one prepared (seekable) track. */
export interface TrackInfo {
  durationMs: number | undefined;
  hasVideo: boolean;
  hasAudio: boolean;
}

export type ExportResult = { canceled: true } | { canceled: false; path: string };

export interface RecorderApi {
  listSources(): Promise<SourceChoice[]>;
  selectSource(id: string): Promise<void>;
  begin(id: string): Promise<string>;
  writeChunk(id: string, track: string, data: ArrayBuffer): Promise<void>;
  finish(id: string, manifestJson: string): Promise<string>;
  reveal(id: string): Promise<void>;
  listLibrary(): Promise<LibraryListing>;
  getSettings(): Promise<SettingsInfo>;
  /** Opens a folder chooser and, if accepted, saves there from now on (existing files stay where they are). */
  chooseFolder(kind: "recordings" | "screenshots"): Promise<SettingsInfo>;
  resetFolder(kind: "recordings" | "screenshots"): Promise<SettingsInfo>;
  captureDisplays(): Promise<{ id: number; label: string }[]>;
  captureWindows(): Promise<{ id: string; name: string }[]>;
  /** Takes a screenshot (hiding this window first) and runs the after-capture tasks. */
  capture(request: CaptureRequest): Promise<CaptureResult>;
  setCaptureSettings(patch: Partial<Omit<CaptureSettings, "lastRegion">>): Promise<CaptureSettings>;
  /** Used by the region-selection overlay window. */
  overlayGetImage(): Promise<{ dataUrl: string; width: number; height: number } | undefined>;
  overlayDone(rect: { x: number; y: number; width: number; height: number }): void;
  overlayCancel(): void;
  listScreenshots(): Promise<{ name: string; modifiedMs: number; size: number }[]>;
  openScreenshot(name: string): Promise<void>;
  revealScreenshot(name: string): Promise<void>;
  copyScreenshot(name: string): Promise<void>;
  deleteScreenshots(names: string[]): Promise<{ canceled: boolean; deleted: string[] }>;
  /** Floating recorder bar (record options) and control bar (timer, pause, stop). */
  openRecorderBar(): Promise<void>;
  closeRecorderBar(): Promise<void>;
  /** Brings the main window back; `page` "record" also opens the full recording options page. */
  showMainWindow(page?: "record"): Promise<void>;
  startFromBar(options: BarOptions): Promise<void>;
  controlRecording(action: BarControl): Promise<void>;
  getRecState(): Promise<RecState>;
  /** Sent by the recording page so the control bar can follow it. */
  reportRecState(state: RecState): void;
  /** Throws a finished recording away (to the Recycle Bin), used by Abort. */
  discardRecording(id: string): Promise<void>;
  onRecState(callback: (state: RecState) => void): () => void;
  onNavigate(callback: (page: string) => void): () => void;
  /** Asks for confirmation, then moves the recordings to the Recycle Bin. `deleted` lists the ones that went. */
  deleteRecordings(ids: string[]): Promise<{ canceled: boolean; deleted: string[]; skipped: string[] }>;
  updateRecording(id: string, patch: ManifestPatch): Promise<ProjectManifest>;
  prepareEdit(id: string): Promise<Partial<Record<TrackName, TrackInfo>>>;
  saveEdit(id: string, edit: EditState): Promise<ProjectManifest>;
  startExport(id: string, screenSize: { width: number; height: number }): Promise<ExportResult>;
  /** Opens a picture chooser; resolves to the stored file name (bg.png...) or undefined if cancelled. */
  pickBackground(id: string): Promise<string | undefined>;
  saveProject(id: string, edit: EditState): Promise<string | undefined>;
  loadProject(id: string): Promise<EditState | undefined>;
  cancelExport(): Promise<void>;
  revealExport(): Promise<void>;
  /** Returns a function that stops listening. */
  onExportProgress(callback: (fraction: number) => void): () => void;
  minimizeWindow(): Promise<void>;
  toggleMaximizeWindow(): Promise<boolean>;
  isWindowMaximized(): Promise<boolean>;
  closeWindow(): Promise<void>;
  /** Returns true when the window is now always-on-top. */
  togglePinWindow(): Promise<boolean>;
  onWindowMaximized(callback: (maximized: boolean) => void): () => void;
  openRecordingsFolder(): Promise<void>;
  /** Makes sure recfile://<id>/thumb.jpg exists. */
  ensureThumbnail(id: string): Promise<boolean>;
}

declare global {
  interface Window {
    recorderApi: RecorderApi;
  }
}
