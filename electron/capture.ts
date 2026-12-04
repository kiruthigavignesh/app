import { app, BrowserWindow, ClipboardItem, clipboard, desktopCapturer, dialog, ipcMain, nativeImage, screen, shell, type Display, type NativeImage } from "electron";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { blit, drawCursor, isScreenshotName, screenshotFileName, toPixels, type Rect } from "../src/capture/geometry";
import { defaultCapture, sanitizeCapture, type AppSettings, type CaptureSettings } from "../src/settings";

export type CaptureRequest =
  | { mode: "fullscreen" }
  | { mode: "monitor"; displayId: number }
  | { mode: "window"; sourceId: string }
  | { mode: "region" }
  | { mode: "lastRegion" };

export type CaptureResult =
  | { status: "ok"; path?: string; copied: boolean; width: number; height: number }
  | { status: "canceled" }
  | { status: "error"; message: string };

export interface CaptureDeps {
  mainWindow(): BrowserWindow | undefined;
  getSettings(): AppSettings;
  updateSettings(next: AppSettings): Promise<void>;
  loadApp(win: BrowserWindow, hash: string): void;
  preloadPath: string;
  showMain(): void;
  /** Runs file moves one at a time with the other library file work. */
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
}

export const defaultScreenshotsRoot = (): string => path.join(app.getPath("pictures"), "TeachingRecorder", "Screenshots");
export const screenshotsRoot = (s: AppSettings): string => s.screenshotsRoot ?? defaultScreenshotsRoot();
export const screenshotPath = (s: AppSettings, name: string): string => {
  if (!isScreenshotName(name)) throw new Error("Invalid screenshot name");
  return path.join(screenshotsRoot(s), name);
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Checks the request that came from the window (it is untrusted input). */
const sanitizeRequest = (input: unknown): CaptureRequest | undefined => {
  const r = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  if (r.mode === "fullscreen" || r.mode === "region" || r.mode === "lastRegion") return { mode: r.mode };
  if (r.mode === "monitor" && typeof r.displayId === "number" && Number.isFinite(r.displayId)) return { mode: "monitor", displayId: r.displayId };
  if (r.mode === "window" && typeof r.sourceId === "string" && /^window:\d+:\d+$/.test(r.sourceId)) return { mode: "window", sourceId: r.sourceId };
  return undefined;
};

interface Overlay {
  entries: Map<number, { win: BrowserWindow; display: Display; dataUrl: string }>;
  resolve: (picked: { display: Display; rect: Rect } | undefined) => void;
}
let overlay: Overlay | undefined;
let busy = false;

export const registerCapture = (d: CaptureDeps): void => {
  const cfg = (): CaptureSettings => d.getSettings().capture ?? defaultCapture();
  const saveCfg = (capture: CaptureSettings) => d.updateSettings({ ...d.getSettings(), capture });

  const displayImage = async (display: Display): Promise<NativeImage> => {
    const size = { width: Math.round(display.bounds.width * display.scaleFactor), height: Math.round(display.bounds.height * display.scaleFactor) };
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: size });
    const index = screen.getAllDisplays().findIndex((x) => x.id === display.id);
    const match = sources.find((s) => s.display_id === String(display.id)) ?? sources[index];
    if (!match || match.thumbnail.isEmpty()) throw new Error("Could not capture that screen");
    return match.thumbnail;
  };

  const withCursor = (image: NativeImage, display: Display): NativeImage => {
    const p = screen.getCursorScreenPoint();
    const b = display.bounds;
    if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) return image;
    const { width, height } = image.getSize();
    const scale = width / b.width;
    const bitmap = Buffer.from(image.toBitmap());
    drawCursor(bitmap, width, height, (p.x - b.x) * scale, (p.y - b.y) * scale, scale);
    return nativeImage.createFromBitmap(bitmap, { width, height });
  };

  /** All screens as one picture when they share a scale factor; otherwise the screen under the mouse. */
  const fullscreenImage = async (): Promise<{ image: NativeImage; display: Display }> => {
    const displays = screen.getAllDisplays();
    const primary = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const sameScale = displays.every((x) => x.scaleFactor === displays[0]?.scaleFactor);
    if (displays.length === 1 || !sameScale) {
      const image = await displayImage(primary);
      return { image: cfg().showCursor ? withCursor(image, primary) : image, display: primary };
    }
    const scale = displays[0]?.scaleFactor ?? 1;
    const minX = Math.min(...displays.map((x) => x.bounds.x));
    const minY = Math.min(...displays.map((x) => x.bounds.y));
    const maxX = Math.max(...displays.map((x) => x.bounds.x + x.bounds.width));
    const maxY = Math.max(...displays.map((x) => x.bounds.y + x.bounds.height));
    const width = Math.round((maxX - minX) * scale);
    const height = Math.round((maxY - minY) * scale);
    const canvas = Buffer.alloc(width * height * 4, 0);
    for (const display of displays) {
      const img = await displayImage(display);
      const size = img.getSize();
      blit(canvas, width, height, img.toBitmap(), size.width, size.height, Math.round((display.bounds.x - minX) * scale), Math.round((display.bounds.y - minY) * scale));
    }
    let image = nativeImage.createFromBitmap(canvas, { width, height });
    if (cfg().showCursor) {
      const p = screen.getCursorScreenPoint();
      const bitmap = Buffer.from(image.toBitmap());
      drawCursor(bitmap, width, height, (p.x - minX) * scale, (p.y - minY) * scale, scale);
      image = nativeImage.createFromBitmap(bitmap, { width, height });
    }
    return { image, display: primary };
  };

  const windowImage = async (sourceId: string): Promise<NativeImage> => {
    const sources = await desktopCapturer.getSources({ types: ["window"], thumbnailSize: { width: 3840, height: 2160 } });
    const match = sources.find((s) => s.id === sourceId);
    if (!match || match.thumbnail.isEmpty()) throw new Error("That window is not available any more (it may be minimized or closed)");
    return match.thumbnail;
  };

  /** Shows the frozen screen under a dim cover on every display; the user drags a rectangle. */
  const pickRegion = async (): Promise<{ display: Display; image: NativeImage; rect: Rect } | undefined> => {
    const displays = screen.getAllDisplays();
    const images = new Map<number, NativeImage>();
    for (const display of displays) images.set(display.id, await displayImage(display));
    const picked = await new Promise<{ display: Display; rect: Rect } | undefined>((resolve) => {
      const entries: Overlay["entries"] = new Map();
      let done = false;
      const finish = (value: { display: Display; rect: Rect } | undefined) => {
        if (done) return;
        done = true;
        overlay = undefined;
        for (const { win } of entries.values()) if (!win.isDestroyed()) win.destroy();
        resolve(value);
      };
      overlay = { entries, resolve: finish };
      for (const display of displays) {
        const image = images.get(display.id);
        if (!image) continue;
        const win = new BrowserWindow({
          x: display.bounds.x,
          y: display.bounds.y,
          width: display.bounds.width,
          height: display.bounds.height,
          frame: false,
          resizable: false,
          movable: false,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          skipTaskbar: true,
          hasShadow: false,
          show: false,
          backgroundColor: "#000000",
          title: "Select a region",
          webPreferences: { preload: d.preloadPath, contextIsolation: true, nodeIntegration: false },
        });
        win.setAlwaysOnTop(true, "screen-saver");
        entries.set(win.webContents.id, { win, display, dataUrl: `data:image/jpeg;base64,${image.toJPEG(88).toString("base64")}` });
        win.on("closed", () => finish(undefined));
        d.loadApp(win, "overlay=region");
        win.once("ready-to-show", () => {
          win.show();
          win.focus();
        });
      }
    });
    if (!picked) return undefined;
    const image = images.get(picked.display.id);
    return image ? { ...picked, image } : undefined;
  };

  ipcMain.handle("overlay:get", (e) => {
    const entry = overlay?.entries.get(e.sender.id);
    if (!entry) return undefined;
    return { dataUrl: entry.dataUrl, width: entry.display.bounds.width, height: entry.display.bounds.height };
  });
  ipcMain.on("overlay:done", (e, rect: unknown) => {
    const entry = overlay?.entries.get(e.sender.id);
    const r = typeof rect === "object" && rect !== null ? (rect as Record<string, unknown>) : {};
    if (!overlay || !entry) return;
    const [x, y, width, height] = [r.x, r.y, r.width, r.height].map((v) => (typeof v === "number" && Number.isFinite(v) ? v : 0));
    if (!width || !height || width < 1 || height < 1) return overlay.resolve(undefined);
    overlay.resolve({ display: entry.display, rect: { x: x ?? 0, y: y ?? 0, width, height } });
  });
  ipcMain.on("overlay:cancel", () => overlay?.resolve(undefined));

  const crop = (image: NativeImage, display: Display, rect: Rect): NativeImage => {
    const size = image.getSize();
    const px = toPixels(rect, size.width / display.bounds.width, size.width, size.height);
    if (!px) throw new Error("The selected area is empty");
    return image.crop({ x: px.x, y: px.y, width: px.width, height: px.height });
  };

  /** After-capture tasks: save, copy, show in folder. */
  const finishCapture = async (image: NativeImage): Promise<CaptureResult> => {
    const c = cfg();
    const size = image.getSize();
    const png = image.toPNG();
    let filePath: string | undefined;
    if (c.saveToFile) {
      const dir = screenshotsRoot(d.getSettings());
      await mkdir(dir, { recursive: true });
      const taken = new Set((await readdir(dir)).map((n) => n.toLowerCase()));
      filePath = path.join(dir, screenshotFileName(new Date(), taken));
      await writeFile(filePath, png);
    }
    // One clipboard entry can carry both: pasting into a picture app gives the image, into a text box the file path.
    const items: Record<string, Blob | string> = {};
    if (c.copyToClipboard) items["image/png"] = new Blob([new Uint8Array(png)], { type: "image/png" });
    if (filePath && c.copyPath) items["text/plain"] = filePath;
    if (Object.keys(items).length > 0) await clipboard.write([new ClipboardItem(items)]);
    if (filePath && c.showInFolder) shell.showItemInFolder(filePath);
    return { status: "ok", ...(filePath && { path: filePath }), copied: c.copyToClipboard, width: size.width, height: size.height };
  };

  const run = async (request: CaptureRequest): Promise<CaptureResult> => {
    if (busy) return { status: "error", message: "A capture is already running" };
    busy = true;
    const main = d.mainWindow();
    const hidMain = !!main && main.isVisible() && !main.isMinimized();
    try {
      if (hidMain) main.minimize();
      await sleep(350 + cfg().delaySec * 1000); // let the window disappear, then wait for the chosen delay
      let image: NativeImage;
      if (request.mode === "fullscreen") image = (await fullscreenImage()).image;
      else if (request.mode === "monitor") {
        const display = screen.getAllDisplays().find((x) => x.id === request.displayId);
        if (!display) throw new Error("That monitor is not connected any more");
        const raw = await displayImage(display);
        image = cfg().showCursor ? withCursor(raw, display) : raw;
      } else if (request.mode === "window") image = await windowImage(request.sourceId);
      else if (request.mode === "lastRegion") {
        const last = cfg().lastRegion;
        const display = last && screen.getAllDisplays().find((x) => x.id === last.displayId);
        if (!last || !display) throw new Error("There is no last region yet. Use Region... first.");
        const raw = await displayImage(display);
        image = crop(cfg().showCursor ? withCursor(raw, display) : raw, display, last);
      } else {
        const picked = await pickRegion();
        if (!picked) return { status: "canceled" };
        await saveCfg({ ...cfg(), lastRegion: { displayId: picked.display.id, ...picked.rect } });
        image = crop(cfg().showCursor ? withCursor(picked.image, picked.display) : picked.image, picked.display, picked.rect);
      }
      return await finishCapture(image);
    } catch (cause) {
      return { status: "error", message: cause instanceof Error ? cause.message : String(cause) };
    } finally {
      busy = false;
      if (hidMain) d.showMain();
    }
  };

  ipcMain.handle("cap:run", (_e, input: unknown) => {
    const request = sanitizeRequest(input);
    return request ? run(request) : ({ status: "error", message: "Unknown capture request" } satisfies CaptureResult);
  });

  ipcMain.handle("cap:displays", () =>
    screen.getAllDisplays().map((x, i) => ({
      id: x.id,
      label: `${i + 1}. ${x.id === screen.getPrimaryDisplay().id ? "Primary monitor" : "Monitor"} (${Math.round(x.bounds.width * x.scaleFactor)}x${Math.round(x.bounds.height * x.scaleFactor)})`,
    })),
  );
  ipcMain.handle("cap:windows", async () => {
    const sources = await desktopCapturer.getSources({ types: ["window"], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
    return sources
      .filter((s) => s.name.trim() !== "" && s.name !== "Select a region" && s.name !== "Teaching Recorder bar" && s.name !== "Recording")
      .slice(0, 30)
      .map((s) => ({ id: s.id, name: s.name.length > 60 ? `${s.name.slice(0, 57)}...` : s.name }));
  });

  ipcMain.handle("cap:setSettings", async (_e, patch: unknown) => {
    const p = typeof patch === "object" && patch !== null ? (patch as Record<string, unknown>) : {};
    const { lastRegion: _ignored, ...allowed } = p;
    await saveCfg(sanitizeCapture({ ...cfg(), ...allowed }));
    return cfg();
  });

  // Image history: the screenshots folder.
  ipcMain.handle("shots:list", async () => {
    const dir = screenshotsRoot(d.getSettings());
    let names: string[];
    try {
      names = (await readdir(dir)).filter(isScreenshotName);
    } catch {
      return [];
    }
    const rows = await Promise.all(
      names.map(async (name) => {
        const s = await stat(path.join(dir, name));
        return { name, modifiedMs: s.mtimeMs, size: s.size };
      }),
    );
    return rows.sort((a, b) => b.modifiedMs - a.modifiedMs);
  });
  ipcMain.handle("shots:open", async (_e, name: string) => {
    const error = await shell.openPath(screenshotPath(d.getSettings(), name));
    if (error) throw new Error(error);
  });
  ipcMain.handle("shots:reveal", (_e, name: string) => shell.showItemInFolder(screenshotPath(d.getSettings(), name)));
  ipcMain.handle("shots:copy", async (_e, name: string) => {
    const image = nativeImage.createFromPath(screenshotPath(d.getSettings(), name));
    if (image.isEmpty()) throw new Error("Could not read that picture");
    await clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(image.toPNG())], { type: "image/png" }) })]);
  });
  ipcMain.handle("shots:delete", async (e, namesInput: unknown) => {
    const names = Array.isArray(namesInput) ? [...new Set(namesInput.filter((x): x is string => typeof x === "string" && isScreenshotName(x)))] : [];
    if (names.length === 0) return { canceled: true as const, deleted: [] as string[] };
    const win = BrowserWindow.fromWebContents(e.sender);
    const options = {
      type: "warning" as const,
      buttons: ["Delete", "Cancel"],
      defaultId: 1,
      cancelId: 1,
      title: "Delete screenshot",
      message: names.length === 1 ? "Delete this screenshot?" : `Delete these ${names.length} screenshots?`,
      detail: "They are moved to the Recycle Bin, so you can still restore them from there.",
    };
    const answer = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    if (answer.response !== 0) return { canceled: true as const, deleted: [] as string[] };
    const deleted: string[] = [];
    for (const name of names) {
      try {
        await d.exclusive(() => shell.trashItem(screenshotPath(d.getSettings(), name)));
        deleted.push(name);
      } catch {
        /* skipped: the file may already be gone */
      }
    }
    return { canceled: false as const, deleted };
  });
};
