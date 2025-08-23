// src/app/api/mood/generate/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { google } from 'googleapis';
import type { Mood } from '@/app/lib/mood';
import { spotifyParamsForMood } from '@/app/lib/mood';

export const runtime = 'nodejs';          // ensure Node runtime (googleapis needs Node)
export const dynamic = 'force-dynamic';   // avoid caching this route
export const maxDuration = 60;            // Vercel hint; keep work under this

const SPOTIFY_BASE_URL = 'https://api.spotify.com/v1';

type SpotifyMe = { id: string; country?: string | null };
type ResultPayload = {
  ok?: boolean;
  mood: Mood;
  spotify?: { id: string; url?: string; tracksAdded: number };
  youtube?: { id: string; url: string; videosAdded: number };
  error?: string;
  details?: unknown;
  stage?: string;
};

const bearerHeaders = (accessToken: string) => ({
  Authorization: `Bearer ${accessToken}`,
  'Content-Type': 'application/json',
});

// ---- fetch with timeout helper ----
async function fetchWithTimeout(
  input: string | URL | Request,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 20000, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...rest, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const readJsonSafe = async <T>(response: Response): Promise<T | null> => {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
};

const readTextSafe = async (response: Response): Promise<string> => {
  try {
    return await response.text();
  } catch {
    return '';
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type SpotifyTrackSearchQuery = { query: string; limit: number; offset: number };

/**
 * Run several Spotify `/search` calls with bounded concurrency and stop
 * as soon as we have `maxTracks` unique URIs.
 */
async function gatherSpotifyUris(options: {
  queries: SpotifyTrackSearchQuery[];
  market: string;
  accessToken: string;
  maxTracks?: number;      // default 10
  concurrency?: number;    // default 3
  baseUrl?: string;        // default SPOTIFY_BASE_URL
}): Promise<string[]> {
  const {
    queries,
    market,
    accessToken,
    maxTracks = 10,
    concurrency = 3,
    baseUrl = SPOTIFY_BASE_URL,
  } = options;

  const headers = bearerHeaders(accessToken);
  const uniqueUris = new Set<string>();
  let nextIndex = 0;
  let shouldStop = false;

  const worker = async () => {
    while (!shouldStop) {
      const index = nextIndex++;
      if (index >= queries.length) return;

      const { query, limit, offset } = queries[index];
      const searchParams = new URLSearchParams({
        q: query,
        type: 'track',
        market,
        limit: String(limit),
        offset: String(offset),
      });

      let response: Response;
      try {
        response = await fetchWithTimeout(
          `${baseUrl}/search?${searchParams.toString()}`,
          { headers, cache: 'no-store', timeoutMs: 15000 }
        );
      } catch (error) {
        // Timeout or abort — skip this query and continue
        continue;
      }

      // Handle rate limiting
      if (response.status === 429) {
        const retryAfterSeconds = Number(response.headers.get('retry-after') ?? '1');
        await sleep(Math.min(5000, Math.max(1, retryAfterSeconds) * 1000));
        try {
          response = await fetchWithTimeout(
            `${baseUrl}/search?${searchParams.toString()}`,
            { headers, cache: 'no-store', timeoutMs: 15000 }
          );
        } catch {
          continue;
        }
      }

      if (!response.ok) continue;

      const data = await readJsonSafe<{
        tracks?: { items?: Array<{ uri?: string | null }> };
      }>(response);
      for (const item of data?.tracks?.items ?? []) {
        if (item?.uri) {
          uniqueUris.add(item.uri);
          if (uniqueUris.size >= maxTracks) {
            shouldStop = true;
            break;
          }
        }
      }
    }
  };

  const workerCount = Math.min(concurrency, queries.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return Array.from(uniqueUris);
}

/**
 * Build a small set of diversified queries per mood/genres.
 * We bias towards recent years and keep each search result small for speed.
 */
function buildSpotifyTrackQueries(genres: string[], currentYear: number): SpotifyTrackSearchQuery[] {
  const recentWindows = [`${currentYear - 5}-${currentYear}`];
  const perQueryLimit = 10; // we only need ≤10 total
  const offsets = [0];
  const uniqueGenres = Array.from(new Set(genres)).slice(0, 4);

  const queries: SpotifyTrackSearchQuery[] = [];
  for (const genre of uniqueGenres) {
    for (const window of recentWindows) {
      for (const offset of offsets) {
        queries.push({ query: `${genre} year:${window}`, limit: perQueryLimit, offset });
      }
    }
  }
  // Fallback broad query is handled separately
  return queries;
}

export async function POST(request: NextRequest) {
  let currentStage = 'parse_input';
  try {
    // ----- input -----
    let mood: Mood | undefined;
    try {
      const body = (await request.json()) as { mood?: Mood };
      mood = body.mood;
    } catch {
      // ignored; handled below
    }
    if (!mood) {
      return NextResponse.json({ error: 'mood required' }, { status: 400 });
    }

    // ----- auth (server-side) -----
    currentStage = 'auth';
    const jwt = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
    if (!jwt?.sub) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }
    if (!jwt.spotify?.accessToken || !jwt.google?.accessToken) {
      return NextResponse.json({ error: 'both_providers_required' }, { status: 400 });
    }

    const result: ResultPayload = { mood };

    // ==========================
    // SPOTIFY: Search → playlist
    // ==========================
    currentStage = 'spotify_me';
    const spotifyAccessToken = jwt.spotify.accessToken;

    const meResponse = await fetchWithTimeout(`${SPOTIFY_BASE_URL}/me`, {
      headers: bearerHeaders(spotifyAccessToken),
      cache: 'no-store',
      timeoutMs: 12000,
    });
    if (!meResponse.ok) {
      const details = await readTextSafe(meResponse);
      return NextResponse.json({ error: 'spotify_me_failed', details, stage: currentStage }, { status: 502 });
    }

    const me = (await readJsonSafe<SpotifyMe>(meResponse))!;
    const market = me.country ?? 'US';

    // Build a small pool via multiple parallel searches
    currentStage = 'spotify_search';
    const params = spotifyParamsForMood(mood);
    console.log({params})
    const currentYear = new Date().getFullYear();
    const queries = buildSpotifyTrackQueries(params.seed_genres, currentYear);
    console.log({queries})
    // Collect up to 10 unique URIs in parallel
    let uris = await gatherSpotifyUris({
      queries,
      market,
      accessToken: spotifyAccessToken,
      maxTracks: 10,
      concurrency: 3,
    });

    // Fallback: if nothing collected, try a broad mood-only query once
    if (uris.length === 0) {
      uris = await gatherSpotifyUris({
        queries: [{ query: `${mood} music year:${currentYear - 5}-${currentYear}`, limit: 10, offset: 0 }],
        market,
        accessToken: spotifyAccessToken,
        maxTracks: 10,
        concurrency: 1,
      });
    }

    // Create the playlist
    currentStage = 'spotify_create_playlist';
    const title = `Mood: ${mood} — ${new Date().toLocaleDateString()}`;
    const createPlaylistResponse = await fetchWithTimeout(`${SPOTIFY_BASE_URL}/users/${me.id}/playlists`, {
      method: 'POST',
      headers: bearerHeaders(spotifyAccessToken),
      body: JSON.stringify({
        name: title,
        description: `Auto-generated by Vibes for mood "${mood}"`,
        public: true,
      }),
      timeoutMs: 15000,
    });
    if (!createPlaylistResponse.ok) {
      const details = await readTextSafe(createPlaylistResponse);
      return NextResponse.json(
        { error: 'spotify_playlist_failed', details, stage: currentStage },
        { status: 502 }
      );
    }

    const playlist = await readJsonSafe<{ id: string; external_urls?: { spotify?: string } }>(
      createPlaylistResponse
    );
    const playlistId = playlist?.id;
    if (!playlistId) {
      return NextResponse.json({ error: 'spotify_playlist_missing_id', stage: currentStage }, { status: 502 });
    }

    // Add tracks (<=10 → one request)
    currentStage = 'spotify_add_tracks';
    let tracksAdded = 0;
    if (uris.length > 0) {
      const addTracksResponse = await fetchWithTimeout(`${SPOTIFY_BASE_URL}/playlists/${playlistId}/tracks`, {
        method: 'POST',
        headers: bearerHeaders(spotifyAccessToken),
        body: JSON.stringify({ uris }),
        timeoutMs: 15000,
      });
      if (!addTracksResponse.ok) {
        const details = await readTextSafe(addTracksResponse);
        return NextResponse.json(
          { error: 'spotify_add_tracks_failed', details, stage: currentStage },
          { status: 502 }
        );
      }
      tracksAdded = uris.length;
    }

    result.spotify = {
      id: playlistId,
      url: playlist?.external_urls?.spotify ?? `https://open.spotify.com/playlist/${playlistId}`,
      tracksAdded,
    };

    // ==================================
    // YOUTUBE: Create playlist + add vids
    // ==================================
    currentStage = 'youtube_create_playlist';
    const oauth2 = new google.auth.OAuth2();
    oauth2.setCredentials({ access_token: jwt.google.accessToken });
    const youtube = google.youtube({ version: 'v3', auth: oauth2 });

    const youtubePlaylist = await youtube.playlists.insert({
      part: ['snippet', 'status'],
      requestBody: {
        snippet: { title, description: `Auto playlist for ${mood}` },
        status: { privacyStatus: 'unlisted' },
      },
    });

    const youtubePlaylistId = youtubePlaylist.data.id;
    if (!youtubePlaylistId) {
      return NextResponse.json({ error: 'youtube_playlist_failed', stage: currentStage }, { status: 502 });
    }

    // Search: mood + seed genres; take up to 10 videos
    currentStage = 'youtube_search';
    const searchSeeds = params.seed_genres.join(' ');
    const youtubeSearch = await youtube.search.list({
      part: ['id'],
      q: `${mood} ${searchSeeds} music`,
      type: ['video'],
      maxResults: 10,
      videoCategoryId: '10', // Music
    });

    const videoIds = (youtubeSearch.data.items ?? [])
      .map((item) => item.id?.videoId)
      .filter(Boolean) as string[];

    // Insert with very small concurrency (helps avoid long hangs)
    currentStage = 'youtube_add_items';
    let videosAdded = 0;
    for (const videoId of videoIds) {
      await youtube.playlistItems.insert({
        part: ['snippet'],
        requestBody: {
          snippet: {
            playlistId: youtubePlaylistId,
            resourceId: { kind: 'youtube#video', videoId },
          },
        },
      });
      videosAdded += 1;
    }

    result.youtube = {
      id: youtubePlaylistId,
      url: `https://www.youtube.com/playlist?list=${youtubePlaylistId}`,
      videosAdded,
    };

    result.ok = true;
    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : typeof error === 'string' ? error : 'unknown';
    // Common message from aborted/timeout calls in undici/whatwg fetch
    const hint =
      message.includes('aborted') || message.includes('AbortError')
        ? 'Likely a timeout or client aborted request. Ensure runtime=nodejs, keep work under maxDuration, and avoid heavy parallelism.'
        : undefined;

    return NextResponse.json(
      { error: 'server_error', details: message, stage: currentStage, hint },
      { status: 500 }
    );
  }
}
