/** Loudness 0..1 (RMS) from an AnalyserNode time-domain byte buffer, where 128 is silence. */
export const levelFromTimeDomain = (data: Uint8Array): number => {
  if (data.length === 0) return 0;
  let sum = 0;
  for (const byte of data) {
    const v = (byte - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / data.length);
};

export interface SilenceWatchOptions {
  /** How long with no sound before we call it silent. */
  windowMs: number;
  /** Levels below this count as no sound. */
  threshold: number;
}

/** Feed it levels over time; returns true once there has been no sound for `windowMs`. */
export const createSilenceWatch = ({ windowMs, threshold }: SilenceWatchOptions) => {
  let quietSince: number | undefined;
  return {
    update(level: number, nowMs: number): boolean {
      if (level >= threshold || quietSince === undefined) quietSince = nowMs;
      return nowMs - quietSince >= windowMs;
    },
  };
};
