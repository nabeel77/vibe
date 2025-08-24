import NextAuth, { type NextAuthOptions } from 'next-auth';
import Google from 'next-auth/providers/google';
import Spotify from 'next-auth/providers/spotify';
import { PrismaAdapter } from '@next-auth/prisma-adapter';
import { prisma } from '@/app/lib/prisma';
import type { JWT } from 'next-auth/jwt';
import { getBestAccount } from '@/app/lib/helpers/accounts';

/* ---------------------------------------------
 * UTIL: Safe logging (mask secrets/tokens)
 * -------------------------------------------*/
function redact(value?: string | null, keepStart = 6, keepEnd = 4): string {
  if (!value) return '';
  const s = String(value);
  if (s.length <= keepStart + keepEnd) return `${s.slice(0, 2)}…`;
  return `${s.slice(0, keepStart)}…${s.slice(-keepEnd)}`;
}
function logKV(title: string, data: Record<string, unknown>) {
  console.log(`[nextauth] ${title}: ${JSON.stringify(data)}`);
}

const CALLBACK_GOOGLE = `${process.env.NEXTAUTH_URL ?? 'MISSING'}/api/auth/callback/google`;
const CALLBACK_SPOTIFY = `${process.env.NEXTAUTH_URL ?? 'MISSING'}/api/auth/callback/spotify`;

// Log important env & callback URIs once on module load
logKV('env', {
  NEXTAUTH_URL: process.env.NEXTAUTH_URL ?? 'MISSING',
  AUTH_GOOGLE_ID: redact(process.env.AUTH_GOOGLE_ID),
  AUTH_SPOTIFY_ID: redact(process.env.AUTH_SPOTIFY_ID),
  callback_google: CALLBACK_GOOGLE,
  callback_spotify: CALLBACK_SPOTIFY,
});

/* ---------------------------------------------
 * TOKEN REFRESH HELPERS (with logs)
 * -------------------------------------------*/
const refreshGoogleToken = async (token: JWT): Promise<JWT> => {
  const refreshToken = token.google?.refreshToken;
  if (!refreshToken) return token;

  const params = new URLSearchParams({
    client_id: process.env.AUTH_GOOGLE_ID ?? '',
    client_secret: process.env.AUTH_GOOGLE_SECRET ?? '',
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    logKV('google_refresh_failed', { status: response.status, body });
    return token;
  }

  const data: { access_token: string; expires_in: number; refresh_token?: string } =
    await response.json();

  logKV('google_refreshed', {
    expires_in: data.expires_in,
    access_token: redact(data.access_token),
    refresh_token: data.refresh_token ? redact(data.refresh_token) : 'unchanged',
  });

  token.google = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return token;
};

const refreshSpotifyToken = async (token: JWT): Promise<JWT> => {
  const refreshToken = token.spotify?.refreshToken;
  if (!refreshToken) return token;

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  const basic = Buffer.from(
    `${process.env.AUTH_SPOTIFY_ID ?? ''}:${process.env.AUTH_SPOTIFY_SECRET ?? ''}`
  ).toString('base64');

  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`,
    },
    body: body.toString(),
  });

  if (!response.ok) {
    const bodyTxt = await response.text().catch(() => '');
    logKV('spotify_refresh_failed', { status: response.status, body: bodyTxt });
    return token;
  }

  const data: { access_token: string; expires_in: number; refresh_token?: string } =
    await response.json();

  logKV('spotify_refreshed', {
    expires_in: data.expires_in,
    access_token: redact(data.access_token),
    refresh_token: data.refresh_token ? redact(data.refresh_token) : 'unchanged',
  });

  token.spotify = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return token;
};

/* ---------------------------------------------
 * DB REHYDRATION (with logs)
 * -------------------------------------------*/
const hydrateFromDatabase = async (userId: string | undefined, token: JWT): Promise<JWT> => {
  if (!userId) return token;

  const [googleAccount, spotifyAccount] = await Promise.all([
    getBestAccount(userId, 'google'),
    getBestAccount(userId, 'spotify'),
  ]);

  if (googleAccount && !token.google?.accessToken) {
    logKV('rehydrate_google_from_db', {
      userId,
      has_access_token: Boolean(googleAccount.access_token),
      has_refresh_token: Boolean(googleAccount.refresh_token),
      expires_at: googleAccount.expires_at ?? null,
    });
    token.google = {
      accessToken: googleAccount.access_token ?? '',
      refreshToken: googleAccount.refresh_token ?? token.google?.refreshToken,
      expiresAt: googleAccount.expires_at
        ? googleAccount.expires_at * 1000
        : Date.now() + 30 * 60 * 1000,
    };
  }

  if (spotifyAccount && !token.spotify?.accessToken) {
    logKV('rehydrate_spotify_from_db', {
      userId,
      has_access_token: Boolean(spotifyAccount.access_token),
      has_refresh_token: Boolean(spotifyAccount.refresh_token),
      expires_at: spotifyAccount.expires_at ?? null,
    });
    token.spotify = {
      accessToken: spotifyAccount.access_token ?? '',
      refreshToken: spotifyAccount.refresh_token ?? token.spotify?.refreshToken,
      expiresAt: spotifyAccount.expires_at
        ? spotifyAccount.expires_at * 1000
        : Date.now() + 30 * 60 * 1000,
    };
  }

  return token;
};

/* ---------------------------------------------
 * NEXTAUTH OPTIONS (with verbose logs)
 * -------------------------------------------*/
export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: 'jwt' },
  debug: true, // more internal logs

  // Capture internal logs from NextAuth (errors flow here)
  logger: {
    error(code, metadata) {
      logKV('nextauth_error', { code, metadata });
    },
    warn(code) {
      logKV('nextauth_warn', { code });
    },
    debug(code, metadata) {
      logKV('nextauth_debug', { code, metadata });
    },
  },

  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID ?? '',
      clientSecret: process.env.AUTH_GOOGLE_SECRET ?? '',
      allowDangerousEmailAccountLinking: true,
      authorization: {
        params: {
          scope: [
            'openid',
            'email',
            'profile',
            'https://www.googleapis.com/auth/youtube',
          ].join(' '),
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    }),
    Spotify({
      clientId: process.env.AUTH_SPOTIFY_ID ?? '',
      clientSecret: process.env.AUTH_SPOTIFY_SECRET ?? '',
      allowDangerousEmailAccountLinking: true,
      authorization: {
        params: {
          scope: ['playlist-modify-public', 'playlist-modify-private', 'user-read-email'].join(' '),
        },
      },
    }),
  ],

  callbacks: {
    async redirect({ url, baseUrl }) {
      logKV('callback_redirect', { url, baseUrl });
      if (url.startsWith(baseUrl)) return url;
      return baseUrl;
    },

    async jwt({ token, account, user }) {
      if (account) {
        logKV('jwt_account_in', {
          provider: account.provider,
          has_access_token: Boolean(account.access_token),
          has_refresh_token: Boolean(account.refresh_token),
          expires_at: account.expires_at ?? null,
        });
      }

      if (account?.provider === 'google') {
        token.google = {
          accessToken: account.access_token ?? '',
          refreshToken: account.refresh_token ?? token.google?.refreshToken,
          expiresAt:
            (account.expires_at ? account.expires_at * 1000 : Date.now() + 3600 * 1000) -
            60 * 1000,
        };
      }

      if (account?.provider === 'spotify') {
        token.spotify = {
          accessToken: account.access_token ?? '',
          refreshToken: account.refresh_token ?? token.spotify?.refreshToken,
          expiresAt:
            (account.expires_at ? account.expires_at * 1000 : Date.now() + 3600 * 1000) -
            60 * 1000,
        };
      }

      const stableUserId = user?.id ?? token.sub;
      if ((!token.google?.accessToken || !token.spotify?.accessToken) && stableUserId) {
        token = await hydrateFromDatabase(stableUserId, token);
      }

      if (token.google?.accessToken && Date.now() >= (token.google.expiresAt ?? 0)) {
        logKV('jwt_google_expired', {});
        token = await refreshGoogleToken(token);
      }
      if (token.spotify?.accessToken && Date.now() >= (token.spotify.expiresAt ?? 0)) {
        logKV('jwt_spotify_expired', {});
        token = await refreshSpotifyToken(token);
      }

      logKV('jwt_final', {
        sub: token.sub ?? null,
        google: token.google
          ? {
              accessToken: redact(token.google.accessToken),
              refreshToken: redact(token.google.refreshToken),
              expiresAt: token.google.expiresAt ?? null,
            }
          : null,
        spotify: token.spotify
          ? {
              accessToken: redact(token.spotify.accessToken),
              refreshToken: redact(token.spotify.refreshToken),
              expiresAt: token.spotify.expiresAt ?? null,
            }
          : null,
      });

      return token;
    },

    async session({ session, token }) {
      session.userId = token.sub ?? undefined;
      session.googleLinked = Boolean(token.google?.accessToken);
      session.spotifyLinked = Boolean(token.spotify?.accessToken);

      logKV('session_out', {
        userId: session.userId ?? null,
        googleLinked: session.googleLinked,
        spotifyLinked: session.spotifyLinked,
      });

      return session;
    },
  },

  // Valid events in v4 — no "error" here
  events: {
    async signIn({ account, isNewUser }) {
      logKV('event_signIn', {
        provider: account?.provider ?? null,
        isNewUser: isNewUser ?? false,
        has_access_token: Boolean(account?.access_token),
        has_refresh_token: Boolean(account?.refresh_token),
      });
    },
    async linkAccount({ account }) {
      logKV('event_linkAccount', {
        provider: account.provider,
        has_access_token: Boolean(account.access_token),
        has_refresh_token: Boolean(account.refresh_token),
        expires_at: account.expires_at ?? null,
      });
    },
    async session({ token }) {
      logKV('event_session', {
        googleLinked: Boolean(token.google?.accessToken),
        spotifyLinked: Boolean(token.spotify?.accessToken),
      });
    },
    async signOut({ token }) {
      logKV('event_signOut', {
        had_google: Boolean(token.google?.accessToken),
        had_spotify: Boolean(token.spotify?.accessToken),
      });
    },
  },
};

const handler = NextAuth(authOptions);
export { handler as GET, handler as POST };
