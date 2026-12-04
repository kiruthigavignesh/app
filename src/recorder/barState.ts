/** What the recording page reports to the floating control bar. */
export type RecPhase = "idle" | "countdown" | "starting" | "recording" | "paused" | "saving";

export interface RecState {
  phase: RecPhase;
  /** Recorded time so far in ms (paused time excluded), measured when the state was sent. */
  elapsedMs: number;
  /** Seconds left in the start countdown, while phase is "countdown". */
  countdown?: number;
  /** Set when a recording could not start. */
  error?: string;
}

/** Choices made on the floating recorder bar. */
export interface BarOptions {
  systemAudio: boolean;
  camera: boolean;
  countdown: boolean;
  sourceId: string;
}

export type BarControl = "pause" | "resume" | "stop" | "abort";

export const BAR_CONTROLS: readonly BarControl[] = ["pause", "resume", "stop", "abort"];
export const REC_PHASES: readonly RecPhase[] = ["idle", "countdown", "starting", "recording", "paused", "saving"];

export const idleState = (): RecState => ({ phase: "idle", elapsedMs: 0 });

/** Checks a value that came over IPC and returns a safe RecState (anything odd becomes idle). */
export const sanitizeRecState = (input: unknown): RecState => {
  if (typeof input !== "object" || input === null) return idleState();
  const r = input as Record<string, unknown>;
  const phase = REC_PHASES.find((p) => p === r.phase) ?? "idle";
  const elapsedMs = typeof r.elapsedMs === "number" && Number.isFinite(r.elapsedMs) ? Math.max(0, r.elapsedMs) : 0;
  const state: RecState = { phase, elapsedMs };
  if (typeof r.countdown === "number" && Number.isFinite(r.countdown)) state.countdown = Math.max(0, Math.round(r.countdown));
  if (typeof r.error === "string") state.error = r.error.slice(0, 300);
  return state;
};

export const sanitizeBarOptions = (input: unknown): BarOptions => {
  const r = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  return {
    systemAudio: r.systemAudio !== false,
    camera: r.camera !== false,
    countdown: r.countdown !== false,
    sourceId: typeof r.sourceId === "string" ? r.sourceId.slice(0, 200) : "",
  };
};

export const sanitizeBarControl = (input: unknown): BarControl | undefined => BAR_CONTROLS.find((c) => c === input);

/** `mm:ss:ff` (ff = hundredths of a second), like ShareX's recording timer. */
export const formatTimer = (ms: number): string => {
  const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms)) : 0;
  const minutes = Math.floor(total / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const hundredths = Math.floor((total % 1000) / 10);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(minutes)}:${p(seconds)}:${p(hundredths)}`;
};

/** The timer value now, given a state that was sent `sentAgoMs` ago: it keeps counting only while recording. */
export const elapsedAt = (state: RecState, sentAgoMs: number): number =>
  state.phase === "recording" ? state.elapsedMs + Math.max(0, sentAgoMs) : state.elapsedMs;
