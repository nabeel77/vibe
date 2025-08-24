// src/app/lib/helpers/spotify.ts
import type { Mood } from '@/app/lib/mood';
import { spotifyParamsForMood } from '@/app/lib/mood';

const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

/** Minimal shape for /me */
export type SpotifyMe = { id: string; country?: string | null };

/* ──────────────────────────────────────────────────────────────────────────
 * Low-level utilities
 * ────────────────────────────────────────────────────────────────────────── */

function buildBearerHeaders(accessToken: string) {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
}

async function readJsonSafely<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRateLimitRetrying(url: string, init: RequestInit) {
  let response = await fetch(url, init);
  if (response.status === 429) {
    const retryAfterSeconds = Number(response.headers.get('retry-after') ?? '1');
    await delay(Math.min(6000, Math.max(1, retryAfterSeconds) * 1000));
    response = await fetch(url, init);
  }
  return response;
}

function normalizeSpotifyUri(uri: string): string {
  return uri.trim().toLowerCase();
}

function deduplicateStrings(values: string[]) {
  const seen = new Set<string>();
  const uniqueValues: string[] = [];
  for (const value of values) {
    const key = value.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueValues.push(value);
    }
  }
  return uniqueValues;
}

/* ──────────────────────────────────────────────────────────────────────────
 * Public helpers (used by your route)
 * ────────────────────────────────────────────────────────────────────────── */

export function getSpotifyMe(accessToken: string) {
  return fetch(`${SPOTIFY_API_BASE}/me`, {
    headers: buildBearerHeaders(accessToken),
    cache: 'no-store',
  });
}

export async function createSpotifyPlaylist(options: {
  accessToken: string;
  userId: string;
  title: string;
  description?: string;
}): Promise<{ id: string; url?: string } | null> {
  const { accessToken, userId, title, description } = options;

  const response = await fetch(
    `${SPOTIFY_API_BASE}/users/${encodeURIComponent(userId)}/playlists`,
    {
      method: 'POST',
      headers: buildBearerHeaders(accessToken),
      body: JSON.stringify({
        name: title,
        description: description ?? '',
        public: true,
      }),
    }
  );

  if (!response.ok) return null;

  const responseBody = await readJsonSafely<{ id?: string; external_urls?: { spotify?: string } }>(response);
  if (!responseBody?.id) return null;

  return { id: responseBody.id, url: responseBody.external_urls?.spotify };
}

export async function addSpotifyTracks(options: {
  accessToken: string;
  playlistId: string;
  uris: string[];
}): Promise<boolean> {
  const { accessToken, playlistId } = options;
  const uniqueUris = deduplicateStrings((options.uris ?? []).filter(Boolean));
  if (!uniqueUris.length) return false;

  // Safety chunking (Spotify supports 100 per request)
  const CHUNK_SIZE = 100;
  for (let start = 0; start < uniqueUris.length; start += CHUNK_SIZE) {
    const chunk = uniqueUris.slice(start, start + CHUNK_SIZE);
    const response = await fetch(
      `${SPOTIFY_API_BASE}/playlists/${encodeURIComponent(playlistId)}/tracks`,
      {
        method: 'POST',
        headers: buildBearerHeaders(accessToken),
        body: JSON.stringify({ uris: chunk }),
      }
    );
    if (!response.ok) return false;
  }
  return true;
}

/* ──────────────────────────────────────────────────────────────────────────
 * Language handling and heuristics
 * ────────────────────────────────────────────────────────────────────────── */

type CanonicalLanguage =
  | 'english' | 'german' | 'russian' | 'turkish' | 'spanish' | 'portuguese' | 'french'
  | 'hindi' | 'urdu' | 'punjabi' | 'arabic' | 'japanese' | 'korean' | 'chinese'
  | 'italian' | 'polish' | 'dutch' | 'swedish' | 'norwegian' | 'danish' | 'finnish' | 'greek';

const LANGUAGE_SYNONYMS: Record<CanonicalLanguage, string[]> = {
  english: ['english', 'inglés', 'anglais', 'inglese', 'englisch'],
  german: ['german', 'deutsch', 'deutsche', 'deutschsprachige'],
  russian: ['russian', 'русский', 'русская', 'русские', 'русскоязычные'],
  turkish: ['turkish', 'türkçe', 'turkce', 'türk'],
  spanish: ['spanish', 'español', 'espanol', 'latino'],
  portuguese: ['portuguese', 'português', 'portugues', 'brasileiro', 'português brasileiro'],
  french: ['french', 'français', 'francais'],
  hindi: ['hindi', 'हिंदी'],
  urdu: ['urdu', 'اردو'],
  punjabi: ['punjabi', 'ਪੰਜਾਬੀ'],
  arabic: ['arabic', 'العربية', 'عربي'],
  japanese: ['japanese', '日本語', '邦楽'],
  korean: ['korean', '한국어', '케이팝', 'k-pop', 'kpop'],
  chinese: ['chinese', '中文', '国语', '國語', '華語', '粤语', '粵語', '廣東話', '普通话'],
  italian: ['italian', 'italiano'],
  polish: ['polish', 'polski'],
  dutch: ['dutch', 'nederlands'],
  swedish: ['swedish', 'svenska'],
  norwegian: ['norwegian', 'norsk'],
  danish: ['danish', 'dansk'],
  finnish: ['finnish', 'suomi'],
  greek: ['greek', 'ελληνικά'],
};

const SCRIPT_REGEX_BY_LANGUAGE: Partial<Record<CanonicalLanguage, RegExp>> = {
  russian: /[\u0400-\u04FF]/,                               // Cyrillic
  hindi: /[\u0900-\u097F]/,                                 // Devanagari
  punjabi: /[\u0A00-\u0A7F]/,                               // Gurmukhi
  urdu: /[\u0600-\u06FF]/,                                  // Arabic
  japanese: /[\u3040-\u30FF\u4E00-\u9FFF]/,                 // Kana + Kanji
  korean: /[\uAC00-\uD7A3]/,                                // Hangul
  chinese: /[\u4E00-\u9FFF]/,                               // CJK Unified
  greek: /[\u0370-\u03FF]/,
};

const DIACRITIC_REGEX_BY_LANGUAGE: Partial<Record<CanonicalLanguage, RegExp>> = {
  german: /[äöüß]/i,
  turkish: /[ığüşöçİĞÜŞÖÇ]/,
  spanish: /[áéíóúñüÁÉÍÓÚÑÜ]/,
  portuguese: /[ãõçâêôáàéíóúÁÀÂÃÇÉÊÍÓÔÕÚ]/,
  french: /[àâçéèêëîïôûùüÿœæÀÂÇÉÈÊËÎÏÔÛÙÜŸŒÆ]/,
  italian: /[àèéìíîòóùúÀÈÉÌÍÎÒÓÙÚ]/,
  polish: /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/,
  swedish: /[åäöÅÄÖ]/,
  norwegian: /[æøåÆØÅ]/,
  danish: /[æøåÆØÅ]/,
  finnish: /[äöÄÖ]/,
};

function canonicalizeLanguageTerms(userTerms: string[]): CanonicalLanguage[] {
  const normalizedTerms = userTerms.map((s) => s.trim().toLowerCase()).filter(Boolean);
  const matchedLanguages: CanonicalLanguage[] = [];

  // Exact synonym match
  for (const [canonical, synonyms] of Object.entries(LANGUAGE_SYNONYMS) as [CanonicalLanguage, string[]][]) {
    if (normalizedTerms.some((term) => synonyms.includes(term))) {
      matchedLanguages.push(canonical);
    }
  }

  // Fuzzy contains (e.g., "russian songs" contains "russian")
  for (const term of normalizedTerms) {
    for (const [canonical, synonyms] of Object.entries(LANGUAGE_SYNONYMS) as [CanonicalLanguage, string[]][]) {
      if (synonyms.some((synonym) => term.includes(synonym))) {
        if (!matchedLanguages.includes(canonical)) matchedLanguages.push(canonical);
      }
    }
  }

  return Array.from(new Set(matchedLanguages));
}

function isEnglishOnlySelection(selectedLanguages: CanonicalLanguage[]): boolean {
  return (
    selectedLanguages.length === 0 ||
    (selectedLanguages.length === 1 && selectedLanguages[0] === 'english')
  );
}

function isLikelyLanguageMatch(
  combinedTrackText: string,
  selectedLanguages: CanonicalLanguage[],
  playlistTitleForHints?: string
): boolean {
  const normalizedText = combinedTrackText.toLowerCase();
  const normalizedTitle = (playlistTitleForHints ?? '').toLowerCase();

  for (const language of selectedLanguages) {
    // Strong signal: playlist title includes a language synonym
    if (LANGUAGE_SYNONYMS[language].some((syn) => normalizedTitle.includes(syn))) return true;

    // Script detection for non-Latin languages
    const scriptRegex = SCRIPT_REGEX_BY_LANGUAGE[language];
    if (scriptRegex && (scriptRegex.test(combinedTrackText) || scriptRegex.test(normalizedTitle))) {
      return true;
    }

    // Diacritic hints for Latin languages
    const diacriticRegex = DIACRITIC_REGEX_BY_LANGUAGE[language];
    if (diacriticRegex && (diacriticRegex.test(combinedTrackText) || diacriticRegex.test(normalizedTitle))) {
      return true;
    }

    // Weak fallback: explicit language word appears in text
    if (LANGUAGE_SYNONYMS[language].some((syn) => normalizedText.includes(syn))) return true;
  }
  return false;
}

/* ──────────────────────────────────────────────────────────────────────────
 * Public entry — always try to produce tracks (or throw)
 * ────────────────────────────────────────────────────────────────────────── */

export async function getSpotifyUrisForMoodOrThrow(options: {
  accessToken: string;
  mood: Mood;
  languageTerms?: string[];
  market?: string;
  limit?: number; // default 20
}): Promise<string[]> {
  const {
    accessToken,
    mood,
    languageTerms = [],
    market = 'US',
    limit = 20,
  } = options;

  const headers = buildBearerHeaders(accessToken);
  const selectedLanguages = canonicalizeLanguageTerms(languageTerms);

  // NON-ENGLISH language path: ONLY harvest from public playlists (no genre seeding).
  if (!isEnglishOnlySelection(selectedLanguages)) {
    const uris = await harvestTracksFromLanguagePlaylists({
      headers,
      market,
      mood,
      languages: selectedLanguages,
      limit,
    });
    if (uris.length) return uris;
    throw new Error('spotify_no_tracks_found');
  }

  // ENGLISH or NO LANGUAGE: genre-based logic
  const moodParams = spotifyParamsForMood(mood);
  const availableGenreSeeds = await fetchAvailableGenreSeeds(accessToken);
  const seedGenres = filterToAvailableGenreSeeds(moodParams.seed_genres, availableGenreSeeds);

  // 1) Recommendations with targets
  {
    const uris = await fetchRecommendationsWithTargets({
      headers,
      market,
      seedGenres,
      target: moodParams.target,
      popularity: moodParams.popularity,
      limit,
    });
    if (uris.length) return clampToUniqueLimit(uris, limit);
  }

  // 2) Track searches by seed genres
  {
    const uris = await searchTracksBySeedGenres({
      headers,
      market,
      mood,
      seedGenres,
      limit,
    });
    if (uris.length) return clampToUniqueLimit(uris, limit);
  }

  // 3) Bare recommendations without targets
  {
    const uris = await fetchRecommendationsWithoutTargets({
      headers,
      market,
      seedGenres,
      limit,
    });
    if (uris.length) return clampToUniqueLimit(uris, limit);
  }

  throw new Error('spotify_no_tracks_found');
}

/* ──────────────────────────────────────────────────────────────────────────
 * Language playlist harvesting (non-English path)
 * ────────────────────────────────────────────────────────────────────────── */

const MOOD_QUERY_SYNONYMS: Partial<Record<Mood, string[]>> = {
  happy: ['happy', 'upbeat'],
  sad: ['sad', 'melancholic'],
  calm: ['calm', 'chill', 'relaxing'],
  neutral: ['chill', 'mellow'],
  angry: ['angry', 'hard'],
};

function buildLanguagePlaylistSearchQueries(mood: Mood, languages: CanonicalLanguage[]): string[] {
  const moodWords = MOOD_QUERY_SYNONYMS[mood] ?? [String(mood)];
  const searchQueries: string[] = [];

  const MAX_LANGUAGE_SYNONYMS_PER_LANGUAGE = 2;
  const MAX_MOOD_WORDS = 2;

  for (const language of languages.slice(0, 2)) {
    const languageSynonyms = LANGUAGE_SYNONYMS[language].slice(0, MAX_LANGUAGE_SYNONYMS_PER_LANGUAGE);
    for (const languageToken of languageSynonyms) {
      for (const moodWord of moodWords.slice(0, MAX_MOOD_WORDS)) {
        searchQueries.push(`${languageToken} ${moodWord} songs`);
        searchQueries.push(`${languageToken} ${moodWord} music`);
        searchQueries.push(`${moodWord} ${languageToken} playlist`);
      }
    }
  }

  return Array.from(new Set(searchQueries)).slice(0, 6);
}

async function searchPublicPlaylists(
  headers: HeadersInit,
  query: string,
  limit = 8
): Promise<Array<{ id: string; name: string }>> {
  const searchParams = new URLSearchParams({ q: query, type: 'playlist', limit: String(limit), offset: '0' });
  const url = `${SPOTIFY_API_BASE}/search?${searchParams.toString()}`;
  const response = await fetchWithRateLimitRetrying(url, { headers, cache: 'no-store' });
  if (!response.ok) return [];

  const responseBody = await readJsonSafely<{
    playlists?: { items?: Array<{ id?: string | null; name?: string | null }> };
  }>(response);

  return (responseBody?.playlists?.items ?? [])
    .map((playlist) => ({
      id: String(playlist?.id ?? ''),
      name: String(playlist?.name ?? ''),
    }))
    .filter((p) => p.id);
}

async function fetchPlaylistTracksWithText(
  headers: HeadersInit,
  playlistId: string,
  market: string
): Promise<Array<{ uri: string; textForLanguageHeuristics: string }>> {
  type TracksPage = {
    items?: Array<{
      track?: {
        uri?: string | null;
        name?: string | null;
        artists?: Array<{ name?: string | null }>;
      };
    }>;
    next?: string | null;
  };

  const aggregated: Array<{ uri: string; textForLanguageHeuristics: string }> = [];

  let nextUrl: string | null = `${SPOTIFY_API_BASE}/playlists/${encodeURIComponent(
    playlistId
  )}/tracks?market=${encodeURIComponent(market)}&limit=100&offset=0&fields=${encodeURIComponent(
    'items(track(uri,name,artists(name))),next'
  )}`;

  while (nextUrl && aggregated.length < 400) {
    const response = await fetchWithRateLimitRetrying(nextUrl, { headers, cache: 'no-store' });
    if (!response.ok) break;

    const responseBody = await readJsonSafely<TracksPage>(response);

    for (const item of responseBody?.items ?? []) {
      const trackUri = item?.track?.uri ?? '';
      const trackName = item?.track?.name ?? '';
      const artistNames = (item?.track?.artists ?? [])
        .map((artist) => artist?.name ?? '')
        .filter(Boolean)
        .join(' ');

      if (trackUri) {
        aggregated.push({
          uri: trackUri,
          textForLanguageHeuristics: `${trackName} ${artistNames}`,
        });
      }
    }

    nextUrl = responseBody?.next ?? null;
  }

  return aggregated;
}

async function harvestTracksFromLanguagePlaylists(options: {
  headers: HeadersInit;
  market: string;
  mood: Mood;
  languages: CanonicalLanguage[];
  limit: number;
}): Promise<string[]> {
  const { headers, market, mood, languages, limit } = options;

  const searchQueries = buildLanguagePlaylistSearchQueries(mood, languages);
  const playlistIdToTitle = new Map<string, string>();

  for (const query of searchQueries) {
    const playlists = await searchPublicPlaylists(headers, query, 8);
    for (const playlist of playlists) {
      if (!playlistIdToTitle.has(playlist.id)) {
        playlistIdToTitle.set(playlist.id, playlist.name);
      }
      if (playlistIdToTitle.size >= 12) break;
    }
    if (playlistIdToTitle.size >= 12) break;
  }

  if (playlistIdToTitle.size === 0) return [];

  const seenUris = new Set<string>();
  const strongLanguageMatches: string[] = [];
  const weakLanguageMatches: string[] = [];

  for (const [playlistId, playlistTitle] of playlistIdToTitle) {
    const tracks = await fetchPlaylistTracksWithText(headers, playlistId, market);
    const playlistLooksLanguageSpecific = isLikelyLanguageMatch(playlistTitle, languages, playlistTitle);

    for (const track of tracks) {
      const uriKey = normalizeSpotifyUri(track.uri);
      if (seenUris.has(uriKey)) continue;

      if (playlistLooksLanguageSpecific || isLikelyLanguageMatch(track.textForLanguageHeuristics, languages, playlistTitle)) {
        strongLanguageMatches.push(track.uri);
        seenUris.add(uriKey);
      } else {
        weakLanguageMatches.push(track.uri);
        seenUris.add(uriKey);
      }

      if (seenUris.size >= 400) break;
    }

    if (strongLanguageMatches.length >= limit) break;
  }

  const finalUris = deduplicateStrings([...strongLanguageMatches, ...weakLanguageMatches]).slice(0, limit);
  return finalUris;
}

/* ──────────────────────────────────────────────────────────────────────────
 * Genre-based helpers (English / no-language path)
 * ────────────────────────────────────────────────────────────────────────── */

async function fetchAvailableGenreSeeds(accessToken: string): Promise<Set<string>> {
  const response = await fetch(`${SPOTIFY_API_BASE}/recommendations/available-genre-seeds`, {
    headers: buildBearerHeaders(accessToken),
    cache: 'no-store',
  });
  const responseBody = await readJsonSafely<{ genres: string[] }>(response);
  return new Set((responseBody?.genres ?? []).map((g) => g.toLowerCase()));
}

function filterToAvailableGenreSeeds(seedGenres: string[], available: Set<string>): string[] {
  const filtered = seedGenres.filter((genre) => available.has(genre.toLowerCase())).slice(0, 5);
  return filtered.length ? filtered : ['pop'];
}

function clampToUniqueLimit(uris: string[], limit: number): string[] {
  return deduplicateStrings(uris).slice(0, limit);
}

async function fetchRecommendationsWithTargets(options: {
  headers: HeadersInit;
  market: string;
  seedGenres: string[];
  target: Partial<{
    valence: number;
    energy: number;
    danceability: number;
    acousticness: number;
    instrumentalness: number;
    tempo: number;
  }>;
  popularity?: { min?: number; max?: number };
  limit: number;
}): Promise<string[]> {
  const { headers, market, seedGenres, target, popularity, limit } = options;

  const queryParams = new URLSearchParams({
    limit: String(Math.min(limit, 100)),
    seed_genres: seedGenres.join(','),
    market,
  });

  if (target.valence != null) queryParams.set('target_valence', String(target.valence));
  if (target.energy != null) queryParams.set('target_energy', String(target.energy));
  if (target.danceability != null) queryParams.set('target_danceability', String(target.danceability));
  if (target.acousticness != null) queryParams.set('target_acousticness', String(target.acousticness));
  if (target.instrumentalness != null) queryParams.set('target_instrumentalness', String(target.instrumentalness));
  if (target.tempo != null) queryParams.set('target_tempo', String(target.tempo));
  if (popularity?.min != null) queryParams.set('min_popularity', String(popularity.min));
  if (popularity?.max != null) queryParams.set('max_popularity', String(popularity.max));

  const url = `${SPOTIFY_API_BASE}/recommendations?${queryParams.toString()}`;
  const response = await fetchWithRateLimitRetrying(url, { headers, cache: 'no-store' });
  if (!response.ok) return [];

  const responseBody = await readJsonSafely<{ tracks?: Array<{ uri?: string | null }> }>(response);
  const uris = (responseBody?.tracks ?? []).map((track) => track?.uri).filter(Boolean) as string[];
  return deduplicateStrings(uris);
}

async function fetchRecommendationsWithoutTargets(options: {
  headers: HeadersInit;
  market: string;
  seedGenres: string[];
  limit: number;
}): Promise<string[]> {
  const { headers, market, seedGenres, limit } = options;

  const queryParams = new URLSearchParams({
    limit: String(Math.min(limit, 100)),
    seed_genres: seedGenres.join(','),
    market,
  });

  const url = `${SPOTIFY_API_BASE}/recommendations?${queryParams.toString()}`;
  const response = await fetchWithRateLimitRetrying(url, { headers, cache: 'no-store' });
  if (!response.ok) return [];

  const responseBody = await readJsonSafely<{ tracks?: Array<{ uri?: string | null }> }>(response);
  const uris = (responseBody?.tracks ?? []).map((track) => track?.uri).filter(Boolean) as string[];
  return deduplicateStrings(uris);
}

async function searchTracksBySeedGenres(options: {
  headers: HeadersInit;
  market: string;
  mood: Mood;
  seedGenres: string[];
  limit: number;
}): Promise<string[]> {
  const { headers, market, mood, seedGenres, limit } = options;

  const currentYear = new Date().getFullYear();
  const yearRange = `${currentYear - 7}-${currentYear}`;
  const genreSlice = seedGenres.slice(0, 4);

  const queries = Array.from(
    new Set([
      ...genreSlice.map((genre) => `${genre} year:${yearRange}`),
      ...genreSlice.map((genre) => `${mood} ${genre} year:${yearRange}`),
      `${mood} hits year:${yearRange}`,
    ])
  );

  const results = await Promise.all(
    queries.map(async (query) => {
      const searchParams = new URLSearchParams({
        q: query,
        type: 'track',
        market,
        limit: '50',
        offset: '0',
      });
      const url = `${SPOTIFY_API_BASE}/search?${searchParams.toString()}`;
      const response = await fetchWithRateLimitRetrying(url, { headers, cache: 'no-store' });
      if (!response.ok) return [] as string[];

      const responseBody = await readJsonSafely<{ tracks?: { items?: Array<{ uri?: string | null }> } }>(response);
      const uris = (responseBody?.tracks?.items ?? [])
        .map((track) => track?.uri)
        .filter(Boolean) as string[];
      return uris;
    })
  );

  return clampToUniqueLimit(results.flat(), limit);
}
