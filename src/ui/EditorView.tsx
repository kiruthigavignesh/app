import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { TrackInfo } from "../env";
import {
  addCut,
  ASPECTS,
  defaultEdit,
  keptSegments,
  outputDurationMs,
  PRESETS,
  removeCut,
  sanitizeEdit,
  styledLook,
  SPEED_RATES,
  ZOOM_LEVELS,
  type Background,
  type EditState,
  type LookEdit,
  type CropEdit,
  type SpeedRegion,
  type ZoomRegion,
} from "../editor/editModel";
import { computeLayout, croppedSize } from "../editor/layout";
import { dragCrop, isFullCrop, type CropHandle } from "../editor/crop";
import { addRegion, moveRegion, resizeRegion } from "../editor/regions";
import { fullView, panView, tickStepMs, viewPercent, viewTime, zoomView, type TimelineView } from "../editor/timelineView";
import { addZoom, moveZoom, removeZoom, updateZoom, viewWindow, zoomAt } from "../editor/zoom";
import { canRedo, canUndo, createHistory, push, redo, undo } from "../editor/history";
import { laneState, nextPlayhead, outputTimeMs, rateAt } from "../editor/playback";
import { formatDuration } from "../library/recording";
import type { ProjectManifest, TrackName } from "../recorder/manifest";
import { Icon } from "./shell/Icon";
import "./editor.css";

const fmt = (ms: number) => `${formatDuration(ms)}.${Math.floor((Math.max(0, ms) % 1000) / 100)}`;
const fileUrl = (id: string, track: TrackName) => `recfile://${id}/${track}.fixed.webm`;

type SaveState = "saved" | "saving" | { error: string };
type Prep = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; info: Partial<Record<TrackName, TrackInfo>> };

interface Props {
  manifest: ProjectManifest;
  onClose: () => void;
}

export const EditorView = ({ manifest, onClose }: Props) => {
  const [prep, setPrep] = useState<Prep>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    window.recorderApi
      .prepareEdit(manifest.id)
      .then((info) => !cancelled && setPrep({ status: "ready", info }))
      .catch((cause: unknown) => !cancelled && setPrep({ status: "error", message: cause instanceof Error ? cause.message : String(cause) }));
    return () => {
      cancelled = true;
    };
  }, [manifest.id]);

  if (prep.status === "loading") {
    return (
      <div>
        <button onClick={onClose}>← Back</button>
        <p>Preparing "{manifest.title}" for editing… (first time only)</p>
      </div>
    );
  }
  if (prep.status === "error") {
    return (
      <div>
        <button onClick={onClose}>← Back</button>
        <p role="alert" className="error">Could not prepare this recording: {prep.message}</p>
      </div>
    );
  }
  return <Editor manifest={manifest} info={prep.info} onClose={onClose} />;
};

const Editor = ({ manifest, info, onClose }: Props & { info: Partial<Record<TrackName, TrackInfo>> }) => {
  const durationMs = info.screen?.durationMs ?? 0;
  const initialEdit = useMemo(() => (manifest.edit ? sanitizeEdit(manifest.edit) : { ...defaultEdit(), look: styledLook() }), [manifest.edit]);
  const [hist, setHist] = useState(() => createHistory<EditState>(initialEdit));
  const edit = hist.present;
  const editRef = useRef(edit);
  editRef.current = edit;

  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const [cutMark, setCutMark] = useState<number>();
  const [faceActive, setFaceActive] = useState(true);
  const [size, setSize] = useState({ width: 1920, height: 1080 });
  const [draft, setDraft] = useState<{ x: number; y: number }>();
  const [save, setSave] = useState<SaveState>("saved");
  const savedRef = useRef<EditState>(initialEdit);

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [exportResult, setExportResult] = useState<string>();
  const [exportError, setExportError] = useState<string>();

  const screenRef = useRef<HTMLVideoElement>(null);
  const faceRef = useRef<HTMLVideoElement>(null);
  const sysRef = useRef<HTMLAudioElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [bgTab, setBgTab] = useState<"image" | "color" | "gradient">("image");
  const [bgVersion, setBgVersion] = useState(0);
  const [cutMode, setCutMode] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [closed, setClosed] = useState<Record<string, boolean>>({ trim: false });
  const [note, setNote] = useState<string>();
  const [selZoomRaw, setSelZoom] = useState<number>();
  const [zoomsDraft, setZoomsDraft] = useState<ZoomRegion[]>();
  const [focusDraft, setFocusDraft] = useState<{ cx: number; cy: number }>();
  const playheadRef = useRef(0);
  const zoomKeyRef = useRef<(key: string) => void>(() => undefined);
  const trackRef = useRef<HTMLDivElement>(null);
  const tracksRef = useRef<HTMLDivElement>(null);
  const [selSpeedRaw, setSelSpeed] = useState<number>();
  const [speedsDraft, setSpeedsDraft] = useState<SpeedRegion[]>();
  const [view, setView] = useState<TimelineView>(() => fullView(durationMs));
  const [cropMode, setCropMode] = useState(false);
  const [cropDraft, setCropDraftState] = useState<CropEdit>();
  const cropDraftRef = useRef<CropEdit | undefined>(undefined);
  const setCropDraft = (v: CropEdit | undefined) => {
    cropDraftRef.current = v;
    setCropDraftState(v);
  };
  const zoomsDraftRef = useRef<ZoomRegion[] | undefined>(undefined);
  const speedsDraftRef = useRef<SpeedRegion[] | undefined>(undefined);

  // Ctrl + scroll zooms the timeline; Shift + Ctrl + scroll slides it.
  useEffect(() => {
    const el = tracksRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if (!ev.ctrlKey) return;
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      if (ev.shiftKey) setView((v) => panView(v, (ev.deltaX || ev.deltaY) / r.width, durationMs));
      else setView((v) => zoomView(v, (ev.clientX - r.left) / r.width, ev.deltaY < 0 ? 0.8 : 1.25, durationMs));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [durationMs]);

  const screenStart = manifest.tracks.screen?.startOffsetMs ?? 0;
  const hasFace = manifest.tracks.presenter !== undefined && info.presenter?.hasVideo !== false;
  const hasSystem = manifest.tracks.system !== undefined;
  const faceOffset = (e: EditState) => (manifest.tracks.presenter?.startOffsetMs ?? 0) - screenStart + e.presenter.offsetMs;
  const sysOffset = (e: EditState) => (manifest.tracks.system?.startOffsetMs ?? 0) - screenStart + e.system.offsetMs;

  const change = (fn: (e: EditState) => EditState) => setHist((h) => push(h, fn(h.present)));

  // Autosave 0.6 s after the last change (non-destructive: only the edit list is written, never the recordings).
  useEffect(() => {
    if (edit === savedRef.current) return;
    setSave("saving");
    const timer = window.setTimeout(() => {
      window.recorderApi
        .saveEdit(manifest.id, edit)
        .then(() => {
          savedRef.current = edit;
          setSave("saved");
        })
        .catch((cause: unknown) => setSave({ error: cause instanceof Error ? cause.message : String(cause) }));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [edit, manifest.id]);

  /** Moves the camera and system-sound previews to match the screen at timeline time `t`. */
  const syncLanes = (t: number, force: boolean) => {
    const e = editRef.current;
    const rate = rateAt(t, e);
    for (const media of [screenRef.current, faceRef.current, sysRef.current]) {
      if (media && media.playbackRate !== rate) media.playbackRate = rate;
    }
    const face = faceRef.current;
    if (face) {
      const ls = laneState(t, faceOffset(e), e.presenter.trimStartMs, e.presenter.trimEndMs);
      setFaceActive(ls.active);
      face.muted = e.presenter.muted || !ls.active;
      face.volume = Math.min(1, e.presenter.volume);
      if (ls.active) {
        const want = ls.mediaTimeMs / 1000;
        if (Math.abs(face.currentTime - want) > (force ? 0.05 : 0.25)) face.currentTime = want;
        if (playingRef.current && face.paused) void face.play().catch(() => undefined);
      } else if (!face.paused) face.pause();
    }
    const sys = sysRef.current;
    if (sys) {
      const ls = laneState(t, sysOffset(e), e.system.trimStartMs, e.system.trimEndMs);
      sys.muted = e.system.muted || !ls.active;
      sys.volume = Math.min(1, e.system.volume);
      if (ls.active) {
        const want = ls.mediaTimeMs / 1000;
        if (Math.abs(sys.currentTime - want) > (force ? 0.05 : 0.25)) sys.currentTime = want;
        if (playingRef.current && sys.paused) void sys.play().catch(() => undefined);
      } else if (!sys.paused) sys.pause();
    }
  };

  const pauseAll = () => {
    playingRef.current = false;
    setPlaying(false);
    screenRef.current?.pause();
    faceRef.current?.pause();
    sysRef.current?.pause();
  };

  const seek = (ms: number) => {
    const t = Math.min(durationMs, Math.max(0, ms));
    if (screenRef.current) screenRef.current.currentTime = t / 1000;
    setPlayhead(t);
    syncLanes(t, true);
  };

  const play = () => {
    const screen = screenRef.current;
    if (!screen) return;
    let t = screen.currentTime * 1000;
    const action = nextPlayhead(t, editRef.current, durationMs);
    if (action.kind === "stop" || screen.ended) {
      const first = keptSegments(durationMs, editRef.current)[0];
      if (!first) return;
      t = first.startMs;
    } else if (action.kind === "jump") t = action.toMs;
    // Only seek when the picture is not already there: needless seeks make the player re-decode and can stall it.
    if (Math.abs(screen.currentTime * 1000 - t) > 50) screen.currentTime = t / 1000;
    playingRef.current = true;
    setPlaying(true);
    screen.play().catch((cause: unknown) => {
      // AbortError just means pause was pressed while it was starting.
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      pauseAll();
      setNote(`Could not play the video: ${cause instanceof Error ? cause.message : String(cause)}`);
    });
    syncLanes(t, true);
  };

  // While playing: skip cuts, stop at the end, and keep camera + sound in step with the screen.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const screen = screenRef.current;
      if (!screen) return;
      const t = screen.currentTime * 1000;
      const action = nextPlayhead(t, editRef.current, durationMs);
      if (action.kind === "jump") {
        screen.currentTime = action.toMs / 1000;
        syncLanes(action.toMs, true);
        setPlayhead(action.toMs);
      } else if (action.kind === "stop") {
        pauseAll();
        screen.currentTime = action.atMs / 1000;
        setPlayhead(action.atMs);
        return;
      } else {
        syncLanes(t, false);
        setPlayhead(t);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, durationMs]);

  // A change while paused (offset nudge, trim, mute...) should be visible at once.
  useEffect(() => {
    if (!playingRef.current) syncLanes(playhead, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit]);

  // Keyboard: Space = play/pause, Ctrl+Z = undo, Ctrl+Y / Ctrl+Shift+Z = redo.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement | null;
      const typing = el !== null && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
      if (ev.ctrlKey && ev.key.toLowerCase() === "z") {
        ev.preventDefault();
        setHist((h) => (ev.shiftKey ? redo(h) : undo(h)));
      } else if (ev.ctrlKey && ev.key.toLowerCase() === "y") {
        ev.preventDefault();
        setHist(redo);
      } else if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && !typing && (ev.key.toLowerCase() === "z" || ev.key.toLowerCase() === "s" || ev.key === "Delete")) {
        ev.preventDefault();
        zoomKeyRef.current(ev.key);
      } else if (ev.code === "Space" && !typing && !(el?.tagName === "BUTTON")) {
        ev.preventDefault();
        if (playingRef.current) pauseAll();
        else play();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [durationMs]);

  const close = async () => {
    pauseAll();
    if (edit !== savedRef.current) {
      try {
        await window.recorderApi.saveEdit(manifest.id, edit);
      } catch (cause) {
        setSave({ error: cause instanceof Error ? cause.message : String(cause) });
        return; // keep the editor open so the work is not lost
      }
    }
    onClose();
  };

  // Drag the face on the preview. The position is only committed (one undo step) when the pointer is released.
  const dragStart = useRef<{ dx: number; dy: number } | undefined>(undefined);
  const onFaceDown = (ev: ReactPointerEvent<HTMLVideoElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    dragStart.current = { dx: ev.clientX - rect.left, dy: ev.clientY - rect.top };
    ev.currentTarget.setPointerCapture(ev.pointerId);
    setDraft({ x: edit.face.x, y: edit.face.y });
  };
  const onFaceMove = (ev: ReactPointerEvent<HTMLVideoElement>) => {
    const start = dragStart.current;
    const stage = frameRef.current;
    if (!start || !stage) return;
    const s = stage.getBoundingClientRect();
    const f = ev.currentTarget.getBoundingClientRect();
    const freeX = s.width - f.width;
    const freeY = s.height - f.height;
    const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
    setDraft({
      x: freeX > 0 ? clamp01((ev.clientX - start.dx - s.left) / freeX) : edit.face.x,
      y: freeY > 0 ? clamp01((ev.clientY - start.dy - s.top) / freeY) : edit.face.y,
    });
  };
  const onFaceUp = () => {
    dragStart.current = undefined;
    if (draft) change((e) => ({ ...e, face: { ...e.face, x: draft.x, y: draft.y } }));
    setDraft(undefined);
  };

  const startExport = async () => {
    setExporting(true);
    setProgress(0);
    setExportResult(undefined);
    setExportError(undefined);
    pauseAll();
    const stop = window.recorderApi.onExportProgress(setProgress);
    try {
      if (edit !== savedRef.current) {
        await window.recorderApi.saveEdit(manifest.id, edit);
        savedRef.current = edit;
        setSave("saved");
      }
      const result = await window.recorderApi.startExport(manifest.id, size);
      if (!result.canceled) setExportResult(result.path);
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      stop();
      setExporting(false);
    }
  };

  // While cropping, the whole picture is shown with a box on top; otherwise only the kept part.
  const shownCrop: CropEdit = cropMode ? { x: 0, y: 0, w: 1, h: 1 } : edit.crop;
  const layout = computeLayout(edit.look, croppedSize(size, shownCrop));
  playheadRef.current = playhead;
  const zooms = zoomsDraft ?? edit.zooms;
  const selZoom = selZoomRaw !== undefined && edit.zooms[selZoomRaw] ? selZoomRaw : undefined;
  const selected = selZoom !== undefined ? zooms[selZoom] : undefined;
  const focusMode = selected !== undefined && !playing && !cropMode;
  const liveZoom = focusMode || cropMode ? { zoom: 1, cx: 0.5, cy: 0.5 } : zoomAt(playhead, zooms);
  const liveWin = viewWindow(liveZoom.zoom, liveZoom.cx, liveZoom.cy);

  const addZoomHere = () => {
    const r = addZoom(editRef.current.zooms, playheadRef.current, durationMs);
    if (!r) {
      setNote("There is no free time here for a zoom. Move the playhead to an empty spot.");
      return;
    }
    if (r.zooms.length !== editRef.current.zooms.length) change((e) => ({ ...e, zooms: r.zooms }));
    setSelZoom(r.index);
    setSelSpeed(undefined);
  };
  const removeSelectedZoom = () => {
    if (selZoom === undefined) return;
    change((e) => ({ ...e, zooms: removeZoom(e.zooms, selZoom) }));
    setSelZoom(undefined);
  };
  zoomKeyRef.current = (key) => {
    if (key === "Delete") {
      removeSelectedZoom();
      removeSelectedSpeed();
    } else if (key.toLowerCase() === "s") addSpeedHere();
    else addZoomHere();
  };

  // Speed regions: same block editing as zoom regions.
  const speeds = speedsDraft ?? edit.speeds;
  const selSpeed = selSpeedRaw !== undefined && edit.speeds[selSpeedRaw] ? selSpeedRaw : undefined;
  const selectedSpeed = selSpeed !== undefined ? speeds[selSpeed] : undefined;
  const addSpeedHere = () => {
    const r = addRegion<SpeedRegion>(editRef.current.speeds, playheadRef.current, durationMs, (startMs, endMs) => ({ startMs, endMs, rate: 1.5 }));
    if (!r) {
      setNote("There is no free time here for a speed change. Move the playhead to an empty spot.");
      return;
    }
    if (r.regions.length !== editRef.current.speeds.length) change((e) => ({ ...e, speeds: r.regions }));
    setSelSpeed(r.index);
    setSelZoom(undefined);
  };
  const removeSelectedSpeed = () => {
    if (selSpeed === undefined) return;
    change((e) => ({ ...e, speeds: e.speeds.filter((_, i) => i !== selSpeed) }));
    setSelSpeed(undefined);
  };
  const speedDrag = useRef<{ index: number; kind: "move" | "start" | "end"; x0: number; base: SpeedRegion[] } | undefined>(undefined);
  const onSpeedDown = (ev: ReactPointerEvent<HTMLElement>, index: number, kind: "move" | "start" | "end") => {
    ev.stopPropagation();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    speedDrag.current = { index, kind, x0: ev.clientX, base: edit.speeds };
    setSelSpeed(index);
    setSelZoom(undefined);
  };
  const onSpeedMove = (ev: ReactPointerEvent<HTMLElement>) => {
    const d = speedDrag.current;
    const track = trackRef.current;
    const region = d?.base[d.index];
    if (!d || !track || !region) return;
    const deltaMs = ((ev.clientX - d.x0) / track.getBoundingClientRect().width) * view.spanMs;
    const next =
      d.kind === "move"
        ? moveRegion(d.base, d.index, deltaMs, durationMs)
        : resizeRegion(d.base, d.index, d.kind === "start" ? { startMs: region.startMs + deltaMs } : { endMs: region.endMs + deltaMs }, durationMs);
    speedsDraftRef.current = next;
    setSpeedsDraft(next);
  };
  const onSpeedUp = () => {
    if (!speedDrag.current) return;
    speedDrag.current = undefined;
    const draft = speedsDraftRef.current;
    speedsDraftRef.current = undefined;
    setSpeedsDraft(undefined);
    if (draft) change((e) => ({ ...e, speeds: draft }));
  };

  // Crop box: drag it or its edges on the picture; one undo step when released.
  const cropDrag = useRef<{ handle: CropHandle; x0: number; y0: number; base: CropEdit } | undefined>(undefined);
  const onCropDown = (ev: ReactPointerEvent<HTMLElement>, handle: CropHandle) => {
    ev.stopPropagation();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    cropDrag.current = { handle, x0: ev.clientX, y0: ev.clientY, base: edit.crop };
  };
  const onCropMove = (ev: ReactPointerEvent<HTMLElement>) => {
    const d = cropDrag.current;
    const frame = frameRef.current;
    if (!d || !frame) return;
    const r = frame.getBoundingClientRect();
    setCropDraft(dragCrop(d.base, d.handle, (ev.clientX - d.x0) / r.width, (ev.clientY - d.y0) / r.height));
  };
  const onCropUp = () => {
    if (!cropDrag.current) return;
    cropDrag.current = undefined;
    const draft = cropDraftRef.current;
    setCropDraft(undefined);
    if (draft) change((e) => ({ ...e, crop: draft }));
  };

  // Drag a zoom block (move) or its edges (resize) on the timeline; one undo step when released.
  const zoomDrag = useRef<{ index: number; kind: "move" | "start" | "end"; x0: number; base: ZoomRegion[] } | undefined>(undefined);
  const onZoomDown = (ev: ReactPointerEvent<HTMLElement>, index: number, kind: "move" | "start" | "end") => {
    ev.stopPropagation();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    zoomDrag.current = { index, kind, x0: ev.clientX, base: edit.zooms };
    setSelZoom(index);
    setSelSpeed(undefined);
  };
  const onZoomMove = (ev: ReactPointerEvent<HTMLElement>) => {
    const d = zoomDrag.current;
    const track = trackRef.current;
    const region = d?.base[d.index];
    if (!d || !track || !region) return;
    const deltaMs = ((ev.clientX - d.x0) / track.getBoundingClientRect().width) * view.spanMs;
    const next =
      d.kind === "move"
        ? moveZoom(d.base, d.index, deltaMs, durationMs)
        : updateZoom(d.base, d.index, d.kind === "start" ? { startMs: region.startMs + deltaMs } : { endMs: region.endMs + deltaMs }, durationMs);
    zoomsDraftRef.current = next;
    setZoomsDraft(next);
  };
  const onZoomUp = () => {
    if (!zoomDrag.current) return;
    zoomDrag.current = undefined;
    const draft = zoomsDraftRef.current;
    zoomsDraftRef.current = undefined;
    setZoomsDraft(undefined);
    if (draft) change((e) => ({ ...e, zooms: draft }));
  };

  // Click or drag on the picture to choose where the selected zoom looks.
  const onFocusDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    ev.currentTarget.setPointerCapture(ev.pointerId);
    onFocusMove(ev, true);
  };
  const onFocusMove = (ev: ReactPointerEvent<HTMLDivElement>, force = false) => {
    if (!force && !ev.currentTarget.hasPointerCapture(ev.pointerId)) return;
    const r = ev.currentTarget.getBoundingClientRect();
    setFocusDraft({
      cx: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)),
      cy: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)),
    });
  };
  const onFocusUp = () => {
    const draft = focusDraft;
    setFocusDraft(undefined);
    if (draft && selZoom !== undefined) change((e) => ({ ...e, zooms: updateZoom(e.zooms, selZoom, draft, durationMs) }));
  };

  const pct = (ms: number) => `${viewPercent(view, ms)}%`;
  const fullPct = (ms: number) => `${durationMs > 0 ? (Math.min(durationMs, Math.max(0, ms)) / durationMs) * 100 : 0}%`;
  const spanStyle = (startMs: number, endMs: number) => ({ left: pct(startMs), width: `calc(${pct(endMs)} - ${pct(startMs)})` });
  const onTimelineClick = (ev: React.MouseEvent<HTMLDivElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const ms = Math.round(viewTime(view, (ev.clientX - r.left) / r.width, durationMs));
    if (cutMode) {
      if (cutMark === undefined) setCutMark(ms);
      else {
        change((e) => addCut(e, cutMark, ms));
        setCutMark(undefined);
        setCutMode(false);
      }
      return;
    }
    setSelZoom(undefined);
    setSelSpeed(undefined);
    seek(ms);
  };

  if (durationMs <= 0) {
    return (
      <div className="ed">
        <button onClick={onClose}>← Back</button>
        <p role="alert" className="error">The length of the screen recording could not be read, so it cannot be edited.</p>
      </div>
    );
  }

  const faceShown = draft ?? { x: edit.face.x, y: edit.face.y };
  const trimEnd = edit.timeline.trimEndMs ?? durationMs;
  const outMs = outputDurationMs(durationMs, edit);
  const laneBar = (offset: number, laneDur: number | undefined, trimStart: number, trimEndMs: number | null) => {
    const start = Math.max(offset, trimStart);
    const end = Math.min(offset + (laneDur ?? durationMs), trimEndMs ?? durationMs, durationMs);
    return end > start ? spanStyle(start, end) : { display: "none" };
  };
  const nudge = (lane: "presenter" | "system", delta: number) =>
    change((e) => ({ ...e, [lane]: { ...e[lane], offsetMs: Math.max(-10_000, Math.min(10_000, e[lane].offsetMs + delta)) } }));
  const setLook = (patch: Partial<LookEdit>) => change((e) => ({ ...e, look: { ...e.look, ...patch } }));
  const setBg = (background: Background) => setLook({ background });
  const bg = edit.look.background;
  const gradientOf = (b: Background) => (b.kind === "gradient" ? b : { kind: "gradient" as const, from: "#34b27b", to: "#1d4ed8", angle: 135 });

  const tickStep = tickStepMs(view.spanMs);
  const ticks: number[] = [];
  for (let t = Math.ceil(view.startMs / tickStep) * tickStep; t <= view.startMs + view.spanMs && t <= durationMs; t += tickStep) ticks.push(t);
  const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

  const uploadBackground = async () => {
    try {
      const file = await window.recorderApi.pickBackground(manifest.id);
      if (!file) return;
      setBgVersion((v) => v + 1);
      setBg({ kind: "image", file });
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const saveProject = async () => {
    try {
      const where = await window.recorderApi.saveProject(manifest.id, edit);
      if (where) setNote(`Project saved to ${where}`);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const loadProject = async () => {
    try {
      const loaded = await window.recorderApi.loadProject(manifest.id);
      if (loaded) {
        change(() => loaded);
        setBgVersion((v) => v + 1);
        setNote("Project loaded");
      }
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const cssBackground = (b: Background): CSSProperties => {
    if (b.kind === "color") return { background: b.color };
    if (b.kind === "gradient") return { background: `linear-gradient(${b.angle}deg, ${b.from}, ${b.to})` };
    if (b.kind === "image") return { background: `center / cover url(recfile://${manifest.id}/${b.file}?v=${bgVersion})` };
    const p = PRESETS[b.id];
    return { background: p ? presetCss(p) : "#222" };
  };

  const slider = (label: string, value: number, max: number, unit: string, onChange: (v: number) => void) => (
    <div className="ed-slider">
      <div className="ed-slider-head"><span>{label}</span><span className="mono">{value}{unit}</span></div>
      <input type="range" min={0} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
    </div>
  );
  const section = (key: string, title: string, icon: string, body: ReactNode) => (
    <section className="ed-section">
      <button className="ed-section-head" onClick={() => setClosed((c) => ({ ...c, [key]: !c[key] }))} aria-expanded={!closed[key]}>
        <Icon name={icon} size={16} className="ed-green" />
        <span>{title}</span>
        <Icon name={closed[key] ? "chevron_down" : "chevron_up"} size={16} />
      </button>
      {!closed[key] && <div className="ed-section-body">{body}</div>}
    </section>
  );
  const soon = (labels: string[], hint: string) => (
    <>
      <div className="ed-chips">{labels.map((l) => <button key={l} className="ed-chip" disabled title="Coming in a later step">{l}</button>)}</div>
      <p className="ed-hint">{hint}</p>
    </>
  );

  return (
    <div className="ed">
      <div className="ed-main">
        <header className="ed-top">
          <button className="ed-btn" onClick={() => void close()}><Icon name="arrow_left" size={14} /> Back</button>
          <strong className="ed-title">{manifest.title}</strong>
          <span className="ed-save">{save === "saved" ? "All changes saved" : save === "saving" ? "Saving…" : `Not saved: ${save.error}`}</span>
          <button className="ed-btn icon" onClick={() => setHist(undo)} disabled={!canUndo(hist)} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo_2" size={16} /></button>
          <button className="ed-btn icon" onClick={() => setHist(redo)} disabled={!canRedo(hist)} title="Redo (Ctrl+Y)" aria-label="Redo"><Icon name="redo_2" size={16} /></button>
          <button className="ed-btn" onClick={() => change(() => ({ ...defaultEdit(), look: styledLook() }))}>Reset</button>
        </header>

        <div className="ed-preview">
          <div className="ed-canvas" style={{ aspectRatio: `${layout.canvas.width} / ${layout.canvas.height}`, "--ratio": layout.canvas.width / layout.canvas.height, ...cssBackground(bg) } as CSSProperties}>
            <div
              className="ed-frame"
              ref={frameRef}
              style={{
                left: `${layout.frac.x * 100}%`,
                top: `${layout.frac.y * 100}%`,
                width: `${layout.frac.width * 100}%`,
                height: `${layout.frac.height * 100}%`,
                borderRadius: `${edit.look.roundness / 10}cqw`,
                boxShadow: edit.look.shadow > 0 ? `0 0.8cqw 2.4cqw rgba(0,0,0,${(0.8 * edit.look.shadow) / 100})` : "none",
              }}
            >
              <div className="ed-zoomlayer" style={{ transform: `scale(${liveZoom.zoom}) translate(${-liveWin.left * 100}%, ${-liveWin.top * 100}%)` }}>
                <video
                  ref={screenRef}
                  src={fileUrl(manifest.id, "screen")}
                  muted
                  preload="auto"
                  onLoadedMetadata={(e) => setSize({ width: e.currentTarget.videoWidth || 1920, height: e.currentTarget.videoHeight || 1080 })}
                  onEnded={pauseAll}
                  className="ed-screen"
                  style={{
                    width: `${100 / shownCrop.w}%`,
                    height: `${100 / shownCrop.h}%`,
                    left: `${(-shownCrop.x / shownCrop.w) * 100}%`,
                    top: `${(-shownCrop.y / shownCrop.h) * 100}%`,
                  }}
                />
              </div>
              {cropMode && (() => {
                const c = cropDraft ?? edit.crop;
                return (
                  <div className="ed-crop-layer">
                    <div
                      className="ed-crop-box"
                      style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }}
                      onPointerDown={(e) => onCropDown(e, "move")}
                      onPointerMove={onCropMove}
                      onPointerUp={onCropUp}
                    >
                      {(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const).map((h) => (
                        <span key={h} className={`ed-crop-h ${h}`} onPointerDown={(e) => onCropDown(e, h)} onPointerMove={onCropMove} onPointerUp={onCropUp} />
                      ))}
                    </div>
                  </div>
                );
              })()}
              {focusMode && selected && (
                <div className="ed-focus-layer" onPointerDown={onFocusDown} onPointerMove={(e) => onFocusMove(e)} onPointerUp={onFocusUp}>
                  {(() => {
                    const w = viewWindow(selected.level, focusDraft?.cx ?? selected.cx, focusDraft?.cy ?? selected.cy);
                    return <div className="ed-focus-box" style={{ left: `${w.left * 100}%`, top: `${w.top * 100}%`, width: `${w.size * 100}%`, height: `${w.size * 100}%` }} />;
                  })()}
                </div>
              )}
              {hasFace && (
                <video
                  ref={faceRef}
                  src={fileUrl(manifest.id, "presenter")}
                  preload="auto"
                  playsInline
                  className={`ed-face ${edit.face.shape}`}
                  onPointerDown={onFaceDown}
                  onPointerMove={onFaceMove}
                  onPointerUp={onFaceUp}
                  style={{
                    width: `${edit.face.widthPct}%`,
                    left: `${faceShown.x * 100}%`,
                    top: `${faceShown.y * 100}%`,
                    transform: `translate(${-faceShown.x * 100}%, ${-faceShown.y * 100}%)`,
                    visibility: edit.face.visible && faceActive ? "visible" : "hidden",
                  }}
                />
              )}
            </div>
            {hasSystem && <audio ref={sysRef} src={fileUrl(manifest.id, "system")} preload="auto" />}
          </div>
        </div>

        <div className="ed-transport">
          <button className="ed-play" onClick={() => (playing ? pauseAll() : play())} aria-label={playing ? "Pause" : "Play"}>
            <Icon name={playing ? "pause" : "play"} size={20} />
          </button>
          <span className="mono ed-time">{mmss(playhead)}</span>
          <input
            className="ed-seek"
            type="range"
            min={0}
            max={durationMs}
            value={Math.round(playhead)}
            onChange={(e) => { setSelZoom(undefined); setSelSpeed(undefined); seek(Number(e.target.value)); }}
            aria-label="Seek"
            style={{ "--p": fullPct(playhead) } as CSSProperties}
          />
          <span className="mono ed-time">{mmss(durationMs)}</span>
        </div>

        <div className="ed-tl">
          <div className="ed-tools">
            <button className="ed-tool" onClick={addZoomHere} title="Add a zoom at the playhead (Z)" aria-label="Zoom regions"><Icon name="zoom_in" size={18} /></button>
            <button className="ed-tool" disabled title="Auto zoom: coming later" aria-label="Auto zoom"><Icon name="wand_sparkles" size={18} /></button>
            <button
              className={`ed-tool${cutMode ? " on" : ""}`}
              onClick={() => { setCutMode((v) => !v); setCutMark(undefined); }}
              title="Cut: click the timeline where the cut starts, then where it ends"
              aria-label="Cut"
              aria-pressed={cutMode}
            >
              <Icon name="scissors" size={18} />
            </button>
            <button className="ed-tool" disabled title="Notes: coming later" aria-label="Notes"><Icon name="message_square" size={18} /></button>
            <button className="ed-tool" onClick={addSpeedHere} title="Add a speed change at the playhead (S)" aria-label="Speed"><Icon name="gauge" size={18} /></button>
            <label className="ed-aspect">
              <select value={edit.look.aspect} onChange={(e) => setLook({ aspect: ASPECTS.find((a) => a === e.target.value) ?? "original" })} aria-label="Aspect ratio">
                {ASPECTS.map((a) => <option key={a} value={a}>{a === "original" ? "Original" : a}</option>)}
              </select>
            </label>
            <span className="ed-sep" />
            <button className="ed-help" onClick={() => setHelpOpen((v) => !v)} aria-expanded={helpOpen}>
              <Icon name="circle_help" size={16} /> How trimming works
            </button>
            <span className="ed-spacer" />
            {view.spanMs < durationMs && <button className="ed-btn small" onClick={() => setView(fullView(durationMs))}>Fit</button>}
            <span className="ed-kbd"><kbd>Shift</kbd>+<kbd>Ctrl</kbd>+scroll pan</span>
            <span className="ed-kbd"><kbd>Ctrl</kbd>+scroll zoom</span>
            <span className="ed-kbd"><kbd>Space</kbd> play</span>
            
          </div>
          {helpOpen && (
            <p className="ed-helptext">
              Use "Start here" and "End here" in the Trim &amp; cuts panel to set where the video begins and ends. For a cut in the middle, press the
              scissors, click where it should start, then click where it should end; the red striped part is removed (use "Put back" in the panel to
              restore it). Your original recording is never changed.
            </p>
          )}
          {cutMode && <p className="ed-helptext cut">{cutMark === undefined ? "Click the timeline where the cut should start." : `Cut starts at ${fmt(cutMark)}. Click where it should end.`}</p>}

          <div className="ed-tracks" ref={tracksRef} onClick={onTimelineClick} role="slider" aria-label="Timeline" aria-valuemin={0} aria-valuemax={durationMs} aria-valuenow={Math.round(playhead)}>
            <div className="ed-ruler">
              {ticks.map((t) => <span key={t} style={{ left: pct(t) }}>{tickStep < 1000 ? `${mmss(t)}.${Math.floor((t % 1000) / 100)}` : mmss(t)}</span>)}
            </div>
            <div className="ed-lane zoomlane" ref={trackRef}>
              {zooms.length === 0 && <span className="ed-empty">Press Z to add zoom</span>}
              {zooms.map((z, i) => (
                <div
                  key={i}
                  className={`ed-zoom${i === selZoom ? " on" : ""}`}
                  style={spanStyle(z.startMs, z.endMs)}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => onZoomDown(e, i, "move")}
                  onPointerMove={onZoomMove}
                  onPointerUp={onZoomUp}
                >
                  <span className="ed-handle l" onPointerDown={(e) => onZoomDown(e, i, "start")} onPointerMove={onZoomMove} onPointerUp={onZoomUp} />
                  <span className="ed-zoom-label">{z.level}×</span>
                  <span className="ed-handle r" onPointerDown={(e) => onZoomDown(e, i, "end")} onPointerMove={onZoomMove} onPointerUp={onZoomUp} />
                </div>
              ))}
            </div>
            <div className="ed-lane speedlane">
              {speeds.length === 0 && <span className="ed-empty">Press S to add speed</span>}
              {speeds.map((z, i) => (
                <div
                  key={i}
                  className={`ed-speed${i === selSpeed ? " on" : ""}`}
                  style={spanStyle(z.startMs, z.endMs)}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => onSpeedDown(e, i, "move")}
                  onPointerMove={onSpeedMove}
                  onPointerUp={onSpeedUp}
                >
                  <span className="ed-handle l" onPointerDown={(e) => onSpeedDown(e, i, "start")} onPointerMove={onSpeedMove} onPointerUp={onSpeedUp} />
                  <span className="ed-zoom-label">{z.rate}×</span>
                  <span className="ed-handle r" onPointerDown={(e) => onSpeedDown(e, i, "end")} onPointerMove={onSpeedMove} onPointerUp={onSpeedUp} />
                </div>
              ))}
            </div>
            <div className="ed-lane">
              <div className="ed-bar screen" style={spanStyle(edit.timeline.trimStartMs, trimEnd)}><span>Screen</span></div>
              {edit.cuts.map((c, i) => <div key={`${c.startMs}-${i}`} className="ed-bar cut" style={spanStyle(c.startMs, c.endMs)} />)}
              {cutMark !== undefined && <div className="ed-cutmark" style={{ left: pct(cutMark) }} />}
            </div>
            {hasFace && (
              <div className="ed-lane">
                <div className="ed-bar face" style={laneBar(faceOffset(edit), info.presenter?.durationMs, edit.presenter.trimStartMs, edit.presenter.trimEndMs)}><span>Face</span></div>
              </div>
            )}
            {hasSystem && (
              <div className="ed-lane">
                <div className={`ed-bar sys${edit.system.muted ? " muted" : ""}`} style={laneBar(sysOffset(edit), info.system?.durationMs, edit.system.trimStartMs, edit.system.trimEndMs)}><span>System sound</span></div>
              </div>
            )}
            {viewPercent(view, playhead) >= 0 && viewPercent(view, playhead) <= 100 && <div className="ed-playhead" style={{ left: pct(playhead) }} />}
          </div>
        </div>
      </div>

      <aside className="ed-side">
        <div className="ed-scroll">
          {section("zoom", "Zoom Level", "zoom_in", (
            <>
              <div className="ed-chips">
                {ZOOM_LEVELS.map((l) => (
                  <button
                    key={l}
                    className={`ed-chip${selected?.level === l ? " on" : ""}`}
                    disabled={selZoom === undefined}
                    onClick={() => selZoom !== undefined && change((e) => ({ ...e, zooms: updateZoom(e.zooms, selZoom, { level: l }, durationMs) }))}
                  >
                    {l}×
                  </button>
                ))}
              </div>
              <p className="ed-hint">
                {selected
                  ? `Zoom ${fmt(selected.startMs)} to ${fmt(selected.endMs)}. Click or drag on the picture to choose where it looks; drag the block's edges on the timeline to change its length.`
                  : "Select a zoom region to adjust"}
              </p>
              <div className="ed-row">
                <button className="ed-btn" onClick={addZoomHere}>Add zoom (Z)</button>
                <button className="ed-btn" onClick={removeSelectedZoom} disabled={selZoom === undefined}>Remove (Del)</button>
              </div>
            </>
          ))}
          {section("speed", "Playback Speed", "gauge", (
            <>
              <div className="ed-chips">
                {SPEED_RATES.map((r) => (
                  <button
                    key={r}
                    className={`ed-chip${selectedSpeed?.rate === r ? " on" : ""}`}
                    disabled={selSpeed === undefined}
                    onClick={() => selSpeed !== undefined && change((e) => ({ ...e, speeds: e.speeds.map((x, i) => (i === selSpeed ? { ...x, rate: r } : x)) }))}
                  >
                    {r}×
                  </button>
                ))}
              </div>
              <p className="ed-hint">
                {selectedSpeed
                  ? `Speed ${fmt(selectedSpeed.startMs)} to ${fmt(selectedSpeed.endMs)}. Sound follows the speed without changing its pitch. Drag the block's edges to change its length.`
                  : "Select a speed region to adjust"}
              </p>
              <div className="ed-row">
                <button className="ed-btn" onClick={addSpeedHere}>Add speed (S)</button>
                <button className="ed-btn" onClick={removeSelectedSpeed} disabled={selSpeed === undefined}>Remove (Del)</button>
              </div>
            </>
          ))}

          {section("trim", "Trim & cuts", "scissors", (
            <>
              <div className="ed-row">
                <button className="ed-btn" onClick={() => change((e) => ({ ...e, timeline: { ...e.timeline, trimStartMs: Math.round(playhead) } }))}>Start here</button>
                <button className="ed-btn" onClick={() => change((e) => ({ ...e, timeline: { ...e.timeline, trimEndMs: Math.round(playhead) } }))}>End here</button>
                <button className="ed-btn" onClick={() => change((e) => ({ ...e, timeline: { trimStartMs: 0, trimEndMs: null } }))}>Reset</button>
              </div>
              <p className="ed-hint">Keeps {fmt(edit.timeline.trimStartMs)} to {fmt(trimEnd)}. Final video: {fmt(outMs)}.</p>
              {edit.cuts.length > 0 && (
                <ul className="ed-list">
                  {edit.cuts.map((c, i) => (
                    <li key={`${c.startMs}-${i}`}>
                      <span>Removed {fmt(c.startMs)} → {fmt(c.endMs)}</span>
                      <button className="ed-btn small" onClick={() => change((e) => removeCut(e, i))}>Put back</button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ))}

          {hasFace && section("face", "Face (camera)", "user", (
            <>
              <label className="ed-check"><input type="checkbox" checked={edit.face.visible} onChange={(e) => change((s) => ({ ...s, face: { ...s.face, visible: e.target.checked } }))} /> Show my face</label>
              <div className="ed-seg" role="group" aria-label="Face shape">
                {(["circle", "rect"] as const).map((shape) => (
                  <button key={shape} className={edit.face.shape === shape ? "on" : ""} onClick={() => change((s) => ({ ...s, face: { ...s.face, shape } }))}>{shape === "circle" ? "Circle" : "Rectangle"}</button>
                ))}
              </div>
              <div className="ed-slider">
                <div className="ed-slider-head"><span>Size</span><span className="mono">{edit.face.widthPct}%</span></div>
                <input type="range" min={5} max={50} value={edit.face.widthPct} onChange={(e) => change((s) => ({ ...s, face: { ...s.face, widthPct: Number(e.target.value) } }))} aria-label="Face size" />
              </div>
              <p className="ed-hint">Drag the face on the picture to place it.</p>
              <div className="ed-row">
                <button className="ed-btn" onClick={() => change((s) => ({ ...s, presenter: { ...s.presenter, trimStartMs: Math.round(playhead) } }))}>Show from here</button>
                <button className="ed-btn" onClick={() => change((s) => ({ ...s, presenter: { ...s.presenter, trimEndMs: Math.round(playhead) } }))}>Hide after here</button>
                <button className="ed-btn" onClick={() => change((s) => ({ ...s, presenter: { ...s.presenter, trimStartMs: 0, trimEndMs: null } }))}>Always</button>
              </div>
              <div className="ed-row">
                <span className="ed-hint">Sync {edit.presenter.offsetMs} ms</span>
                <button className="ed-btn small" onClick={() => nudge("presenter", -50)}>−50</button>
                <button className="ed-btn small" onClick={() => nudge("presenter", 50)}>+50</button>
                <button className="ed-btn small" onClick={() => change((s) => ({ ...s, presenter: { ...s.presenter, offsetMs: 0 } }))}>0</button>
              </div>
            </>
          ))}

          {hasSystem && section("sys", "System sound", "volume_2", (
            <>
              <label className="ed-check"><input type="checkbox" checked={edit.system.muted} onChange={(e) => change((s) => ({ ...s, system: { ...s.system, muted: e.target.checked } }))} /> Mute</label>
              <div className="ed-slider">
                <div className="ed-slider-head"><span>Volume</span><span className="mono">{Math.round(edit.system.volume * 100)}%</span></div>
                <input type="range" min={0} max={200} value={Math.round(edit.system.volume * 100)} onChange={(e) => change((s) => ({ ...s, system: { ...s.system, volume: Number(e.target.value) / 100 } }))} aria-label="System sound volume" />
              </div>
              {edit.system.volume > 1 && <p className="ed-hint">Above 100% is only heard in the exported video.</p>}
              <div className="ed-row">
                <button className="ed-btn" onClick={() => change((s) => ({ ...s, system: { ...s.system, trimStartMs: Math.round(playhead) } }))}>Start here</button>
                <button className="ed-btn" onClick={() => change((s) => ({ ...s, system: { ...s.system, trimEndMs: Math.round(playhead) } }))}>End here</button>
                <button className="ed-btn" onClick={() => change((s) => ({ ...s, system: { ...s.system, trimStartMs: 0, trimEndMs: null } }))}>Always</button>
              </div>
              <div className="ed-row">
                <span className="ed-hint">Sync {edit.system.offsetMs} ms</span>
                <button className="ed-btn small" onClick={() => nudge("system", -50)}>−50</button>
                <button className="ed-btn small" onClick={() => nudge("system", 50)}>+50</button>
                <button className="ed-btn small" onClick={() => change((s) => ({ ...s, system: { ...s.system, offsetMs: 0 } }))}>0</button>
              </div>
            </>
          ))}

          {section("fx", "Video Effects", "sparkles", (
            <div className="ed-toggles">
              <label className="ed-toggle disabled" title="Coming later"><span>Motion Blur</span><input type="checkbox" disabled /></label>
              <label className="ed-toggle disabled" title="Coming later"><span>Blur BG</span><input type="checkbox" disabled /></label>
            </div>
          ))}

          {section("look", "Appearance", "layout_template", (
            <>
              <div className="ed-grid2">
                {slider("Shadow", edit.look.shadow, 100, "%", (v) => setLook({ shadow: v }))}
                {slider("Roundness", edit.look.roundness, 60, "px", (v) => setLook({ roundness: v }))}
                {slider("Padding", edit.look.padding, 50, "%", (v) => setLook({ padding: v }))}
              </div>
              <button className={`ed-btn wide${cropMode ? " active" : ""}`} onClick={() => setCropMode((v) => !v)} aria-pressed={cropMode}>
                <Icon name="crop" size={16} /> {cropMode ? "Done cropping" : "Crop Video"}
              </button>
              {(cropMode || !isFullCrop(edit.crop)) && (
                <div className="ed-row">
                  <span className="ed-hint">
                    {isFullCrop(edit.crop) ? "Drag the box on the picture." : `Keeping ${Math.round(edit.crop.w * 100)}% x ${Math.round(edit.crop.h * 100)}% of the picture.`}
                  </span>
                  <button className="ed-btn small" disabled={isFullCrop(edit.crop)} onClick={() => change((e) => ({ ...e, crop: { x: 0, y: 0, w: 1, h: 1 } }))}>Reset crop</button>
                </div>
              )}
            </>
          ))}

          {section("bg", "Background", "palette", (
            <>
              <div className="ed-tabs" role="tablist">
                {(["image", "color", "gradient"] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={bgTab === t} className={bgTab === t ? "on" : ""} onClick={() => setBgTab(t)}>{t[0]?.toUpperCase()}{t.slice(1)}</button>
                ))}
              </div>
              {bgTab === "image" && (
                <>
                  <button className="ed-btn wide" onClick={() => void uploadBackground()}><Icon name="upload" size={16} /> Upload Custom</button>
                  <div className="ed-swatches">
                    {bg.kind === "image" && (
                      <button className="ed-swatch on" style={cssBackground(bg)} title="Your picture" aria-label="Your picture" />
                    )}
                    {Object.entries(PRESETS).map(([id, p]) => (
                      <button
                        key={id}
                        className={`ed-swatch${bg.kind === "preset" && bg.id === id ? " on" : ""}`}
                        style={{ background: presetCss(p) }}
                        title={id}
                        aria-label={`Background ${id}`}
                        onClick={() => setBg({ kind: "preset", id })}
                      />
                    ))}
                  </div>
                </>
              )}
              {bgTab === "color" && (
                <div className="ed-colors">
                  <input type="color" value={bg.kind === "color" ? bg.color : "#1f2937"} onChange={(e) => setBg({ kind: "color", color: e.target.value })} aria-label="Background colour" />
                  <div className="ed-swatches">
                    {SOLIDS.map((c) => (
                      <button key={c} className={`ed-swatch${bg.kind === "color" && bg.color === c ? " on" : ""}`} style={{ background: c }} aria-label={`Colour ${c}`} onClick={() => setBg({ kind: "color", color: c })} />
                    ))}
                  </div>
                </div>
              )}
              {bgTab === "gradient" && (
                <div className="ed-colors">
                  <div className="ed-row">
                    <input type="color" value={gradientOf(bg).from} onChange={(e) => setBg({ ...gradientOf(bg), from: e.target.value })} aria-label="Gradient start" />
                    <input type="color" value={gradientOf(bg).to} onChange={(e) => setBg({ ...gradientOf(bg), to: e.target.value })} aria-label="Gradient end" />
                  </div>
                  {slider("Angle", gradientOf(bg).angle, 360, "°", (v) => setBg({ ...gradientOf(bg), angle: v }))}
                </div>
              )}
            </>
          ))}
        </div>

        <footer className="ed-export">
          <div className="ed-formats">
            {(["mp4", "gif"] as const).map((f) => (
              <button key={f} className={`ed-format${edit.output.format === f ? " on" : ""}`} onClick={() => change((e) => ({ ...e, output: { ...e.output, format: f } }))} aria-pressed={edit.output.format === f}>
                <Icon name={f === "mp4" ? "film" : "image"} size={16} /> {f.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="ed-quality" role="group" aria-label="Quality">
            {(["low", "medium", "high"] as const).map((q) => (
              <button key={q} className={edit.output.quality === q ? "on" : ""} onClick={() => change((e) => ({ ...e, output: { ...e.output, quality: q } }))}>{q[0]?.toUpperCase()}{q.slice(1)}</button>
            ))}
          </div>
          <div className="ed-formats">
            <button className="ed-btn" onClick={() => void loadProject()}><Icon name="folder_open" size={16} /> Load Project</button>
            <button className="ed-btn" onClick={() => void saveProject()}><Icon name="save" size={16} /> Save Project</button>
          </div>
          {!exporting && (
            <button className="ed-export-btn" onClick={() => void startExport()} disabled={outMs <= 0}>
              <Icon name="download" size={18} /> Export Video
            </button>
          )}
          {exporting && (
            <div className="ed-progress">
              <progress value={progress} max={1} /> <span className="mono">{Math.round(progress * 100)}%</span>
              <button className="ed-btn small" onClick={() => void window.recorderApi.cancelExport()}>Cancel</button>
            </div>
          )}
          {exportResult && <p className="ed-note">Saved to {exportResult} <button className="ed-link" onClick={() => void window.recorderApi.revealExport()}>Show in folder</button></p>}
          {exportError && <p role="alert" className="ed-note bad">Export failed: {exportError}</p>}
          {note && <p className="ed-note">{note}</p>}
        </footer>
      </aside>
    </div>
  );
};

const SOLIDS = ["#0b0b0e", "#1f2937", "#111827", "#0f766e", "#1d4ed8", "#7c3aed", "#be123c", "#ea580c", "#f5f5f4", "#e5e7eb", "#fde68a", "#34b27b"];
const presetCss = (p: { colors: string[]; angle: number }) => `linear-gradient(${p.angle}deg, ${p.colors.join(", ")})`;
