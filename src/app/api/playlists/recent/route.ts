// src/app/api/playlists/recent/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { prisma } from '@/app/lib/prisma';

export async function GET(req: NextRequest) {
  const jwt = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  if (!jwt?.sub) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const items = await prisma.playlist.findMany({
    where: { userId: jwt.sub },
    orderBy: [
      { dateKey: 'desc' },
      { id: 'desc' }, 
    ],
    take: 6,
    select: {
      id: true,
      provider: true,
      providerPlaylistId: true,
      url: true,
      mood: true,
      title: true,
      dateKey: true,
      itemCount: true,
      reused: true,
      contextKey: true,
    },
  });

  return NextResponse.json({ items });
}
