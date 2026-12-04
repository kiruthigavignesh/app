import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ContextMenu } from "./shell/ContextMenu";
import { Icon } from "./shell/Icon";
import type { MenuEntry } from "./shell/menuData";
import { clearSelection, selectForContextMenu, selectOnClick, type SelectionState } from "./selection";
import type { ToastKind } from "./Toasts";
import "./images.css";

interface Shot {
  name: string;
  modifiedMs: number;
  size: number;
}

const MENU = (count: number): MenuEntry[] => [
  { kind: "item", label: "Open", icon: "external_link", action: count === 1 ? "editSelected" : undefined, shortcut: "Enter" },
  { kind: "item", label: "Copy image", icon: "copy", action: count === 1 ? "toggleFavorite" : undefined, shortcut: "Ctrl+C" },
  { kind: "item", label: "Show in folder", icon: "folder_open", action: count === 1 ? "openSelectedFolder" : undefined, shortcut: "Shift+Enter" },
  { kind: "separator" },
  { kind: "item", label: count > 1 ? `Delete ${count} screenshots...` : "Delete screenshot...", icon: "trash_2", action: count > 0 ? "deleteSelected" : undefined, shortcut: "Del" },
];

const fmtSize = (bytes: number) => (bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Image history: every screenshot in the screenshots folder as a thumbnail card, newest first (ShareX's image history). */
export const ImageHistoryView = ({ reloadKey, notify, onBack }: { reloadKey: number; notify: (message: string, kind?: ToastKind) => void; onBack: () => void }) => {
  const [shots, setShots] = useState<Shot[]>([]);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState<SelectionState>(clearSelection());
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setShots(await window.recorderApi.listScreenshots());
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), "error");
    } finally {
      setLoading(false);
    }
  }, [notify]);
  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const names = useMemo(() => shots.map((s) => s.name), [shots]);
  const selected = sel.selected.filter((n) => names.includes(n));
  const single = selected.length === 1 ? selected[0] : undefined;

  const fail = (cause: unknown) => notify(cause instanceof Error ? cause.message : String(cause), "error");
  const deleteSelected = async () => {
    if (selected.length === 0) return;
    try {
      const result = await window.recorderApi.deleteScreenshots(selected);
      if (result.deleted.length > 0) {
        setSel(clearSelection());
        await load();
        notify(result.deleted.length === 1 ? "Screenshot moved to the Recycle Bin" : `${result.deleted.length} screenshots moved to the Recycle Bin`);
      }
    } catch (cause) {
      fail(cause);
    }
  };
  const copy = async (name: string) => {
    try {
      await window.recorderApi.copyScreenshot(name);
      notify("Image copied to the clipboard");
    } catch (cause) {
      fail(cause);
    }
  };
  const open = (name: string) => void window.recorderApi.openScreenshot(name).catch(fail);

  const run = (action: string) => {
    if (!single && action !== "deleteSelected") return;
    if (action === "editSelected" && single) open(single);
    else if (action === "toggleFavorite" && single) void copy(single);
    else if (action === "openSelectedFolder" && single) void window.recorderApi.revealScreenshot(single).catch(fail);
    else if (action === "deleteSelected") void deleteSelected();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Delete") {
      e.preventDefault();
      void deleteSelected();
    } else if (e.ctrlKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setSel({ selected: names, anchor: names[0] });
    } else if (e.ctrlKey && e.key.toLowerCase() === "c" && single) void copy(single);
    else if (e.key === "Enter" && single) {
      if (e.shiftKey) void window.recorderApi.revealScreenshot(single).catch(fail);
      else open(single);
    } else if (e.key === "F5") void load();
  };

  return (
    <div className="img">
      <div className="hist-toolbar">
        <button className="hist-btn icon" onClick={onBack} title="Main window" aria-label="Main window"><Icon name="arrow_left" size={16} /></button>
        <strong className="img-title">Image history</strong>
        <button className="hist-btn" onClick={() => void load()} title="Reload (F5)"><Icon name="refresh_cw" size={16} /> Reload</button>
        <span className="hist-count">{loading ? "Loading..." : `${shots.length} items`}</span>
      </div>

      <div className="img-grid" ref={boxRef} tabIndex={0} onKeyDown={onKeyDown} onClick={(e) => e.target === e.currentTarget && setSel(clearSelection())} onContextMenu={(e) => e.preventDefault()}>
        {!loading && shots.length === 0 && (
          <div className="hist-state"><Icon name="images" size={44} /><span>No image history items</span><small>Capture a screenshot and it will appear here.</small></div>
        )}
        {shots.map((s) => (
          <div
            key={s.name}
            className={`img-card${selected.includes(s.name) ? " selected" : ""}`}
            onClick={(e) => {
              boxRef.current?.focus();
              setSel((cur) => selectOnClick(cur, names, s.name, { ctrl: e.ctrlKey, shift: e.shiftKey }));
            }}
            onDoubleClick={() => open(s.name)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSel((cur) => selectForContextMenu(cur, s.name));
              setMenu({ x: e.clientX, y: e.clientY });
            }}
            title={`${s.name}\n${new Date(s.modifiedMs).toLocaleString()}\n${fmtSize(s.size)}`}
          >
            <div className="img-thumb"><img src={`recfile://screenshots/${encodeURIComponent(s.name)}`} alt="" loading="lazy" decoding="async" /></div>
            <div className="img-name">{new Date(s.modifiedMs).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</div>
          </div>
        ))}
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} entries={MENU(selected.length)} onAction={(id) => run(id)} onClose={() => setMenu(undefined)} />}
    </div>
  );
};
