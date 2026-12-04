import { outputPieces, PRESETS, type Background, type EditState, type ExportQuality, type LaneEdit } from "./editModel";
import { computeLayout, croppedSize } from "./layout";
import { rampFor } from "./zoom";

export interface TrackFile {
  file: string;
  /** From project.json: when this track started relative to the earliest track. */
  startOffsetMs: number;
}

export interface ExportInput {
  /** Final .mp4 path. Must not exist: the export never overwrites. */
  output: string;
  edit: EditState;
  /** Full path of the uploaded background picture, when the background is an image. */
  backgroundImage?: string;
  /** Length of the screen recording (the timeline) in ms. */
  durationMs: number;
  screenSize: { width: number; height: number };
  tracks: {
    screen: TrackFile;
    presenter?: TrackFile & { hasAudio: boolean; hasVideo?: boolean };
    system?: TrackFile;
  };
}

export interface ExportPlan {
  args: string[];
  outputDurationMs: number;
}

const FPS = 30;
const CRF: Record<ExportQuality, number> = { low: 28, medium: 22, high: 18 };
const GIF_WIDTH: Record<ExportQuality, number> = { low: 480, medium: 720, high: 1080 };
const GIF_FPS = 15;

/** zoompan expressions (time `it` in seconds on the screen timeline) that reproduce zoomAt() and viewWindow(). */
const zoomFilter = (zooms: EditState["zooms"], width: number, height: number): string => {
  const terms = zooms.map((z) => {
    const s = sec(z.startMs);
    const e = sec(z.endMs);
    const r = sec(rampFor(z));
    const p = `min(1,max(0,min((it-${s})/${r},(${e}-it)/${r})))`;
    return `gte(it,${s})*lt(it,${e})*${frac(z.level - 1)}*(${p}*${p}*(3-2*${p}))`;
  });
  const focus = (key: "cx" | "cy") => zooms.map((z) => `gte(it,${sec(z.startMs)})*lt(it,${sec(z.endMs)})*${frac(z[key])}`).join("+");
  const z = `1+${terms.join("+")}`;
  const x = `min(max(0,(${focus("cx")})*iw-iw/zoom/2),iw-iw/zoom)`;
  const y = `min(max(0,(${focus("cy")})*ih-ih/zoom/2),ih-ih/zoom)`;
  return `zoompan=z='${z}':x='${x}':y='${y}':d=1:s=${width}x${height}:fps=${FPS},format=yuv420p`;
};

const hex = (c: string): string => `0x${c.slice(1).toUpperCase()}`;

/** Filter expression that is `peak` inside a rounded rectangle and 0 outside it (single-frame mask). */
const roundedRect = (x: number, y: number, w: number, h: number, r: number, peak: number): string =>
  `if(lte(hypot(max(0,max(${r + x}-X,X-${x + w - 1 - r})),max(0,max(${r + y}-Y,Y-${y + h - 1 - r}))),${r}),${peak},0)`;

/** A static picture made from one frame, repeated for the length of the video. */
const stillFor = (secs: number) => `loop=loop=-1:size=1:start=0,trim=duration=${sec(secs * 1000)},setpts=PTS-STARTPTS`;

/**
 * CSS-style gradient line for a w x h canvas, placed on a square of side `side` centred on the canvas
 * (FFmpeg only accepts points inside the picture, so the gradient is drawn on a larger square and cropped).
 */
const gradientLine = (w: number, h: number, side: number, angle: number) => {
  const a = (angle * Math.PI) / 180;
  const half = (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * h) / 2;
  const dx = Math.sin(a) * half;
  const dy = -Math.cos(a) * half;
  const c = side / 2;
  return { x0: Math.round(c - dx), y0: Math.round(c - dy), x1: Math.round(c + dx), y1: Math.round(c + dy) };
};

const backgroundChain = (bg: Background, cw: number, ch: number, secs: number, imageIndex: number): string => {
  const size = `${cw}x${ch}`;
  if (bg.kind === "color") return `color=c=${hex(bg.color)}:s=${size}:r=${FPS}:d=${sec(secs * 1000)},format=yuv420p[bg]`;
  if (bg.kind === "image" && imageIndex >= 0) {
    return `[${imageIndex}:v]scale=${cw}:${ch}:force_original_aspect_ratio=increase,crop=${cw}:${ch},fps=${FPS},format=yuv420p[bg]`;
  }
  const spec =
    bg.kind === "gradient"
      ? { colors: [bg.from, bg.to], angle: bg.angle }
      : (PRESETS[bg.kind === "preset" ? bg.id : "sunset"] ?? PRESETS.sunset ?? { colors: ["#000000", "#333333"], angle: 135 });
  const side = Math.ceil(Math.hypot(cw, ch));
  const line = gradientLine(cw, ch, side, spec.angle);
  const colors = spec.colors.map((c, i) => `c${i}=${hex(c)}`).join(":");
  return (
    `gradients=s=${side}x${side}:r=${FPS}:${colors}:nb_colors=${spec.colors.length}:` +
    `x0=${line.x0}:y0=${line.y0}:x1=${line.x1}:y1=${line.y1}:speed=0.00001:d=0.034,` +
    `crop=${cw}:${ch},${stillFor(secs)},format=yuv420p[bg]`
  );
};

/** Seconds as a short decimal string: 2000 -> "2", 100 -> "0.1". */
const sec = (ms: number): string => String(Number((ms / 1000).toFixed(3)));
const frac = (v: number): string => String(Number(v.toFixed(4)));
const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

/** Offset of a lane relative to the screen = how it was recorded + the user's nudge. */
const laneOffsetMs = (track: TrackFile, screen: TrackFile, lane: LaneEdit): number =>
  track.startOffsetMs - screen.startOffsetMs + lane.offsetMs;

const videoShift = (offsetMs: number): string =>
  offsetMs >= 0
    ? `setpts=PTS-STARTPTS+${sec(offsetMs)}/TB`
    : `trim=start=${sec(-offsetMs)},setpts=PTS-STARTPTS`;

const audioShift = (offsetMs: number): string =>
  offsetMs >= 0 ? `adelay=${Math.round(offsetMs)}:all=1` : `atrim=start=${sec(-offsetMs)},asetpts=PTS-STARTPTS`;

/** atempo only accepts 0.5..2, so slower speeds are done in two steps. */
const tempo = (rate: number): string =>
  rate === 1 ? "" : rate < 0.5 ? `,atempo=0.5,atempo=${frac(rate / 0.5)}` : `,atempo=${frac(rate)}`;

const hasWindow = (lane: LaneEdit) => lane.trimStartMs > 0 || lane.trimEndMs !== null;
const windowExpr = (lane: LaneEdit, durationMs: number) =>
  `between(t,${sec(lane.trimStartMs)},${sec(lane.trimEndMs ?? durationMs)})`;

/** Builds the FFmpeg command that renders the edited recording as one MP4. Pure: no files are touched. */
export const buildExportArgs = (input: ExportInput): ExportPlan => {
  const { edit, durationMs, tracks } = input;
  const segments = outputPieces(durationMs, edit);
  if (segments.length === 0) throw new Error("Nothing left to export: everything is trimmed or cut");

  const presenter = tracks.presenter;
  const faceWanted = presenter !== undefined && presenter.hasVideo !== false && edit.face.visible;
  const gif = edit.output.format === "gif";
  const presenterAudioWanted = !gif && presenter !== undefined && presenter.hasAudio && !edit.presenter.muted;
  const systemWanted = !gif && tracks.system !== undefined && !edit.system.muted;
  const look = edit.look;
  const src = croppedSize(input.screenSize, edit.crop);
  const layout = computeLayout(look, src);
  const secs = durationMs / 1000 + 1;

  // Inputs: screen always; camera only if its picture or sound is used; system sound if not muted.
  const inputs: string[] = [tracks.screen.file];
  const idx = { presenter: -1, system: -1 };
  if (presenter && (faceWanted || presenterAudioWanted)) {
    idx.presenter = inputs.length;
    inputs.push(presenter.file);
  }
  if (tracks.system && systemWanted) {
    idx.system = inputs.length;
    inputs.push(tracks.system.file);
  }

  // The wallpaper picture is one more input (looped so it lasts as long as the video).
  let imageIndex = -1;
  if (!layout.plain && look.background.kind === "image" && input.backgroundImage) {
    imageIndex = inputs.length;
    inputs.push(input.backgroundImage);
  }

  const chains: string[] = [];

  // Screen = the timeline.
  const zoom =
    edit.zooms.length > 0 ? `,${zoomFilter(edit.zooms, src.width, src.height)}` : "";
  const c = edit.crop;
  const cropped = c.x === 0 && c.y === 0 && c.w === 1 && c.h === 1;
  const crop = cropped ? "" : `,crop=w=${src.width}:h=${src.height}:x='min(iw-ow,iw*${frac(c.x)})':y='min(ih-oh,ih*${frac(c.y)})'`;
  chains.push(`[0:v]fps=${FPS},setpts=PTS-STARTPTS${crop},scale=${src.width}:${src.height},format=yuv420p${zoom}[base]`);

  if (faceWanted && presenter) {
    const w = even((src.width * edit.face.widthPct) / 100);
    const shift = videoShift(laneOffsetMs(presenter, tracks.screen, edit.presenter));
    const shape =
      edit.face.shape === "circle"
        ? `crop='min(iw,ih)':'min(iw,ih)',scale=${w}:${w},format=yuva420p,` +
          `geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lt(hypot(X-W/2,Y-H/2),W/2),255,0)'`
        : `scale=${w}:-2`;
    chains.push(`[${idx.presenter}:v]fps=${FPS},${shift},${shape}[face]`);
    const enable = hasWindow(edit.presenter) ? `:enable='${windowExpr(edit.presenter, durationMs)}'` : "";
    chains.push(
      `[base][face]overlay=x=(main_w-overlay_w)*${frac(edit.face.x)}:y=(main_h-overlay_h)*${frac(edit.face.y)}:eof_action=pass${enable}[comp]`,
    );
  } else {
    chains.push("[base]null[comp]");
  }

  // Look: put the screen on a canvas with a background, rounded corners and a soft shadow.
  let video = "comp";
  if (!layout.plain) {
    const { canvas, video: box } = layout;
    const radius = Math.min(Math.round((look.roundness * canvas.width) / 1000), Math.floor(Math.min(box.width, box.height) / 2));
    chains.push(backgroundChain(look.background, canvas.width, canvas.height, secs, imageIndex));
    chains.push(`[comp]scale=${box.width}:${box.height},setsar=1,format=yuva420p[sv]`);
    if (radius > 0) {
      chains.push(
        `color=c=white:s=${box.width}x${box.height}:r=${FPS}:d=0.034,format=gray,` +
          `geq=lum='${roundedRect(0, 0, box.width, box.height, radius, 255)}',${stillFor(secs)}[mask]`,
      );
      chains.push("[sv][mask]alphamerge[rv]");
    } else {
      chains.push("[sv]null[rv]");
    }
    let under = "bg";
    if (look.shadow > 0) {
      const sigma = Math.max(1, Math.round(canvas.width * 0.012));
      const dy = Math.round(canvas.width * 0.008);
      const peak = Math.round(255 * 0.8 * (look.shadow / 100));
      chains.push(
        `color=c=black:s=${canvas.width}x${canvas.height}:r=${FPS}:d=0.034,format=gray,` +
          `geq=lum='${roundedRect(box.x, box.y + dy, box.width, box.height, radius, peak)}',gblur=sigma=${sigma},${stillFor(secs)}[shmask]`,
      );
      chains.push(`color=c=black:s=${canvas.width}x${canvas.height}:r=${FPS}:d=${sec(secs * 1000)},format=yuv420p[blk]`);
      chains.push("[blk][shmask]alphamerge[shadow]");
      chains.push("[bg][shadow]overlay=0:0:shortest=1[withshadow]");
      under = "withshadow";
    }
    chains.push(`[${under}][rv]overlay=${box.x}:${box.y}:shortest=1,format=yuv420p[look]`);
    video = "look";
  }

  // Audio: each unmuted lane is shifted, scaled and silenced outside its window, then mixed.
  const audioChains: string[] = [];
  const audioLane = (inputIndex: number, track: TrackFile, lane: LaneEdit) => {
    const parts = [audioShift(laneOffsetMs(track, tracks.screen, lane))];
    if (lane.volume !== 1) parts.push(`volume=${frac(lane.volume)}`);
    if (hasWindow(lane)) parts.push(`volume=0:enable='not(${windowExpr(lane, durationMs)})'`);
    audioChains.push(`[${inputIndex}:a]${parts.join(",")}`);
  };
  if (presenter && presenterAudioWanted) audioLane(idx.presenter, presenter, edit.presenter);
  if (tracks.system && systemWanted) audioLane(idx.system, tracks.system, edit.system);

  const hasAudio = audioChains.length > 0;
  if (audioChains.length === 1) {
    chains.push(`${audioChains[0]}[mix]`);
  } else if (audioChains.length > 1) {
    audioChains.forEach((c, i) => chains.push(`${c}[au${i}]`));
    chains.push(`${audioChains.map((_, i) => `[au${i}]`).join("")}amix=inputs=${audioChains.length}:normalize=0:duration=longest[mix]`);
  }

  // Cuts: slice the composite and join the pieces that remain.
  const n = segments.length;
  const vSeg = (_i: number, p: { startMs: number; endMs: number; rate: number }, label: string) =>
    `[${label}]trim=start=${sec(p.startMs)}:end=${sec(p.endMs)},setpts=PTS-STARTPTS` + (p.rate === 1 ? "" : `,setpts=PTS/${frac(p.rate)},fps=${FPS}`);
  const aSeg = (p: { startMs: number; endMs: number; rate: number }, label: string) =>
    `[${label}]atrim=start=${sec(p.startMs)}:end=${sec(p.endMs)},asetpts=PTS-STARTPTS` + tempo(p.rate);

  if (n === 1) {
    const s = segments[0];
    if (!s) throw new Error("unreachable");
    chains.push(`${vSeg(0, s, video)}[vout]`);
    if (hasAudio) chains.push(`${aSeg(s, "mix")}[aout]`);
  } else {
    chains.push(`[${video}]split=${n}${segments.map((_, i) => `[c${i}]`).join("")}`);
    if (hasAudio) chains.push(`[mix]asplit=${n}${segments.map((_, i) => `[m${i}]`).join("")}`);
    segments.forEach((s, i) => {
      chains.push(`${vSeg(i, s, `c${i}`)}[v${i}]`);
      if (hasAudio) chains.push(`${aSeg(s, `m${i}`)}[a${i}]`);
    });
    const joined = segments.map((_, i) => (hasAudio ? `[v${i}][a${i}]` : `[v${i}]`)).join("");
    chains.push(`${joined}concat=n=${n}:v=1:a=${hasAudio ? 1 : 0}[vout]${hasAudio ? "[aout]" : ""}`);
  }

  const args = ["-hide_banner", "-nostats", "-progress", "pipe:1", "-n"];
  inputs.forEach((file, i) => {
    if (i === imageIndex) args.push("-loop", "1", "-framerate", String(FPS), "-t", sec(secs * 1000));
    args.push("-i", file);
  });
  let mapped = "[vout]";
  if (gif) {
    const w = Math.min(GIF_WIDTH[edit.output.quality], layout.canvas.width);
    chains.push(
      `[vout]fps=${GIF_FPS},scale=${w}:-2:flags=lanczos,split[g1][g2];[g1]palettegen=stats_mode=diff[pal];` +
        `[g2][pal]paletteuse=dither=bayer:bayer_scale=5[gout]`,
    );
    mapped = "[gout]";
  }
  args.push("-filter_complex", chains.join(";"), "-map", mapped);
  if (gif) {
    args.push("-an", "-loop", "0");
  } else {
    if (hasAudio) args.push("-map", "[aout]");
    else args.push("-an");
    args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", String(CRF[edit.output.quality]), "-pix_fmt", "yuv420p");
    if (hasAudio) args.push("-c:a", "aac", "-b:a", "160k");
    args.push("-movflags", "+faststart");
  }
  args.push(input.output);

  return { args, outputDurationMs: Math.round(segments.reduce((sum, s) => sum + (s.endMs - s.startMs) / s.rate, 0)) };
};
