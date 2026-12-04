import { buildManifest, type ProjectManifest, type RawTrack, type TrackName } from "./manifest";
import type { RecorderApi } from "../env";
import { FEATURES } from "../features";

export interface SessionOptions {
  title: string;
  presenter: boolean;
  systemAudio: boolean;
  cameraDeviceId?: string;
  micDeviceId?: string;
}

export interface ActiveSession {
  id: string;
  /** Live streams, so the UI can show level meters while recording. */
  micStream?: MediaStream;
  systemStream?: MediaStream;
  pause(): void;
  resume(): void;
  /** Recorded time so far in ms, excluding paused time. */
  elapsedMs(): number;
  stop(): Promise<ProjectManifest>;
}

const pickMime = (candidates: string[]): string => candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";

const newId = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `rec-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
};

interface TrackRecorder {
  name: TrackName;
  recorder: MediaRecorder;
  raw: RawTrack;
  writes: Promise<void>;
  stopped: Promise<void>;
}

/**
 * Starts up to three independent recorders: screen (video), presenter (camera + mic), system (loopback audio).
 * Camera/mic/system failures are non-fatal: the failing track is skipped and a warning is recorded.
 */
export const startSession = async (api: RecorderApi, options: SessionOptions): Promise<ActiveSession> => {
  const id = newId();
  const startedAt = new Date().toISOString();
  const warnings: string[] = [];
  const toStop: MediaStream[] = [];

  // getDisplayMedia returns video + loopback audio together; split them so each can be its own file.
  const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: options.systemAudio });
  toStop.push(display);
  const screenStream = new MediaStream(display.getVideoTracks());
  const systemTracks = display.getAudioTracks();
  const systemStream = systemTracks.length > 0 ? new MediaStream(systemTracks) : undefined;
  if (options.systemAudio && !systemStream) warnings.push("System audio was requested but no loopback audio was provided.");

  let presenterStream: MediaStream | undefined;
  if (options.presenter) {
    const videoConstraint: MediaTrackConstraints | boolean = options.cameraDeviceId
      ? { deviceId: { exact: options.cameraDeviceId } }
      : true;
    const audioConstraint: MediaTrackConstraints = options.micDeviceId ? { deviceId: { exact: options.micDeviceId } } : {};
    try {
      presenterStream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: FEATURES.mic ? audioConstraint : false,
      });
    } catch (cause) {
      if (!FEATURES.mic) {
        warnings.push(`Camera unavailable (${String(cause)}); no presenter track.`);
      } else {
        warnings.push(`Camera unavailable (${String(cause)}); trying microphone only.`);
        try {
          presenterStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
        } catch (cause2) {
          warnings.push(`Microphone unavailable (${String(cause2)}); no presenter track.`);
        }
      }
    }
    if (presenterStream) toStop.push(presenterStream);
  }

  await api.begin(id);

  const makeTrack = (name: TrackName, stream: MediaStream, mime: string): TrackRecorder => {
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const raw: RawTrack = { file: `${name}.webm`, mimeType: recorder.mimeType, firstStartMs: 0, chunks: 0, bytes: 0 };
    const track: TrackRecorder = { name, recorder, raw, writes: Promise.resolve(), stopped: Promise.resolve() };
    recorder.onstart = () => {
      raw.firstStartMs = performance.now();
    };
    recorder.ondataavailable = (event) => {
      if (event.data.size === 0) return;
      // Chain writes so chunks hit disk in order; a crash then loses only the unwritten tail.
      track.writes = track.writes.then(async () => {
        const buffer = await event.data.arrayBuffer();
        await api.writeChunk(id, name, buffer);
        raw.chunks += 1;
        raw.bytes += buffer.byteLength;
      });
    };
    track.stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    return track;
  };

  const videoMime = pickMime(["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]);
  const audioMime = pickMime(["audio/webm;codecs=opus", "audio/webm"]);

  const recorders: TrackRecorder[] = [makeTrack("screen", screenStream, videoMime)];
  if (presenterStream) {
    const hasVideo = presenterStream.getVideoTracks().length > 0;
    recorders.push(makeTrack("presenter", presenterStream, hasVideo ? videoMime : audioMime));
  }
  if (systemStream) recorders.push(makeTrack("system", systemStream, audioMime));

  const t0 = performance.now();
  for (const r of recorders) r.recorder.start(1000); // 1 s chunks

  const micTracks = presenterStream?.getAudioTracks() ?? [];
  let pausedAt: number | undefined;
  let pausedTotal = 0;
  const elapsedMs = () => Math.round((pausedAt ?? performance.now()) - t0 - pausedTotal);
  return {
    id,
    micStream: micTracks.length > 0 ? new MediaStream(micTracks) : undefined,
    systemStream,
    elapsedMs,
    pause() {
      if (pausedAt !== undefined) return;
      pausedAt = performance.now();
      for (const r of recorders) if (r.recorder.state === "recording") r.recorder.pause();
    },
    resume() {
      if (pausedAt === undefined) return;
      pausedTotal += performance.now() - pausedAt;
      pausedAt = undefined;
      for (const r of recorders) if (r.recorder.state === "paused") r.recorder.resume();
    },
    async stop() {
      const wallDurationMs = elapsedMs();
      for (const r of recorders) if (r.recorder.state !== "inactive") r.recorder.stop();
      await Promise.all(recorders.map((r) => r.stopped));
      await Promise.all(recorders.map((r) => r.writes));
      for (const s of toStop) for (const t of s.getTracks()) t.stop();

      const tracks: Partial<Record<TrackName, RawTrack>> = {};
      for (const r of recorders) tracks[r.name] = r.raw;
      const manifest = buildManifest({ id, title: options.title, startedAt, wallDurationMs, tracks, warnings });
      await api.finish(id, JSON.stringify(manifest, null, 2));
      return manifest;
    },
  };
};
