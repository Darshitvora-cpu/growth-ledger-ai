import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { GrowthError, upsertSalesTargetForShop } from '@/lib/services/growth';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_SALE_CONFIRM' });
    const body = await request.json();
    const target = await upsertSalesTargetForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      period: body.period || 'MONTHLY',
      periodKey: body.periodKey || new Date().toISOString().slice(0, 7),
      revenueTargetPaise: String(Math.round(Number(body.revenueRupees ?? 0) * 100)),
      profitTargetPaise: String(Math.round(Number(body.profitRupees ?? 0) * 100)),
    });
    return NextResponse.json(
      {
        target: {
          ...target,
          revenueTargetPaise: target.revenueTargetPaise.toString(),
          profitTargetPaise: target.profitTargetPaise.toString(),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AuthError || err instanceof GrowthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to save sales target' }, { status: 500 });
  }
}
