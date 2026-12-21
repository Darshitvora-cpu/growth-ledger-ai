import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { createProductCategorySchema } from '@/lib/validation';
import {
  createCategoryForShop,
  listCategoriesForShop,
  ProductError,
} from '@/lib/services/products';

export async function GET() {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_READ' });
    const data = await listCategoriesForShop(ctx.shopId);
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load categories.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const parsed = createProductCategorySchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid category name.' },
        { status: 400 }
      );
    }

    const category = await createCategoryForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      name: parsed.data.name,
    });
    return NextResponse.json({ category }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError || error instanceof ProductError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to create category.' },
      { status: 500 }
    );
  }
}
