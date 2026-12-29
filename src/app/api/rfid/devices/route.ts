import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { registerRfidDeviceForShop, RfidError } from '@/lib/services/rfid';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const body = await request.json();
    const device = await registerRfidDeviceForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      name: body.name,
      brand: body.brand,
      connection: body.connection === 'USB' ? 'USB' : 'BLUETOOTH',
      band: body.band,
    });
    return NextResponse.json({ device }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError || err instanceof RfidError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to register RFID device' }, { status: 500 });
  }
}
