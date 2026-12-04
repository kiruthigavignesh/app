import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { LibraryListing } from "../env";
import { buildStats } from "../library/stats";
import { formatDuration, toRecording } from "../library/recording";
import { applyFilter, type RecordingFilter } from "../library/search";
import type { ProjectManifest } from "../recorder/manifest";
import { ContextMenu } from "./shell/ContextMenu";
import { Icon } from "./shell/Icon";
import { THUMBNAIL_MENU, type ActionId } from "./shell/menuData";
import { clearSelection, selectForContextMenu, selectOnClick, type SelectionState } from "./selection";
import "./history.css";

const SEARCH_DEBOUNCE_MS = 220;
const SPLIT_KEY = "history.listWidth";
const MIN_LIST = 340;

const useDebounced = <T,>(value: T, ms: number): T => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return debounced;
};

const NO_ADVANCED = { tag: "", dateFrom: "", dateTo: "", hasPresenter: false, hasSystemAudio: false, favoritesOnly: false };
const fmtDate = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "short", timeStyle: "short" });

const readWidth = (): number => {
  try {
    const v = Number(window.localStorage.getItem(SPLIT_KEY));
    return Number.isFinite(v) && v >= MIN_LIST ? v : 620;
  } catch {
    return 620;
  }
};

interface Props {
  reloadKey: number;
  onEdit: (m: ProjectManifest) => void;
  onDeleted: (count: number) => void;
  onBack: () => void;
}

/** History window, laid out like ShareX's: toolbar on top, list on the left, filters and preview on the right. */
export const LibraryView = ({ reloadKey, onEdit, onDeleted, onBack }: Props) => {
  const [listing, setListing] = useState<LibraryListing>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [text, setText] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [adv, setAdv] = useState(NO_ADVANCED);
  const [sel, setSel] = useState<SelectionState>(clearSelection());
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const [statsOpen, setStatsOpen] = useState(false);
  const [listWidth, setListWidth] = useState(readWidth);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setListing(await window.recorderApi.listLibrary());
      setLoadError(undefined);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  // Ctrl+F focuses the search box; F5 reloads (like ShareX's History window).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!searchRef.current?.offsetParent) return; // this page is hidden
      if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      } else if (e.key === "F5") {
        e.preventDefault();
        void load();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [load]);

  const debouncedText = useDebounced(text, SEARCH_DEBOUNCE_MS);
  const debouncedAdv = useDebounced(adv, SEARCH_DEBOUNCE_MS);

  const items = useMemo(() => listing?.items ?? [], [listing]);
  const byId = useMemo(() => new Map(items.map((m) => [m.id, m])), [items]);
  const allTags = useMemo(() => [...new Set(items.flatMap((m) => m.tags))].sort((a, b) => a.localeCompare(b)), [items]);

  const results = useMemo(() => {
    const filter: RecordingFilter = {
      text: debouncedText,
      tag: debouncedAdv.tag || undefined,
      dateFrom: debouncedAdv.dateFrom || undefined,
      dateTo: debouncedAdv.dateTo || undefined,
      hasPresenter: debouncedAdv.hasPresenter || undefined,
      hasSystemAudio: debouncedAdv.hasSystemAudio || undefined,
      favoritesOnly: debouncedAdv.favoritesOnly || undefined,
    };
    return applyFilter(items.map(toRecording), filter).map((r) => byId.get(r.id)).filter((m): m is ProjectManifest => m !== undefined);
  }, [items, byId, debouncedText, debouncedAdv]);
  const ids = useMemo(() => results.map((m) => m.id), [results]);

  // Drop selections that are no longer in the list; after a filter change select the first result (like ShareX).
  useEffect(() => {
    setSel((s) => {
      const kept = s.selected.filter((id) => ids.includes(id));
      if (kept.length === s.selected.length && kept.length > 0) return s;
      const first = ids[0];
      return kept.length > 0 ? { selected: kept, anchor: s.anchor } : first ? { selected: [first], anchor: first } : clearSelection();
    });
  }, [ids]);

  const selected = sel.selected.map((id) => byId.get(id)).filter((m): m is ProjectManifest => m !== undefined);
  const single = selected.length === 1 ? selected[0] : undefined;

  const replaceItem = (updated: ProjectManifest) =>
    setListing((l) => (l ? { ...l, items: l.items.map((m) => (m.id === updated.id ? updated : m)) } : l));

  const fail = (cause: unknown) => setLoadError(cause instanceof Error ? cause.message : String(cause));

  const setFavorite = async (targets: ProjectManifest[], favorite: boolean) => {
    try {
      const updated = await Promise.all(targets.map((m) => window.recorderApi.updateRecording(m.id, { favorite })));
      setListing((l) => (l ? { ...l, items: l.items.map((m) => updated.find((u) => u.id === m.id) ?? m) } : l));
    } catch (cause) {
      fail(cause);
    }
  };

  const deleteSelected = async () => {
    if (selected.length === 0) return;
    try {
      const result = await window.recorderApi.deleteRecordings(selected.map((m) => m.id));
      if (result.deleted.length > 0) {
        setSel(clearSelection());
        await load();
        onDeleted(result.deleted.length);
      }
      if (result.skipped.length > 0) setLoadError("Some recordings could not be deleted (one may still be recording).");
    } catch (cause) {
      fail(cause);
    }
  };

  const run = (action: ActionId) => {
    if (action === "editSelected" && single) onEdit(single);
    else if (action === "openSelectedFolder" && single) void window.recorderApi.reveal(single.id);
    else if (action === "toggleFavorite") void setFavorite(selected, !selected.every((m) => m.favorite));
    else if (action === "deleteSelected") void deleteSelected();
  };

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Delete" && selected.length > 0) {
      e.preventDefault();
      void deleteSelected();
    } else if (e.ctrlKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setSel({ selected: ids, anchor: ids[0] });
    } else if (e.key === "Enter" && single) {
      if (e.shiftKey) void window.recorderApi.reveal(single.id);
      else onEdit(single);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && ids.length > 0) {
      e.preventDefault();
      const current = sel.selected[sel.selected.length - 1];
      const at = current ? ids.indexOf(current) : -1;
      const next = ids[Math.min(ids.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) setSel((s) => selectOnClick(s, ids, next, { shift: e.shiftKey }));
    }
  };

  // Drag the splitter between the list and the right pane; the width is remembered.
  const dragSplit = useRef<{ x0: number; w0: number } | undefined>(undefined);
  const onSplitDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragSplit.current = { x0: e.clientX, w0: listWidth };
  };
  const onSplitMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragSplit.current;
    const total = mainRef.current?.getBoundingClientRect().width;
    if (!d || !total) return;
    setListWidth(Math.round(Math.min(total - 330, Math.max(MIN_LIST, d.w0 + e.clientX - d.x0))));
  };
  const onSplitUp = () => {
    if (!dragSplit.current) return;
    dragSplit.current = undefined;
    try {
      window.localStorage.setItem(SPLIT_KEY, String(listWidth));
    } catch {
      /* the width just is not remembered */
    }
  };

  const filtering = text.trim() !== "" || JSON.stringify(adv) !== JSON.stringify(NO_ADVANCED);
  const resetFilters = () => setAdv(NO_ADVANCED);
  const favoritesOn = adv.favoritesOnly;

  return (
    <div className="hist">
      <div className="hist-toolbar">
        <button className="hist-btn icon" onClick={onBack} title="Main window" aria-label="Main window">
          <Icon name="arrow_left" size={16} />
        </button>
        <div className="hist-search">
          <input
            ref={searchRef}
            type="text"
            placeholder="Search titles, tags and notes"
            aria-label="Search recordings"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setText("")}
          />
          {text ? (
            <button className="hist-clear" aria-label="Clear search" onClick={() => setText("")}><Icon name="x" size={14} /></button>
          ) : (
            <Icon name="search" size={16} className="hist-search-icon" />
          )}
        </div>
        <button className={`hist-btn${advancedOpen ? " active" : ""}`} onClick={() => setAdvancedOpen((o) => !o)} aria-pressed={advancedOpen}>
          <Icon name="filter" size={16} /> Advanced
        </button>
        <button className={`hist-btn${favoritesOn ? " active" : ""}`} onClick={() => setAdv((a) => ({ ...a, favoritesOnly: !a.favoritesOnly }))} aria-pressed={favoritesOn}>
          <Icon name="star" size={16} /> Favorites
        </button>
        <button className="hist-btn" onClick={() => setStatsOpen(true)}>
          <Icon name="chart_bar" size={16} /> Stats
        </button>
        <button className="hist-btn" onClick={() => void load()} title="Reload (F5)">
          <Icon name="refresh_cw" size={16} /> Reload
        </button>
        <span className="hist-count">
          {loading ? "Loading..." : filtering ? `${results.length} of ${items.length} items` : `${items.length} items`}
        </span>
      </div>

      {loadError && <p role="alert" className="error hist-note">Problem: {loadError}</p>}
      {listing && listing.incomplete > 0 && (
        <p className="warn hist-note">{listing.incomplete} unfinished recording folder(s) found (the app closed while recording). Their files are still in Videos\TeachingRecorder.</p>
      )}
      {listing?.errors.map((e) => <p key={e} className="warn hist-note">Skipped unreadable recording: {e}</p>)}

      <div className="hist-main" ref={mainRef} style={{ gridTemplateColumns: `${listWidth}px 10px minmax(0, 1fr)` }}>
        <div className="hist-list-panel">
          <div className="hist-row hist-head">
            <span />
            <span>Date</span>
            <span>Title</span>
            <span>Details</span>
          </div>
          <div
            className="hist-list"
            ref={listRef}
            tabIndex={0}
            role="listbox"
            aria-label="Recordings"
            aria-multiselectable="true"
            onKeyDown={onListKeyDown}
          >
            {loading && items.length === 0 && (
              <div className="hist-state"><Icon name="loader_circle" size={44} className="hist-spin accent-icon" /><span>Loading...</span></div>
            )}
            {!loading && results.length === 0 && (
              <div className="hist-state">
                <Icon name="history" size={44} />
                <span>{items.length === 0 ? "No history items" : "No items match the current filters"}</span>
              </div>
            )}
            {results.map((m) => {
              const isSel = sel.selected.includes(m.id);
              return (
                <div
                  key={m.id}
                  role="option"
                  aria-selected={isSel}
                  className={`hist-row hist-item${isSel ? " selected" : ""}`}
                  onClick={(e) => {
                    listRef.current?.focus();
                    setSel((s) => selectOnClick(s, ids, m.id, { ctrl: e.ctrlKey, shift: e.shiftKey }));
                  }}
                  onDoubleClick={() => onEdit(m)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSel((s) => selectForContextMenu(s, m.id));
                    setMenu({ x: e.clientX, y: e.clientY });
                  }}
                >
                  <span className="hist-type"><Icon name={m.favorite ? "star" : "film"} size={16} /></span>
                  <span className="hist-cell">{fmtDate(m.startedAt)}</span>
                  <span className="hist-cell">{m.title || "Untitled recording"}</span>
                  <span className="hist-cell dim">{formatDuration(m.wallDurationMs)}{m.tags.length > 0 ? ` · ${m.tags.join(", ")}` : ""}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="hist-split" onPointerDown={onSplitDown} onPointerMove={onSplitMove} onPointerUp={onSplitUp} role="separator" aria-orientation="vertical" />

        <div className="hist-right">
          {advancedOpen && (
            <div className="hist-advanced">
              <div className="hist-adv-head">
                <strong>Advanced filters</strong>
                <button className="hist-btn icon" onClick={resetFilters} title="Reset filters" aria-label="Reset filters"><Icon name="rotate_ccw" size={16} /></button>
              </div>
              <label className="hist-field">Tag
                <select value={adv.tag} onChange={(e) => setAdv({ ...adv, tag: e.target.value })}>
                  <option value="">Any</option>
                  {allTags.map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
              <div className="hist-two">
                <label className="hist-field">From <input type="date" value={adv.dateFrom} onChange={(e) => setAdv({ ...adv, dateFrom: e.target.value })} /></label>
                <label className="hist-field">To <input type="date" value={adv.dateTo} onChange={(e) => setAdv({ ...adv, dateTo: e.target.value })} /></label>
              </div>
              <label className="hist-check"><input type="checkbox" checked={adv.hasPresenter} onChange={(e) => setAdv({ ...adv, hasPresenter: e.target.checked })} /> Has camera</label>
              <label className="hist-check"><input type="checkbox" checked={adv.hasSystemAudio} onChange={(e) => setAdv({ ...adv, hasSystemAudio: e.target.checked })} /> Has system sound</label>
            </div>
          )}

          <div className="hist-preview-area">
            {selected.length === 0 && (
              <div className="hist-state"><Icon name="mouse_pointer_click" size={40} /><span>Select an item to preview</span></div>
            )}
            {selected.length > 1 && (
              <div className="hist-state">
                <Icon name="film" size={40} />
                <span>{selected.length} items selected</span>
                <div className="hist-actions">
                  <button className="hist-btn" onClick={() => run("toggleFavorite")}><Icon name="star" size={16} /> Favorite</button>
                  <button className="hist-btn danger" onClick={() => void deleteSelected()}><Icon name="trash_2" size={16} /> Delete</button>
                </div>
              </div>
            )}
            {single && <Detail key={single.id} manifest={single} onUpdated={replaceItem} onEdit={onEdit} onDelete={() => void deleteSelected()} />}
          </div>
        </div>
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          entries={THUMBNAIL_MENU(selected.length > 0 && selected.every((m) => m.favorite), selected.length)}
          onAction={run}
          onClose={() => setMenu(undefined)}
        />
      )}

      {statsOpen && (
        <div className="scrim" onClick={() => setStatsOpen(false)}>
          <div className="dialog hist-stats" role="dialog" aria-label="History statistics" onClick={(e) => e.stopPropagation()}>
            <h2>History statistics</h2>
            <pre>{buildStats(items)}</pre>
            <div className="dialog-footer"><button className="primary" onClick={() => setStatsOpen(false)}>Close</button></div>
          </div>
        </div>
      )}
    </div>
  );
};

const fileUrl = (id: string, track: string) => `recfile://${id}/${track}.webm`;

const Detail = ({
  manifest,
  onUpdated,
  onEdit,
  onDelete,
}: {
  manifest: ProjectManifest;
  onUpdated: (m: ProjectManifest) => void;
  onEdit: (m: ProjectManifest) => void;
  onDelete: () => void;
}) => {
  const [title, setTitle] = useState(manifest.title);
  const [tags, setTags] = useState(manifest.tags.join(", "));
  const [notes, setNotes] = useState(manifest.notes);
  const [message, setMessage] = useState<string>();

  const save = async () => {
    try {
      const updated = await window.recorderApi.updateRecording(manifest.id, {
        title,
        tags: tags.split(",").map((t) => t.trim()),
        notes,
      });
      onUpdated(updated);
      setMessage("Saved");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <div className="hist-detail">
      <div className="hist-preview">
        {manifest.tracks.screen ? (
          <video src={fileUrl(manifest.id, "screen")} controls preload="metadata" />
        ) : (
          <div className="hist-state"><Icon name="file" size={38} /><span>No preview</span></div>
        )}
      </div>
      {manifest.tracks.presenter && <video src={fileUrl(manifest.id, "presenter")} controls preload="metadata" className="hist-mini" />}
      {manifest.tracks.system && <audio src={fileUrl(manifest.id, "system")} controls preload="metadata" />}
      <label className="hist-field">Title <input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="hist-field">Tags (comma separated) <input value={tags} onChange={(e) => setTags(e.target.value)} /></label>
      <label className="hist-field">Notes <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} /></label>
      <div className="hist-actions">
        <button className="hist-btn primary" onClick={() => onEdit(manifest)}><Icon name="scissors" size={16} /> Edit video</button>
        <button className="hist-btn" onClick={() => void save()}>Save details</button>
        <button className="hist-btn" onClick={() => void window.recorderApi.reveal(manifest.id)}><Icon name="folder_open" size={16} /> Show files</button>
        <button className="hist-btn danger" onClick={onDelete}><Icon name="trash_2" size={16} /> Delete</button>
        {message && <span role="status" className="hist-msg">{message}</span>}
      </div>
    </div>
  );
};
