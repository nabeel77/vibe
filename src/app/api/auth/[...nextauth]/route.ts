// src/app/api/auth/[...nextauth]/route.ts
import NextAuth, { type NextAuthOptions, type Session, type User } from 'next-auth';
import Google from 'next-auth/providers/google';
import Spotify from 'next-auth/providers/spotify';
import type { JWT } from 'next-auth/jwt';
import type { OAuthConfig } from 'next-auth/providers';
import { PrismaAdapter } from '@next-auth/prisma-adapter';
import { prisma } from '@/app/lib/prisma';
import { getBestAccount } from '@/app/lib/helpers/accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ---- tiny structured logger
function logKV(event: string, data: Record<string, unknown> = {}) {
  try {
    // keep it single-line for Vercel
    console.log(
      JSON.stringify({
        tag: 'nextauth',
        event,
        ...data,
      })
    );
  } catch {
    // noop
  }
}

// ---- token refreshers (typed)
async function refreshGoogleToken(token: JWT): Promise<JWT> {
  const refreshToken = token.google?.refreshToken;
  if (!refreshToken) return token;

  try {
    const params = new URLSearchParams({
      client_id: process.env.AUTH_GOOGLE_ID ?? '',
      client_secret: process.env.AUTH_GOOGLE_SECRET ?? '',
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });

    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });

    if (!resp.ok) {
      logKV('google_refresh_failed', { status: resp.status });
      return token;
    }

    const json = (await resp.json()) as {
      access_token: string;
      expires_in: number;
      refresh_token?: string;
    };

    token.google = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? refreshToken,
      expiresAt: Date.now() + (json.expires_in - 60) * 1000,
    };
    logKV('google_refreshed');
    return token;
  } catch (err) {
    logKV('google_refresh_throw', { message: (err as Error).message });
    return token;
  }
}

async function refreshSpotifyToken(token: JWT): Promise<JWT> {
  const refreshToken = token.spotify?.refreshToken;
  if (!refreshToken) return token;

  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });

    const basic = Buffer.from(
      `${process.env.AUTH_SPOTIFY_ID ?? ''}:${process.env.AUTH_SPOTIFY_SECRET ?? ''}`
    ).toString('base64');

    const resp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${basic}`,
      },
      body: body.toString(),
    });

    if (!resp.ok) {
      logKV('spotify_refresh_failed', { status: resp.status });
      return token;
    }

    const json = (await resp.json()) as {
      access_token: string;
      expires_in: number;
      refresh_token?: string;
    };

    token.spotify = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? refreshToken,
      expiresAt: Date.now() + (json.expires_in - 60) * 1000,
    };
    logKV('spotify_refreshed');
    return token;
  } catch (err) {
    logKV('spotify_refresh_throw', { message: (err as Error).message });
    return token;
  }
}

async function hydrateFromDatabase(userId: string | undefined, token: JWT): Promise<JWT> {
  if (!userId) return token;

  try {
    const [googleAccount, spotifyAccount] = await Promise.all([
      getBestAccount(userId, 'google'),
      getBestAccount(userId, 'spotify'),
    ]);

    if (googleAccount && !token.google?.accessToken) {
      token.google = {
        accessToken: googleAccount.access_token ?? '',
        refreshToken: googleAccount.refresh_token ?? token.google?.refreshToken,
        expiresAt: googleAccount.expires_at
          ? googleAccount.expires_at * 1000
          : Date.now() + 30 * 60 * 1000,
      };
    }

    if (spotifyAccount && !token.spotify?.accessToken) {
      token.spotify = {
        accessToken: spotifyAccount.access_token ?? '',
        refreshToken: spotifyAccount.refresh_token ?? token.spotify?.refreshToken,
        expiresAt: spotifyAccount.expires_at
          ? spotifyAccount.expires_at * 1000
          : Date.now() + 30 * 60 * 1000,
      };
    }

    logKV('hydrated_from_db', {
      hasGoogle: Boolean(token.google?.accessToken),
      hasSpotify: Boolean(token.spotify?.accessToken),
    });
  } catch (err) {
    logKV('hydrate_from_db_error', { message: (err as Error).message });
  }

  return token;
}

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: 'jwt' },
  debug: true, // also lets NextAuth print its own debug lines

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
    }) as OAuthConfig<unknown>,
    Spotify({
      clientId: process.env.AUTH_SPOTIFY_ID ?? '',
      clientSecret: process.env.AUTH_SPOTIFY_SECRET ?? '',
      allowDangerousEmailAccountLinking: true,
      authorization: {
        params: {
          scope: ['playlist-modify-public', 'playlist-modify-private', 'user-read-email'].join(' '),
        },
      },
    }) as OAuthConfig<unknown>,
  ],

  callbacks: {
    async jwt({ token, account, user }) {
      logKV('jwt_in', {
        provider: account?.provider ?? null,
        hasGoogle: Boolean(token.google?.accessToken),
        hasSpotify: Boolean(token.spotify?.accessToken),
      });

      // Capture provider tokens on first sign-in / link
      if (account?.provider === 'google') {
        token.google = {
          accessToken: account.access_token ?? '',
          refreshToken: account.refresh_token ?? token.google?.refreshToken,
          expiresAt:
            (account.expires_at ? account.expires_at * 1000 : Date.now() + 3600 * 1000) - 60 * 1000,
        };
      }
      if (account?.provider === 'spotify') {
        token.spotify = {
          accessToken: account.access_token ?? '',
          refreshToken: account.refresh_token ?? token.spotify?.refreshToken,
          expiresAt:
            (account.expires_at ? account.expires_at * 1000 : Date.now() + 3600 * 1000) - 60 * 1000,
        };
      }

      // If running after a cold start, hydrate missing tokens from DB
      const stableUserId = user?.id ?? token.sub;
      if ((!token.google?.accessToken || !token.spotify?.accessToken) && stableUserId) {
        token = await hydrateFromDatabase(stableUserId, token);
      }

      // Refresh expired tokens
      if (token.google?.accessToken && Date.now() >= (token.google.expiresAt ?? 0)) {
        token = await refreshGoogleToken(token);
      }
      if (token.spotify?.accessToken && Date.now() >= (token.spotify.expiresAt ?? 0)) {
        token = await refreshSpotifyToken(token);
      }

      logKV('jwt_out', {
        hasGoogle: Boolean(token.google?.accessToken),
        hasSpotify: Boolean(token.spotify?.accessToken),
      });

      return token;
    },

    async session({ session, token }) {
      (session as Session & { userId?: string; googleLinked?: boolean; spotifyLinked?: boolean }).userId =
        token.sub ?? undefined;
      (session as Session & { googleLinked?: boolean }).googleLinked = Boolean(token.google?.accessToken);
      (session as Session & { spotifyLinked?: boolean }).spotifyLinked = Boolean(token.spotify?.accessToken);

      logKV('session_out', {
        userId: token.sub ?? null,
        googleLinked: Boolean(token.google?.accessToken),
        spotifyLinked: Boolean(token.spotify?.accessToken),
      });

      return session;
    },

    async redirect({ url, baseUrl }) {
      // Let NextAuth handle relative URLs. Log it for visibility.
      logKV('callback_redirect', { url, baseUrl });
      return url.startsWith(baseUrl) ? url : baseUrl;
    },
  },

  events: {
    async signIn(message) {
      logKV('event_signIn', { userId: (message.user as User | undefined)?.id ?? null, accountProvider: message.account?.provider ?? null });
    },
    async linkAccount(message) {
      logKV('event_linkAccount', { provider: message.account?.provider ?? null });
    },
    async session(message) {
      logKV('event_session', {
        sessionUser: (message.session?.user as { name?: string | null })?.name ?? null,
      });
    },
    // Typed error callback
    async error({ error }) {
      logKV('event_error', {
        name: (error as Error).name,
        message: (error as Error).message,
      });
    },
  },

  // Extra logger (in addition to debug: true)
  logger: {
    error(code, metadata) {
      logKV('logger_error', { code, metadata });
    },
    warn(code) {
      logKV('logger_warn', { code });
    },
    debug(code, metadata) {
      logKV('logger_debug', { code, metadata });
    },
  },
};

const handler = NextAuth(authOptions);
export { handler as GET, handler as POST };
