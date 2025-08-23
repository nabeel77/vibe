'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession, signIn } from 'next-auth/react';
import type { Mood } from '@/app/lib/mood';
import AuthButtons from './AuthButtons';

type Props = {
  currentMood: Mood | null;
};

type GenResult = {
  spotify?: { id: string; url?: string };
  youtube?: { id: string; url: string };
  mood: Mood;
};

const MoodPlaylistsPanel = ({ currentMood }: Props) => {
  const { data: session, status } = useSession();
  const hasGoogle = Boolean(session?.googleLinked);
  const hasSpotify = Boolean(session?.spotifyLinked);
  const hasBoth = hasGoogle && hasSpotify;

  const [auto, setAuto] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GenResult | null>(null);

  const lastMoodRef = useRef<Mood | null>(null);
  const cooldownUntilRef = useRef<number>(0);

  const canGenerate = useMemo(() => hasBoth && status === 'authenticated', [hasBoth, status]);

  const generate = async (mood: Mood) => {
    if (!canGenerate) return;
    setCreating(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/mood/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mood }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Failed (${res.status})`);
      }
      const data = (await res.json()) as GenResult;
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create playlists');
    } finally {
      setCreating(false);
    }
  };

  // Auto-generate when mood changes (with cooldown)
  useEffect(() => {
    if (!auto || !currentMood || !canGenerate) return;

    const now = Date.now();
    if (currentMood !== lastMoodRef.current && now >= cooldownUntilRef.current) {
      lastMoodRef.current = currentMood;
      cooldownUntilRef.current = now + 2 * 60 * 1000; // 2 min cooldown
      void generate(currentMood);
    }
  }, [auto, currentMood, canGenerate]);

  return (
    <div className="rounded-2xl border border-white/15 bg-white/10 backdrop-blur p-4 md:p-6 shadow-[0_10px_40px_rgba(0,0,0,0.25)] text-white">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg md:text-xl font-semibold">Mood → Playlists</h3>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-emerald-400"
            checked={auto}
            onChange={(e) => setAuto(e.target.checked)}
          />
          Auto-generate
        </label>
      </div>

      {!canGenerate && (
        <div className="mt-3 rounded-xl border border-white/20 bg-white/10 p-3">
          <p className="text-sm text-white/80">
            Connect both Google and Spotify to create playlists.
          </p>
          <div className="mt-3">
            {/* Reuse your existing auth buttons */}
            <AuthButtons showGoogle={!hasGoogle} showSpotify={!hasSpotify} />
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

      {error && <p className="mt-2 text-sm text-red-300">Error: {error}</p>}

      {result && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {result.youtube?.id && (
            <div className="rounded-xl overflow-hidden border border-white/15 bg-black/30">
              <div className="p-3 font-semibold">YouTube Playlist</div>
              <iframe
                className="w-full aspect-video"
                src={`https://www.youtube.com/embed/videoseries?list=${result.youtube.id}`}
                title="YouTube playlist"
                allow="autoplay; encrypted-media"
              />
              <div className="p-3 text-sm">
                <a className="underline" href={result.youtube.url} target="_blank" rel="noreferrer">
                  Open on YouTube
                </a>
              </div>
            </div>
          )}

          {result.spotify?.id && (
            <div className="rounded-xl overflow-hidden border border-white/15 bg-black/30">
              <div className="p-3 font-semibold">Spotify Playlist</div>
              <iframe
                className="w-full"
                style={{ height: 380 }}
                src={`https://open.spotify.com/embed/playlist/${result.spotify.id}`}
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              />
              <div className="p-3 text-sm">
                {result.spotify.url && (
                  <a className="underline" href={result.spotify.url} target="_blank" rel="noreferrer">
                    Open on Spotify
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default MoodPlaylistsPanel;
