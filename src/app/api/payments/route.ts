import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { createPartyPaymentSchema } from '@/lib/validation';
import {
  listPartyPaymentsForShop,
  PaymentError,
  postPartyPaymentForShop,
} from '@/lib/services/payments';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'PARTY_LEDGER_READ',
    });

    const data = await listPartyPaymentsForShop({
      shopId: ctx.shopId,
      partyId: url.searchParams.get('partyId') ?? undefined,
      direction: url.searchParams.get('direction') ?? undefined,
    });
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof AuthError || error instanceof PaymentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load payments.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_EXPENSE_CONFIRM' });
    const parsed = createPartyPaymentSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid payment details.' },
        { status: 400 }
      );
    }

    const payment = await postPartyPaymentForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      ...parsed.data,
    });

    return NextResponse.json(
      {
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
      },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof PaymentError ||
      error instanceof AccountingError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to post payment.' },
      { status: 500 }
    );
  }
}
