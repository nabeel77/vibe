import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { google } from 'googleapis';
import type { Mood } from '@/app/lib/mood';
import { spotifyParamsForMood } from '@/app/lib/mood';

const SPOTIFY_BASE_URL = 'https://api.spotify.com/v1';

type SpotifyMe = { id: string; country?: string | null };

type SpotifyPlaylistResult = {
  id: string;
  name: string;
  url?: string;
  images: string[];
  ownerName?: string;
  trackCount?: number;
};

type YoutubePlaylistResult = {
  id: string;
  title: string;
  url: string;
  thumbnails: Record<string, string>;
  channelTitle?: string;
  itemCount?: number;
};

type RouteResponse = {
  ok: boolean;
  mood: Mood;
  spotify?: { items: SpotifyPlaylistResult[] };
  youtube?: { items: YoutubePlaylistResult[] };
  warnings?: string[];
  error?: string;
  details?: unknown;
};

const bearerHeaders = (accessToken: string) => ({
  Authorization: `Bearer ${accessToken}`,
  'Content-Type': 'application/json',
});

const readJsonSafe = async <T>(response: Response): Promise<T | null> => {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
};

const readTextSafe = async (response: Response) => {
  try {
    return await response.text();
  } catch {
    return '';
  }
};

export async function POST(request: NextRequest) {
  // ---------- Input ----------
  let mood: Mood | undefined;
  let limit: number = 10;
  try {
    const body = (await request.json()) as { mood?: Mood; limit?: number };
    mood = body.mood;
    if (typeof body.limit === 'number' && body.limit > 0 && body.limit <= 50) {
      limit = Math.min(10, body.limit); // hard-cap at 10 per your request
    }
  } catch {
    // ignore, handled below
  }
  if (!mood) {
    return NextResponse.json({ error: 'mood required' }, { status: 400 });
  }

  // ---------- Auth (server-side) ----------
  const jwt = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
  if (!jwt?.sub) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const spotifyLinked = Boolean(jwt.spotify?.accessToken);
  const googleLinked = Boolean(jwt.google?.accessToken);
  if (!spotifyLinked && !googleLinked) {
    return NextResponse.json({ error: 'no_providers_linked' }, { status: 400 });
  }

  const warnings: string[] = [];
  const responsePayload: RouteResponse = { ok: true, mood };

  // Build a shared query text from mood + seed genres for both platforms
  const moodParams = spotifyParamsForMood(mood);
  const seedGenres = moodParams.seed_genres.join(' ');
  const queryText = `${mood} ${seedGenres} music`.trim();

  // ---------- Spotify Search (Playlists) ----------
  const spotifyTask = (async () => {
    if (!spotifyLinked) return;

    try {
      const spotifyAccessToken = jwt.spotify!.accessToken;

      // Get user market if available (helps result relevance sometimes)
      let market: string | undefined;
      try {
        const meResponse = await fetch(`${SPOTIFY_BASE_URL}/me`, {
          headers: bearerHeaders(spotifyAccessToken),
          cache: 'no-store',
        });
        if (meResponse.ok) {
          const me = (await readJsonSafe<SpotifyMe>(meResponse))!;
          market = me?.country ?? undefined;
        }
      } catch {
        // ignore market failures; not critical
      }

      const params = new URLSearchParams({
        q: queryText,
        type: 'playlist',
        limit: String(limit),
      });
      if (market) params.set('market', market);

      const searchResponse = await fetch(`${SPOTIFY_BASE_URL}/search?${params.toString()}`, {
        headers: bearerHeaders(spotifyAccessToken),
        cache: 'no-store',
      });

      if (!searchResponse.ok) {
        const details = await readTextSafe(searchResponse);
        warnings.push(`spotify_search_failed (${searchResponse.status}): ${details}`);
        return;
      }

      const data = await readJsonSafe<{
        playlists?: {
          items?: Array<{
            id: string;
            name: string;
            external_urls?: { spotify?: string };
            images?: Array<{ url: string }>;
            owner?: { display_name?: string };
            tracks?: { total?: number };
          }>;
        };
      }>(searchResponse);

      const items: SpotifyPlaylistResult[] =
        (data?.playlists?.items ?? []).slice(0, limit).map((pl) => ({
          id: pl.id,
          name: pl.name,
          url: pl.external_urls?.spotify,
          images: (pl.images ?? []).map((im) => im.url).filter(Boolean),
          ownerName: pl.owner?.display_name,
          trackCount: pl.tracks?.total,
        }));

      responsePayload.spotify = { items };
    } catch (error) {
      warnings.push(`spotify_unexpected_error: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  })();

  // ---------- YouTube Search (Playlists) ----------
  const youtubeTask = (async () => {
    if (!googleLinked) return;

    try {
      const oauth2 = new google.auth.OAuth2();
      oauth2.setCredentials({ access_token: jwt.google!.accessToken });
      const youtube = google.youtube({ version: 'v3', auth: oauth2 });

      // 1) Search for playlists
      const search = await youtube.search.list({
        part: ['id'],
        q: queryText,
        type: ['playlist'],
        maxResults: limit,
      });

      const playlistIds = (search.data.items ?? [])
        .map((it) => it.id?.playlistId)
        .filter(Boolean) as string[];

      if (playlistIds.length === 0) {
        responsePayload.youtube = { items: [] };
        return;
      }

      // 2) Fetch details (thumbnails, itemCount) for those playlists
      const details = await youtube.playlists.list({
        part: ['snippet', 'contentDetails'],
        id: playlistIds,
        maxResults: limit,
      });

      const items: YoutubePlaylistResult[] = (details.data.items ?? []).map((pl) => ({
        id: pl.id!,
        title: pl.snippet?.title ?? 'Untitled Playlist',
        url: `https://www.youtube.com/playlist?list=${pl.id}`,
        thumbnails: Object.fromEntries(
          Object.entries(pl.snippet?.thumbnails ?? {}).map(([k, v]) => [k, v?.url ?? ''])
        ),
        channelTitle: pl.snippet?.channelTitle ?? undefined,
        itemCount: pl.contentDetails?.itemCount ?? undefined,
      }));

      responsePayload.youtube = { items };
    } catch (error) {
      warnings.push(`youtube_unexpected_error: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  })();

  // Run both in parallel
  await Promise.all([spotifyTask, youtubeTask]);

  if (warnings.length) responsePayload.warnings = warnings;

  return NextResponse.json(responsePayload);
}
