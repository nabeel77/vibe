'use client';

import { useSession, signIn } from 'next-auth/react';

type Props = { showGoogle?: boolean; showSpotify?: boolean };

const AuthButtons = ({ showGoogle = true, showSpotify = true }: Props) => {
  const { status } = useSession();
  const authed = status === 'authenticated';

  // Always return to /vibes after OAuth
  const callbackUrl =
    typeof window !== 'undefined'
      ? new URL('/vibes', window.location.origin).toString()
      : '/vibes';

  const connectGoogle = () => signIn('google', { callbackUrl });
  const connectSpotify = () => signIn('spotify', { callbackUrl });

  return (
    <div className="flex flex-wrap gap-3">
      {showGoogle && (
        <button
          onClick={connectGoogle}
          className="rounded-lg bg-white text-slate-900 px-4 py-2 font-semibold shadow hover:bg-slate-100"
        >
          {authed ? 'Connect Google' : 'Sign in with Google'}
        </button>
      )}
      {showSpotify && (
        <button
          onClick={connectSpotify}
          className="rounded-lg bg-emerald-400 text-slate-900 px-4 py-2 font-semibold shadow hover:bg-emerald-300"
        >
          {authed ? 'Connect Spotify' : 'Sign in with Spotify'}
        </button>
      )}
    </div>
  );
};

export default AuthButtons;
