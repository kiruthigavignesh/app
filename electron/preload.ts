import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("recorderApi", {
  listSources: () => ipcRenderer.invoke("rec:sources"),
  selectSource: (id: string): Promise<void> => ipcRenderer.invoke("rec:selectSource", id),
  begin: (id: string): Promise<string> => ipcRenderer.invoke("rec:begin", id),
  writeChunk: (id: string, track: string, data: ArrayBuffer): Promise<void> =>
    ipcRenderer.invoke("rec:chunk", id, track, data),
  finish: (id: string, manifestJson: string): Promise<string> => ipcRenderer.invoke("rec:finish", id, manifestJson),
  reveal: (id: string): Promise<void> => ipcRenderer.invoke("rec:reveal", id),
  listLibrary: () => ipcRenderer.invoke("lib:list"),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  chooseFolder: (kind: "recordings" | "screenshots") => ipcRenderer.invoke("settings:chooseRoot", kind),
  resetFolder: (kind: "recordings" | "screenshots") => ipcRenderer.invoke("settings:resetRoot", kind),
  captureDisplays: () => ipcRenderer.invoke("cap:displays"),
  captureWindows: () => ipcRenderer.invoke("cap:windows"),
  capture: (request: unknown) => ipcRenderer.invoke("cap:run", request),
  setCaptureSettings: (patch: unknown) => ipcRenderer.invoke("cap:setSettings", patch),
  overlayGetImage: () => ipcRenderer.invoke("overlay:get"),
  overlayDone: (rect: unknown): void => ipcRenderer.send("overlay:done", rect),
  overlayCancel: (): void => ipcRenderer.send("overlay:cancel"),
  listScreenshots: () => ipcRenderer.invoke("shots:list"),
  openScreenshot: (name: string): Promise<void> => ipcRenderer.invoke("shots:open", name),
  revealScreenshot: (name: string): Promise<void> => ipcRenderer.invoke("shots:reveal", name),
  copyScreenshot: (name: string): Promise<void> => ipcRenderer.invoke("shots:copy", name),
  deleteScreenshots: (names: string[]) => ipcRenderer.invoke("shots:delete", names),
  openRecorderBar: (): Promise<void> => ipcRenderer.invoke("bar:openRecorder"),
  closeRecorderBar: (): Promise<void> => ipcRenderer.invoke("bar:closeRecorder"),
  showMainWindow: (page?: string): Promise<void> => ipcRenderer.invoke("bar:showMain", page),
  startFromBar: (options: unknown): Promise<void> => ipcRenderer.invoke("bar:start", options),
  controlRecording: (action: string): Promise<void> => ipcRenderer.invoke("bar:control", action),
  getRecState: () => ipcRenderer.invoke("bar:getState"),
  reportRecState: (state: unknown): void => ipcRenderer.send("rec:state", state),
  discardRecording: (id: string): Promise<void> => ipcRenderer.invoke("rec:discard", id),
  onRecState: (callback: (state: unknown) => void): (() => void) => {
    const listener = (_event: unknown, state: unknown) => callback(state);
    ipcRenderer.on("bar:state", listener);
    return () => ipcRenderer.removeListener("bar:state", listener);
  },
  onNavigate: (callback: (page: string) => void): (() => void) => {
    const listener = (_event: unknown, page: string) => callback(page);
    ipcRenderer.on("app:navigate", listener);
    return () => ipcRenderer.removeListener("app:navigate", listener);
  },
  deleteRecordings: (ids: string[]) => ipcRenderer.invoke("lib:delete", ids),
  updateRecording: (id: string, patch: unknown) => ipcRenderer.invoke("lib:update", id, patch),
  prepareEdit: (id: string) => ipcRenderer.invoke("edit:prepare", id),
  saveEdit: (id: string, edit: unknown) => ipcRenderer.invoke("edit:save", id, edit),
  startExport: (id: string, screenSize: { width: number; height: number }) =>
    ipcRenderer.invoke("export:start", id, screenSize),
  pickBackground: (id: string): Promise<string | undefined> => ipcRenderer.invoke("bg:pick", id),
  saveProject: (id: string, edit: unknown): Promise<string | undefined> => ipcRenderer.invoke("project:save", id, edit),
  loadProject: (id: string) => ipcRenderer.invoke("project:load", id),
  cancelExport: (): Promise<void> => ipcRenderer.invoke("export:cancel"),
  revealExport: (): Promise<void> => ipcRenderer.invoke("export:reveal"),
  minimizeWindow: (): Promise<void> => ipcRenderer.invoke("win:minimize"),
  toggleMaximizeWindow: (): Promise<boolean> => ipcRenderer.invoke("win:toggleMaximize"),
  isWindowMaximized: (): Promise<boolean> => ipcRenderer.invoke("win:isMaximized"),
  closeWindow: (): Promise<void> => ipcRenderer.invoke("win:close"),
  togglePinWindow: (): Promise<boolean> => ipcRenderer.invoke("win:togglePin"),
  onWindowMaximized: (callback: (maximized: boolean) => void): (() => void) => {
    const listener = (_event: unknown, value: boolean) => callback(value);
    ipcRenderer.on("win:maximized", listener);
    return () => ipcRenderer.removeListener("win:maximized", listener);
  },
  openRecordingsFolder: (): Promise<void> => ipcRenderer.invoke("app:openRecordingsFolder"),
  ensureThumbnail: (id: string): Promise<boolean> => ipcRenderer.invoke("lib:thumbnail", id),
  onExportProgress: (callback: (fraction: number) => void): (() => void) => {
    const listener = (_event: unknown, fraction: number) => callback(fraction);
    ipcRenderer.on("export:progress", listener);
    return () => ipcRenderer.removeListener("export:progress", listener);
  },
});
