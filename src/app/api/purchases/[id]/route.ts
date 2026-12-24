import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { InventoryError } from '@/lib/inventory';
import { updatePurchaseSchema } from '@/lib/validation';
import {
  getPurchaseBillForShop,
  PurchaseError,
  serializePurchaseBill,
  updatePurchaseBillForShop,
} from '@/lib/services/purchases';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_COST_READ' });
    const { id } = await context.params;
    const bill = await getPurchaseBillForShop(ctx.shopId, id);
    return NextResponse.json({ bill });
  } catch (error) {
    if (error instanceof AuthError || error instanceof PurchaseError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load purchase bill.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const { id } = await context.params;
    const parsed = updatePurchaseSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid purchase update.' },
        { status: 400 }
      );
    }

    const result = await updatePurchaseBillForShop({
      shopId: ctx.shopId,
      billId: id,
      actorUserId: ctx.user.id,
      ...parsed.data,
    });

    return NextResponse.json({
      replaced: result.replaced,
      reversedBillId: result.reversedBillId,
      bill: serializePurchaseBill(result.bill),
    });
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
      { error: error instanceof Error ? error.message : 'Unable to update purchase bill.' },
      { status: 500 }
    );
  }
}
