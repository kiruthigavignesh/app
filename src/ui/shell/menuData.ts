/**
 * Menu structure modeled on ShareX's main sidebar and popup menus. Items without an `action` are features
 * that are not built yet; they are shown greyed out so the layout matches the original.
 */
import type { CaptureSettings } from "../../settings";

export type ActionId =
  | `monitor:${number}`
  | `window:${string}`
  | `delay:${number}`
  | "capture:fullscreen"
  | "capture:region"
  | "capture:last"
  | "opt:cursor"
  | "ac:copy"
  | "ac:save"
  | "ac:folder"
  | "ac:copyPath"
  | "imageHistory"
  | "record" | "history" | "openFolder" | "about" | "editSelected" | "openSelectedFolder" | "toggleFavorite" | "deleteSelected" | "recordPage" | "settings";

export type MenuEntry =
  | { kind: "separator" }
  | {
      kind: "item";
      label: string;
      icon?: string;
      action?: ActionId;
      shortcut?: string;
      submenu?: MenuEntry[];
      checkable?: boolean;
      checked?: boolean;
      /** Accent-coloured value shown after the label, e.g. the current destination. */
      value?: string;
    };

const sep: MenuEntry = { kind: "separator" };
const item = (label: string, icon?: string, extra: Partial<Extract<MenuEntry, { kind: "item" }>> = {}): MenuEntry => ({
  kind: "item",
  label,
  ...(icon !== undefined && { icon }),
  ...extra,
});

const check = (label: string, icon: string): MenuEntry => item(label, icon, { checkable: true, checked: false });

export const CAPTURE_MENU: MenuEntry[] = [
  item("Fullscreen", "maximize"),
  item("Window", "app_window", { submenu: [item("No windows found")] }),
  item("Monitor", "monitor", { submenu: [item("1. Primary monitor", "monitor")] }),
  item("Region...", "scan"),
  item("Last region", "layers"),
  item("Screen recording...", "video", { action: "record" }),
  item("Screen recording options...", "settings", { action: "recordPage" }),
  item("Screen recording (GIF)...", "film"),
  item("Scrolling capture...", "scroll_text"),
  item("Auto capture...", "clock"),
  sep,
  check("Show cursor", "mouse_pointer_2"),
  item("Screenshot delay:", "timer", {
    value: "0s",
    submenu: [0, 1, 2, 3, 4, 5].map((n) => item(`Screenshot delay: ${n}s`, n === 0 ? "timer_off" : "timer", { checkable: true, checked: n === 0 })),
  }),
];

export interface CaptureMenuState {
  displays: { id: number; label: string }[];
  windows: { id: string; name: string }[];
  capture: CaptureSettings;
}

/** The Capture menu with the real monitors and windows and the current cursor / delay choices. */
export const buildCaptureMenu = (state: CaptureMenuState): MenuEntry[] => {
  const { capture } = state;
  return [
    item("Fullscreen", "maximize", { action: "capture:fullscreen" }),
    item("Window", "app_window", {
      submenu: state.windows.length > 0 ? state.windows.map((w) => item(w.name, "app_window", { action: `window:${w.id}` })) : [item("No windows found")],
    }),
    item("Monitor", "monitor", { submenu: state.displays.map((d) => item(d.label, "monitor", { action: `monitor:${d.id}` })) }),
    item("Region...", "scan", { action: "capture:region" }),
    item("Last region", "layers", capture.lastRegion ? { action: "capture:last" } : {}),
    ...CAPTURE_MENU.slice(5, 10),
    sep,
    item("Show cursor", "mouse_pointer_2", { checkable: true, checked: capture.showCursor, action: "opt:cursor" }),
    item("Screenshot delay:", "timer", {
      value: `${capture.delaySec}s`,
      submenu: [0, 1, 2, 3, 4, 5, 10].map((n) =>
        item(`Screenshot delay: ${n}s`, n === 0 ? "timer_off" : "timer", { checkable: true, checked: n === capture.delaySec, action: `delay:${n}` }),
      ),
    }),
  ];
};

const AFTER_CAPTURE_ACTIONS: Record<string, { action: ActionId; key: keyof CaptureSettings }> = {
  "Copy image to clipboard": { action: "ac:copy", key: "copyToClipboard" },
  "Save image to file": { action: "ac:save", key: "saveToFile" },
  "Show file in explorer": { action: "ac:folder", key: "showInFolder" },
  "Copy file path to clipboard": { action: "ac:copyPath", key: "copyPath" },
};

/** The After capture tasks menu: the tasks that exist are live check items, the rest stay greyed out. */
export const buildAfterCaptureMenu = (capture: CaptureSettings): MenuEntry[] =>
  AFTER_CAPTURE_MENU.map((entry) => {
    if (entry.kind !== "item") return entry;
    const live = AFTER_CAPTURE_ACTIONS[entry.label];
    return live ? { ...entry, action: live.action, checked: capture[live.key] === true } : entry;
  });

export const UPLOAD_MENU: MenuEntry[] = [
  item("Upload file...", "file_up"),
  item("Upload folder...", "folder_up"),
  item("Upload clipboard...", "clipboard"),
  item("Upload text...", "file_text"),
  item("Upload URL...", "link"),
  item("Drag and drop upload...", "mouse_pointer_2"),
  item("Shorten URL...", "link_2"),
];

export const WORKFLOWS_MENU: MenuEntry[] = [item("Add workflows from Hotkey settings...", "keyboard")];

export const AFTER_CAPTURE_MENU: MenuEntry[] = [
  check("Show quick task menu", "menu"),
  check('Show "After capture" window', "app_window"),
  check("Beautify image", "sparkles"),
  item("Add image effects", "wand_sparkles", { submenu: [item("No image effect presets")] }),
  check("Open in image editor", "pen_line"),
  check("Copy image to clipboard", "clipboard_copy"),
  check("Pin to screen", "pin"),
  check("Print image", "printer"),
  check("Save image to file", "save"),
  check("Save image to file as...", "save_pen"),
  check("Save thumbnail image to file", "image_down"),
  check("Perform actions", "terminal"),
  check("Copy file to clipboard", "clipboard_copy"),
  check("Copy file path to clipboard", "clipboard_list"),
  check("Copy folder path to clipboard", "folder_bookmark"),
  check("Show file in explorer", "folder_open"),
  check("Analyze image", "bot"),
  check("Scan QR code", "qr_code"),
  check("Recognize text (OCR)", "scan_text"),
  check('Show "Before upload" window', "app_window"),
  check("Upload image to host", "upload_cloud"),
  check("Delete file locally", "trash_2"),
];

export const AFTER_UPLOAD_MENU: MenuEntry[] = [
  check('Show "After upload" window', "app_window"),
  check("Shorten URL", "link_2"),
  check("Share URL", "share_2"),
  check("Copy URL to clipboard", "clipboard_copy"),
  check("Open URL", "external_link"),
  check("Show QR code window", "qr_code"),
];

export const DESTINATIONS_MENU: MenuEntry[] = [
  item("Image uploader:", "image", { value: "Imgur", submenu: [item("Imgur", undefined, { checkable: true, checked: true })] }),
  item("Text uploader:", "file_text", { value: "Pastebin", submenu: [item("Pastebin", undefined, { checkable: true, checked: true })] }),
  item("File uploader:", "file_up", { value: "Dropbox", submenu: [item("Dropbox", undefined, { checkable: true, checked: true })] }),
  item("URL shortener:", "link_2", { value: "Bitly", submenu: [item("Bitly", undefined, { checkable: true, checked: true })] }),
  item("URL sharing service:", "share_2", { value: "Email", submenu: [item("Email", undefined, { checkable: true, checked: true })] }),
];

export const DEBUG_MENU: MenuEntry[] = [
  item("Show debug log...", "file_text"),
  item("Test image upload", "image_up"),
  item("Test text upload", "file_up"),
  item("Test file upload", "upload"),
  item("Test URL shortener", "link_2"),
  item("Test URL sharing", "share_2"),
];

export interface ToolCategory {
  title: string;
  tools: { label: string; icon: string }[];
}

export const TOOL_CATEGORIES: ToolCategory[] = [
  {
    title: "Screen & color",
    tools: [
      { label: "Color picker...", icon: "palette" },
      { label: "Mouse highlighter...", icon: "mouse_pointer_click" },
      { label: "Pin to screen...", icon: "pin" },
      { label: "Ruler...", icon: "ruler" },
      { label: "Screen color picker...", icon: "pipette" },
    ],
  },
  {
    title: "Images",
    tools: [
      { label: "Background remover...", icon: "eraser" },
      { label: "Icon converter...", icon: "file_image" },
      { label: "Image beautifier...", icon: "sparkles" },
      { label: "Image combiner...", icon: "combine" },
      { label: "Image comparer...", icon: "images" },
      { label: "Image converter...", icon: "refresh_cw" },
      { label: "Image editor...", icon: "image" },
      { label: "Image effects...", icon: "wand_sparkles" },
      { label: "Image resizer...", icon: "maximize_2" },
      { label: "Image splitter...", icon: "split" },
      { label: "Image thumbnailer...", icon: "shrink" },
      { label: "Image viewer...", icon: "eye" },
      { label: "Image watermark...", icon: "stamp" },
    ],
  },
  {
    title: "Video",
    tools: [
      { label: "Animated GIF maker...", icon: "film" },
      { label: "Animated GIF trimmer...", icon: "scissors_square" },
      { label: "Video converter...", icon: "file_video" },
      { label: "Video player...", icon: "circle_play" },
      { label: "Video thumbnailer...", icon: "clapperboard" },
      { label: "Video trimmer...", icon: "scissors" },
    ],
  },
  {
    title: "Data & text",
    tools: [
      { label: "Analyze image...", icon: "bot" },
      { label: "Hash checker...", icon: "hash" },
      { label: "Index folder...", icon: "folder_tree" },
      { label: "Metadata...", icon: "tags" },
      { label: "OCR...", icon: "scan_text" },
      { label: "QR code...", icon: "qr_code" },
      { label: "Remote storage browser...", icon: "cloud" },
    ],
  },
  {
    title: "System",
    tools: [
      { label: "Borderless window...", icon: "frame" },
      { label: "Clipboard viewer...", icon: "clipboard_list" },
      { label: "Inspect window...", icon: "scan_search" },
      { label: "Monitor test...", icon: "monitor" },
      { label: "Network monitor...", icon: "activity" },
    ],
  },
];

export interface SidebarItem {
  label: string;
  icon: string;
  /** Opens a popup menu to the right of the button. */
  menu?: MenuEntry[];
  /** Opens the grid flyout of tools. */
  tools?: boolean;
  action?: ActionId;
  /** A divider line is drawn above this item. */
  separatorBefore?: boolean;
}

/**
 * Same order, labels and icons as ShareX's sidebar. Not carried over: "Donate...", "Follow ShareX..." and "Discord..."
 * (they point at ShareX's own accounts); "Screenshots folder..." is called "Recordings folder..." here.
 */
export const SIDEBAR: SidebarItem[] = [
  { label: "Capture", icon: "camera", menu: CAPTURE_MENU },
  { label: "Upload", icon: "upload", menu: UPLOAD_MENU },
  { label: "Workflows", icon: "list_checks", menu: WORKFLOWS_MENU },
  { label: "Tools", icon: "wrench", tools: true },
  { label: "After capture tasks", icon: "image_up", menu: AFTER_CAPTURE_MENU, separatorBefore: true },
  { label: "After upload tasks", icon: "cloud_upload", menu: AFTER_UPLOAD_MENU },
  { label: "Destinations", icon: "server", menu: DESTINATIONS_MENU },
  { label: "Application settings...", icon: "settings", separatorBefore: true, action: "settings" },
  { label: "Task settings...", icon: "sliders_horizontal" },
  { label: "Hotkey settings...", icon: "keyboard" },
  { label: "Destination settings...", icon: "cloud_cog" },
  { label: "Custom uploader settings...", icon: "cloud" },
  { label: "Recordings folder...", icon: "folder_open", action: "openFolder", separatorBefore: true },
  { label: "History...", icon: "history", action: "history" },
  { label: "Image history...", icon: "images", action: "imageHistory" },
  { label: "Debug", icon: "bug", menu: DEBUG_MENU },
  { label: "About...", icon: "info", action: "about", separatorBefore: true },
];

/** Right-click menu on a recording's thumbnail. */
export const THUMBNAIL_MENU = (favorite: boolean, count: number): MenuEntry[] => [
  { kind: "item", label: "Edit video...", icon: "scissors", action: count === 1 ? "editSelected" : undefined, shortcut: "Ctrl+E" },
  { kind: "item", label: "Open folder", icon: "folder_open", action: count === 1 ? "openSelectedFolder" : undefined, shortcut: "Shift+Enter" },
  { kind: "separator" },
  { kind: "item", label: favorite ? "Remove from favorites" : "Add to favorites", icon: "star", action: "toggleFavorite" },
  { kind: "separator" },
  { kind: "item", label: count > 1 ? `Delete ${count} recordings...` : "Delete recording...", icon: "trash_2", action: count > 0 ? "deleteSelected" : undefined, shortcut: "Del" },
];
