import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';

const SPOTIFY_ME = 'https://api.spotify.com/v1/me';

export async function GET(req: NextRequest) {
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

  if (!token?.spotify?.accessToken) {
    return NextResponse.json({ linked: false, premium: null });
  }

  try {
    const res = await fetch(SPOTIFY_ME, {
      headers: { Authorization: `Bearer ${token.spotify.accessToken}` },
      cache: 'no-store',
    });

    if (!res.ok) {
      return NextResponse.json({ linked: true, premium: null });
    }

    const me = (await res.json()) as { product?: string | null };
    const premium = (me.product ?? '').toLowerCase() === 'premium';
    return NextResponse.json({ linked: true, premium });
  } catch {
    return NextResponse.json({ linked: true, premium: null });
  }
}
