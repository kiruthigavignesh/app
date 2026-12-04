import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./shell/Icon";

export type ToastKind = "ok" | "error" | "info";
interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

const LIFETIME_MS = 4500;
const MAX_TOASTS = 4;

/** Small notifications in the bottom-right corner. They fade after a few seconds; click one to dismiss it. */
export const useToasts = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const notify = useCallback(
    (message: string, kind: ToastKind = "ok") => {
      const id = next.current++;
      setToasts((t) => [...t.slice(-(MAX_TOASTS - 1)), { id, message, kind }]);
      window.setTimeout(() => dismiss(id), LIFETIME_MS);
    },
    [dismiss],
  );
  return { toasts, notify, dismiss };
};

const ICON: Record<ToastKind, string> = { ok: "circle_check", error: "circle_x", info: "info" };

export const ToastHost = ({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) => {
  // Keep the live region mounted so screen readers announce new toasts.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {mounted &&
        toasts.map((t) => (
          <button key={t.id} className={`toast ${t.kind}`} onClick={() => onDismiss(t.id)} title="Click to dismiss">
            <Icon name={ICON[t.kind]} size={18} />
            <span>{t.message}</span>
          </button>
        ))}
    </div>
  );
};
