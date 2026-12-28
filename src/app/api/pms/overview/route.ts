import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { getPmsOverviewForShop, PmsError } from '@/lib/services/pms';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'REPORTS_PROFIT_READ',
    });
    const overview = await getPmsOverviewForShop({
      shopId: ctx.shopId,
      period: url.searchParams.get('period') ?? 'monthly',
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
    });
    return NextResponse.json(overview);
  } catch (err) {
    if (err instanceof AuthError || err instanceof PmsError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to load PMS overview' }, { status: 500 });
  }
}
