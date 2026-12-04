import ffmpegStatic from "ffmpeg-static";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rename, rm } from "node:fs/promises";

export const ffmpegPath = (): string => {
  if (!ffmpegStatic) throw new Error("The FFmpeg program was not found (reinstall dependencies with npm install)");
  return ffmpegStatic;
};

const collect = (args: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), args, { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", reject);
    // `ffmpeg -i file` with no output always exits non-zero; we only want the printed info.
    child.on("close", () => resolve(stderr));
  });

export interface MediaInfo {
  durationMs: number | undefined;
  hasVideo: boolean;
  hasAudio: boolean;
}

export const probeMedia = async (file: string): Promise<MediaInfo> => {
  const text = await collect(["-hide_banner", "-i", file]);
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  const durationMs = m ? Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000) : undefined;
  return { durationMs, hasVideo: /Stream #\d+:\d+.*: Video:/.test(text), hasAudio: /Stream #\d+:\d+.*: Audio:/.test(text) };
};

/** Copies the streams into a fresh container so it gets a duration and seek index (MediaRecorder files have neither). */
export const remuxCopy = async (input: string, output: string): Promise<void> => {
  const temp = output.replace(/\.webm$/i, `.${randomBytes(4).toString("hex")}.tmp.webm`);
  await rm(temp, { force: true });
  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath(), ["-hide_banner", "-y", "-i", input, "-c", "copy", temp], { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Could not prepare ${input}: ${stderr.slice(-400)}`))));
  });
  await rename(temp, output);
};

/** Saves one picture from the video as a small JPEG. Tries 1 s in (past any black first frame), then the very start. */
export const makeThumbnail = async (input: string, output: string): Promise<void> => {
  const attempt = (seekSec: number) =>
    new Promise<boolean>((resolve) => {
      const temp = output.replace(/\.jpg$/i, `.${randomBytes(4).toString("hex")}.tmp.jpg`);
      const child = spawn(
        ffmpegPath(),
        ["-hide_banner", "-y", "-ss", String(seekSec), "-i", input, "-frames:v", "1", "-vf", "scale=400:-2", "-q:v", "4", temp],
        { windowsHide: true },
      );
      child.on("error", () => resolve(false));
      child.on("close", (code) => {
        if (code !== 0) return void rm(temp, { force: true }).then(() => resolve(false));
        rename(temp, output).then(
          () => resolve(true),
          () => rm(temp, { force: true }).then(() => resolve(false)),
        );
      });
    });
  if (!(await attempt(1)) && !(await attempt(0))) throw new Error("Could not create a thumbnail");
};

export interface RunningExport {
  done: Promise<void>;
  cancel(): void;
  wasCancelled(): boolean;
}

/** Runs the export command. `onProgress` gets 0..1 based on FFmpeg's own progress report. */
export const runExport = (args: string[], outputDurationMs: number, onProgress: (fraction: number) => void): RunningExport => {
  const child = spawn(ffmpegPath(), args, { windowsHide: true });
  let cancelled = false;
  let stderr = "";
  child.stderr.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));
  child.stdout.on("data", (d: Buffer) => {
    for (const line of d.toString().split(/\r?\n/)) {
      const m = /^out_time_(?:us|ms)=(\d+)/.exec(line); // both are microseconds in FFmpeg's progress output
      if (m && outputDurationMs > 0) onProgress(Math.min(1, Number(m[1]) / 1000 / outputDurationMs));
    }
  });
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(cancelled ? "Export cancelled" : `FFmpeg failed (exit ${code}): ${stderr.slice(-600)}`));
    });
  });
  return {
    done,
    cancel() {
      cancelled = true;
      child.kill();
    },
    wasCancelled: () => cancelled,
  };
};
