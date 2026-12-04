import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveIcon } from "./iconLookup";

/** Every icon name written in the UI source: <Icon name="x" />, icon: "x", and icon names inside data tables. */
const iconNamesInSource = (): string[] => {
  const root = path.resolve(__dirname, "..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(tsx|ts)$/.test(entry.name) && !entry.name.endsWith(".test.ts")) files.push(full);
    }
  };
  walk(root);
  walk(path.resolve(root, ".."));
  const names = new Set<string>();
  for (const file of new Set(files)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/<Icon\s+name="([a-z0-9_]+)"/g)) if (m[1]) names.add(m[1]);
    for (const m of text.matchAll(/name=\{[^}]*\?\s*"([a-z0-9_]+)"\s*:\s*"([a-z0-9_]+)"[^}]*\}/g)) {
      if (m[1]) names.add(m[1]);
      if (m[2]) names.add(m[2]);
    }
    for (const m of text.matchAll(/\bicon:\s*"([a-z0-9_]+)"/g)) if (m[1]) names.add(m[1]);
    for (const m of text.matchAll(/\b(?:item|check)\(\s*"[^"]*"\s*,\s*"([a-z0-9_]+)"/g)) if (m[1]) names.add(m[1]);
    for (const m of text.matchAll(/\?\s*"([a-z0-9_]+)"\s*:\s*"([a-z0-9_]+)"\s*,\s*\{/g)) {
      if (m[1]) names.add(m[1]);
      if (m[2]) names.add(m[2]);
    }
  }
  return [...names].sort();
};

describe("icons", () => {
  const names = iconNamesInSource();

  it("finds a realistic number of icon names in the source (guards this test itself)", () => {
    expect(names.length).toBeGreaterThan(80);
    expect(names).toContain("history");
    expect(names).toContain("scissors_square");
  });

  it("resolves every icon name used in the UI to a real Lucide icon", () => {
    const missing = names.filter((n) => resolveIcon(n) === undefined);
    expect(missing).toEqual([]);
  });

  it("converts snake_case to the right icon", () => {
    expect(resolveIcon("folder_open")).toBeDefined();
    expect(resolveIcon("definitely_not_an_icon")).toBeUndefined();
  });
});
