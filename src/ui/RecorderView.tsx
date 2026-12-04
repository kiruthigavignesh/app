import { useEffect, useRef, useState } from "react";
import type { SourceChoice } from "../env";
import { FEATURES } from "../features";
import { formatDuration } from "../library/recording";
import type { BarControl, BarOptions } from "../recorder/barState";
import type { ProjectManifest } from "../recorder/manifest";
import { startSession, type ActiveSession } from "../recorder/session";
import { LevelMeter } from "./LevelMeter";
import { useDevicePreview } from "./useDevicePreview";

type Status = "idle" | "countdown" | "starting" | "recording" | "paused" | "saving";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type RecCommand = { type: "start"; options: BarOptions } | { type: BarControl };

declare global {
  interface Window {
    /** Called by the main process when the floating bars press Record / Pause / Stop / Abort. */
    __recCommand?: (command: RecCommand) => void;
  }
}

export const RecorderView = ({ onSaved, onError }: { onSaved: (kind: "saved" | "discarded") => void; onError?: () => void }) => {
  const [status, setStatus] = useState<Status>("idle");
  const [title, setTitle] = useState("My lesson");
  const [camera, setCamera] = useState(true);
  const [systemAudio, setSystemAudio] = useState(true);
  const [countdownOn, setCountdownOn] = useState(true);
  const [countdown, setCountdown] = useState<number>();
  const [cameraId, setCameraId] = useState("");
  const [micId, setMicId] = useState("");
  const [sources, setSources] = useState<SourceChoice[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [sourcesError, setSourcesError] = useState<string>();
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<ProjectManifest>();
  const [session, setSession] = useState<ActiveSession>();
  const [elapsed, setElapsed] = useState(0);
  const active = useRef<ActiveSession | undefined>(undefined);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cancelCountdown = useRef(false);
  const latest = useRef<{ start: (o?: Partial<BarOptions>) => Promise<void>; togglePause: () => void; stop: () => Promise<void>; abort: () => Promise<void>; status: Status } | undefined>(undefined);

  // Live camera preview only while idle; released before recording so the recorder can open the camera.
  const preview = useDevicePreview(camera && status === "idle", cameraId, micId);
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = preview.stream ?? null;
  }, [preview.stream]);

  const loadSources = async () => {
    try {
      const list = await window.recorderApi.listSources();
      setSources(list);
      setSourcesError(undefined);
      setSourceId((current) => (list.some((s) => s.id === current) ? current : (list.find((s) => s.id.startsWith("screen:")) ?? list[0])?.id ?? ""));
    } catch (cause) {
      setSourcesError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  useEffect(() => {
    void loadSources();
  }, []);

  useEffect(() => {
    if (status !== "recording" && status !== "paused") return;
    const timer = window.setInterval(() => setElapsed(active.current?.elapsedMs() ?? 0), 250);
    return () => window.clearInterval(timer);
  }, [status]);

  /** `over` carries the choices made on the floating recorder bar; without it the page's own options are used. */
  const start = async (over?: Partial<BarOptions>) => {
    setError(undefined);
    setResult(undefined);
    cancelCountdown.current = false;
    const useCamera = over?.camera ?? camera;
    const useSystem = over?.systemAudio ?? systemAudio;
    const useCountdown = over?.countdown ?? countdownOn;
    const useSource = over?.sourceId || sourceId;
    try {
      if (useCountdown) {
        setStatus("countdown");
        for (let n = 3; n >= 1; n--) {
          setCountdown(n);
          await sleep(1000);
          if (cancelCountdown.current) {
            setCountdown(undefined);
            setStatus("idle");
            return;
          }
        }
        setCountdown(undefined);
      }
      setStatus("starting");
      await sleep(300); // let the preview release the camera
      await window.recorderApi.selectSource(useSource);
      const s = await startSession(window.recorderApi, {
        title: title.trim() || "Untitled",
        presenter: useCamera,
        systemAudio: useSystem,
        cameraDeviceId: cameraId || undefined,
        micDeviceId: micId || undefined,
      });
      active.current = s;
      setSession(s);
      setElapsed(0);
      setStatus("recording");
    } catch (cause) {
      setCountdown(undefined);
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      setStatus("idle");
      window.recorderApi.reportRecState({ phase: "idle", elapsedMs: 0, error: message });
      onError?.();
    }
  };

  const togglePause = () => {
    const s = active.current;
    if (!s) return;
    if (status === "recording") {
      s.pause();
      setStatus("paused");
    } else if (status === "paused") {
      s.resume();
      setStatus("recording");
    }
  };

  const stop = async () => {
    const s = active.current;
    if (!s) return;
    setStatus("saving");
    try {
      setResult(await s.stop());
      onSaved("saved");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      active.current = undefined;
      setSession(undefined);
      setStatus("idle");
    }
  };

  /** Abort: stop the recording and throw it away (it goes to the Recycle Bin). */
  const abort = async () => {
    if (status === "countdown") {
      cancelCountdown.current = true;
      return;
    }
    const s = active.current;
    if (!s) return;
    setStatus("saving");
    try {
      const saved = await s.stop();
      await window.recorderApi.discardRecording(saved.id);
      setResult(undefined);
      onSaved("discarded");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      active.current = undefined;
      setSession(undefined);
      setStatus("idle");
    }
  };

  latest.current = { start, togglePause, stop, abort, status };
  useEffect(() => {
    window.__recCommand = (command) => {
      const l = latest.current;
      if (!l) return;
      if (command.type === "start") void l.start(command.options);
      else if (command.type === "pause" && l.status === "recording") l.togglePause();
      else if (command.type === "resume" && l.status === "paused") l.togglePause();
      else if (command.type === "stop") void l.stop();
      else if (command.type === "abort") void l.abort();
    };
    return () => {
      window.__recCommand = undefined;
    };
  }, []);

  // Tell the floating control bar what is happening (and the time, once a second while recording).
  useEffect(() => {
    const send = () => window.recorderApi.reportRecState({ phase: status, elapsedMs: active.current?.elapsedMs() ?? 0, ...(countdown !== undefined && { countdown }) });
    send();
    if (status !== "recording") return;
    const timer = window.setInterval(send, 1000);
    return () => window.clearInterval(timer);
  }, [status, countdown]);

  const busy = status !== "idle";
  const live = status === "recording" || status === "paused";

  return (
    <div>
      <section className="card">
        <h2>What to record</h2>
        <div className="sources">
          {sources.map((s) => (
            <button
              key={s.id}
              className={`source${s.id === sourceId ? " selected" : ""}`}
              onClick={() => setSourceId(s.id)}
              disabled={busy}
              title={s.name}
            >
              <img src={s.thumbnail} alt="" />
              <span>{s.id.startsWith("screen:") ? `🖥 ${s.name}` : s.name}</span>
            </button>
          ))}
        </div>
        {sourcesError && <p role="alert" className="error">Could not list screens: {sourcesError}</p>}
        <button onClick={() => void loadSources()} disabled={busy}>Refresh list</button>
      </section>

      <section className="card">
        <h2>Options</h2>
        <label>Title <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} /></label>
        <div><label><input type="checkbox" checked={systemAudio} onChange={(e) => setSystemAudio(e.target.checked)} disabled={busy} /> System sound</label></div>
        <div><label><input type="checkbox" checked={camera} onChange={(e) => setCamera(e.target.checked)} disabled={busy} /> Camera</label></div>
        <div><label><input type="checkbox" checked={countdownOn} onChange={(e) => setCountdownOn(e.target.checked)} disabled={busy} /> 3-second countdown</label></div>

        {camera && (
          <div style={{ marginTop: 8 }}>
            <label>
              Camera{" "}
              <select value={cameraId} onChange={(e) => setCameraId(e.target.value)} disabled={busy}>
                <option value="">Default</option>
                {preview.cameras.map((c) => <option key={c.deviceId} value={c.deviceId}>{c.label}</option>)}
              </select>
            </label>
            {FEATURES.mic && (
              <label style={{ marginLeft: 12 }}>
                Microphone{" "}
                <select value={micId} onChange={(e) => setMicId(e.target.value)} disabled={busy}>
                  <option value="">Default</option>
                  {preview.mics.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label}</option>)}
                </select>
              </label>
            )}
            {status === "idle" && (
              <div>
                <video ref={videoRef} autoPlay muted playsInline className="preview" />
                {preview.error && <p role="alert" className="error">Camera problem: {preview.error}</p>}
                {FEATURES.mic && <LevelMeter label="Microphone level (speak now)" stream={preview.stream} silentHint="Check the microphone choice and Windows Settings > Sound > Input." />}
              </div>
            )}
          </div>
        )}
      </section>

      {live && systemAudio && (
        <LevelMeter label="System sound level" stream={session?.systemStream} silentHint="Nothing is playing on this computer (play a video to test)." />
      )}
      {live && FEATURES.mic && <LevelMeter label="Microphone level" stream={session?.micStream} silentHint="Your microphone is not picking up sound." />}

      <section className="card controls">
        {status === "countdown" && <div className="countdown">{countdown}</div>}
        {live && <div className="timer" aria-live="off">{status === "paused" ? "⏸ " : "● "}{formatDuration(elapsed)}</div>}
        <button className="primary" onClick={() => void start()} disabled={busy || !sourceId}>Start recording</button>{" "}
        <button onClick={togglePause} disabled={!live}>{status === "paused" ? "Resume" : "Pause"}</button>{" "}
        <button onClick={() => void stop()} disabled={!live}>Stop</button>{" "}
        <span className="status">{status === "saving" ? "Saving…" : status === "starting" ? "Starting…" : ""}</span>
        {error && <p role="alert" className="error">Error: {error}</p>}
      </section>

      {result && (
        <section className="card">
          <h2>Saved: {result.title}</h2>
          <p>
            Length {formatDuration(result.wallDurationMs)}{" "}
            <button onClick={() => void window.recorderApi.reveal(result.id)}>Show files</button>
          </p>
          {result.warnings.map((w) => <p key={w} className="warn">Warning: {w}</p>)}
        </section>
      )}
    </div>
  );
};
