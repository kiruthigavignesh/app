import { useEffect, useRef, useState } from "react";
import { dragRect } from "../capture/geometry";
import "./images.css";

interface Frozen {
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Full-screen window shown by Capture > Region...: the screen as it was, dimmed. Drag a rectangle; release to capture,
 * Esc or right-click to cancel.
 */
export const RegionOverlay = () => {
  const [frozen, setFrozen] = useState<Frozen>();
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number }>();
  const [pointer, setPointer] = useState<{ x: number; y: number }>();
  const dragRef = useRef(drag);
  dragRef.current = drag;

  useEffect(() => {
    void window.recorderApi.overlayGetImage().then(setFrozen);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && window.recorderApi.overlayCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!frozen) return <div className="overlay-wait" />;

  const rect = drag ? dragRect(drag.x0, drag.y0, drag.x1, drag.y1, frozen.width, frozen.height) : undefined;

  return (
    <div
      className="overlay"
      style={{ backgroundImage: `url(${frozen.dataUrl})` }}
      onContextMenu={(e) => {
        e.preventDefault();
        window.recorderApi.overlayCancel();
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY });
      }}
      onPointerMove={(e) => {
        setPointer({ x: e.clientX, y: e.clientY });
        if (dragRef.current) setDrag({ ...dragRef.current, x1: e.clientX, y1: e.clientY });
      }}
      onPointerUp={(e) => {
        const d = dragRef.current;
        if (!d) return;
        setDrag(undefined);
        const r = dragRect(d.x0, d.y0, e.clientX, e.clientY, frozen.width, frozen.height);
        if (r.width < 3 || r.height < 3) return; // a click, not a drag: keep waiting
        window.recorderApi.overlayDone(r);
      }}
    >
      <div className="overlay-dim" />
      {rect && rect.width > 0 && rect.height > 0 && (
        <>
          <div
            className="overlay-clear"
            style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, backgroundImage: `url(${frozen.dataUrl})`, backgroundPosition: `${-rect.x}px ${-rect.y}px`, backgroundSize: `${frozen.width}px ${frozen.height}px` }}
          />
          <div className="overlay-size" style={{ left: rect.x, top: Math.max(0, rect.y - 26) }}>
            {rect.width} x {rect.height}
          </div>
        </>
      )}
      {!drag && pointer && (
        <>
          <div className="overlay-hline" style={{ top: pointer.y }} />
          <div className="overlay-vline" style={{ left: pointer.x }} />
        </>
      )}
      {!drag && <div className="overlay-hint">Drag to select an area. Esc or right-click to cancel.</div>}
    </div>
  );
};
