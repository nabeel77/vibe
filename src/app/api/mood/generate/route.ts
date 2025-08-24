import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { prisma } from '@/app/lib/prisma';
import type { Mood } from '@/app/lib/mood';
import { spotifyParamsForMood } from '@/app/lib/mood';

import { sanitizeInput, readTextSafe, buildPlaylistTitle, buildPlaylistDescription } from '@/app/lib/helpers/serverHelpers';
import {
  getSpotifyMe,
  createSpotifyPlaylist,
  addSpotifyTracks,
  type SpotifyMe,
  getSpotifyUrisForMoodOrThrow,
} from '@/app/lib/helpers/spotify';
import {
  youtubeClient,
  createYouTubePlaylist,
  searchYouTubeVideoIds,
  addYouTubeVideos,
  pickRelevanceLanguage,
} from '@/app/lib/helpers/youtube';
import { normalizeUnknownError } from '@/app/lib/helpers/errorUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type ResultPayload = {
  ok?: boolean;
  mood: Mood;
  spotify?: { id: string; url?: string; tracksAdded: number; reused?: boolean };
  youtube?: { id: string; url: string; videosAdded: number; reused?: boolean };
  youtubeError?: { code?: number | string; reason?: string; message?: string };
  error?: string;
  details?: unknown;
};

const jsonError = (status: number, body: object) =>
  NextResponse.json(body, { status });

/**
 * Build a stable fingerprint of the user’s targeting so we only reuse a playlist
 * when mood and targeting match for the same day.
 *
 * COUNTRY/REGION IS IGNORED NOW — contextKey is languages-only.
 */
function makeContextKey(opts: { languageCodes: string[]; languageTerms: string[]; regionCode?: string }) {
  const langs = (opts.languageCodes.length ? opts.languageCodes : opts.languageTerms)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const uniqueLangs = Array.from(new Set(langs)).sort();
  // Previously appended region and a pipe; now language-only
  return uniqueLangs.join(',');
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => ({}));
    const { mood, clean, errors } = sanitizeInput(rawBody);
    if (errors.length) return jsonError(400, { error: 'bad_request', details: errors });
    if (!mood) return jsonError(400, { error: 'mood_required' });

    // Build a contextKey that represents language-only targeting for this request
    const contextKey = makeContextKey({
      languageCodes: clean.languages.codes,
      languageTerms: clean.languages.terms,
      regionCode: clean.regionCode, // intentionally ignored by makeContextKey
    });
    console.log(`contextKey: "${contextKey}"`);

    const jwt = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
    if (!jwt?.sub) return jsonError(401, { error: 'unauthorized' });

    const hasSpotify = Boolean(jwt.spotify?.accessToken);
    const hasYouTube = Boolean(jwt.google?.accessToken);
    if (!hasSpotify && !hasYouTube) {
      return jsonError(400, { error: 'no_provider_linked' });
    }

    const userId = jwt.sub!;
    const todayKey = new Date().toISOString().slice(0, 10); // YYYY-MM-DD UTC
    const result: ResultPayload = { mood: mood as Mood };
    let anySuccess = false;

    // reuse same day playlists only if mood AND languages match
    const [existingSpotify, existingYouTube] = await Promise.all([
      hasSpotify
        ? prisma.playlist.findFirst({
            where: {
              userId,
              provider: 'SPOTIFY',
              dateKey: todayKey,
              mood: mood!,
              contextKey, // languages-only key
            },
            select: { providerPlaylistId: true, url: true },
          })
        : Promise.resolve(null),
      hasYouTube
        ? prisma.playlist.findFirst({
            where: {
              userId,
              provider: 'YOUTUBE',
              dateKey: todayKey,
              mood: mood!,
              contextKey, // languages-only key
            },
            select: { providerPlaylistId: true, url: true },
          })
        : Promise.resolve(null),
    ]);

    // =======================
    // SPOTIFY: reuse or create
    // =======================
    if (hasSpotify) {
      if (existingSpotify) {
        result.spotify = {
          id: existingSpotify.providerPlaylistId,
          url: existingSpotify.url ?? undefined,
          tracksAdded: 0,
          reused: true,
        };
        anySuccess = true;
      } else {
        // who am I (+market is still used by Spotify API, but we do NOT use country for targeting)
        const meResponse = await getSpotifyMe(jwt.spotify!.accessToken);
        if (!meResponse.ok) {
          const details = await readTextSafe(meResponse);
          // Skip Spotify, continue with YouTube if available
          result.error = 'spotify_me_failed';
          result.details = details;
        } else {
          const me = (await meResponse.json()) as SpotifyMe;
          const market = me.country ?? 'US';

          // ALWAYS try to produce tracks (20 max). If none, this throws and we mark Spotify error.
          let uris: string[] = [];
          try {
            uris = await getSpotifyUrisForMoodOrThrow({
              accessToken: jwt.spotify!.accessToken,
              mood: mood as Mood,
              languageTerms: clean.languages.terms, // bias by languages only
              market,                               // still required by API availability
              limit: 20,
            });
          } catch (e) {
            result.error = 'spotify_no_tracks_found';
            result.details = e instanceof Error ? e.message : 'unknown';
          }

          // Create playlist only if we actually have tracks
          if (uris.length > 0) {
            const playlistTitle = buildPlaylistTitle({
              mood: mood as Mood,
              languageTerms: clean.languages.terms,
              languageCodes: clean.languages.codes,
            })
            const created = await createSpotifyPlaylist({
              accessToken: jwt.spotify!.accessToken,
              userId: me.id,
              title: playlistTitle,
              // description now languages-only (no region)
              description: `Vibes • mood=${mood} • langs=${clean.languages.codes.join(',') || '-'}`,
            });

            if (!created?.id) {
              result.error = 'spotify_playlist_failed';
            } else {
              let tracksAdded = 0;
              const ok = await addSpotifyTracks({
                accessToken: jwt.spotify!.accessToken,
                playlistId: created.id,
                uris,
              });
              if (!ok) {
                result.error = 'spotify_add_tracks_failed';
              } else {
                tracksAdded = uris.length;
              }

              result.spotify = {
                id: created.id,
                url: created.url ?? `https://open.spotify.com/playlist/${created.id}`,
                tracksAdded,
              };

              // Save with languages-only contextKey
              await prisma.playlist.create({
                data: {
                  userId,
                  provider: 'SPOTIFY',
                  providerPlaylistId: created.id,
                  url: result.spotify.url ?? '',
                  mood: mood as Mood,
                  title: playlistTitle,
                  dateKey: todayKey,
                  itemCount: tracksAdded,
                  reused: false,
                  contextKey, // languages-only
                },
              });

              anySuccess = true;
            }
          }
        }
      }
    }

    // =======================
    // YOUTUBE: reuse or create
    // =======================
    if (hasYouTube) {
      if (existingYouTube) {
        result.youtube = {
          id: existingYouTube.providerPlaylistId,
          url:
            existingYouTube.url ??
            `https://www.youtube.com/playlist?list=${existingYouTube.providerPlaylistId}`,
          videosAdded: 0,
          reused: true,
        };
        anySuccess = true;
      } else {
        try {
          const youtube = youtubeClient(jwt.google!.accessToken);
          const youtubePlaylistTitle = buildPlaylistTitle({
            mood: mood as Mood,
            languageTerms: clean.languages.terms,
            languageCodes: clean.languages.codes,
          });
          const youtubePlaylistDescription = buildPlaylistDescription({
            mood: mood as Mood,
            languageTerms: clean.languages.terms,
            languageCodes: clean.languages.codes,
          });

          const playlistId = await createYouTubePlaylist(youtube, youtubePlaylistTitle, youtubePlaylistDescription);
          if (!playlistId) throw new Error('playlist_insert_returned_no_id');

          // Search bias is mood + seed keywords + user languages 
          const seeds = spotifyParamsForMood(mood as Mood).youtubeKeywords;
          const langTerms = clean.languages.terms.slice(0, 3).join(' ');
          const query = [mood, seeds.slice(0, 3).join(' '), langTerms, 'music']
            .filter(Boolean)
            .join(' ');

          const relevanceLanguage = pickRelevanceLanguage(clean.languages.codes);
          const videoIds = await searchYouTubeVideoIds({
            youtube,
            query,
            maxResults: 10,
            // regionCode removed; we pass undefined explicitly to emphasize “ignored”
            regionCode: undefined,
            relevanceLanguage,
          });

          await addYouTubeVideos({ youtube, playlistId, videoIds });

          result.youtube = {
            id: playlistId,
            url: `https://www.youtube.com/playlist?list=${playlistId}`,
            videosAdded: videoIds.length,
          };

          await prisma.playlist.create({
            data: {
              userId,
              provider: 'YOUTUBE',
              providerPlaylistId: playlistId,
              url: result.youtube.url,
              mood: mood as Mood,
              title: youtubePlaylistTitle,
              dateKey: todayKey,
              itemCount: videoIds.length,
              reused: false,
              contextKey, // languages-only
            },
          });

          anySuccess = true;
        } catch (error: unknown) {
          // Don't fail whole request if YouTube quota hits a wall
          const n = normalizeUnknownError(error, 'youtube error');
            result.youtubeError = {
              code: n.code,
              reason: n.reason,
              message: n.message,
  };
        }
      }
    }

    if (!anySuccess) {
      return jsonError(502, { error: 'no_successful_provider' });
    }

    result.ok = true;
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(500, {
      error: 'server_error',
      details: error instanceof Error ? error.message : String(error ?? 'unknown'),
    });
  }
}
