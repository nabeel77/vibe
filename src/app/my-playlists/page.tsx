import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { prisma } from '@/app/lib/prisma';
import Link from 'next/link';
import type { Playlist } from '@prisma/client';

// Fields we show on the card
const playlistCardSelect = {
  id: true,
  provider: true,
  providerPlaylistId: true,
  url: true,
  mood: true,
  title: true,
  dateKey: true,
  itemCount: true,
  reused: true,
  contextKey: true,
} as const;

// Strong, local TS type for the selected shape
type PlaylistCard = Pick<
  Playlist,
  | 'id'
  | 'provider'
  | 'providerPlaylistId'
  | 'url'
  | 'mood'
  | 'title'
  | 'dateKey'
  | 'itemCount'
  | 'reused'
  | 'contextKey'
>;

export default async function PlaylistsPage() {
  const session = await getServerSession(authOptions);

  if (!session?.userId) {
    return (
      <main className="min-h-dvh flex items-center justify-center text-white">
        <p>Please sign in to view your playlists.</p>
      </main>
    );
  }

  const playlists: PlaylistCard[] = await prisma.playlist.findMany({
    where: { userId: session.userId },
    orderBy: [{ dateKey: 'desc' }, { id: 'desc' }],
    take: 200,
    select: playlistCardSelect,
  });

  return (
    <main className="min-h-dvh bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 text-white">
      <div className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">My Playlists</h1>
          <Link href="/" className="underline">← Back</Link>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {playlists.map((p: PlaylistCard) => {
            const displayDate = new Date(`${p.dateKey}T00:00:00Z`).toLocaleDateString();
            return (
              <a
                key={p.id}
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-white/15 bg-white/10 backdrop-blur p-4 hover:bg-white/20 transition"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm rounded-full px-2 py-0.5 bg-white/20">
                    {p.provider}
                  </span>
                  <span className="text-xs text-white/70">{displayDate}</span>
                </div>

                <h2 className="mt-2 font-semibold">{p.title}</h2>

                <p className="text-white/80 text-sm mt-1">
                  mood: <span className="font-mono">{p.mood}</span> · items: {p.itemCount}{' '}
                  {p.reused ? '(reused)' : ''}
                </p>
              </a>
            );
          })}

          {playlists.length === 0 && (
            <p className="text-white/80">No playlists yet. Generate one from your mood!</p>
          )}
        </div>
      </div>
    </main>
  );
}
