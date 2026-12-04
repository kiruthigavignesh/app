export interface Recording {
  id: string;
  title: string;
  tags: string[];
  notes: string;
  /** ISO timestamp (local time) of when recording started. */
  createdAt: string;
  durationMs: number;
  favorite: boolean;
  hasPresenter: boolean;
  hasSystemAudio: boolean;
}

export interface RecordingFilter {
  /** Space-separated words; every word must match title, a tag or notes. `*` and `?` are wildcards. */
  text?: string;
  /** Exact tag, case-insensitive. */
  tag?: string;
  /** Inclusive, YYYY-MM-DD in local time. */
  dateFrom?: string;
  dateTo?: string;
  favoritesOnly?: boolean;
  hasPresenter?: boolean;
  hasSystemAudio?: boolean;
}

const escapeRegex = (s: string) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");

/** Builds a case-insensitive, unanchored matcher where `*` = any run and `?` = any one character. */
const termMatcher = (term: string): RegExp =>
  new RegExp(escapeRegex(term).replace(/\*/g, ".*").replace(/\?/g, "."), "i");

const localDate = (iso: string): string => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Pure, order-independent filter. Newest recording first. All active predicates are ANDed. */
export const applyFilter = (recordings: readonly Recording[], filter: RecordingFilter): Recording[] => {
  const matchers = (filter.text ?? "")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .map(termMatcher);
  const tag = filter.tag?.trim().toLowerCase();

  return recordings
    .filter((r) => {
      if (filter.favoritesOnly && !r.favorite) return false;
      if (filter.hasPresenter && !r.hasPresenter) return false;
      if (filter.hasSystemAudio && !r.hasSystemAudio) return false;
      if (tag && !r.tags.some((t) => t.toLowerCase() === tag)) return false;
      if (filter.dateFrom || filter.dateTo) {
        const day = localDate(r.createdAt);
        if (filter.dateFrom && day < filter.dateFrom) return false;
        if (filter.dateTo && day > filter.dateTo) return false;
      }
      const fields = [r.title, r.notes, ...r.tags];
      return matchers.every((m) => fields.some((f) => m.test(f)));
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
};

/** Runs async work but only applies the result if no newer run has started since. */
export const createLatestOnly = <T>(apply: (value: T) => void) => {
  let version = 0;
  return {
    async run(work: () => Promise<T>): Promise<void> {
      const mine = ++version;
      const value = await work();
      if (mine === version) apply(value);
    },
  };
};
