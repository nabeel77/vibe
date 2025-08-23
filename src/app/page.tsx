import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import AuthButtons from '@/app/components/AuthButtons';

export default async function Home() {
  const session = await getServerSession(authOptions);
  if (session) redirect('/vibes');

  return (
    <main className="min-h-dvh bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600 text-white">
      <div className="mx-auto max-w-4xl px-4 py-16 text-center">
        <h1 className="text-4xl font-bold tracking-tight">Vibes</h1>
        <p className="mt-3 text-white/85">
          Sign in to generate mood-based playlists on YouTube and Spotify.
        </p>
        <div className="mt-8 flex justify-center">
          <AuthButtons showGoogle showSpotify />
        </div>
      </div>
    </main>
  );
}
