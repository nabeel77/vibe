'use client';

import Link from 'next/link';
import { signOut } from 'next-auth/react';

type Props = {
  isAuthed: boolean;
  hasGoogle: boolean;
  hasSpotify: boolean;
};

const Header = ({ isAuthed, hasGoogle, hasSpotify }: Props) => {
  return (
    <header className="flex items-center justify-between">
      <Link href={isAuthed ? '/vibes' : '/'} className="flex items-center gap-3">
        <div className="h-9 w-9 rounded-xl bg-white/15 ring-1 ring-white/20 flex items-center justify-center">
          <span className="text-lg">🎧</span>
        </div>
        <h1 className="text-xl md:text-2xl font-semibold tracking-tight">
          MoodTunes
        </h1>
      </Link>

      {isAuthed ? (
        <div className="flex items-center gap-3">
          {/* My Playlists */}
          <Link
            href="/my-playlists"
            className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20 transition"
          >
            My Playlists
          </Link>

          {/* Provider badges (hidden on very small screens) */}
          <div className="hidden sm:flex items-center gap-2">
            <span
              className={`px-3 py-1 rounded-full text-sm ring-1 ${
                hasGoogle ? 'bg-emerald-400/20 ring-emerald-300/30' : 'bg-white/10 ring-white/20'
              }`}
            >
              Google {hasGoogle ? '✓' : '·'}
            </span>
            <span
              className={`px-3 py-1 rounded-full text-sm ring-1 ${
                hasSpotify ? 'bg-emerald-400/20 ring-emerald-300/30' : 'bg-white/10 ring-white/20'
              }`}
            >
              Spotify {hasSpotify ? '✓' : '·'}
            </span>
          </div>

          <button
            onClick={() => signOut({ callbackUrl: '/' })}
            className="rounded-xl bg-white text-slate-900 px-4 py-2 text-sm font-semibold shadow-sm hover:bg-slate-100 transition"
          >
            Sign out
          </button>
        </div>
      ) : null}
    </header>
  );
};

export default Header;
