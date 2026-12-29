import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const { id } = await context.params;

    const existing = await prisma.rfidStockCount.findFirst({
      where: { id, shopId: ctx.shopId },
    });
    if (!existing) {
      return NextResponse.json({ error: 'RFID stock count not found.' }, { status: 404 });
    }
    if (existing.status === 'CONFIRMED') {
      return NextResponse.json({ error: 'RFID stock count is already confirmed.' }, { status: 400 });
    }

    const updated = await prisma.rfidStockCount.update({
      where: { id: existing.id },
      data: { status: 'CONFIRMED', confirmedAt: new Date() },
    });

    await recordAuditLog({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      action: 'RFID_STOCK_COUNT_CONFIRMED',
      entityType: 'RfidStockCount',
      entityId: updated.id,
      details: {
        title: updated.title,
        detectedCount: updated.detectedCount,
        unknownCount: updated.unknownCount,
      },
    });

    return NextResponse.json({ count: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to confirm RFID stock count' }, { status: 500 });
  }
}
