import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { GrowthError, recordLoyaltyPointsForShop } from '@/lib/services/growth';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_SALE_CONFIRM' });
    const body = await request.json();
    const entry = await recordLoyaltyPointsForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      partyId: body.partyId,
      pointsDelta: Number(body.pointsDelta),
      reason: body.reason || 'Purchase reward',
      referenceId: body.referenceId,
    });
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError || err instanceof GrowthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to record loyalty points' }, { status: 500 });
  }
}
