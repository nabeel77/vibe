import { Mood } from "../mood";

export type CleanInput = {
  languages: {
    original: string[];   
    codes: string[];     
    terms: string[];      
  };
  regionCode?: string;   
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

/** Narrow `unknown` into an object record for safe property access */
function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function sanitizeInput(
  raw: unknown
): { mood?: string; clean: CleanInput; errors: string[] } {
  const errors: string[] = [];

  const input: Record<string, unknown> = isObjectRecord(raw) ? raw : {};

  // mood
  const moodRaw = input['mood'];
  const mood = typeof moodRaw === 'string' ? cleanToken(moodRaw) : undefined;
  if (!mood) errors.push('mood required');

  // languages
  const languagesRaw = input['languages'];
  const languageArray = Array.isArray(languagesRaw)
    ? languagesRaw.filter((x): x is string => typeof x === 'string')
    : [];

  const cleanedLangs = languageArray.map((s) => cleanToken(s)).filter(Boolean).slice(0, 8);

  const seenLowercase = new Set<string>();
  const original: string[] = [];
  for (const token of cleanedLangs) {
    const key = token.toLowerCase();
    if (!seenLowercase.has(key)) {
      seenLowercase.add(key);
      original.push(token);
    }
  }

  const codesSet = new Set<string>();
  const termsSet = new Set<string>();
  for (const token of original) {
    if (isLangTag(token)) {
      const normalized = normalizeLangTag(token);
      codesSet.add(normalized);
      termsSet.add(normalized);
    } else {
      termsSet.add(token);
    }
  }

  // regionCode (optional)
  const regionCodeRaw = input['regionCode'];
  let regionCode: string | undefined;
  if (typeof regionCodeRaw === 'string') {
    const candidate = cleanToken(regionCodeRaw);
    const code = toRegionCode(candidate);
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
  for (const rawValue of values) {
    const v = rawValue.trim();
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
export const buildLanguagesTitlePart = (opts: { languageTerms?: string[]; languageCodes?: string[]; max?: number }) => {
  const max = opts.max ?? 4;

  // Prefer human terms (e.g., "Russian", "Deutsch"); fall back to codes ("ru", "de")
  const terms = dedupePreserveCase(opts.languageTerms ?? []);
  const codes = dedupePreserveCase(opts.languageCodes ?? []);
  const chosen = terms.length ? terms : codes;

  if (!chosen.length) return ''; // omit when none
  const list = chosen.slice(0, max).join(', ');
  return ` • languages=${list}`;
};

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
};

export const buildPlaylistDescription = (opts: { mood: Mood; languageTerms?: string[]; languageCodes?: string[] }) => {
  const langs = dedupePreserveCase((opts.languageTerms ?? []).concat(opts.languageCodes ?? []));
  const langsString = langs.length ? langs.join(', ') : '-';
  return `Generated by Vibe • mood=${opts.mood} • languages=${langsString}`;
};
