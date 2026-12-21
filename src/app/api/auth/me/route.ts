import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const ctx = await getAuthenticatedUser();
  if (!ctx) return NextResponse.json({ user: null, shop: null, membership: null });

  const shop = ctx.activeShopId
    ? await prisma.shop.findUnique({ where: { id: ctx.activeShopId } })
    : null;

  return NextResponse.json({ user: ctx.user, shop, membership: ctx.membership });
}
