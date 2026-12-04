import { useEffect, useRef, useState } from "react";
import { elapsedAt, formatTimer, idleState, type RecState } from "../../recorder/barState";
import { Icon } from "../shell/Icon";
import "./bars.css";

/** The floating bar shown while recording: the timer plus Pause / Resume, Stop and Abort. */
export const ControlBar = () => {
  const [state, setState] = useState<RecState>(idleState);
  const [now, setNow] = useState(0);
  const sentAt = useRef(performance.now());

  useEffect(() => {
    const apply = (s: RecState) => {
      sentAt.current = performance.now();
      setState(s);
    };
    void window.recorderApi.getRecState().then(apply);
    return window.recorderApi.onRecState(apply);
  }, []);

  // Redraw ~30 times a second while counting so the hundredths move.
  useEffect(() => {
    if (state.phase !== "recording") return;
    const timer = window.setInterval(() => setNow(performance.now()), 33);
    return () => window.clearInterval(timer);
  }, [state.phase]);

  const shown = elapsedAt(state, (now || performance.now()) - sentAt.current);
  const control = (action: "pause" | "resume" | "stop" | "abort") => void window.recorderApi.controlRecording(action);
  const { phase } = state;
  const live = phase === "recording" || phase === "paused";

  return (
    <div className="bar control" role="toolbar" aria-label="Recording controls">
      {phase === "countdown" && <span className="bar-count">{state.countdown ?? ""}</span>}
      {phase !== "countdown" && <span className={`bar-dot${phase === "recording" ? " blink" : ""}${phase === "paused" ? " paused" : ""}`} />}
      <span className="bar-timer mono">{formatTimer(shown)}</span>
      <span className="bar-status">
        {phase === "countdown" ? "Starting soon" : phase === "starting" ? "Starting..." : phase === "paused" ? "Paused" : phase === "saving" ? "Saving..." : ""}
      </span>
      <span className="bar-spacer" />
      {live && (
        <button className="bar-icon on" onClick={() => control(phase === "paused" ? "resume" : "pause")} title={phase === "paused" ? "Resume" : "Pause"} aria-label={phase === "paused" ? "Resume" : "Pause"}>
          <Icon name={phase === "paused" ? "play" : "pause"} size={18} />
        </button>
      )}
      {live && (
        <button className="bar-icon stop" onClick={() => control("stop")} title="Stop and save" aria-label="Stop">
          <Icon name="square" size={18} />
        </button>
      )}
      {(live || phase === "countdown") && (
        <button className="bar-icon" onClick={() => control("abort")} title="Abort (throw this recording away)" aria-label="Abort">
          <Icon name="trash_2" size={18} />
        </button>
      )}
    </div>
  );
};
