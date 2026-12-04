import { useEffect, useState } from "react";
import { loadPrefs, savePrefs, type RecordingPrefs } from "../recorder/barPrefs";
import type { SettingsInfo } from "../settings";
import { Icon } from "./shell/Icon";
import { APP_NAME, APP_VERSION } from "./shell/TitleBar";
import type { Theme } from "./shell/useTheme";
import type { ToastKind } from "./Toasts";
import "./settings.css";

type Section = "general" | "recording" | "storage" | "about";
const NAV: { id: Section; label: string; icon: string }[] = [
  { id: "general", label: "General", icon: "settings" },
  { id: "recording", label: "Recording", icon: "video" },
  { id: "storage", label: "Storage", icon: "folder_open" },
  { id: "about", label: "About", icon: "info" },
];

interface Props {
  theme: Theme;
  onSetTheme: (theme: Theme) => void;
  notify: (message: string, kind?: ToastKind) => void;
  onBack: () => void;
  /** The recordings folder changed, so lists must be read again. */
  onFolderChanged: () => void;
}

/** Application settings, laid out like ShareX's: a 220 px list of sections on the left and cards on the right. */
export const SettingsView = ({ theme, onSetTheme, notify, onBack, onFolderChanged }: Props) => {
  const [section, setSection] = useState<Section>("general");
  const [prefs, setPrefs] = useState<RecordingPrefs>(loadPrefs);
  const [info, setInfo] = useState<SettingsInfo>();

  useEffect(() => savePrefs(prefs), [prefs]);
  useEffect(() => {
    window.recorderApi.getSettings().then(setInfo, () => undefined);
  }, []);

  const toggle = (key: keyof RecordingPrefs) => setPrefs((p) => ({ ...p, [key]: !p[key] }));
  const switchRow = (key: keyof RecordingPrefs, label: string, hint: string) => (
    <label className="set-row">
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <input type="checkbox" role="switch" checked={prefs[key]} onChange={() => toggle(key)} />
    </label>
  );

  const run = async (action: () => Promise<SettingsInfo>, message: string, previous?: string) => {
    try {
      const before = previous ?? info?.root;
      const next = await action();
      setInfo(next);
      if (next.root !== before && next.screenshotsRoot !== before) {
        notify(message, "ok");
        onFolderChanged();
      }
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

  return (
    <div className="set">
      <nav className="set-nav" aria-label="Settings sections">
        <button className="set-back" onClick={onBack}><Icon name="arrow_left" size={14} /> Main window</button>
        {NAV.map((n) => (
          <button key={n.id} className={`set-nav-item${section === n.id ? " active" : ""}`} onClick={() => setSection(n.id)} aria-current={section === n.id}>
            <Icon name={n.icon} size={17} /> {n.label}
          </button>
        ))}
      </nav>

      <div className="set-body">
        <h1 className="set-title">{NAV.find((n) => n.id === section)?.label}</h1>

        {section === "general" && (
          <section className="set-card">
            <h2>Appearance</h2>
            <div className="set-row">
              <span><strong>Theme</strong><small>Dark is the default.</small></span>
              <div className="set-seg" role="group" aria-label="Theme">
                {(["dark", "light"] as const).map((t) => (
                  <button key={t} className={theme === t ? "on" : ""} onClick={() => onSetTheme(t)} aria-pressed={theme === t}>
                    <Icon name={t === "dark" ? "moon" : "sun"} size={15} /> {t === "dark" ? "Dark" : "Light"}
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {section === "recording" && (
          <section className="set-card">
            <h2>Recorder bar defaults</h2>
            {switchRow("systemAudio", "Record system sound", "Everything playing on this computer, as its own track.")}
            {switchRow("camera", "Record camera", "Your face as its own track, so you can place it in the editor.")}
            {switchRow("countdown", "3-second start delay", "Time to get ready after pressing Record.")}
            <p className="set-note">These are the starting choices on the floating recorder bar; you can still change them there each time.</p>
          </section>
        )}

        {section === "storage" && (
          <section className="set-card">
            <h2>Recordings folder</h2>
            <div className="set-path" title={info?.root}>{info?.root ?? "..."}</div>
            <div className="set-actions">
              <button onClick={() => void window.recorderApi.openRecordingsFolder().catch((c: unknown) => notify(String(c), "error"))}>
                <Icon name="folder_open" size={16} /> Open
              </button>
              <button onClick={() => void run(() => window.recorderApi.chooseFolder("recordings"), "New recordings will be saved in the chosen folder")}>
                <Icon name="folder_search" size={16} /> Change...
              </button>
              <button disabled={!info?.custom} onClick={() => void run(() => window.recorderApi.resetFolder("recordings"), "Back to the default recordings folder")}>
                <Icon name="rotate_ccw" size={16} /> Use default
              </button>
            </div>
            <p className="set-note">
              Recordings that are already saved stay where they are and only the ones in the current folder show in History.
              To move old ones, copy their folders into the new location.
            </p>
            {info?.custom && <p className="set-note">Default folder: {info.defaultRoot}</p>}
          </section>
        )}

        {section === "storage" && (
          <section className="set-card">
            <h2>Screenshots folder</h2>
            <div className="set-path" title={info?.screenshotsRoot}>{info?.screenshotsRoot ?? "..."}</div>
            <div className="set-actions">
              <button onClick={() => void window.recorderApi.openRecordingsFolder().then(() => undefined).catch(() => undefined)} hidden aria-hidden="true" />
              <button onClick={() => void run(() => window.recorderApi.chooseFolder("screenshots"), "New screenshots will be saved in the chosen folder", info?.screenshotsRoot)}>
                <Icon name="folder_search" size={16} /> Change...
              </button>
              <button disabled={!info?.screenshotsCustom} onClick={() => void run(() => window.recorderApi.resetFolder("screenshots"), "Back to the default screenshots folder", info?.screenshotsRoot)}>
                <Icon name="rotate_ccw" size={16} /> Use default
              </button>
            </div>
          </section>
        )}

        {section === "about" && (
          <section className="set-card">
            <h2>{APP_NAME}</h2>
            <p>Version {APP_VERSION}</p>
            <p className="set-note">
              Records your screen, camera and system sound as separate tracks, then lets you edit and export them. The look follows the ShareX desktop
              app; no ShareX code is used.
            </p>
          </section>
        )}
      </div>
    </div>
  );
};
