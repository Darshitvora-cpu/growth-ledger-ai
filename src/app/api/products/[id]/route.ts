import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { updateProductSchema } from '@/lib/validation';
import { ProductError, updateProductForShop } from '@/lib/services/products';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const { id } = await context.params;
    const parsed = updateProductSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid product update.' },
        { status: 400 }
      );
    }

    const updated = await updateProductForShop({
      shopId: ctx.shopId,
      productId: id,
      actorUserId: ctx.user.id,
      data: parsed.data,
    });

    return NextResponse.json({
      product: {
        ...updated,
        purchasePricePaise: updated.purchasePricePaise.toString(),
        sellingPricePaise: updated.sellingPricePaise.toString(),
        openingStockMilli: updated.openingStockMilli.toString(),
        currentStockMilli: updated.currentStockMilli.toString(),
        minStockMilli: updated.minStockMilli.toString(),
      },
    });
  } catch (error) {
    if (error instanceof AuthError || error instanceof ProductError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to update product.' },
      { status: 500 }
    );
  }
}
