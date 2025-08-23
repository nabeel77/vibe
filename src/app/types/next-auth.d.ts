// src/types/next-auth.d.ts
import NextAuth, { DefaultSession } from 'next-auth';

declare module 'next-auth' {
  interface Session extends DefaultSession {
    googleLinked?: boolean;
    spotifyLinked?: boolean;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    google?: { accessToken: string; refreshToken?: string; expiresAt?: number };
    spotify?: { accessToken: string; refreshToken?: string; expiresAt?: number };
  }
}
