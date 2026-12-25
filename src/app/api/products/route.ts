import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { createProductSchema } from '@/lib/validation';
import {
  createProductForShop,
  listProductsForShop,
  ProductError,
} from '@/lib/services/products';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'PRODUCT_READ',
    });

    const data = await listProductsForShop({
      shopId: ctx.shopId,
      search: url.searchParams.get('q') ?? undefined,
      category: url.searchParams.get('category') ?? undefined,
      stockStatus: url.searchParams.get('status') ?? undefined,
      includeCost: hasPermission(ctx.membership.role, 'PRODUCT_COST_READ'),
    });

    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load products.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const parsed = createProductSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid product details.' },
        { status: 400 }
      );
    }

    const product = await createProductForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      ...parsed.data,
    });

    return NextResponse.json(
      {
        product: {
          ...product,
          purchasePricePaise: product.purchasePricePaise.toString(),
          sellingPricePaise: product.sellingPricePaise.toString(),
          openingStockMilli: product.openingStockMilli.toString(),
          currentStockMilli: product.currentStockMilli.toString(),
          stockValuePaise: product.stockValuePaise.toString(),
          minStockMilli: product.minStockMilli.toString(),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof AuthError || error instanceof ProductError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to create product.' },
      { status: 500 }
    );
  }
}
