import { useEffect, useState } from "react";
import { FEATURES } from "../features";

export interface DeviceChoice {
  deviceId: string;
  label: string;
}

export interface DevicePreview {
  stream: MediaStream | undefined;
  cameras: DeviceChoice[];
  mics: DeviceChoice[];
  error: string | undefined;
}

/**
 * Opens the chosen camera (and the microphone, if that feature is on) for a live preview while `enabled`.
 * Release it (enabled = false) before recording so the real recorder can open the devices.
 */
export const useDevicePreview = (enabled: boolean, cameraId: string, micId: string): DevicePreview => {
  const [stream, setStream] = useState<MediaStream>();
  const [cameras, setCameras] = useState<DeviceChoice[]>([]);
  const [mics, setMics] = useState<DeviceChoice[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!enabled) {
      setStream(undefined);
      return;
    }
    let cancelled = false;
    let opened: MediaStream | undefined;

    const open = async () => {
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          video: cameraId ? { deviceId: { exact: cameraId } } : true,
          audio: FEATURES.mic ? (micId ? { deviceId: { exact: micId } } : true) : false,
        });
        if (cancelled) {
          for (const t of media.getTracks()) t.stop();
          return;
        }
        opened = media;
        setStream(media);
        setError(undefined);
        // Device labels are only available after permission has been granted.
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        const toChoice = (d: MediaDeviceInfo, i: number): DeviceChoice => ({
          deviceId: d.deviceId,
          label: d.label || `Device ${i + 1}`,
        });
        setCameras(devices.filter((d) => d.kind === "videoinput").map(toChoice));
        setMics(devices.filter((d) => d.kind === "audioinput").map(toChoice));
      } catch (cause) {
        if (!cancelled) {
          setStream(undefined);
          setError(cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause));
        }
      }
    };
    void open();

    return () => {
      cancelled = true;
      if (opened) for (const t of opened.getTracks()) t.stop();
    };
  }, [enabled, cameraId, micId]);

  return { stream, cameras, mics, error };
};
