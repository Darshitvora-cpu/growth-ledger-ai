import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import {
  createRecommendationRuleForShop,
  getPosSuggestionsForShop,
  GrowthError,
  recordRecommendationOutcomeForShop,
} from '@/lib/services/growth';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'AI_SALE_CONFIRM',
    });
    const cartIds = (url.searchParams.get('cartIds') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const dismissedIds = (url.searchParams.get('dismissedIds') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const suggestions = await getPosSuggestionsForShop({
      shopId: ctx.shopId,
      cartProductIds: cartIds,
      dismissedIds,
    });
    return NextResponse.json({ suggestions });
  } catch (err) {
    if (err instanceof AuthError || err instanceof GrowthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to load recommendations' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_SALE_CONFIRM' });
    const body = await request.json();

    if (body.action === 'RECORD_EVENT') {
      const evt = await recordRecommendationOutcomeForShop({
        shopId: ctx.shopId,
        actorUserId: ctx.user.id,
        sourceProductId: body.sourceProductId,
        targetProductId: body.targetProductId,
        salesInvoiceId: body.salesInvoiceId,
        ruleType: body.ruleType === 'UP_SELL' ? 'UP_SELL' : 'CROSS_SELL',
        outcome: body.outcome === 'DISMISSED' ? 'DISMISSED' : 'ACCEPTED',
        incrementalRevenuePaise: body.incrementalRevenuePaise,
        incrementalProfitPaise: body.incrementalProfitPaise,
      });
      return NextResponse.json({ eventId: evt.id }, { status: 201 });
    }

    const rule = await createRecommendationRuleForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      sourceProductId: body.sourceProductId,
      targetProductId: body.targetProductId,
      ruleType: body.ruleType === 'UP_SELL' ? 'UP_SELL' : 'CROSS_SELL',
      reason: body.reason,
    });
    return NextResponse.json({ rule }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError || err instanceof GrowthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to process recommendation' }, { status: 500 });
  }
}
