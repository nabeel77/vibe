import { Mood } from "../mood";

export type CleanInput = {
  languages: {
    original: string[];    // cleaned as typed by the user (names/codes)
    codes: string[];       // normalized language codes like 'en', 'pt-BR' (subset)
    terms: string[];       // search-bias terms (names/codes), deduped
  };
  regionCode?: string;     // ISO-3166 alpha-2 (uppercased) if valid
};

/** allow letters, numbers, spaces, hyphens, apostrophes; trim & clamp length */
const cleanToken = (raw: string, max = 40) =>
  raw.trim().slice(0, max).replace(/[^A-Za-z0-9 \-']/g, '').replace(/\s+/g, ' ').trim();

/** should look like a language tag (en, en-GB, pt-BR, etc.) */
const isLangTag = (s: string) => /^[A-Za-z]{2,3}(-[A-Za-z]{2,3})?$/.test(s);

/** Normalize case for BCP47-ish tags: en, en-GB, pt-BR */
const normalizeLangTag = (s: string) => {
  const parts = s.split('-');
  if (parts.length === 1) return parts[0].toLowerCase();
  return `${parts[0].toLowerCase()}-${parts[1].toUpperCase()}`;
};

/** Return 'en' from 'en-GB' for relevanceLanguage */
export const primaryLang = (tag: string) => tag.split('-')[0].toLowerCase();

/** Validate country code for YouTube regionCode */
const toRegionCode = (s: string): string | undefined => {
  const m = s.match(/^[A-Za-z]{2}$/);
  return m ? s.toUpperCase() : undefined;
};

export function sanitizeInput(
  raw: unknown
): { mood?: string; clean: CleanInput; errors: string[] } {
  const errors: string[] = [];

  const mood =
    raw && typeof (raw as any).mood === 'string' ? cleanToken((raw as any).mood) : undefined;
  if (!mood) errors.push('mood required');

  const langIn = Array.isArray((raw as any)?.languages)
    ? ((raw as any).languages as unknown[]).filter((x) => typeof x === 'string')
    : [];

  const cleanedLangs = langIn.map((s) => cleanToken(s)).filter(Boolean).slice(0, 8);

  const seen = new Set<string>();
  const original: string[] = [];
  for (const t of cleanedLangs) {
    const k = t.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      original.push(t);
    }
  }

  const codesSet = new Set<string>();
  const termsSet = new Set<string>();
  for (const t of original) {
    if (isLangTag(t)) {
      const normalized = normalizeLangTag(t);
      codesSet.add(normalized);
      termsSet.add(normalized); 
    } else {
      termsSet.add(t);
    }
  }

  let regionCode: string | undefined;
  if (typeof (raw as any)?.regionCode === 'string') {
    const cand = cleanToken((raw as any).regionCode);
    const code = toRegionCode(cand);
    if (code) regionCode = code;
    // If not a 2-letter code, ignore for API param (still can be used as a search term on YouTube if desired)
  }

  const clean: CleanInput = {
    languages: {
      original,
      codes: Array.from(codesSet),
      terms: Array.from(termsSet),
    },
    regionCode,
  };

  return { mood, clean, errors };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const readTextSafe = async (res: Response): Promise<string> => {
  try { return await res.text(); } catch { return ''; }
};

function formatUtcTimestamp(d = new Date()) {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss} UTC`;
}

function dedupePreserveCase(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = raw.trim();
    if (!v) continue;
    const key = v.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

/** Build a short, human-friendly languages string for titles. */
export const  buildLanguagesTitlePart = (opts: { languageTerms?: string[]; languageCodes?: string[]; max?: number }) => {
  const max = opts.max ?? 4;

  // Prefer human terms (e.g., "Russian", "Deutsch"); fall back to codes ("ru", "de")
  const terms = dedupePreserveCase(opts.languageTerms ?? []);
  const codes = dedupePreserveCase(opts.languageCodes ?? []);
  const chosen = terms.length ? terms : codes;

  if (!chosen.length) return ''; // omit when none
  const list = chosen.slice(0, max).join(', ');
  return ` • languages=${list}`;
}

export const buildPlaylistTitle = (opts: { mood: Mood; languageTerms?: string[]; languageCodes?: string[] }) => {
  const timestamp = formatUtcTimestamp();
  const langsPart = buildLanguagesTitlePart({
    languageTerms: opts.languageTerms,
    languageCodes: opts.languageCodes,
    max: 4,
  });
  // Example:
  // Vibe • mood=happy • languages=Russian, German • 2025-08-24 17:42:11 UTC
  return `Vibe • mood=${opts.mood}${langsPart} • ${timestamp}`;
}

export const buildPlaylistDescription = (opts: { mood: Mood; languageTerms?: string[]; languageCodes?: string[] }) => {
  const langs = dedupePreserveCase((opts.languageTerms ?? []).concat(opts.languageCodes ?? []));
  const langsString = langs.length ? langs.join(', ') : '-';
  return `Generated by Vibe • mood=${opts.mood} • languages=${langsString}`;
}
