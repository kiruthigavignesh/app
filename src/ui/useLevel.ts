import { useEffect, useState } from "react";
import { createSilenceWatch, levelFromTimeDomain } from "../recorder/levels";

export interface LevelReading {
  /** 0..1 current loudness. */
  level: number;
  /** True when nothing audible has been heard for a few seconds. */
  silent: boolean;
}

/** Reads the loudness of an audio stream about 20 times a second. */
export const useLevel = (stream: MediaStream | undefined): LevelReading => {
  const [reading, setReading] = useState<LevelReading>({ level: 0, silent: false });

  useEffect(() => {
    if (!stream || stream.getAudioTracks().length === 0) {
      setReading({ level: 0, silent: false });
      return;
    }
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const watch = createSilenceWatch({ windowMs: 3000, threshold: 0.003 });

    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      const level = levelFromTimeDomain(data);
      setReading({ level, silent: watch.update(level, performance.now()) });
    }, 50);

    return () => {
      window.clearInterval(timer);
      void context.close();
    };
  }, [stream]);

  return reading;
};
