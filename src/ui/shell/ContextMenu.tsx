import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import type { ActionId, MenuEntry } from "./menuData";

interface ListProps {
  entries: MenuEntry[];
  onAction: (id: ActionId) => void;
  flip: boolean;
  nested?: boolean;
}

const MenuList = ({ entries, onAction, flip, nested }: ListProps) => {
  const [open, setOpen] = useState<number>();
  return (
    <div className={`menu${nested ? " submenu" : ""}${flip ? " flip" : ""}`} role="menu">
      {entries.map((entry, i) => {
        if (entry.kind === "separator") return <div key={`sep-${i}`} className="menu-sep" role="separator" />;
        const enabled = entry.action !== undefined;
        const hasSub = entry.submenu !== undefined;
        return (
          <div
            key={`${entry.label}-${i}`}
            className={`menu-item${enabled || hasSub ? "" : " disabled"}${entry.checked ? " checked" : ""}${open === i ? " hover" : ""}`}
            role="menuitem"
            aria-disabled={!enabled && !hasSub}
            title={enabled || hasSub ? undefined : "Coming soon"}
            onMouseEnter={() => setOpen(hasSub ? i : undefined)}
            onClick={() => {
              if (entry.action) onAction(entry.action);
            }}
          >
            <span>{entry.checkable && entry.checked ? <Icon name="check" className="accent-icon" /> : entry.icon ? <Icon name={entry.icon} className="accent-icon" /> : null}</span>
            <span>
              {entry.label}
              {entry.value && <> <span className="value">{entry.value}</span></>}
            </span>
            <span>
              {entry.shortcut && <span className="shortcut">{entry.shortcut}</span>}
              {hasSub && <Icon name="chevron_right" size={14} />}
            </span>
            {hasSub && open === i && entry.submenu && <MenuList entries={entry.submenu} onAction={onAction} flip={flip} nested />}
          </div>
        );
      })}
    </div>
  );
};

interface Props {
  x: number;
  y: number;
  entries: MenuEntry[];
  onAction: (id: ActionId) => void;
  onClose: () => void;
}

/** Popup menu in ShareX's compact style. Closes on Esc, on an outside click, and after an action runs. */
export const ContextMenu = ({ x, y, entries, onAction, onClose }: Props) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [flip, setFlip] = useState(false);

  // Keep the whole menu on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)),
    });
    setFlip(x + r.width + 240 > window.innerWidth);
  }, [x, y, entries]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest("[data-menu-anchor]")) return; // the button that opened us toggles us itself
      if (!ref.current?.contains(target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} style={{ position: "fixed", left: pos.left, top: pos.top, zIndex: 1000 }}>
      <MenuList
        entries={entries}
        flip={flip}
        onAction={(id) => {
          onAction(id);
          onClose();
        }}
      />
    </div>
  );
};
