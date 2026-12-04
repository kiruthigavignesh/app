/** Undo/redo as plain immutable data. */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  limit: number;
}

export const createHistory = <T>(initial: T, limit = 100): History<T> => ({ past: [], present: initial, future: [], limit });

export const push = <T>(h: History<T>, next: T): History<T> => {
  if (Object.is(next, h.present)) return h;
  return { ...h, past: [...h.past, h.present].slice(-h.limit), present: next, future: [] };
};

export const canUndo = <T>(h: History<T>): boolean => h.past.length > 0;
export const canRedo = <T>(h: History<T>): boolean => h.future.length > 0;

export const undo = <T>(h: History<T>): History<T> => {
  const previous = h.past[h.past.length - 1];
  if (previous === undefined) return h;
  return { ...h, past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] };
};

export const redo = <T>(h: History<T>): History<T> => {
  const next = h.future[0];
  if (next === undefined) return h;
  return { ...h, past: [...h.past, h.present], present: next, future: h.future.slice(1) };
};
