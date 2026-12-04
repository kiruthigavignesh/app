import * as lucide from "lucide-react";
import { icons } from "lucide-react";
import type { ComponentType } from "react";

export type IconComponent = ComponentType<{ size?: number; strokeWidth?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

export const pascal = (snake: string): string =>
  snake
    .split("_")
    .map((w) => (w[0] ? w[0].toUpperCase() + w.slice(1) : w))
    .join("");

// `icons` has only the current names; the package's top-level exports also carry older aliases
// (e.g. History, FileVideo, ScissorsSquare), so look in both.
const byAlias = lucide as unknown as Record<string, IconComponent | undefined>;
const byName = icons as unknown as Record<string, IconComponent | undefined>;

/** The Lucide icon for a snake_case name such as "folder_open", or undefined if there is none. */
export const resolveIcon = (name: string): IconComponent | undefined => {
  const key = pascal(name);
  return byName[key] ?? byAlias[key];
};
