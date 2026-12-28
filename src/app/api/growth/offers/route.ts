import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { createGrowthOfferForShop, GrowthError } from '@/lib/services/growth';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_SALE_CONFIRM' });
    const body = await request.json();
    const offer = await createGrowthOfferForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      title: body.title,
      offerType: body.offerType || 'BUNDLE',
      discountPct: Number(body.discountPct ?? 0),
      minMarginPct: body.minMarginPct !== undefined ? Number(body.minMarginPct) : 5,
      endDate: body.endDate,
    });
    return NextResponse.json({ offer }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError || err instanceof GrowthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to create offer' }, { status: 500 });
  }
}
