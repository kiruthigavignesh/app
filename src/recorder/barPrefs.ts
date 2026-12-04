/** Recording defaults shared by the floating recorder bar and the Application settings page (browser storage, same app). */
export interface RecordingPrefs {
  systemAudio: boolean;
  camera: boolean;
  countdown: boolean;
}

const KEY = "recorderBar.options";

/** Reads stored prefs; anything missing or broken means "on". */
export const parsePrefs = (raw: string | null | undefined): RecordingPrefs => {
  try {
    const p = JSON.parse(raw ?? "{}") as Partial<RecordingPrefs> | null;
    return { systemAudio: p?.systemAudio !== false, camera: p?.camera !== false, countdown: p?.countdown !== false };
  } catch {
    return { systemAudio: true, camera: true, countdown: true };
  }
};

export const loadPrefs = (): RecordingPrefs => {
  try {
    return parsePrefs(window.localStorage.getItem(KEY));
  } catch {
    return parsePrefs(undefined);
  }
};

export const savePrefs = (prefs: RecordingPrefs): void => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* the choices are just not remembered */
  }
};
