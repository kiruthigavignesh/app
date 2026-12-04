# Teaching Recorder

Windows desktop app (Electron + React + TypeScript). Records the **screen**, the **camera** and **system sound** as separate files, keeps a searchable **library** of recordings, and edits them (trim, cut, face, background, zoom) and exports MP4/GIF.

## Run it
Requires Node.js 22+ (tested with Node 24) on Windows.

```
cd app
npm install
npm run dev
```
If the app crashes on start with `Cannot read properties of undefined (reading 'registerSchemesAsPrivileged')`, your terminal has `ELECTRON_RUN_AS_NODE` set (VS Code can do this). Clear it first: PowerShell `Remove-Item Env:ELECTRON_RUN_AS_NODE`, then `npm run dev`.

## The window (modeled on ShareX's UI)
- Custom 38 px title bar: theme toggle (dark is the default), always-on-top pin, minimize, maximize, close.
- Left sidebar with the same items and icons as ShareX (Lucide icons). A chevron opens a popup menu to the right; **Tools** opens a grid flyout. Items for features not built yet are greyed out ("Coming soon").
- Main area: every recording as a 200×150 thumbnail card, newest first. Click selects (Ctrl+click toggles, Shift+click selects a range), double-click or Enter opens the editor, right-click shows a menu, **Delete** key or right-click ▸ Delete removes the selected recordings (asks first, then moves the folder to the Recycle Bin; History has a Delete button too). When there are no recordings, a "Get started" card appears.
- Working today from the sidebar: **Application settings...**, **Capture ▸ Screen recording...** (floating bars), **Recordings folder...**, **History...** (search), **About...**.
- Left out on purpose: ShareX's "Donate...", "Follow ShareX..." and "Discord..." (they point at ShareX's own accounts). "Screenshots folder..." is called "Recordings folder...".
- Colors, sizes and fonts come from ShareX's source (accent #09AAFF, Segoe UI 13 px). The Record, History and Edit pages use the same colors and controls but their layouts are still the earlier ones.

## Use it
**Recording with the floating bars** (sidebar ▸ Capture ▸ **Screen recording...**, or the "Screen recording..." button on the empty Get-started card):
1. A small always-on-top **recorder bar** appears at the top of the screen: red **Record** button, system sound, camera and 3-second start delay toggles (remembered), a list of what to record (screens and windows), a gear for the full options page, and × (or Esc) to close. Drag it anywhere.
2. Press **Record**. The main window minimizes and a **control bar** shows the countdown, then the timer (`mm:ss:ff`) with **Pause / Resume**, **Stop** (saves) and **Abort** (throws the recording away: it goes to the Recycle Bin).
3. When saving is done the main window comes back and the new recording is in the list.
Both bars are hidden from screen capture, so they never show up in the video. If recording cannot start, the main window returns on the **Screen recording options...** page with the error.

**Screen recording options...** (Capture menu) is the older full page: pick a screen/window with thumbnails, title, camera choice with live preview, Start / Pause / Stop.

**Application settings** (sidebar ▸ Application settings...), laid out like ShareX's (sections on the left, cards on the right):
- **General:** Dark / Light theme. **Recording:** the starting choices of the floating recorder bar (system sound, camera, start delay). **Storage:** the recordings folder: Open, Change... (new recordings go there from now on; old ones are not moved) and Use default. The choice is kept in `settings.json` in the app's data folder. **About.**
- Small **toast** messages in the bottom-right corner confirm things like "Recording saved", "Moved to the Recycle Bin" and a changed folder; click one to dismiss it.

**History window** (sidebar ▸ History...), laid out like ShareX's:
- Top toolbar: search box (live as you type, 220 ms delay; `*` and `?` wildcards; several words must all match title, tags or notes; `Ctrl+F` focuses it, `Esc` or × clears it), **Advanced** (tag, date range, has camera, has system sound), **Favorites**, **Stats**, **Reload** (also F5) and an item count.
- Left: list with Date / Title / Details columns. Click, Ctrl+click, Shift+click and Ctrl+A select; arrows move; double-click or Enter opens the editor; Shift+Enter opens the folder; **Delete** removes the selection (asks first, then Recycle Bin); right-click shows a menu. Drag the thin bar between the list and the right pane to resize it (remembered).
- Right: the advanced filters (when open) and a preview of the selected recording with title, tags and notes, **Edit video**, **Show files** and **Delete**. Several selected items show bulk Favorite / Delete.
- Different from ShareX: its Advanced panel replaces the search box; here the filters combine with it. ShareX's Import and Settings buttons are left out (they have no meaning here yet).

**Editor** (double-click a recording on the main window, or **Edit video** in History). It opens full-screen with a preview, a timeline underneath and a settings panel on the right.
- **Preview + play bar:** Space plays/pauses; drag the seek bar or click the timeline.
- **Timeline:** Screen, Face and System-sound bars. Scissors tool: click where a cut starts, then where it ends (cuts are removed from every lane; "Put back" restores). "Start here / End here" set the overall trim. Aspect dropdown: Original, 16:9, 9:16, 1:1, 4:3.
- **Face:** drag it on the picture; circle or rectangle; size; show only between two moments; ±50 ms sync nudge. **System sound:** mute, volume, start/end, sync nudge.
- **Appearance:** Padding, Roundness and Shadow sliders; **Background**: Image (12 built-in wallpaper blends or *Upload Custom*), Color, Gradient. All of it is drawn into the exported video too.
- **Export:** MP4 or GIF, quality Low / Medium / High (MP4 = H.264 CRF 28 / 22 / 18; GIF = 480 / 720 / 1080 px wide, 15 fps, no sound). Never overwrites a file without asking.
- **Save Project / Load Project:** the edit settings as a small `.trproj` file.
- Undo / Redo (Ctrl+Z / Ctrl+Y). Changes autosave to `project.json`; your original recordings are never modified.
- **Zoom regions:** press **Z** (or the magnifier button) to add a zoom at the playhead; it appears in the top "Zoom" lane. Drag the block to move it, drag its edges to resize it, **Delete** removes it. Pick 1.25x, 1.5x, 1.8x, 2.2x, 3.5x or 5x in the right panel. While a region is selected (and paused) the picture shows a green box: click or drag to choose where the zoom looks. Click the timeline to deselect and see the real zoomed preview. Zooms ease in and out over 0.4 s. The face is not zoomed. Zooms are exported too.
- **Playback speed regions:** press **S** (or the gauge button) to add a speed change at the playhead, in its own lane. Choose 0.25x, 0.5x, 0.75x, 1.25x, 1.5x, 1.75x or 2x on the right. Move/resize/delete like zoom regions. The sound follows the speed with the pitch kept (preview and export). The "final video" length accounts for it.
- **Crop Video:** shows the whole picture with a box; drag it or its edges/corners. Everything else (zoom, face, background) works on the cropped picture. "Reset crop" undoes it.
- **Timeline zoom:** **Ctrl + scroll** zooms the timeline at the pointer, **Shift + Ctrl + scroll** slides it, **Fit** shows everything again.
- Shown but switched off ("coming in a later step"): Video Effects (Motion Blur, Blur BG), auto-zoom and notes tools.
- The first time you open a recording, a seekable copy is made in its `.cache` folder (needed because browser recordings have no length or seek index). Safe to delete.

Recordings are saved to `Videos\TeachingRecorder\<recording-id>\` as `screen.webm`, `presenter.webm` (camera), `system.webm` and `project.json`. A folder without `project.json` is a recording that was interrupted; its `.webm` files are still playable and the library shows a notice.

## Microphone is switched off for now
Your microphones currently deliver silence in Windows (verified with a separate tool), so mic recording is disabled in `src/features.ts` (`mic: false`). The code is still there. When Windows "Test your microphone" shows a moving bar, set `mic: true` and restart.

## Test and build
```
npm test
npm run typecheck
npm run build
```

## Layout
- `electron/` main process: capture sources, files, library read/update, `recfile://` playback
- `src/recorder/` three-track recorder, manifest, level meters
- `src/library/` search, edit-validation, recording mapping (all unit-tested)
- `src/ui/` Record and Library screens

## Not built yet
Face position that changes during the video, screenshots, and the rest of the ShareX feature list (see `docs/architecture/sharex-and-target-architecture.md`, Part 3).

## Known limits
- The export engine was verified on a real recording (FFmpeg ran, correct length, face drawn as circle and rectangle). The new look (background, rounded corners, shadow, aspect ratios, image background, GIF) was exported from a real recording and checked by eye. The editor page was opened off-screen and screenshotted, but buttons such as Upload Custom, Save/Load Project and the Export dialog have not been clicked through automatically.
- If the app is ever packaged as an installer, `ffmpeg-static` must be unpacked from the app archive.
