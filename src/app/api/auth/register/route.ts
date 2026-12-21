import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hashPassword, setSessionCookie } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';
import { registerSchema } from '@/lib/validation';

export async function POST(request: Request) {
  try {
    const parsed = registerSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid registration details.' },
        { status: 400 }
      );
    }

    const { fullName, mobile, email, password } = parsed.data;
    const normalizedMobile = mobile.replace(/\s+/g, '');

    const existing = await prisma.user.findFirst({
      where: { OR: [{ email }, { mobile: normalizedMobile }] },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: 'An account with this email or mobile already exists. Please sign in.' },
        { status: 409 }
      );
    }

    const user = await prisma.user.create({
      data: {
        fullName,
        mobile: normalizedMobile,
        email,
        passwordHash: await hashPassword(password),
      },
      select: { id: true, fullName: true, email: true, mobile: true },
    });

    await recordAuditLog({
      actorUserId: user.id,
      action: 'USER_REGISTERED',
      entityType: 'User',
      entityId: user.id,
      details: { email: user.email },
    });

    await setSessionCookie({ userId: user.id, activeShopId: null });
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to register.' },
      { status: 500 }
    );
  }
}
