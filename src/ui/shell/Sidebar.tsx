import { Fragment, useState } from "react";
import { ContextMenu } from "./ContextMenu";
import { Icon } from "./Icon";
import { SIDEBAR, type ActionId, type MenuEntry } from "./menuData";
import { ToolsFlyout } from "./ToolsFlyout";

type Open = { index: number; x: number; y: number; kind: "menu"; entries: MenuEntry[] } | { index: number; x: number; y: number; kind: "tools" };

interface Props {
  onAction: (id: ActionId) => void;
  /** Gives the current entries for a menu that changes (monitors, windows, check marks). */
  resolveMenu?: (label: string) => Promise<MenuEntry[] | undefined>;
}

/** The left action list. Buttons with a chevron open a popup to their right; the rest run a command. */
export const Sidebar = ({ onAction, resolveMenu }: Props) => {
  const [open, setOpen] = useState<Open>();
  const close = () => setOpen(undefined);

  return (
    <aside className="sidebar" aria-label="Actions">
      <nav className="nav">
        {SIDEBAR.map((item, index) => {
          const opensPopup = item.menu !== undefined || item.tools === true;
          const runnable = opensPopup || item.action !== undefined;
          return (
            <Fragment key={item.label}>
              {item.separatorBefore && <div className="nav-sep" role="separator" />}
              <button
                className={`nav-button${open?.index === index ? " open" : ""}`}
                data-menu-anchor={opensPopup ? "" : undefined}
                disabled={!runnable}
                title={runnable ? undefined : "Coming soon"}
                onClick={async (e) => {
                  const anchor = e.currentTarget;
                  if (!opensPopup) {
                    close();
                    if (item.action) onAction(item.action);
                    return;
                  }
                  if (open?.index === index) return close();
                  const fresh = !item.tools && resolveMenu ? await resolveMenu(item.label).catch(() => undefined) : undefined;
                  const r = anchor.getBoundingClientRect();
                  setOpen(
                    item.tools
                      ? { index, x: r.right, y: r.top, kind: "tools" }
                      : { index, x: r.right, y: r.top, kind: "menu", entries: fresh ?? item.menu ?? [] },
                  );
                }}
              >
                <Icon name={item.icon} className="accent-icon" />
                <span className="label">{item.label}</span>
                {opensPopup && <Icon name="chevron_right" size={14} className="chev" />}
              </button>
            </Fragment>
          );
        })}
      </nav>
      {open?.kind === "menu" && <ContextMenu x={open.x} y={open.y} entries={open.entries} onAction={onAction} onClose={close} />}
      {open?.kind === "tools" && <ToolsFlyout x={open.x} y={open.y} onClose={close} />}
    </aside>
  );
};
