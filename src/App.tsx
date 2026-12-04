import { useEffect, useState } from "react";
import type { ProjectManifest } from "./recorder/manifest";
import { EditorView } from "./ui/EditorView";
import { HomeView } from "./ui/HomeView";
import { LibraryView } from "./ui/LibraryView";
import { RecorderView } from "./ui/RecorderView";
import { Icon } from "./ui/shell/Icon";
import { buildAfterCaptureMenu, buildCaptureMenu, type ActionId, type MenuEntry } from "./ui/shell/menuData";
import { Sidebar } from "./ui/shell/Sidebar";
import { ImageHistoryView } from "./ui/ImageHistoryView";
import { APP_NAME, APP_VERSION, TitleBar } from "./ui/shell/TitleBar";
import type { CaptureRequest } from "../electron/capture";
import type { CaptureSettings } from "./settings";
import { useTheme } from "./ui/shell/useTheme";
import { SettingsView } from "./ui/SettingsView";
import { ToastHost, useToasts } from "./ui/Toasts";

type View = "home" | "record" | "history" | "edit" | "settings" | "images";

const PAGE_TITLES: Record<Exclude<View, "home">, { title: string; icon: string }> = {
  record: { title: "Screen recording", icon: "video" },
  history: { title: "History", icon: "history" },
  edit: { title: "Edit video", icon: "scissors" },
  settings: { title: "Application settings", icon: "settings" },
  images: { title: "Image history", icon: "images" },
};

export const App = () => {
  const { theme, toggle } = useTheme();
  const { toasts, notify, dismiss } = useToasts();
  const [view, setView] = useState<View>("home");
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState<ProjectManifest>();
  const [aboutOpen, setAboutOpen] = useState(false);

  // The floating recorder bar's "More options" button opens the full Record page.
  useEffect(() => window.recorderApi.onNavigate((page) => page === "record" && setView("record")), []);

  const openEditor = (m: ProjectManifest) => {
    setEditing(m);
    setView("edit");
  };
  const closeEditor = () => {
    setEditing(undefined);
    setView("home");
    setReloadKey((k) => k + 1);
  };

  /** Takes a screenshot and tells the user what happened. */
  const takeScreenshot = async (request: CaptureRequest) => {
    try {
      const result = await window.recorderApi.capture(request);
      if (result.status === "canceled") return;
      if (result.status === "error") return notify(result.message, "error");
      setReloadKey((k) => k + 1);
      if (!result.path && !result.copied) {
        notify("Nothing was saved or copied. Turn on \"Save image to file\" or \"Copy image to clipboard\" under After capture tasks.", "info");
      } else {
        const file = result.path?.split(/[\\/]/).pop();
        notify([file ? `Screenshot saved: ${file}` : "Screenshot taken", result.copied ? "copied to the clipboard" : ""].filter(Boolean).join(", "));
      }
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

  const changeCapture = async (patch: Partial<Omit<CaptureSettings, "lastRegion">>) => {
    try {
      await window.recorderApi.setCaptureSettings(patch);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

  /** Menus that depend on live data (monitors, windows) or on the saved choices (check marks). */
  const resolveMenu = async (label: string): Promise<MenuEntry[] | undefined> => {
    if (label === "Capture") {
      const [displays, windows, info] = await Promise.all([window.recorderApi.captureDisplays(), window.recorderApi.captureWindows(), window.recorderApi.getSettings()]);
      return buildCaptureMenu({ displays, windows, capture: info.capture });
    }
    if (label === "After capture tasks") return buildAfterCaptureMenu((await window.recorderApi.getSettings()).capture);
    return undefined;
  };

  const onAction = (id: ActionId) => {
    if (id === "capture:fullscreen") return void takeScreenshot({ mode: "fullscreen" });
    if (id === "capture:region") return void takeScreenshot({ mode: "region" });
    if (id === "capture:last") return void takeScreenshot({ mode: "lastRegion" });
    if (id.startsWith("monitor:")) return void takeScreenshot({ mode: "monitor", displayId: Number(id.slice(8)) });
    if (id.startsWith("window:")) return void takeScreenshot({ mode: "window", sourceId: id.slice(7) });
    if (id.startsWith("delay:")) return void changeCapture({ delaySec: Number(id.slice(6)) });
    if (id === "imageHistory") return setView("images");
    if (id === "opt:cursor" || id.startsWith("ac:")) {
      const key = ({ "opt:cursor": "showCursor", "ac:copy": "copyToClipboard", "ac:save": "saveToFile", "ac:folder": "showInFolder", "ac:copyPath": "copyPath" } as const)[id as "opt:cursor"];
      return void window.recorderApi.getSettings().then((info) => changeCapture({ [key]: !info.capture[key] }));
    }
    if (id === "record") void window.recorderApi.openRecorderBar().catch(() => undefined);
    else if (id === "recordPage") setView("record");
    else if (id === "settings") setView("settings");
    else if (id === "history") setView("history");
    else if (id === "openFolder") void window.recorderApi.openRecordingsFolder().catch(() => undefined);
    else if (id === "about") setAboutOpen(true);
  };

  const onDeleted = (count: number) => {
    setReloadKey((k) => k + 1);
    notify(count === 1 ? "Recording moved to the Recycle Bin" : `${count} recordings moved to the Recycle Bin`, "ok");
  };

  const page = view === "home" || view === "edit" || view === "history" || view === "settings" || view === "images" ? undefined : PAGE_TITLES[view];

  return (
    <div className="frame">
      <TitleBar theme={theme} onToggleTheme={toggle} maximized={false} />
      <div className="body">
        {view !== "edit" && <Sidebar onAction={onAction} resolveMenu={resolveMenu} />}
        <main className="content">
          {page && (
            <div className="page" style={{ marginBottom: 0 }}>
              <div className="page-title">
                <Icon name={page.icon} size={22} className="accent-icon" />
                <h1>{page.title}</h1>
                <button className="back compact" onClick={() => setView("home")}>
                  <Icon name="arrow_left" size={14} /> Main window
                </button>
              </div>
            </div>
          )}
          {/* Home, Record and History stay mounted so a recording in progress is never lost by switching views. */}
          <div hidden={view !== "home"} style={{ minHeight: "100%" }}>
            <HomeView reloadKey={reloadKey} onEdit={openEditor} onStartRecording={() => void window.recorderApi.openRecorderBar().catch(() => undefined)} onDeleted={onDeleted} />
          </div>
          <div className="page" hidden={view !== "record"} style={{ marginTop: 0 }}>
            <RecorderView
              onSaved={(kind) => {
                setReloadKey((k) => k + 1);
                notify(kind === "saved" ? "Recording saved" : "Recording thrown away (it is in the Recycle Bin)", kind === "saved" ? "ok" : "info");
              }}
              onError={() => setView("record")}
            />
          </div>
          <div hidden={view !== "history"} style={{ height: "100%" }}>
            <LibraryView reloadKey={reloadKey} onEdit={openEditor} onDeleted={onDeleted} onBack={() => setView("home")} />
          </div>
          {view === "images" && (
            <div style={{ height: "100%" }}>
              <ImageHistoryView reloadKey={reloadKey} notify={notify} onBack={() => setView("home")} />
            </div>
          )}
          {view === "settings" && (
            <div style={{ height: "100%" }}>
              <SettingsView theme={theme} onSetTheme={(t) => t !== theme && toggle()} notify={notify} onBack={() => setView("home")} onFolderChanged={() => setReloadKey((k) => k + 1)} />
            </div>
          )}
          {editing && view === "edit" && (
            <div style={{ height: "100%" }}>
              <EditorView key={editing.id} manifest={editing} onClose={closeEditor} />
            </div>
          )}
        </main>
      </div>

      <ToastHost toasts={toasts} onDismiss={dismiss} />
      {aboutOpen && (
        <div className="scrim" onClick={() => setAboutOpen(false)}>
          <div className="dialog" role="dialog" aria-label="About" onClick={(e) => e.stopPropagation()}>
            <h2>{APP_NAME} {APP_VERSION}</h2>
            <p style={{ fontWeight: 400 }}>
              Record your screen, camera and system sound as separate tracks, then edit and export them. The layout is modeled on the ShareX
              desktop app. This app contains no ShareX code.
            </p>
            <div className="dialog-footer">
              <button className="primary" onClick={() => setAboutOpen(false)}>OK</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
