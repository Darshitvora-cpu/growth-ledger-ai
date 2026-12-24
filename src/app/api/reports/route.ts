import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { getFinancialReportsForShop } from '@/lib/services/reports';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'REPORTS_PROFIT_READ',
    });

    const report = await getFinancialReportsForShop({
      shopId: ctx.shopId,
      period: url.searchParams.get('period') ?? undefined,
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
    });
    return NextResponse.json(report);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load financial reports.' },
      { status: 500 }
    );
  }
}
