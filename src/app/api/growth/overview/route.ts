import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { getGrowthOverviewForShop, GrowthError } from '@/lib/services/growth';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'REPORTS_PROFIT_READ',
    });
    const overview = await getGrowthOverviewForShop(ctx.shopId);
    return NextResponse.json(overview);
  } catch (err) {
    if (err instanceof AuthError || err instanceof GrowthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to load growth overview' }, { status: 500 });
  }
}
