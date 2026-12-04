import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, protocol, screen, session, shell } from "electron";
import { createReadStream, createWriteStream, readFileSync, type WriteStream } from "node:fs";
import { Readable } from "node:stream";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { defaultEdit, sanitizeEdit } from "../src/editor/editModel";
import { buildExportArgs } from "../src/editor/exportArgs";
import { applyPatch, sanitizePatch } from "../src/library/patch";
import { idleState, sanitizeBarControl, sanitizeBarOptions, sanitizeRecState, type BarControl, type BarOptions, type RecState } from "../src/recorder/barState";
import { parseRange } from "../src/recorder/httpRange";
import { isScreenshotName } from "../src/capture/geometry";
import { defaultCapture, sanitizeSettings, type AppSettings, type SettingsInfo } from "../src/settings";
import { defaultScreenshotsRoot, registerCapture, screenshotPath, screenshotsRoot } from "./capture";
import type { ProjectManifest, TrackName } from "../src/recorder/manifest";
import { makeThumbnail, probeMedia, remuxCopy, runExport, type MediaInfo, type RunningExport } from "./ffmpeg";

const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
let settings: AppSettings = (() => {
  try {
    return sanitizeSettings(JSON.parse(readFileSync(settingsFile(), "utf8")));
  } catch {
    return {};
  }
})();
const defaultRecordingsRoot = () => path.join(app.getPath("videos"), "TeachingRecorder");
const recordingsRoot = () => settings.recordingsRoot ?? defaultRecordingsRoot();
const settingsInfo = (): SettingsInfo => ({
  root: recordingsRoot(),
  defaultRoot: defaultRecordingsRoot(),
  custom: settings.recordingsRoot !== undefined,
  screenshotsRoot: screenshotsRoot(settings),
  defaultScreenshotsRoot: defaultScreenshotsRoot(),
  screenshotsCustom: settings.screenshotsRoot !== undefined,
  capture: settings.capture ?? defaultCapture(),
});
const streams = new Map<string, WriteStream>();
let selectedSourceId: string | undefined;
let activeExport: RunningExport | undefined;
let lastExportPath: string | undefined;
let mainWin: BrowserWindow | undefined;
let recorderBar: BrowserWindow | undefined;
let controlBar: BrowserWindow | undefined;
/** True from the moment "Record" is pressed on the bar until the recording page says it is idle again. */
let barRecording = false;
let lastRecState: RecState = idleState();

const TRACKS: TrackName[] = ["screen", "presenter", "system"];

const safeId = (id: string): string => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error("Invalid recording id");
  return id;
};
const safeTrack = (track: string): string => {
  if (track !== "screen" && track !== "presenter" && track !== "system") throw new Error("Invalid track");
  return track;
};
const safeFileName = (name: string): string =>
  name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 100) || "recording";

const recordingDir = (id: string) => path.join(recordingsRoot(), safeId(id));
const cacheDir = (id: string) => path.join(recordingDir(id), ".cache");
const fixedPath = (id: string, track: TrackName) => path.join(cacheDir(id), `${track}.fixed.webm`);

const exists = async (file: string): Promise<boolean> => {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
};

// project.json is read-modify-written by several handlers; run those one at a time.
let manifestLock: Promise<unknown> = Promise.resolve();
const withManifestLock = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = manifestLock.then(fn);
  manifestLock = run.catch(() => undefined);
  return run;
};

const readManifest = async (id: string): Promise<ProjectManifest> =>
  JSON.parse(await readFile(path.join(recordingDir(id), "project.json"), "utf8")) as ProjectManifest;

/** Written to a temp file then renamed, so a crash cannot leave a half-written project.json. */
const writeManifest = async (m: ProjectManifest): Promise<void> => {
  const file = path.join(recordingDir(m.id), "project.json");
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify(m, null, 2));
  await rename(temp, file);
};

/** Makes each track seekable (adds duration + index) in a cache folder and reports what is in it. Originals untouched. */
type PreparedInfo = Partial<Record<TrackName, MediaInfo>>;

const prepareTracksNow = async (m: ProjectManifest): Promise<PreparedInfo> => {
  await mkdir(cacheDir(m.id), { recursive: true });
  const info: PreparedInfo = {};
  for (const name of TRACKS) {
    const track = m.tracks[name];
    if (!track) continue;
    const fixed = fixedPath(m.id, name);
    if (!(await exists(fixed))) await remuxCopy(path.join(recordingDir(m.id), track.file), fixed);
    info[name] = await probeMedia(fixed);
  }
  return info;
};

// The editor (and React's dev mode) can ask for the same recording twice at once. Share one run per
// recording so two copies never write the same cache file at the same time.
const preparing = new Map<string, Promise<PreparedInfo>>();
const prepareTracks = (m: ProjectManifest): Promise<PreparedInfo> => {
  const running = preparing.get(m.id);
  if (running) return running;
  const run = prepareTracksNow(m).finally(() => preparing.delete(m.id));
  preparing.set(m.id, run);
  return run;
};

// Lets the UI play saved recordings: recfile://<recording-id>/<track>.webm (or <track>.fixed.webm, the seekable copy)
protocol.registerSchemesAsPrivileged([
  { scheme: "recfile", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const thumbPath = (id: string) => path.join(cacheDir(id), "thumb.jpg");
const thumbnailing = new Map<string, Promise<void>>();
/** One thumbnail run per recording at a time; returns once the picture exists. */
const ensureThumbnail = async (m: ProjectManifest): Promise<void> => {
  if (await exists(thumbPath(m.id))) return;
  const screen = m.tracks.screen;
  if (!screen) throw new Error("No screen track to take a picture from");
  const running = thumbnailing.get(m.id);
  if (running) return running;
  const run = (async () => {
    await mkdir(cacheDir(m.id), { recursive: true });
    await makeThumbnail(path.join(recordingDir(m.id), screen.file), thumbPath(m.id));
  })().finally(() => thumbnailing.delete(m.id));
  thumbnailing.set(m.id, run);
  return run;
};

/** Loads the app into a window; `hash` picks which screen it shows (the floating bars are the same app, other route). */
const loadApp = (win: BrowserWindow, hash?: string) => {
  if (process.env.VITE_DEV_SERVER_URL) void win.loadURL(hash ? `${process.env.VITE_DEV_SERVER_URL}#${hash}` : process.env.VITE_DEV_SERVER_URL);
  else void win.loadFile(path.join(__dirname, "../dist/index.html"), hash ? { hash } : undefined);
};

const BAR_SIZE = { recorder: { width: 600, height: 72 }, control: { width: 340, height: 72 } } as const;

/** A small always-on-top bar at the top centre of the main screen. It is hidden from screen capture. */
const createBar = (kind: "recorder" | "control"): BrowserWindow => {
  const { width, height } = BAR_SIZE[kind];
  const area = screen.getPrimaryDisplay().workArea;
  const bar = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: area.y + 12,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    title: kind === "recorder" ? "Teaching Recorder bar" : "Recording",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  bar.setAlwaysOnTop(true, "screen-saver");
  bar.setContentProtection(true); // the bar never appears in the recording
  loadApp(bar, `bar=${kind}`);
  bar.once("ready-to-show", () => bar.show());
  return bar;
};

/** Runs a command in the main window as if the user had clicked there (the browser then allows screen capture to start). */
const commandMain = (command: { type: "start"; options: BarOptions } | { type: BarControl }) => {
  void mainWin?.webContents.executeJavaScript(`window.__recCommand && window.__recCommand(${JSON.stringify(command)})`, true);
};

const showMain = () => {
  if (!mainWin) return;
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
};

const createWindow = () => {
  const win = new BrowserWindow({
    width: 900,
    height: 680,
    minWidth: 760,
    minHeight: 420,
    frame: false, // the app draws its own 38px title bar
    backgroundColor: "#272727",
    title: "Teaching Recorder",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      // A recording keeps running while this window is minimized behind the floating bar.
      backgroundThrottling: false,
    },
  });
  mainWin = win;
  win.on("closed", () => {
    mainWin = undefined;
    recorderBar?.close();
    controlBar?.close();
  });
  win.on("maximize", () => win.webContents.send("win:maximized", true));
  win.on("unmaximize", () => win.webContents.send("win:maximized", false));
  loadApp(win);
};

void app.whenReady().then(() => {
  Menu.setApplicationMenu(null); // no native File/Edit/View/Window bar; the sidebar replaces it

  const fromEvent = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);
  ipcMain.handle("win:minimize", (e) => fromEvent(e)?.minimize());
  ipcMain.handle("win:toggleMaximize", (e) => {
    const w = fromEvent(e);
    if (!w) return false;
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
    return w.isMaximized();
  });
  ipcMain.handle("win:isMaximized", (e) => fromEvent(e)?.isMaximized() ?? false);
  ipcMain.handle("win:close", (e) => fromEvent(e)?.close());
  ipcMain.handle("win:togglePin", (e) => {
    const w = fromEvent(e);
    if (!w) return false;
    w.setAlwaysOnTop(!w.isAlwaysOnTop());
    return w.isAlwaysOnTop();
  });
  ipcMain.handle("app:openRecordingsFolder", async () => {
    await mkdir(recordingsRoot(), { recursive: true });
    const error = await shell.openPath(recordingsRoot());
    if (error) throw new Error(error);
  });
  ipcMain.handle("lib:thumbnail", async (_e, id: string) => {
    await ensureThumbnail(await readManifest(id));
    return true;
  });

  const MIME: Record<string, string> = { ".webm": "video/webm", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
  /** Serves a local file with HTTP Range support, which the video player needs in order to seek. */
  const serveFile = async (request: Request, target: string): Promise<Response> => {
    let size: number;
    try {
      size = (await stat(target)).size;
    } catch {
      return new Response("Not found", { status: 404 });
    }
    const headers: Record<string, string> = {
      "Content-Type": MIME[path.extname(target).toLowerCase()] ?? "application/octet-stream",
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    };
    const range = parseRange(request.headers.get("range"), size);
    if (range.kind === "invalid") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    const start = range.kind === "partial" ? range.start : 0;
    const end = range.kind === "partial" ? range.end : size - 1;
    if (size === 0) return new Response(null, { status: 200, headers: { ...headers, "Content-Length": "0" } });
    const body = Readable.toWeb(createReadStream(target, { start, end })) as unknown as ReadableStream;
    return new Response(body, {
      status: range.kind === "partial" ? 206 : 200,
      headers: {
        ...headers,
        "Content-Length": String(end - start + 1),
        ...(range.kind === "partial" && { "Content-Range": `bytes ${start}-${end}/${size}` }),
      },
    });
  };

  protocol.handle("recfile", (request) => {
    const url = new URL(request.url);
    const file = decodeURIComponent(url.pathname.slice(1));
    if (url.hostname === "screenshots") {
      return isScreenshotName(file) ? serveFile(request, screenshotPath(settings, file)) : new Response("Not found", { status: 404 });
    }
    const id = safeId(url.hostname);
    if (/^bg\.(png|jpe?g|webp)$/.test(file)) return serveFile(request, path.join(recordingDir(id), file));
    if (file === "thumb.jpg") return serveFile(request, thumbPath(id));
    const match = /^(screen|presenter|system)(\.fixed)?\.webm$/.exec(file);
    if (!match) return new Response("Not found", { status: 404 });
    const target = match[2] ? path.join(cacheDir(id), file) : path.join(recordingDir(id), file);
    return serveFile(request, target);
  });

  // Screen capture: use the source the user picked (screen or window) plus Windows system-audio loopback.
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    const sources = await desktopCapturer.getSources({ types: ["screen", "window"] });
    const chosen = sources.find((s) => s.id === selectedSourceId) ?? sources.find((s) => s.id.startsWith("screen:"));
    if (!chosen) return callback({});
    callback({ video: chosen, audio: "loopback" });
  });

  ipcMain.handle("rec:sources", async () => {
    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: { width: 320, height: 180 },
    });
    return sources.map((s) => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL() }));
  });
  ipcMain.handle("rec:selectSource", (_e, id: string) => {
    selectedSourceId = typeof id === "string" ? id : undefined;
  });

  ipcMain.handle("rec:begin", async (_e, id: string) => {
    const dir = recordingDir(id);
    await mkdir(dir, { recursive: true });
    return dir;
  });

  ipcMain.handle("rec:chunk", async (_e, id: string, track: string, data: ArrayBuffer) => {
    const key = `${safeId(id)}/${safeTrack(track)}`;
    let stream = streams.get(key);
    if (!stream) {
      stream = createWriteStream(path.join(recordingDir(id), `${safeTrack(track)}.webm`), { flags: "wx" });
      streams.set(key, stream);
    }
    const s = stream;
    await new Promise<void>((resolve, reject) => s.write(Buffer.from(data), (err) => (err ? reject(err) : resolve())));
  });

  ipcMain.handle("rec:finish", async (_e, id: string, manifestJson: string) => {
    const safe = safeId(id);
    for (const [key, stream] of streams) {
      if (!key.startsWith(`${safe}/`)) continue;
      await new Promise<void>((resolve) => stream.end(resolve));
      streams.delete(key);
    }
    const file = path.join(recordingDir(safe), "project.json");
    await writeFile(file, manifestJson, { flag: "wx" });
    return file;
  });

  ipcMain.handle("rec:reveal", (_e, id: string) => {
    shell.showItemInFolder(path.join(recordingDir(id), "project.json"));
  });

  // Library: every folder with a valid project.json. Folders without one crashed mid-recording.
  ipcMain.handle("lib:list", async () => {
    const root = recordingsRoot();
    await mkdir(root, { recursive: true });
    const entries = await readdir(root, { withFileTypes: true });
    const items: ProjectManifest[] = [];
    const errors: string[] = [];
    let incomplete = 0;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        const m = await readManifest(entry.name);
        if (m.complete === true) items.push(m);
        else incomplete += 1;
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code === "ENOENT") incomplete += 1;
        else errors.push(`${entry.name}: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
    }
    return { items, incomplete, errors };
  });

  // Application settings: where recordings are saved. Existing recordings are not moved.
  const persistSettings = async (next: AppSettings) => {
    settings = next;
    await mkdir(path.dirname(settingsFile()), { recursive: true });
    await writeFile(settingsFile(), JSON.stringify(settings, null, 2), "utf8");
  };
  ipcMain.handle("settings:get", () => settingsInfo());
  ipcMain.handle("settings:chooseRoot", async (e, kindInput: unknown) => {
    const kind = kindInput === "screenshots" ? "screenshots" : "recordings";
    if (kind === "recordings" && (barRecording || streams.size > 0)) throw new Error("Stop the recording before changing the folder");
    const win = BrowserWindow.fromWebContents(e.sender);
    const options = {
      title: kind === "screenshots" ? "Choose where screenshots are saved" : "Choose where recordings are saved",
      defaultPath: kind === "screenshots" ? screenshotsRoot(settings) : recordingsRoot(),
      properties: ["openDirectory" as const, "createDirectory" as const],
    };
    const chosen = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const dir = chosen.filePaths[0];
    if (chosen.canceled || !dir) return settingsInfo();
    const key = kind === "screenshots" ? "screenshotsRoot" : "recordingsRoot";
    const valid = sanitizeSettings({ [key]: dir })[key];
    if (!valid) throw new Error("That folder cannot be used");
    // Make sure it can be written to before it is accepted.
    await mkdir(valid, { recursive: true });
    const probe = path.join(valid, `.write-test-${process.pid}`);
    try {
      await writeFile(probe, "x");
    } catch {
      throw new Error("Teaching Recorder cannot write to that folder");
    } finally {
      await rm(probe, { force: true });
    }
    await persistSettings({ ...settings, [key]: valid });
    return settingsInfo();
  });
  ipcMain.handle("settings:resetRoot", async (_e, kindInput: unknown) => {
    const kind = kindInput === "screenshots" ? "screenshots" : "recordings";
    if (kind === "recordings" && (barRecording || streams.size > 0)) throw new Error("Stop the recording before changing the folder");
    const { recordingsRoot: rec, screenshotsRoot: shots, ...rest } = settings;
    await persistSettings(kind === "screenshots" ? { ...rest, ...(rec !== undefined && { recordingsRoot: rec }) } : { ...rest, ...(shots !== undefined && { screenshotsRoot: shots }) });
    return settingsInfo();
  });

  registerCapture({
    mainWindow: () => mainWin,
    getSettings: () => settings,
    updateSettings: persistSettings,
    loadApp,
    preloadPath: path.join(__dirname, "preload.js"),
    showMain,
    exclusive: (fn) => withManifestLock(fn),
  });

  // Floating bars: the recorder bar picks the options, the control bar shows the timer and Pause / Stop / Abort.
  ipcMain.handle("bar:openRecorder", () => {
    if (barRecording) return;
    if (recorderBar && !recorderBar.isDestroyed()) {
      recorderBar.focus();
      return;
    }
    recorderBar = createBar("recorder");
    recorderBar.on("closed", () => (recorderBar = undefined));
  });
  ipcMain.handle("bar:closeRecorder", () => recorderBar?.close());
  ipcMain.handle("bar:showMain", (_e, page?: unknown) => {
    showMain();
    if (page === "record") mainWin?.webContents.send("app:navigate", "record");
  });
  ipcMain.handle("bar:start", (_e, optionsInput: unknown) => {
    if (barRecording || !mainWin) return;
    const options = sanitizeBarOptions(optionsInput);
    barRecording = true;
    lastRecState = { phase: "countdown", elapsedMs: 0 };
    recorderBar?.close();
    controlBar = createBar("control");
    controlBar.on("closed", () => (controlBar = undefined));
    mainWin.minimize();
    commandMain({ type: "start", options });
  });
  ipcMain.handle("bar:control", (_e, actionInput: unknown) => {
    const action = sanitizeBarControl(actionInput);
    if (action && barRecording) commandMain({ type: action });
  });
  ipcMain.handle("bar:getState", () => lastRecState);
  ipcMain.on("rec:state", (_e, stateInput: unknown) => {
    const state = sanitizeRecState(stateInput);
    lastRecState = state;
    controlBar?.webContents.send("bar:state", state);
    if (state.phase === "idle" && barRecording) {
      barRecording = false;
      controlBar?.close();
      showMain();
    }
  });

  // Abort: throw a recording away (it goes to the Recycle Bin, so even this can be undone).
  ipcMain.handle("rec:discard", async (_e, id: string) => {
    safeId(id);
    if ([...streams.keys()].some((k) => k.startsWith(`${id}/`))) throw new Error("This recording is still being written");
    await withManifestLock(() => shell.trashItem(recordingDir(id)));
  });

  // Delete recordings: ask first (here in the main process), then move the whole folder to the Recycle Bin.
  ipcMain.handle("lib:delete", async (e, idsInput: unknown) => {
    const ids = Array.isArray(idsInput) ? [...new Set(idsInput.filter((x): x is string => typeof x === "string"))].map(safeId) : [];
    if (ids.length === 0) return { canceled: true as const, deleted: [] as string[], skipped: [] as string[] };
    // Never delete a recording that is still being written.
    const recording = (id: string) => [...streams.keys()].some((k) => k.startsWith(`${id}/`));
    const skipped = ids.filter(recording);
    const targets = ids.filter((id) => !recording(id));
    if (targets.length === 0) return { canceled: true as const, deleted: [] as string[], skipped };
    const win = BrowserWindow.fromWebContents(e.sender);
    const options = {
      type: "warning" as const,
      buttons: ["Delete", "Cancel"],
      defaultId: 1,
      cancelId: 1,
      title: "Delete recording",
      message: targets.length === 1 ? "Delete this recording?" : `Delete these ${targets.length} recordings?`,
      detail: "The folder (screen, camera and sound files and your edits) is moved to the Recycle Bin, so you can still restore it from there.",
    };
    const answer = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    if (answer.response !== 0) return { canceled: true as const, deleted: [] as string[], skipped };
    const deleted: string[] = [];
    for (const id of targets) {
      try {
        await withManifestLock(() => shell.trashItem(recordingDir(id)));
        deleted.push(id);
      } catch {
        skipped.push(id);
      }
    }
    return { canceled: false as const, deleted, skipped };
  });

  ipcMain.handle("lib:update", (_e, id: string, patchInput: unknown) =>
    withManifestLock(async () => {
      const updated = applyPatch(await readManifest(id), sanitizePatch(patchInput));
      await writeManifest(updated);
      return updated;
    }),
  );

  // Editor: make tracks seekable, save the edit list, export.
  ipcMain.handle("edit:prepare", async (_e, id: string) => prepareTracks(await readManifest(id)));

  ipcMain.handle("edit:save", (_e, id: string, editInput: unknown) =>
    withManifestLock(async () => {
      const updated: ProjectManifest = { ...(await readManifest(id)), edit: sanitizeEdit(editInput) };
      await writeManifest(updated);
      return updated;
    }),
  );

  ipcMain.handle("export:start", async (e, id: string, screenSizeInput: { width: number; height: number }) => {
    if (activeExport) throw new Error("An export is already running");
    const manifest = await readManifest(id);
    const screen = manifest.tracks.screen;
    if (!screen) throw new Error("This recording has no screen track to export");

    const width = Number.isFinite(screenSizeInput?.width) ? Math.min(16384, Math.max(16, screenSizeInput.width)) : 1920;
    const height = Number.isFinite(screenSizeInput?.height) ? Math.min(16384, Math.max(16, screenSizeInput.height)) : 1080;

    const edit = manifest.edit ? sanitizeEdit(manifest.edit) : defaultEdit();
    const ext = edit.output.format;
    const win = BrowserWindow.fromWebContents(e.sender);
    const dialogOptions = {
      title: "Export video",
      defaultPath: path.join(app.getPath("videos"), `${safeFileName(manifest.title)}.${ext}`),
      filters: [ext === "gif" ? { name: "GIF image", extensions: ["gif"] } : { name: "MP4 video", extensions: ["mp4"] }],
    };
    const chosen = win ? await dialog.showSaveDialog(win, dialogOptions) : await dialog.showSaveDialog(dialogOptions);
    if (chosen.canceled || !chosen.filePath) return { canceled: true as const };
    const extRe = new RegExp(String.raw`\.${ext}$`, "i");
    const target = extRe.test(chosen.filePath) ? chosen.filePath : `${chosen.filePath}.${ext}`;
    const temp = `${target.replace(extRe, "")}.part.${ext}`;

    const info = await prepareTracks(manifest);
    const durationMs = info.screen?.durationMs ?? Math.max(0, manifest.wallDurationMs - screen.startOffsetMs);
    const tracks = {
      screen: { file: fixedPath(id, "screen"), startOffsetMs: screen.startOffsetMs },
      ...(manifest.tracks.presenter && {
        presenter: {
          file: fixedPath(id, "presenter"),
          startOffsetMs: manifest.tracks.presenter.startOffsetMs,
          hasAudio: info.presenter?.hasAudio ?? false,
          hasVideo: info.presenter?.hasVideo ?? true,
        },
      }),
      ...(manifest.tracks.system && {
        system: { file: fixedPath(id, "system"), startOffsetMs: manifest.tracks.system.startOffsetMs },
      }),
    };
    const plan = buildExportArgs({
      output: temp,
      edit,
      ...(edit.look.background.kind === "image" && { backgroundImage: path.join(recordingDir(id), edit.look.background.file) }),
      durationMs,
      screenSize: { width, height },
      tracks,
    });

    await rm(temp, { force: true });
    const run = runExport(plan.args, plan.outputDurationMs, (fraction) => e.sender.send("export:progress", fraction));
    activeExport = run;
    try {
      await run.done;
      await rename(temp, target); // the save dialog already asked about replacing an existing file
      lastExportPath = target;
      return { canceled: false as const, path: target };
    } catch (cause) {
      await rm(temp, { force: true });
      if (run.wasCancelled()) return { canceled: true as const };
      throw cause;
    } finally {
      activeExport = undefined;
    }
  });

  // Background picture: copy the chosen image next to the recording as bg.<ext>.
  ipcMain.handle("bg:pick", async (e, id: string) => {
    const dir = recordingDir(id);
    const win = BrowserWindow.fromWebContents(e.sender);
    const options = {
      title: "Choose a background picture",
      properties: ["openFile" as const],
      filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "webp"] }],
    };
    const chosen = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const source = chosen.filePaths[0];
    if (chosen.canceled || !source) return undefined;
    const ext = path.extname(source).slice(1).toLowerCase();
    if (!["png", "jpg", "jpeg", "webp"].includes(ext)) throw new Error("Please choose a PNG, JPG or WebP picture");
    for (const old of ["png", "jpg", "jpeg", "webp"]) await rm(path.join(dir, `bg.${old}`), { force: true });
    const name = `bg.${ext}`;
    await copyFile(source, path.join(dir, name));
    return name;
  });

  // Project files: the edit settings as a small JSON file the user can keep or share.
  ipcMain.handle("project:save", async (e, id: string, editInput: unknown) => {
    const manifest = await readManifest(id);
    const win = BrowserWindow.fromWebContents(e.sender);
    const options = {
      title: "Save project",
      defaultPath: path.join(app.getPath("documents"), `${safeFileName(manifest.title)}.trproj`),
      filters: [{ name: "Teaching Recorder project", extensions: ["trproj"] }],
    };
    const chosen = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (chosen.canceled || !chosen.filePath) return undefined;
    const body = { app: "teaching-recorder", kind: "project", version: 1, title: manifest.title, edit: sanitizeEdit(editInput) };
    await writeFile(chosen.filePath, JSON.stringify(body, null, 2), "utf8");
    return chosen.filePath;
  });
  ipcMain.handle("project:load", async (e, id: string) => {
    const dir = recordingDir(id);
    const win = BrowserWindow.fromWebContents(e.sender);
    const options = {
      title: "Load project",
      properties: ["openFile" as const],
      filters: [{ name: "Teaching Recorder project", extensions: ["trproj"] }],
    };
    const chosen = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const file = chosen.filePaths[0];
    if (chosen.canceled || !file) return undefined;
    if ((await stat(file)).size > 1_000_000) throw new Error("That file is too large to be a project");
    const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
    if (typeof parsed !== "object" || parsed === null || (parsed as { kind?: unknown }).kind !== "project") {
      throw new Error("This is not a Teaching Recorder project file");
    }
    const edit = sanitizeEdit((parsed as { edit?: unknown }).edit);
    // A picture background belongs to the recording it was uploaded for.
    if (edit.look.background.kind === "image" && !(await exists(path.join(dir, edit.look.background.file)))) {
      edit.look.background = defaultEdit().look.background;
    }
    return edit;
  });

  ipcMain.handle("export:cancel", () => {
    activeExport?.cancel();
  });
  ipcMain.handle("export:reveal", () => {
    if (lastExportPath) shell.showItemInFolder(lastExportPath);
  });

  createWindow();
});

app.on("window-all-closed", () => app.quit());
