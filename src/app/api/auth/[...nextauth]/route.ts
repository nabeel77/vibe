// src/app/api/auth/[...nextauth]/route.ts
import NextAuth, { type NextAuthOptions } from 'next-auth';
import Google from 'next-auth/providers/google';
import Spotify from 'next-auth/providers/spotify';
import { PrismaAdapter } from '@next-auth/prisma-adapter';
import { prisma } from '@/app/lib/prisma';
import type { JWT } from 'next-auth/jwt';
import { getBestAccount } from '@/app/lib/helpers/accounts';

const refreshGoogleToken = async (token: JWT): Promise<JWT> => {
  const refreshToken = token.google?.refreshToken;
  if (!refreshToken) return token;

  const params = new URLSearchParams({
    client_id: process.env.AUTH_GOOGLE_ID!,
    client_secret: process.env.AUTH_GOOGLE_SECRET!,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (!response.ok) return token;

  const data: {
    access_token: string;
    expires_in: number;
    refresh_token?: string;
  } = await response.json();

  token.google = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
    // refresh 60s early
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
    `${process.env.AUTH_SPOTIFY_ID!}:${process.env.AUTH_SPOTIFY_SECRET!}`
  ).toString('base64');

  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`,
    },
    body: body.toString(),
  });

  if (!response.ok) return token;

  const data: {
    access_token: string;
    expires_in: number;
    refresh_token?: string;
  } = await response.json();

  token.spotify = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
    // refresh 60s early
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };

  return token;
};

const hydrateFromDatabase = async (
  userId: string | undefined,
  token: JWT
): Promise<JWT> => {
  if (!userId) return token;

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

  return token;
};

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: 'jwt' },

  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID!,
      clientSecret: process.env.AUTH_GOOGLE_SECRET!,
      allowDangerousEmailAccountLinking: true, // dev convenience; review for prod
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
      clientId: process.env.AUTH_SPOTIFY_ID!,
      clientSecret: process.env.AUTH_SPOTIFY_SECRET!,
      allowDangerousEmailAccountLinking: true, // dev convenience; review for prod
      authorization: {
        params: {
          scope: ['playlist-modify-public', 'playlist-modify-private', 'user-read-email'].join(' '),
        },
      },
    }),
  ],

  callbacks: {
    async jwt({ token, account, user }) {
      // Only update the provider that just signed in, keep the other intact.
      if (account?.provider === 'google') {
        token.google = {
          accessToken: account.access_token!,
          refreshToken: account.refresh_token ?? token.google?.refreshToken,
          expiresAt:
            (account.expires_at ? account.expires_at * 1000 : Date.now() + 3600 * 1000) -
            60 * 1000,
        };
      }

      if (account?.provider === 'spotify') {
        token.spotify = {
          accessToken: account.access_token!,
          refreshToken: account.refresh_token ?? token.spotify?.refreshToken,
          expiresAt:
            (account.expires_at ? account.expires_at * 1000 : Date.now() + 3600 * 1000) -
            60 * 1000,
        };
      }

      // If anything is missing for example, fresh server restart, we rehydrate from DB.
      const stableUserId = user?.id ?? token.sub;
      if ((!token.google?.accessToken || !token.spotify?.accessToken) && stableUserId) {
        token = await hydrateFromDatabase(stableUserId, token);
      }

      // Refresh if expired.
      if (token.google?.accessToken && Date.now() >= (token.google.expiresAt ?? 0)) {
        token = await refreshGoogleToken(token);
      }
      if (token.spotify?.accessToken && Date.now() >= (token.spotify.expiresAt ?? 0)) {
        token = await refreshSpotifyToken(token);
      }

      return token;
    },

    async session({ session, token }) {
      // Expose booleans only and keep provider tokens server side
      session.googleLinked = Boolean(token.google?.accessToken);
      session.spotifyLinked = Boolean(token.spotify?.accessToken);
      return session;
    },
  },
};

const handler = NextAuth(authOptions);
export { handler as GET, handler as POST };
