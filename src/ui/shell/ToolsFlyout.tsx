import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { TOOL_CATEGORIES } from "./menuData";

interface Props {
  x: number;
  y: number;
  onClose: () => void;
}

/** The Tools menu: categories with a 3-column grid of tools, like ShareX's flyout. Tools are not built yet, so they are greyed out. */
export const ToolsFlyout = ({ x, y, onClose }: Props) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)),
    });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest("[data-menu-anchor]")) return;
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
    <div ref={ref} className="tools-flyout" style={{ left: pos.left, top: pos.top }} role="menu">
      <div className="tools-head">
        <button disabled title="Coming soon"><Icon name="pencil" size={14} /> Edit</button>
      </div>
      {TOOL_CATEGORIES.map((category, i) => (
        <div key={category.title}>
          {i > 0 && <div className="tools-sep" />}
          <div className="tools-category">{category.title}</div>
          <div className="tools-grid">
            {category.tools.map((tool) => (
              <button key={tool.label} className="tool-button" disabled title="Coming soon">
                <Icon name={tool.icon} className="accent-icon" />
                <span>{tool.label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};
