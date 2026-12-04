import type { ProjectManifest } from "../recorder/manifest";

/** The only fields a user may change on a saved recording. Everything else (id, tracks, times) is fixed. */
export interface ManifestPatch {
  title?: string;
  tags?: string[];
  notes?: string;
  favorite?: boolean;
}

const MAX_TITLE = 200;
const MAX_NOTES = 5000;
const MAX_TAGS = 50;
const MAX_TAG_LENGTH = 50;

/** Validates untrusted input (from the UI) down to known fields. Throws on out-of-range values. */
export const sanitizePatch = (input: unknown): ManifestPatch => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("Patch must be an object");
  const raw = input as Record<string, unknown>;
  const out: ManifestPatch = {};

  if (typeof raw.title === "string") {
    const title = raw.title.trim();
    if (title.length === 0) throw new Error("Title cannot be empty");
    if (title.length > MAX_TITLE) throw new Error(`Title is too long (max ${MAX_TITLE})`);
    out.title = title;
  }
  if (typeof raw.notes === "string") {
    if (raw.notes.length > MAX_NOTES) throw new Error(`Notes are too long (max ${MAX_NOTES})`);
    out.notes = raw.notes;
  }
  if (typeof raw.favorite === "boolean") out.favorite = raw.favorite;
  if (Array.isArray(raw.tags)) {
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const item of raw.tags) {
      if (typeof item !== "string") continue;
      const tag = item.trim();
      if (tag.length === 0 || seen.has(tag.toLowerCase())) continue;
      if (tag.length > MAX_TAG_LENGTH) throw new Error(`A tag is too long (max ${MAX_TAG_LENGTH})`);
      seen.add(tag.toLowerCase());
      tags.push(tag);
    }
    if (tags.length > MAX_TAGS) throw new Error(`Too many tags (max ${MAX_TAGS})`);
    out.tags = tags;
  }
  return out;
};

export const applyPatch = (manifest: ProjectManifest, patch: ManifestPatch): ProjectManifest => ({
  ...manifest,
  ...(patch.title !== undefined && { title: patch.title }),
  ...(patch.tags !== undefined && { tags: patch.tags }),
  ...(patch.notes !== undefined && { notes: patch.notes }),
  ...(patch.favorite !== undefined && { favorite: patch.favorite }),
});
