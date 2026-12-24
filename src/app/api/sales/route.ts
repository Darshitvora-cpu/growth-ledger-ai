import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { InventoryError } from '@/lib/inventory';
import { hasPermission } from '@/lib/permissions';
import { createSaleSchema } from '@/lib/validation';
import {
  listSalesForShop,
  postSalesInvoiceForShop,
  SalesError,
  serializeSalesInvoice,
} from '@/lib/services/sales';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'SHOP_READ',
    });

    const canBill = hasPermission(ctx.membership.role, 'AI_SALE_CONFIRM');
    const canProfit = hasPermission(ctx.membership.role, 'REPORTS_PROFIT_READ');
    if (!canBill && !canProfit) {
      return NextResponse.json(
        { error: `Your role (${ctx.membership.role}) does not have permission to view sales.` },
        { status: 403 }
      );
    }

    const data = await listSalesForShop({
      shopId: ctx.shopId,
      search: url.searchParams.get('q') ?? undefined,
      dateFilter: url.searchParams.get('date') ?? undefined,
      includeCostAndProfit: canProfit,
    });
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof AuthError || error instanceof SalesError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load sales.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_SALE_CONFIRM' });
    const parsed = createSaleSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid sales invoice details.' },
        { status: 400 }
      );
    }

    const invoice = await postSalesInvoiceForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      ...parsed.data,
    });

    return NextResponse.json(
      {
        invoice: serializeSalesInvoice(
          invoice,
          hasPermission(ctx.membership.role, 'REPORTS_PROFIT_READ')
        ),
      },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof SalesError ||
      error instanceof AccountingError ||
      error instanceof InventoryError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to post sales invoice.' },
      { status: 500 }
    );
  }
}
