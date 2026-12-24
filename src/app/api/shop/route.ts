import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { AuthError, getAuthenticatedUser, requireShopContext, setSessionCookie } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { recordAuditLog } from '@/lib/audit';
import { seedChartOfAccounts } from '@/lib/accounting';
import { createShopSchema } from '@/lib/validation';

export async function GET(request: Request) {
  try {
    const requestedShopId = new URL(request.url).searchParams.get('shopId');
    const ctx = await requireShopContext({ requestedShopId, requiredPermission: 'SHOP_READ' });
    const canReadAudit = hasPermission(ctx.membership.role, 'AUDIT_READ');

    const [shop, members, auditLogs] = await Promise.all([
      prisma.shop.findUniqueOrThrow({ where: { id: ctx.shopId } }),
      prisma.shopMember.findMany({
        where: { shopId: ctx.shopId },
        orderBy: { createdAt: 'asc' },
        include: { user: { select: { id: true, fullName: true, email: true, mobile: true } } },
      }),
      canReadAudit
        ? prisma.auditLog.findMany({
            where: { shopId: ctx.shopId },
            orderBy: { createdAt: 'desc' },
            take: 25,
            include: { actorUser: { select: { fullName: true, email: true } } },
          })
        : Promise.resolve([]),
    ]);

    return NextResponse.json({
      shop,
      membership: ctx.membership,
      members,
      auditLogs,
      canReadAudit,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load shop.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getAuthenticatedUser();
    if (!ctx) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 });

    const parsed = createShopSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid shop details.' },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const shop = await tx.shop.create({
        data: {
          name: parsed.data.name,
          category: parsed.data.category,
          state: parsed.data.state,
          gstin: parsed.data.gstin || null,
          costingMethod: parsed.data.costingMethod,
          language: parsed.data.language,
        },
      });

      const membership = await tx.shopMember.create({
        data: { shopId: shop.id, userId: ctx.user.id, role: 'OWNER', isActive: true },
      });

      await seedChartOfAccounts(tx, shop.id);

      await recordAuditLog(
        {
          shopId: shop.id,
          actorUserId: ctx.user.id,
          action: 'SHOP_CREATED',
          entityType: 'Shop',
          entityId: shop.id,
          details: { name: shop.name, costingMethod: shop.costingMethod, language: shop.language },
        },
        tx
      );

      return { shop, membership };
    });

    await setSessionCookie({ userId: ctx.user.id, activeShopId: result.shop.id });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to create shop.' },
      { status: 500 }
    );
  }
}
