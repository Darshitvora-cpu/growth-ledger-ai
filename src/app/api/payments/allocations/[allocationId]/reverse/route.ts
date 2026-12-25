import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { reverseAdvanceAllocationSchema } from '@/lib/validation';
import { PaymentError, reverseAdvanceAllocationForShop } from '@/lib/services/payments';

export async function POST(
  req: Request,
  context: { params: Promise<{ allocationId: string }> }
) {
  try {
    const access = await requireShopContext();
    if (!hasPermission(access.membership.role, 'AI_EXPENSE_CONFIRM')) {
      return NextResponse.json({ error: 'Permission denied' }, { status: 403 });
    }
    const { allocationId } = await context.params;
    const body = await req.json();
    const parsed = reverseAdvanceAllocationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Reversal reason is required' },
        { status: 400 }
      );
    }

    const result = await reverseAdvanceAllocationForShop({
      shopId: access.shopId,
      actorUserId: access.user.id,
      allocationId,
      reason: parsed.data.reason,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof PaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to reverse allocation' }, { status: 500 });
  }
}
