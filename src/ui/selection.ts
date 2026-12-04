export interface SelectionState {
  /** Selected ids, in the order they were selected. */
  selected: string[];
  /** Where a Shift+click range starts. */
  anchor: string | undefined;
}

export interface ClickModifiers {
  ctrl?: boolean;
  shift?: boolean;
}

export const clearSelection = (): SelectionState => ({ selected: [], anchor: undefined });

/** Click, Ctrl+click (toggle), Shift+click (range from anchor), Shift+Ctrl+click (add range). */
export const selectOnClick = (state: SelectionState, orderedIds: readonly string[], id: string, mods: ClickModifiers): SelectionState => {
  if (mods.shift) {
    const from = state.anchor !== undefined ? orderedIds.indexOf(state.anchor) : -1;
    const to = orderedIds.indexOf(id);
    if (from === -1 || to === -1) return { selected: [id], anchor: id };
    const range = orderedIds.slice(Math.min(from, to), Math.max(from, to) + 1);
    if (mods.ctrl) {
      const merged = [...state.selected];
      for (const r of range) if (!merged.includes(r)) merged.push(r);
      return { selected: merged, anchor: state.anchor };
    }
    return { selected: range, anchor: state.anchor };
  }
  if (mods.ctrl) {
    const selected = state.selected.includes(id) ? state.selected.filter((s) => s !== id) : [...state.selected, id];
    return { selected, anchor: id };
  }
  return { selected: [id], anchor: id };
};

/** Right-click: an unselected item becomes the selection; a selected one keeps the current selection. */
export const selectForContextMenu = (state: SelectionState, id: string): SelectionState =>
  state.selected.includes(id) ? state : { selected: [id], anchor: id };
