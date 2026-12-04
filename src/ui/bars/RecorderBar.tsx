import { useEffect, useState } from "react";
import type { SourceChoice } from "../../env";
import { Icon } from "../shell/Icon";
import { loadPrefs, savePrefs, type RecordingPrefs } from "../../recorder/barPrefs";
import "./bars.css";

/** The small floating bar shown by Capture > Screen recording...: a red Record button and the recording options. */
export const RecorderBar = () => {
  const [opts, setOpts] = useState(loadPrefs);
  const [sources, setSources] = useState<SourceChoice[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState(false);

  useEffect(() => savePrefs(opts), [opts]);

  useEffect(() => {
    window.recorderApi
      .listSources()
      .then((list) => {
        setSources(list);
        setSourceId((list.find((s) => s.id.startsWith("screen:")) ?? list[0])?.id ?? "");
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && void window.recorderApi.closeRecorderBar();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const record = () => {
    setStarting(true);
    window.recorderApi.startFromBar({ ...opts, sourceId }).catch((cause: unknown) => {
      setStarting(false);
      setError(cause instanceof Error ? cause.message : String(cause));
    });
  };
  const toggle = (key: keyof RecordingPrefs) => setOpts((o) => ({ ...o, [key]: !o[key] }));

  return (
    <div className="bar" role="toolbar" aria-label="Screen recording">
      <button className="bar-record" onClick={record} disabled={starting || !sourceId} title="Start recording">
        <span className="bar-dot" /> Record
      </button>
      <span className="bar-sep" />
      <button className={`bar-icon${opts.systemAudio ? " on" : ""}`} onClick={() => toggle("systemAudio")} aria-pressed={opts.systemAudio} title={opts.systemAudio ? "System sound: on" : "System sound: off"} aria-label="System sound">
        <Icon name={opts.systemAudio ? "volume_2" : "volume_x"} size={18} />
      </button>
      <button className={`bar-icon${opts.camera ? " on" : ""}`} onClick={() => toggle("camera")} aria-pressed={opts.camera} title={opts.camera ? "Camera: on" : "Camera: off"} aria-label="Camera">
        <Icon name={opts.camera ? "video" : "video_off"} size={18} />
      </button>
      <button className={`bar-icon${opts.countdown ? " on" : ""}`} onClick={() => toggle("countdown")} aria-pressed={opts.countdown} title={opts.countdown ? "3-second start delay: on" : "Start delay: off"} aria-label="Start delay">
        <Icon name="timer" size={18} />
      </button>
      <select className="bar-source" value={sourceId} onChange={(e) => setSourceId(e.target.value)} aria-label="What to record" title="What to record">
        {sources.map((s) => (
          <option key={s.id} value={s.id}>{s.id.startsWith("screen:") ? `Screen: ${s.name}` : s.name}</option>
        ))}
      </select>
      <span className="bar-spacer" />
      <button className="bar-icon" onClick={() => void window.recorderApi.showMainWindow("record")} title="More options..." aria-label="More options">
        <Icon name="settings" size={18} />
      </button>
      <button className="bar-icon" onClick={() => void window.recorderApi.closeRecorderBar()} title="Close (Esc)" aria-label="Close">
        <Icon name="x" size={18} />
      </button>
      {error && <span className="bar-error" role="alert" title={error}>!</span>}
    </div>
  );
};
