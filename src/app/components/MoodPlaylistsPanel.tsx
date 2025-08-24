'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { Mood } from '@/app/lib/mood';
import AuthButtons from './AuthButtons';
import LanguageMultiSelect from './LanguageMultiSelect';
import CountrySelectInput from './CountrySelectInput';

type Props = { currentMood: Mood | null };

type GenerateResult = {
  spotify?: { id: string; url?: string };
  youtube?: { id: string; url: string };
  mood: Mood;
  ok?: boolean;
  error?: string;
  details?: string;
};

function toApiPayloadLanguages(langs: string[]): string[] {
  const cleaned = langs
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.slice(0, 40));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const l of cleaned) {
    const key = l.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(l);
    }
  }
  return out.slice(0, 8);
}

function toApiPayloadRegion(region: string): string | undefined {
  const v = region.trim();
  if (!v) return undefined;
  return v.slice(0, 40);
}

// Map backend error codes to friendly copy
function friendlyCopyForCode(code?: string): { title: string; hint?: string } {
  switch (code) {
    case 'no_provider_linked':
      return {
        title: 'No music provider linked.',
        hint: 'Connect Spotify or Google (YouTube) and try again.',
      };
    case 'mood_required':
      return {
        title: 'Mood is required.',
        hint: 'Pick a mood first, then generate.',
      };
    case 'spotify_me_failed':
      return {
        title: 'Could not access your Spotify account.',
        hint: 'Check your Spotify connection (and that the account is registered for the app) and try again.',
      };
    case 'spotify_no_tracks_found':
      return {
        title: 'Could not find enough tracks for that selection.',
        hint: 'Try different languages or a different mood.',
      };
    case 'spotify_playlist_failed':
      return {
        title: 'Failed to create a Spotify playlist.',
        hint: 'Please try again.',
      };
    case 'spotify_add_tracks_failed':
      return {
        title: 'Failed to add tracks to Spotify playlist.',
        hint: 'Please try again.',
      };
    case 'youtube error':
    case 'youtube_playlist_failed':
      return {
        title: 'There was a YouTube error.',
        hint: 'YouTube quotas can be finicky—try again shortly.',
      };
    case 'no_successful_provider':
      return {
        title: 'We could not create a playlist on any provider.',
        hint: 'Check connections or try again.',
      };
    default:
      return {
        title: 'Something went wrong.',
        hint: 'Please try again.',
      };
  }
}

// Parse an error payload (string which may be JSON)
function parseErrorPayload(errText: string | null): {
  code?: string;
  message?: string;
  detailsText?: string;
} {
  if (!errText) return {};
  try {
    const json = JSON.parse(errText);
    const code = json?.error ?? json?.code ?? json?.status;
    const message = json?.message ?? json?.error ?? undefined;
    const detailsText =
      typeof json?.details === 'string'
        ? json.details
        : json?.details
        ? JSON.stringify(json.details, null, 2)
        : JSON.stringify(json, null, 2);
    return { code, message, detailsText };
  } catch {
    // Not JSON
    return { message: errText };
  }
}

const MoodPlaylistsPanel = ({ currentMood }: Props) => {
  const { data: session, status } = useSession();
  const hasGoogle = Boolean(session?.googleLinked);
  const hasSpotify = Boolean(session?.spotifyLinked);

  const [auto, setAuto] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [showErrorDetails, setShowErrorDetails] = useState(false);

  const [languages, setLanguages] = useState<string[]>([]);
  const [country, setCountry] = useState<string>('');

  // Spotify Premium detection (null = unknown, true/false = known)
  const [spotifyPremium, setSpotifyPremium] = useState<boolean | null>(null);

  const lastMoodRef = useRef<Mood | null>(null);
  const lastRequestedMoodRef = useRef<Mood | null>(null);
  const cooldownUntilRef = useRef<number>(0);

  // Now: authenticated AND (Google OR Spotify)
  const canGenerate = useMemo(
    () => status === 'authenticated' && (hasGoogle || hasSpotify),
    [status, hasGoogle, hasSpotify]
  );

  // Fetch Spotify plan info (premium / not) once user is authed & linked
  useEffect(() => {
    let alive = true;
    const fetchPremium = async () => {
      if (!hasSpotify || status !== 'authenticated') {
        setSpotifyPremium(null);
        return;
      }
      try {
        const res = await fetch('/api/spotify/user', { cache: 'no-store' });
        if (!res.ok) {
          if (alive) setSpotifyPremium(null);
          return;
        }
        const data = (await res.json()) as { premium: boolean | null };
        if (alive) setSpotifyPremium(data.premium ?? null);
      } catch {
        if (alive) setSpotifyPremium(null);
      }
    };
    fetchPremium();
    return () => {
      alive = false;
    };
  }, [hasSpotify, status]);

  const generate = async (mood: Mood) => {
    if (!canGenerate) return;
    lastRequestedMoodRef.current = mood;
    setCreating(true);
    setShowErrorDetails(false);
    setError(null);
    setResult(null);

    try {
      const payload = {
        mood,
        languages: toApiPayloadLanguages(languages),
        regionCode: toApiPayloadRegion(country),
      };

      const res = await fetch('/api/mood/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const text = await res.text(); // read body once
      if (!res.ok) {
        // show structured message if possible
        const { code, message, detailsText } = parseErrorPayload(text);
        const friendly = friendlyCopyForCode(code || message);
        const composed =
          friendly.title +
          (friendly.hint ? `\n\n${friendly.hint}` : '') +
          (message && message !== friendly.title ? `\n\n(${message})` : '');
            setError(
            JSON.stringify(
                {
                code: code || undefined,
                message: message || undefined,
                details: detailsText || undefined,
                },
                null,
                2
            ) || composed
            );
            return;
        }

      // Success: parse JSON body for result
      const data = ((): GenerateResult => {
        try {
          return JSON.parse(text) as GenerateResult;
        } catch {
          return { mood, error: 'invalid_response' };
        }
      })();

      setResult(data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to create playlists';
      setError(JSON.stringify({ error: 'client_error', message: msg }, null, 2));
    } finally {
      setCreating(false);
    }
  };

  // Auto-generate when mood changes with cooldown of 2 mins
  useEffect(() => {
    if (!auto || !currentMood || !canGenerate) return;
    const now = Date.now();
    if (currentMood !== lastMoodRef.current && now >= cooldownUntilRef.current) {
      lastMoodRef.current = currentMood;
      cooldownUntilRef.current = now + 2 * 60 * 1000; // 2 min 
      void generate(currentMood);
    }
  }, [auto, currentMood, canGenerate]);

  const renderYouTubeCard = (id: string, url?: string) => (
    <div className="rounded-xl overflow-hidden border border-white/15 bg-black/30">
      <div className="p-3 font-semibold">YouTube Playlist</div>
      <iframe
        className="w-full aspect-video"
        src={`https://www.youtube.com/embed/videoseries?list=${id}`}
        title="YouTube playlist"
        allow="autoplay; encrypted-media"
      />
      <div className="p-3 text-sm">
        {url && (
          <a className="underline" href={url} target="_blank" rel="noreferrer">
            Open on YouTube
          </a>
        )}
      </div>
    </div>
  );

  const renderSpotifyCard = (id: string, url?: string) => (
    <div className="rounded-xl overflow-hidden border border-white/15 bg-black/30">
      <div className="p-3 font-semibold">Spotify Playlist</div>
      <iframe
        className="w-full"
        style={{ height: 380 }}
        src={`https://open.spotify.com/embed/playlist/${id}`}
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
      />
      <div className="p-3 text-sm">
        {url && (
          <a className="underline" href={url} target="_blank" rel="noreferrer">
            Open on Spotify
          </a>
        )}
      </div>
    </div>
  );

  const hasYouTube = Boolean(result?.youtube?.id);
  const hasSpotifyResult = Boolean(result?.spotify?.id);
  const cardCount = (hasYouTube ? 1 : 0) + (hasSpotifyResult ? 1 : 0);

  // Derive user-facing error title & details panel from `error` state
  const parsed = error ? parseErrorPayload(error) : {};
  const friendly = friendlyCopyForCode(parsed.code || parsed.message);
  const errorTitle = friendly.title;
  const errorHint = friendly.hint;

  return (
    <div className="rounded-2xl border border-white/15 bg-white/10 backdrop-blur p-4 md:p-6 shadow-[0_10px_40px_rgba(0,0,0,0.25)] text-white">
      {/* Header row with targeting controls */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h3 className="text-lg md:text-xl font-semibold">Mood → Playlists</h3>

        <div className="flex flex-wrap gap-3 items-center">
          <div className="flex items-center gap-2">
            <span className="text-sm text-white/80">Languages</span>
            <LanguageMultiSelect value={languages} onChange={setLanguages} />
          </div>

          {/* <CountrySelectInput value={country} onChange={setCountry} /> */}

          <label className="text-sm flex items-center gap-2 ml-auto">
            <input
              type="checkbox"
              className="accent-emerald-400"
              checked={auto}
              onChange={(e) => setAuto(e.target.checked)}
            />
            Auto-generate
          </label>
        </div>
      </div>

      {!canGenerate && (
        <div className="mt-3 rounded-xl border border-white/20 bg-white/10 p-3">
          <p className="text-sm text-white/80">
            Connect Google <span className="opacity-60">or</span> Spotify to create playlists.
          </p>
          <div className="mt-3">
            <AuthButtons showGoogle={!hasGoogle} showSpotify={!hasSpotify} />
          </div>
        </div>
      )}

      {hasSpotify && spotifyPremium === false && (
        <div className="mt-3 rounded-xl border border-amber-300/30 bg-amber-400/15 p-3 text-amber-100">
          <div className="flex items-start gap-2">
            <span aria-hidden>⚠️</span>
            <p className="text-sm">
              To listen to full tracks inside Vibe, a{' '}
              <span className="font-semibold">Spotify Premium</span> account is required.
              Without Premium, the embedded player may only play previews.
              You can still open the playlist in the Spotify app for full playback.
            </p>
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-white/80">
        <span>Current mood:</span>
        <span className="px-2 py-1 rounded-lg bg-white/15 border border-white/20">
          {currentMood ?? '—'}
        </span>
        <button
          disabled={!currentMood || !canGenerate || creating}
          onClick={() => currentMood && generate(currentMood)}
          className="ml-auto rounded-lg bg-white text-slate-900 px-3 py-2 font-semibold shadow-sm hover:bg-slate-100 disabled:opacity-50"
        >
          {creating ? 'Creating…' : 'Generate now'}
        </button>
      </div>

      {/* Rich error UI */}
      {error && (
        <div className="mt-4 rounded-xl border border-red-300/30 bg-red-500/15">
          <div className="p-4 flex items-start gap-3">
            <div className="text-red-200 text-xl leading-none">⛔</div>
            <div className="flex-1">
              <div className="font-semibold">{errorTitle}</div>
              {errorHint && <p className="mt-1 text-sm text-red-100/90">{errorHint}</p>}

              <div className="mt-3 flex items-center gap-2">
                <button
                  onClick={() => {
                    if (lastRequestedMoodRef.current) {
                      void generate(lastRequestedMoodRef.current);
                    }
                  }}
                  disabled={creating}
                  className="rounded-lg bg-white text-slate-900 px-3 py-2 text-sm font-semibold shadow hover:bg-slate-100 disabled:opacity-50"
                >
                  {creating ? 'Trying…' : 'Try again'}
                </button>

                <button
                  onClick={() => setShowErrorDetails((v) => !v)}
                  className="rounded-lg border border-white/30 px-3 py-2 text-sm hover:bg-white/10"
                >
                  {showErrorDetails ? 'Hide details' : 'Show details'}
                </button>

                <button
                  onClick={() => setError(null)}
                  className="ml-auto rounded-lg border border-white/30 px-3 py-2 text-sm hover:bg-white/10"
                >
                  Dismiss
                </button>
              </div>

              {showErrorDetails && (
                <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-3 text-xs text-red-100/90">
{error}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {result && (
        <>
          {cardCount === 0 && !error && (
            <p className="mt-4 text-sm text-white/80">
              No playlists returned. Try again in a bit.
            </p>
          )}

          {cardCount === 1 && (
            <div className="mt-4 flex justify-center">
              <div className="w-full max-w-xl">
                {hasYouTube && result.youtube && renderYouTubeCard(result.youtube.id, result.youtube.url)}
                {hasSpotifyResult && result.spotify && renderSpotifyCard(result.spotify.id, result.spotify.url)}
              </div>
            </div>
          )}

          {cardCount > 1 && result.youtube && result.spotify && (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {renderYouTubeCard(result.youtube.id, result.youtube.url)}
              {renderSpotifyCard(result.spotify.id, result.spotify.url)}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default MoodPlaylistsPanel;
