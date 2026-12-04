import type { ProjectManifest } from "../recorder/manifest";
import { formatDuration } from "./recording";

/** A readable summary of the library, shown in the History "Stats" window. */
export const buildStats = (items: readonly ProjectManifest[]): string => {
  if (items.length === 0) return "No recordings yet.";
  const total = items.reduce((sum, m) => sum + Math.max(0, m.wallDurationMs), 0);
  const times = items.map((m) => new Date(m.startedAt).getTime()).filter((t) => Number.isFinite(t));
  const tagCounts = new Map<string, number>();
  for (const m of items) for (const t of m.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const topTags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
  const lines = [
    `Recordings: ${items.length}`,
    `Total length: ${formatDuration(total)}`,
    `Favorites: ${items.filter((m) => m.favorite).length}`,
    `With camera: ${items.filter((m) => m.hasPresenter).length}`,
    `With system sound: ${items.filter((m) => m.hasSystemAudio).length}`,
    `Edited: ${items.filter((m) => m.edit !== undefined).length}`,
  ];
  if (times.length > 0) {
    lines.push(`Oldest: ${new Date(Math.min(...times)).toLocaleString()}`, `Newest: ${new Date(Math.max(...times)).toLocaleString()}`);
  }
  lines.push(`Tags: ${tagCounts.size}`);
  for (const [tag, n] of topTags) lines.push(`  ${tag}: ${n}`);
  return lines.join("\n");
};
