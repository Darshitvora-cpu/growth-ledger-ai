import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { createReferralForShop, GrowthError } from '@/lib/services/growth';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_SALE_CONFIRM' });
    const body = await request.json();
    const referral = await createReferralForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      referrerPartyId: body.referrerPartyId,
      referredName: body.referredName,
      referredMobile: body.referredMobile,
      rewardPoints: body.rewardPoints ? Number(body.rewardPoints) : 50,
    });
    return NextResponse.json({ referral }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError || err instanceof GrowthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to create referral' }, { status: 500 });
  }
}
