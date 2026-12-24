import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { InventoryError } from '@/lib/inventory';
import { hasPermission } from '@/lib/permissions';
import { createSalesReturnSchema } from '@/lib/validation';
import { postSalesReturnForShop, SalesError } from '@/lib/services/sales';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_SALE_CONFIRM' });
    const { id } = await context.params;
    const parsed = createSalesReturnSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid sales return details.' },
        { status: 400 }
      );
    }

    const ret = await postSalesReturnForShop({
      shopId: ctx.shopId,
      invoiceId: id,
      actorUserId: ctx.user.id,
      ...parsed.data,
    });

    const includeCost = hasPermission(ctx.membership.role, 'REPORTS_PROFIT_READ');
    return NextResponse.json(
      {
        salesReturn: {
          ...ret,
          returnDate: ret.returnDate.toISOString().slice(0, 10),
          taxablePaise: ret.taxablePaise.toString(),
          cgstPaise: ret.cgstPaise.toString(),
          sgstPaise: ret.sgstPaise.toString(),
          igstPaise: ret.igstPaise.toString(),
          totalGstPaise: ret.totalGstPaise.toString(),
          grandTotalPaise: ret.grandTotalPaise.toString(),
          cogsRestoredPaise: includeCost ? ret.cogsRestoredPaise.toString() : null,
          items: ret.items.map((ri) => ({
            ...ri,
            qtyMilli: ri.qtyMilli.toString(),
            taxablePaise: ri.taxablePaise.toString(),
            cgstPaise: ri.cgstPaise.toString(),
            sgstPaise: ri.sgstPaise.toString(),
            igstPaise: ri.igstPaise.toString(),
            lineTotalPaise: ri.lineTotalPaise.toString(),
            cogsPaise: includeCost ? ri.cogsPaise.toString() : null,
          })),
        },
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
      { error: error instanceof Error ? error.message : 'Unable to post sales return.' },
      { status: 500 }
    );
  }
}
