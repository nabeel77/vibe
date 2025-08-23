import { prisma } from '@/app/lib/prisma';

export type Provider = 'google' | 'spotify';

export async function getBestAccount(userId: string, provider: Provider) {
  const nowSec = Math.floor(Date.now() / 1000);

  // Prefer non-expired with access_token
  let row = await prisma.account.findFirst({
    where: {
      userId,
      provider,
      access_token: { not: null },
      expires_at: { gte: nowSec }, // still valid
    },
    orderBy: [{ updatedAt: 'desc' }, { expires_at: 'desc' }],
    select: { access_token: true, refresh_token: true, expires_at: true },
  });

  // Otherwise, any access_token (maybe expired)
  if (!row) {
    row = await prisma.account.findFirst({
      where: { userId, provider, access_token: { not: null } },
      orderBy: [{ updatedAt: 'desc' }, { expires_at: 'desc' }],
      select: { access_token: true, refresh_token: true, expires_at: true },
    });
  }

  //  Last hope, refresh-only row
  if (!row) {
    row = await prisma.account.findFirst({
      where: { userId, provider, refresh_token: { not: null } },
      orderBy: [{ updatedAt: 'desc' }, { expires_at: 'desc' }],
      select: { access_token: true, refresh_token: true, expires_at: true },
    });
  }

  return row;
}
