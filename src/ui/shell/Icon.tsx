import { Circle } from "lucide-react";
import { resolveIcon, type IconComponent } from "./iconLookup";

interface Props {
  /** Lucide icon name in snake_case, e.g. "folder_open". */
  name: string;
  size?: number;
  className?: string;
}

/** Lucide icon by name (the same icon set ShareX uses). Unknown names show a plain circle. */
export const Icon = ({ name, size = 16, className }: Props) => {
  const Component = resolveIcon(name) ?? (Circle as IconComponent);
  return <Component size={size} strokeWidth={2} className={`icon${className ? ` ${className}` : ""}`} aria-hidden="true" />;
};
