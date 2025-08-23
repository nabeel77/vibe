import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import Header from '@/app/components/Header';
import AuthButtons from '@/app/components/AuthButtons';
import MoodSection from '@/app/components/MoodSection';

export default async function VibesPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect('/');

  const hasGoogle = Boolean(session.googleLinked);
  const hasSpotify = Boolean(session.spotifyLinked);

  return (
    <main className="min-h-dvh bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 text-white">
      <div className="mx-auto max-w-5xl px-4 py-8">
        <Header isAuthed hasGoogle={hasGoogle} hasSpotify={hasSpotify} />

        <section className="mt-8 space-y-4">
          {(!hasGoogle || !hasSpotify) && (
            <div className="rounded-xl border border-white/15 bg-white/10 backdrop-blur p-4">
              <p className="text-sm text-white/80">
                {hasGoogle && !hasSpotify
                  ? 'Spotify isn’t linked yet. Connect it to create Spotify playlists too.'
                  : !hasGoogle && hasSpotify
                  ? 'Google isn’t linked yet. Connect it to create YouTube playlists too.'
                  : 'Connect Google and Spotify to generate playlists from your mood.'}
              </p>
              <div className="mt-3">
                <AuthButtons showGoogle={!hasGoogle} showSpotify={!hasSpotify} />
              </div>
            </div>
          )}

          <MoodSection />
        </section>
      </div>
    </main>
  );
}
