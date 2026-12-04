import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectManifest } from "../recorder/manifest";
import { ContextMenu } from "./shell/ContextMenu";
import { Icon } from "./shell/Icon";
import { THUMBNAIL_MENU, type ActionId } from "./shell/menuData";
import { clearSelection, selectForContextMenu, selectOnClick, type SelectionState } from "./selection";

const THUMB_W = 200;
const THUMB_H = 150;

interface Props {
  reloadKey: number;
  onEdit: (m: ProjectManifest) => void;
  onStartRecording: () => void;
  /** Called after recordings were deleted so other views can reload. */
  onDeleted: (count: number) => void;
}

/** Main area: every recording as a thumbnail card (newest first), like ShareX's task view. */
export const HomeView = ({ reloadKey, onEdit, onStartRecording, onDeleted }: Props) => {
  const [items, setItems] = useState<ProjectManifest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [ready, setReady] = useState<ReadonlySet<string>>(new Set());
  const [sel, setSel] = useState<SelectionState>(clearSelection());
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const containerRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const listing = await window.recorderApi.listLibrary();
      setItems([...listing.items].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()));
      setError(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  // Make the pictures one at a time so opening the app never starts a pile of FFmpeg runs.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      for (const m of items) {
        if (cancelled) return;
        if (ready.has(m.id) || !m.tracks.screen) continue;
        try {
          await window.recorderApi.ensureThumbnail(m.id);
          if (!cancelled) setReady((prev) => new Set(prev).add(m.id));
        } catch {
          /* no picture for this one; the card shows a placeholder */
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
    // `ready` is deliberately not a dependency: it only records progress.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const ids = useMemo(() => items.map((m) => m.id), [items]);
  const byId = useMemo(() => new Map(items.map((m) => [m.id, m])), [items]);
  const selected = sel.selected.map((id) => byId.get(id)).filter((m): m is ProjectManifest => m !== undefined);

  const setFavorite = async (targets: ProjectManifest[], favorite: boolean) => {
    try {
      const updated = await Promise.all(targets.map((m) => window.recorderApi.updateRecording(m.id, { favorite })));
      setItems((prev) => prev.map((m) => updated.find((u) => u.id === m.id) ?? m));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const deleteSelected = async () => {
    if (selected.length === 0) return;
    try {
      const result = await window.recorderApi.deleteRecordings(selected.map((m) => m.id));
      if (result.deleted.length > 0) {
        setItems((prev) => prev.filter((m) => !result.deleted.includes(m.id)));
        setSel(clearSelection());
        onDeleted(result.deleted.length);
      }
      if (result.skipped.length > 0) setError("Some recordings could not be deleted (one may still be recording).");
      else setError(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const run = (action: ActionId) => {
    const first = selected[0];
    if (action === "editSelected" && first) onEdit(first);
    else if (action === "openSelectedFolder" && first) void window.recorderApi.reveal(first.id);
    else if (action === "deleteSelected") void deleteSelected();
    else if (action === "toggleFavorite") void setFavorite(selected, !selected.every((m) => m.favorite));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Delete" && selected.length > 0) {
      e.preventDefault();
      void deleteSelected();
      return;
    }
    const first = selected[0];
    if (!first || selected.length !== 1) return;
    if (e.key === "Enter" && e.shiftKey) void window.recorderApi.reveal(first.id);
    else if ((e.key === "Enter" && !e.shiftKey) || (e.ctrlKey && e.key.toLowerCase() === "e")) onEdit(first);
  };

  if (!loading && items.length === 0) {
    return (
      <div className="empty-card">
        <div className="empty-head">
          <Icon name="keyboard" size={22} className="accent-icon" />
          <span>Get started</span>
        </div>
        <p className="empty-hint">Record your screen, then edit it. Your recordings will appear here as thumbnails.</p>
        <div className="empty-row">
          <Icon name="circle_check" size={17} className="accent-icon" />
          <span className="mono">Capture ▸ Screen recording</span>
          <span className="desc">Screen, camera and system sound as separate tracks</span>
        </div>
        <div className="empty-row">
          <Icon name="circle_check" size={17} className="accent-icon" />
          <span className="mono">Double-click a thumbnail</span>
          <span className="desc">Edit video: trim, cut, move your face, export MP4</span>
        </div>
        <div className="empty-row">
          <Icon name="circle_x" size={17} />
          <span className="mono">Hotkeys</span>
          <span className="desc">Coming soon</span>
        </div>
        <p style={{ textAlign: "center" }}>
          <button className="primary" onClick={onStartRecording}>Screen recording...</button>
        </p>
        {error && <p role="alert" className="error">{error}</p>}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="thumbs"
      tabIndex={0}
      onKeyDown={onKeyDown}
      onClick={(e) => e.target === e.currentTarget && setSel(clearSelection())}
      onContextMenu={(e) => e.preventDefault()}
    >
      {error && <p role="alert" className="error" style={{ width: "100%", margin: 8 }}>{error}</p>}
      {items.map((m) => {
        const isSelected = sel.selected.includes(m.id);
        return (
          <div
            key={m.id}
            className={`thumb-card${isSelected ? " selected" : ""}`}
            style={{ width: THUMB_W + 10 }}
            onClick={(e) => {
              containerRef.current?.focus();
              setSel((s) => selectOnClick(s, ids, m.id, { ctrl: e.ctrlKey, shift: e.shiftKey }));
            }}
            onDoubleClick={() => onEdit(m)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSel((s) => selectForContextMenu(s, m.id));
              setMenu({ x: e.clientX, y: e.clientY });
            }}
            title={`${m.title}\n${new Date(m.startedAt).toLocaleString()}`}
          >
            <div className="thumb-title">{m.title || "Untitled recording"}</div>
            <div className="thumb-preview" style={{ width: THUMB_W, height: THUMB_H }}>
              {ready.has(m.id) ? (
                <img
                  src={`recfile://${m.id}/thumb.jpg`}
                  alt=""
                  onError={() => setReady((prev) => { const next = new Set(prev); next.delete(m.id); return next; })}
                />
              ) : (
                <Icon name="file_video" size={42} className="thumb-placeholder" />
              )}
              <div className="play-badge"><Icon name="play" size={18} /></div>
              {m.favorite && <span className="fav-badge"><Icon name="star" size={16} /></span>}
            </div>
          </div>
        );
      })}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          entries={THUMBNAIL_MENU(selected.length > 0 && selected.every((m) => m.favorite), selected.length)}
          onAction={run}
          onClose={() => setMenu(undefined)}
        />
      )}
    </div>
  );
};
