import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { setSessionCookie, verifyPassword } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';
import { loginSchema } from '@/lib/validation';

export async function POST(request: Request) {
  try {
    const parsed = loginSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid credentials.' },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email },
      include: {
        memberships: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const activeShopId = user.memberships[0]?.shopId ?? null;
    await setSessionCookie({ userId: user.id, activeShopId });

    await recordAuditLog({
      shopId: activeShopId,
      actorUserId: user.id,
      action: 'USER_LOGIN',
      entityType: 'User',
      entityId: user.id,
      details: { email: user.email },
    });

    return NextResponse.json({
      user: { id: user.id, fullName: user.fullName, email: user.email, mobile: user.mobile },
      activeShopId,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to sign in.' },
      { status: 500 }
    );
  }
}
