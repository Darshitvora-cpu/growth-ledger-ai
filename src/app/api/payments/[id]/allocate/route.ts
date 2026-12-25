import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { allocateAdvanceSchema } from '@/lib/validation';
import { allocateAdvancePaymentForShop, PaymentError } from '@/lib/services/payments';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireShopContext();
    if (!hasPermission(access.membership.role, 'AI_EXPENSE_CONFIRM')) {
      return NextResponse.json({ error: 'Permission denied' }, { status: 403 });
    }
    const { id } = await context.params;
    const body = await req.json();
    const parsed = allocateAdvanceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid allocation payload' },
        { status: 400 }
      );
    }

    const result = await allocateAdvancePaymentForShop({
      shopId: access.shopId,
      actorUserId: access.user.id,
      paymentId: id,
      idempotencyKey: parsed.data.idempotencyKey,
      allocations: parsed.data.allocations,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof PaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to allocate advance' }, { status: 500 });
  }
}
