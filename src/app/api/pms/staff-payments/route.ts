import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { PmsError, postStaffPaymentForShop } from '@/lib/services/pms';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_EXPENSE_CONFIRM' });
    const body = await request.json();
    const payment = await postStaffPaymentForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      employeeId: body.employeeId,
      paymentType: body.paymentType || 'SALARY',
      amount: body.amount,
      recoveredAdvance: body.recoveredAdvance,
      paymentMethod: body.paymentMethod || 'CASH',
      paymentDate: body.paymentDate,
      notes: body.notes,
    });
    return NextResponse.json(
      {
        payment: {
          ...payment,
          amountPaise: payment.amountPaise.toString(),
          recoveredAdvancePaise: payment.recoveredAdvancePaise.toString(),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AuthError || err instanceof PmsError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to post staff payment' }, { status: 500 });
  }
}
