import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import Header from '@/app/components/Header';
import MoodSection from '@/app/components/MoodSection';
import RecentPlaylists from '@/app/components/RecentPlaylists';

export default async function VibesPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect('/');

  const hasGoogle = Boolean(session.googleLinked);
  const hasSpotify = Boolean(session.spotifyLinked);

  return (
    <main className="min-h-dvh bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 text-white">
      <div className="mx-auto max-w-5xl px-4 py-8">
        <Header isAuthed hasGoogle={hasGoogle} hasSpotify={hasSpotify} />

        <div className="mt-8 grid gap-6">
          <MoodSection />

          <section className="rounded-2xl border border-white/15 bg-white/10 backdrop-blur p-4 md:p-6 shadow-[0_10px_40px_rgba(0,0,0,0.25)]">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">Your recent playlists</h2>
              <a href="/playlists" className="text-sm underline text-white/80">View all →</a>
            </div>
            <div className="mt-4">
              <RecentPlaylists />
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
