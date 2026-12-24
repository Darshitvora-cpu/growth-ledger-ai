import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { createPurchaseSchema } from '@/lib/validation';
import {
  listPurchasesForShop,
  postPurchaseBillForShop,
  PurchaseError,
  serializePurchaseBill,
} from '@/lib/services/purchases';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'PRODUCT_COST_READ',
    });

    const data = await listPurchasesForShop({
      shopId: ctx.shopId,
      search: url.searchParams.get('q') ?? undefined,
    });
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof AuthError || error instanceof PurchaseError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load purchases.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const parsed = createPurchaseSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid purchase bill details.' },
        { status: 400 }
      );
    }

    const bill = await postPurchaseBillForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      ...parsed.data,
    });

    return NextResponse.json({ bill: serializePurchaseBill(bill) }, { status: 201 });
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof PurchaseError ||
      error instanceof AccountingError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to post purchase bill.' },
      { status: 500 }
    );
  }
}
