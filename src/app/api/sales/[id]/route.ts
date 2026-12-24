import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { getSalesInvoiceForShop, SalesError } from '@/lib/services/sales';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'SHOP_READ' });
    const canBill = hasPermission(ctx.membership.role, 'AI_SALE_CONFIRM');
    const canProfit = hasPermission(ctx.membership.role, 'REPORTS_PROFIT_READ');
    if (!canBill && !canProfit) {
      return NextResponse.json(
        { error: `Your role (${ctx.membership.role}) does not have permission to view sales invoices.` },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const invoice = await getSalesInvoiceForShop(ctx.shopId, id, canProfit);
    return NextResponse.json({ invoice });
  } catch (error) {
    if (error instanceof AuthError || error instanceof SalesError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load sales invoice.' },
      { status: 500 }
    );
  }
}
