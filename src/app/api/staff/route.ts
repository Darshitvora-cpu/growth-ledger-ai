import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { AuthError, hashPassword, requireShopContext } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';
import { addStaffSchema } from '@/lib/validation';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'STAFF_MANAGE' });
    const parsed = addStaffSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid staff details.' },
        { status: 400 }
      );
    }

    const { fullName, mobile, email, password, role } = parsed.data;
    const normalizedMobile = mobile.replace(/\s+/g, '');

    const member = await prisma.$transaction(async (tx) => {
      let user = await tx.user.findUnique({ where: { email } });
      if (!user) {
        const conflict = await tx.user.findUnique({ where: { mobile: normalizedMobile } });
        if (conflict) throw new Error('Mobile number already belongs to another account.');
        user = await tx.user.create({
          data: { fullName, mobile: normalizedMobile, email, passwordHash: await hashPassword(password) },
        });
      }

      const exists = await tx.shopMember.findUnique({
        where: { shopId_userId: { shopId: ctx.shopId, userId: user.id } },
      });
      if (exists) throw new Error('User is already a member of this shop.');

      const created = await tx.shopMember.create({
        data: { shopId: ctx.shopId, userId: user.id, role, isActive: true },
        include: { user: { select: { id: true, fullName: true, email: true, mobile: true } } },
      });

      await recordAuditLog(
        {
          shopId: ctx.shopId,
          actorUserId: ctx.user.id,
          action: 'STAFF_ADDED',
          entityType: 'ShopMember',
          entityId: created.id,
          details: { staffEmail: email, role },
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ member }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const msg = error instanceof Error ? error.message : 'Unable to add staff.';
    return NextResponse.json({ error: msg }, { status: msg.includes('already') ? 409 : 500 });
  }
}
