import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { InventoryError } from '@/lib/inventory';
import { createPurchaseReturnSchema } from '@/lib/validation';
import { postPurchaseReturnForShop, PurchaseError } from '@/lib/services/purchases';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const { id } = await context.params;
    const parsed = createPurchaseReturnSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid purchase return details.' },
        { status: 400 }
      );
    }

    const ret = await postPurchaseReturnForShop({
      shopId: ctx.shopId,
      billId: id,
      actorUserId: ctx.user.id,
      ...parsed.data,
    });

    return NextResponse.json(
      {
        purchaseReturn: {
          ...ret,
          returnDate: ret.returnDate.toISOString().slice(0, 10),
          taxablePaise: ret.taxablePaise.toString(),
          cgstPaise: ret.cgstPaise.toString(),
          sgstPaise: ret.sgstPaise.toString(),
          igstPaise: ret.igstPaise.toString(),
          totalGstPaise: ret.totalGstPaise.toString(),
          itcReversedPaise: ret.itcReversedPaise.toString(),
          inventoryReversedPaise: ret.inventoryReversedPaise.toString(),
          grandTotalPaise: ret.grandTotalPaise.toString(),
          items: ret.items.map((ri) => ({
            ...ri,
            qtyMilli: ri.qtyMilli.toString(),
            taxablePaise: ri.taxablePaise.toString(),
            cgstPaise: ri.cgstPaise.toString(),
            sgstPaise: ri.sgstPaise.toString(),
            igstPaise: ri.igstPaise.toString(),
            inventoryReversedPaise: ri.inventoryReversedPaise.toString(),
            lineTotalPaise: ri.lineTotalPaise.toString(),
          })),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof PurchaseError ||
      error instanceof AccountingError ||
      error instanceof InventoryError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to record purchase return.' },
      { status: 500 }
    );
  }
}
