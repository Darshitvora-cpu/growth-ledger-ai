import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { reverseVoucherSchema } from '@/lib/validation';
import { PaymentError, reversePartyPaymentForShop } from '@/lib/services/payments';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_EXPENSE_CONFIRM' });
    const { id } = await context.params;
    const parsed = reverseVoucherSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Enter a reversal reason.' },
        { status: 400 }
      );
    }

    const payment = await reversePartyPaymentForShop({
      shopId: ctx.shopId,
      paymentId: id,
      actorUserId: ctx.user.id,
      reason: parsed.data.reason,
    });

    return NextResponse.json({
      payment: {
        ...payment,
        paymentDate: payment.paymentDate.toISOString().slice(0, 10),
        amountPaise: payment.amountPaise.toString(),
        allocatedPaise: payment.allocatedPaise.toString(),
        unallocatedPaise: payment.unallocatedPaise.toString(),
        allocations: payment.allocations.map((a) => ({
          ...a,
          amountPaise: a.amountPaise.toString(),
        })),
      },
    });
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof PaymentError ||
      error instanceof AccountingError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to reverse payment.' },
      { status: 500 }
    );
  }
}
