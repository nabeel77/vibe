import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { prisma } from '@/app/lib/prisma';

export async function POST(req: NextRequest) {
  const { provider } = (await req.json()) as { provider: 'google' | 'spotify' };
  if (!provider) return NextResponse.json({ error: 'provider required' }, { status: 400 });

  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  if (!token?.sub) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  try {
    if (provider === 'google' && token.google?.accessToken) {
      // Revoke Google token (access or refresh both work)
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: token.google.refreshToken ?? token.google.accessToken }).toString(),
      }).catch(() => {});
    }

    // Remove the linked account in our DB (prevents any further provider calls)
    await prisma.account.deleteMany({
      where: { userId: token.sub, provider },
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e) {}
    return NextResponse.json({ error: 'failed_to_disconnect' }, { status: 500 });
  }
}
