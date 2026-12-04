import { describe, expect, it } from "vitest";
import { addCut, defaultEdit, type EditState } from "./editModel";
import { buildExportArgs, type ExportInput } from "./exportArgs";

const base = (over: Partial<ExportInput> = {}): ExportInput => ({
  output: "C:/out/final.mp4",
  edit: defaultEdit(),
  durationMs: 10_000,
  screenSize: { width: 1920, height: 1080 },
  tracks: {
    screen: { file: "C:/rec/screen.webm", startOffsetMs: 100 },
    presenter: { file: "C:/rec/presenter.webm", startOffsetMs: 100, hasAudio: false },
    system: { file: "C:/rec/system.webm", startOffsetMs: 100 },
  },
  ...over,
});

const graphOf = (args: string[]) => args[args.indexOf("-filter_complex") + 1] ?? "";
const inputsOf = (args: string[]) => args.flatMap((a, i) => (a === "-i" ? [args[i + 1]] : []));

describe("buildExportArgs", () => {
  it("never overwrites: uses -n and ends with the output path", () => {
    const { args } = buildExportArgs(base());
    expect(args).toContain("-n");
    expect(args[args.length - 1]).toBe("C:/out/final.mp4");
  });

  it("feeds all three tracks as inputs in a fixed order", () => {
    expect(inputsOf(buildExportArgs(base()).args)).toEqual(["C:/rec/screen.webm", "C:/rec/presenter.webm", "C:/rec/system.webm"]);
  });

  it("encodes H.264 + AAC MP4 with faststart", () => {
    const { args } = buildExportArgs(base());
    expect(args).toEqual(expect.arrayContaining(["libx264", "yuv420p", "aac", "+faststart"]));
  });

  it("overlays a circular face with an alpha mask at the chosen corner", () => {
    const g = graphOf(buildExportArgs(base()).args);
    expect(g).toContain("geq=");
    expect(g).toContain("overlay=x=(main_w-overlay_w)*1:y=(main_h-overlay_h)*1");
    expect(g).toContain("scale=384:384"); // 20% of 1920
  });

  it("uses a plain rectangle when shape is rect, with no alpha mask", () => {
    const edit: EditState = { ...defaultEdit(), face: { ...defaultEdit().face, shape: "rect", widthPct: 25 } };
    const g = graphOf(buildExportArgs(base({ edit })).args);
    expect(g).not.toContain("geq=");
    expect(g).toContain("scale=480:-2");
  });

  it("drops the camera input entirely when the face is hidden", () => {
    const edit: EditState = { ...defaultEdit(), face: { ...defaultEdit().face, visible: false } };
    const { args } = buildExportArgs(base({ edit }));
    expect(inputsOf(args)).not.toContain("C:/rec/presenter.webm");
    expect(graphOf(args)).not.toContain("overlay=");
  });

  it("works with no camera track at all", () => {
    const input = base();
    delete input.tracks.presenter;
    const { args } = buildExportArgs(input);
    expect(inputsOf(args)).toEqual(["C:/rec/screen.webm", "C:/rec/system.webm"]);
    expect(graphOf(args)).not.toContain("overlay=");
  });

  it("removes a muted system track and, with no audio left, exports without audio", () => {
    const edit: EditState = { ...defaultEdit(), system: { ...defaultEdit().system, muted: true } };
    const { args } = buildExportArgs(base({ edit }));
    expect(inputsOf(args)).not.toContain("C:/rec/system.webm");
    expect(args).toContain("-an");
    expect(args).not.toContain("aac");
  });

  it("applies volume to the system track", () => {
    const edit: EditState = { ...defaultEdit(), system: { ...defaultEdit().system, volume: 0.5 } };
    expect(graphOf(buildExportArgs(base({ edit })).args)).toContain("volume=0.5");
  });

  it("mixes camera audio and system sound when both are present", () => {
    const input = base();
    input.tracks.presenter = { file: "C:/rec/presenter.webm", startOffsetMs: 100, hasAudio: true };
    const g = graphOf(buildExportArgs(input).args);
    expect(g).toContain("amix=inputs=2");
  });

  it("delays a lane that started later than the screen (recorded offset + user nudge)", () => {
    const input = base();
    input.tracks.system = { file: "C:/rec/system.webm", startOffsetMs: 300 }; // 200 ms after the screen
    const edit: EditState = { ...defaultEdit(), system: { ...defaultEdit().system, offsetMs: 50 } };
    const g = graphOf(buildExportArgs({ ...input, edit }).args);
    expect(g).toContain("adelay=250:all=1");
  });

  it("trims the front of a lane that started earlier than the screen", () => {
    const input = base();
    input.tracks.system = { file: "C:/rec/system.webm", startOffsetMs: 0 }; // 100 ms before the screen
    const g = graphOf(buildExportArgs(input).args);
    expect(g).toContain("atrim=start=0.1");
  });

  it("limits the face to its trim window", () => {
    const edit: EditState = { ...defaultEdit(), presenter: { ...defaultEdit().presenter, trimStartMs: 2000, trimEndMs: 6000 } };
    expect(graphOf(buildExportArgs(base({ edit })).args)).toContain("enable='between(t,2,6)'");
  });

  it("silences a lane outside its trim window", () => {
    const edit: EditState = { ...defaultEdit(), system: { ...defaultEdit().system, trimStartMs: 1000 } };
    expect(graphOf(buildExportArgs(base({ edit })).args)).toContain("volume=0:enable='not(between(t,1,10))'");
  });

  it("cuts sections and joins the remaining pieces", () => {
    const edit = addCut(defaultEdit(), 3000, 5000);
    const { args, outputDurationMs } = buildExportArgs(base({ edit }));
    const g = graphOf(args);
    expect(g).toContain("split=2");
    expect(g).toContain("asplit=2");
    expect(g).toContain("trim=start=0:end=3");
    expect(g).toContain("trim=start=5:end=10");
    expect(g).toContain("concat=n=2:v=1:a=1");
    expect(outputDurationMs).toBe(8000);
  });

  it("applies the global trim without needing concat", () => {
    const edit: EditState = { ...defaultEdit(), timeline: { trimStartMs: 1000, trimEndMs: 4000 } };
    const { args, outputDurationMs } = buildExportArgs(base({ edit }));
    expect(graphOf(args)).not.toContain("concat=");
    expect(graphOf(args)).toContain("trim=start=1:end=4");
    expect(outputDurationMs).toBe(3000);
  });

  it("refuses to export when everything has been cut", () => {
    const edit = addCut(defaultEdit(), 0, 10_000);
    expect(() => buildExportArgs(base({ edit }))).toThrow(/nothing/i);
  });

  it("reports progress to stdout", () => {
    const { args } = buildExportArgs(base());
    expect(args.slice(args.indexOf("-progress"), args.indexOf("-progress") + 2)).toEqual(["-progress", "pipe:1"]);
  });
});

describe("buildExportArgs look and formats", () => {
  const withEdit = (f: (e: EditState) => EditState) => buildExportArgs(base({ edit: f(defaultEdit()) }));
  const g = (p: ReturnType<typeof buildExportArgs>) => graphOf(p.args);

  it("adds no background stage when the picture is untouched", () => {
    expect(g(buildExportArgs(base()))).not.toContain("alphamerge");
  });

  it("draws a gradient background, rounded corners and a shadow", () => {
    const graph = g(withEdit((e) => ({ ...e, look: { ...e.look, padding: 10, roundness: 20, shadow: 50 } })));
    expect(graph).toContain("gradients=");
    expect(graph).toContain("[sv][mask]alphamerge[rv]");
    expect(graph).toContain("gblur=");
    expect(graph).toContain("overlay=");
  });

  it("uses a solid colour background", () => {
    const graph = g(withEdit((e) => ({ ...e, look: { ...e.look, padding: 10, background: { kind: "color", color: "#112233" } } })));
    expect(graph).toContain("color=c=0x112233");
    expect(graph).not.toContain("gradients=");
  });

  it("feeds an uploaded picture as a looped extra input", () => {
    const plan = buildExportArgs(
      base({
        backgroundImage: "C:/rec/bg.png",
        edit: { ...defaultEdit(), look: { ...defaultEdit().look, padding: 10, background: { kind: "image", file: "bg.png" } } },
      }),
    );
    expect(inputsOf(plan.args)).toContain("C:/rec/bg.png");
    expect(plan.args).toContain("-loop");
  });

  it("maps quality to the H.264 crf", () => {
    const crf = (q: "low" | "medium" | "high") => {
      const { args } = withEdit((e) => ({ ...e, output: { format: "mp4", quality: q } }));
      return args[args.indexOf("-crf") + 1];
    };
    expect([crf("low"), crf("medium"), crf("high")]).toEqual(["28", "22", "18"]);
  });

  it("makes a looping GIF with no audio", () => {
    const plan = withEdit((e) => ({ ...e, output: { format: "gif", quality: "medium" } }));
    expect(g(plan)).toContain("palettegen");
    expect(plan.args).toContain("-an");
    expect(plan.args).not.toContain("libx264");
    expect(plan.args).not.toContain("aac");
  });
});

describe("gradient backgrounds", () => {
  it("keeps every gradient point inside the picture FFmpeg draws on, for any angle and aspect", () => {
    for (const aspect of ["original", "9:16", "1:1"] as const) {
      for (const angle of [0, 30, 45, 90, 135, 200, 270, 360]) {
        const edit: EditState = {
          ...defaultEdit(),
          look: { ...defaultEdit().look, aspect, padding: 10, background: { kind: "gradient", from: "#000000", to: "#ffffff", angle } },
        };
        const graph = graphOf(buildExportArgs(base({ edit })).args);
        const side = Number(/gradients=s=(\d+)x\1/.exec(graph)?.[1]);
        expect(side).toBeGreaterThan(0);
        for (const key of ["x0", "y0", "x1", "y1"]) {
          const v = Number(new RegExp(String.raw`${key}=(-?\d+)`).exec(graph)?.[1]);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(side);
        }
      }
    }
  });
});

describe("zoom regions", () => {
  const withZooms = (zooms: EditState["zooms"]) => graphOf(buildExportArgs(base({ edit: { ...defaultEdit(), zooms } })).args);

  it("adds no zoom filter when there are no regions", () => {
    expect(graphOf(buildExportArgs(base()).args)).not.toContain("zoompan");
  });

  it("zooms the screen before the face is drawn, at the screen size", () => {
    const g = withZooms([{ startMs: 1000, endMs: 3000, level: 2, cx: 0.25, cy: 0.75 }]);
    expect(g).toContain("zoompan=");
    expect(g).toContain("s=1920x1080");
    expect(g.indexOf("zoompan")).toBeLessThan(g.indexOf("[base][face]overlay"));
    expect(g).toContain("0.25");
    expect(g).toContain("0.75");
  });

  it("handles several regions in one expression", () => {
    const g = withZooms([
      { startMs: 1000, endMs: 3000, level: 2, cx: 0.5, cy: 0.5 },
      { startMs: 5000, endMs: 6000, level: 3.5, cx: 0.1, cy: 0.9 },
    ]);
    expect((g.match(/gte\(it,/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect(g).toContain("2.5"); // level 3.5 - 1
  });
});

describe("speed regions and crop in the export", () => {
  const plan = (patch: Partial<EditState>, over: Partial<ExportInput> = {}) => buildExportArgs(base({ edit: { ...defaultEdit(), ...patch }, ...over }));

  it("speeds up video and sound for a region and shortens the result", () => {
    const p = plan({ speeds: [{ startMs: 2000, endMs: 6000, rate: 2 }] });
    const g = graphOf(p.args);
    expect(g).toContain("setpts=PTS/2");
    expect(g).toContain("atempo=2");
    expect(g).toContain("concat=n=3");
    expect(p.outputDurationMs).toBe(2000 + 2000 + 4000);
  });

  it("slows 0.25x with two atempo steps", () => {
    const g = graphOf(plan({ speeds: [{ startMs: 0, endMs: 2000, rate: 0.25 }] }).args);
    expect(g).toContain("atempo=0.5,atempo=0.5");
    expect(g).toContain("setpts=PTS/0.25");
  });

  it("does not touch the timestamps when nothing is sped up", () => {
    const g = graphOf(plan({}).args);
    expect(g).not.toContain("atempo");
    expect(g).not.toContain("PTS/");
  });

  it("crops the screen first and sizes everything from the cropped picture", () => {
    const p = plan({ crop: { x: 0.25, y: 0.1, w: 0.5, h: 0.8 }, zooms: [{ startMs: 0, endMs: 2000, level: 2, cx: 0.5, cy: 0.5 }] });
    const g = graphOf(p.args);
    expect(g).toContain("crop=w=960:h=864");
    expect(g).toContain("scale=960:864");
    expect(g).toContain("s=960x864");
    expect(g.indexOf("crop=w=960")).toBeLessThan(g.indexOf("zoompan"));
    expect(g).toContain("scale=192:192"); // face is 20% of the cropped width
  });

  it("does not crop when the box is the whole picture", () => {
    expect(graphOf(plan({}).args)).not.toContain("crop=w=");
  });
});
