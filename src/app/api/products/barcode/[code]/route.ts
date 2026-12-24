import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { AuthError, requireShopContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';

export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_READ' });
    const { code } = await context.params;
    const cleanCode = decodeURIComponent(code).trim();
    if (!cleanCode) {
      return NextResponse.json({ error: 'Barcode is required.' }, { status: 400 });
    }

    const product = await prisma.product.findFirst({
      where: {
        shopId: ctx.shopId,
        isActive: true,
        OR: [{ barcode: cleanCode }, { sku: cleanCode.toUpperCase() }],
      },
    });

    if (!product) {
      return NextResponse.json(
        { error: `No active product found for barcode/SKU "${cleanCode}".` },
        { status: 404 }
      );
    }

    const canCost = hasPermission(ctx.membership.role, 'PRODUCT_COST_READ');
    return NextResponse.json({
      product: {
        id: product.id,
        name: product.name,
        sku: product.sku,
        barcode: product.barcode,
        unit: product.unit,
        gstRatePercent: product.gstRatePercent,
        taxInclusive: product.taxInclusive,
        sellingPricePaise: product.sellingPricePaise.toString(),
        purchasePricePaise: canCost ? product.purchasePricePaise.toString() : null,
        currentStockMilli: product.currentStockMilli.toString(),
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to look up barcode.' },
      { status: 500 }
    );
  }
}
