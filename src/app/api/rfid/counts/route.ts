import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';
import { deduplicateEpcReads } from '@/lib/rfid/adapters';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PRODUCT_MANAGE' });
    const body = await request.json();
    const rawEvents = Array.isArray(body.events) ? body.events : [];
    const { unique, duplicateCount } = deduplicateEpcReads(rawEvents);

    const epcs = unique.map((u) => u.epc);
    const matchedTags = await prisma.rfidTag.findMany({
      where: { shopId: ctx.shopId, epc: { in: epcs }, status: 'ACTIVE' },
      select: { epc: true, productId: true },
    });
    const matchedSet = new Set(matchedTags.map((t) => t.epc));
    const unknownEpcs = epcs.filter((e) => !matchedSet.has(e));

    const count = await prisma.rfidStockCount.create({
      data: {
        shopId: ctx.shopId,
        title: (body.title || `RFID Count ${new Date().toISOString().slice(0, 10)}`).trim(),
        status: 'DRAFT',
        expectedCount: matchedTags.length,
        detectedCount: unique.length,
        unknownCount: unknownEpcs.length,
        createdByUserId: ctx.user.id,
      },
    });

    await recordAuditLog({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      action: 'RFID_STOCK_COUNT_DRAFT_CREATED',
      entityType: 'RfidStockCount',
      entityId: count.id,
      details: {
        detectedCount: unique.length,
        matchedCount: matchedTags.length,
        unknownCount: unknownEpcs.length,
        duplicateCount,
      },
    });

    return NextResponse.json(
      { count, duplicateCount, unknownEpcs, matchedCount: matchedTags.length },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to create RFID stock count draft' }, { status: 500 });
  }
}
