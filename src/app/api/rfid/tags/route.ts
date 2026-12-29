import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { listRfidOverviewForShop, registerRfidTagForShop, RfidError } from '@/lib/services/rfid';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'PRODUCT_READ',
    });
    const data = await listRfidOverviewForShop(ctx.shopId);
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof AuthError || err instanceof RfidError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to load RFID data' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const body = await request.json();
    const tag = await registerRfidTagForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      productId: body.productId,
      epc: body.epc,
      serialNumber: body.serialNumber,
      batchNumber: body.batchNumber,
    });
    return NextResponse.json({ tag }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError || err instanceof RfidError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to register RFID tag' }, { status: 500 });
  }
}
