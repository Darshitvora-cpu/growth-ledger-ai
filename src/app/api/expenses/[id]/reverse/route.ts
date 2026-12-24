import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { reverseVoucherSchema } from '@/lib/validation';
import { ExpenseError, reverseExpenseForShop, serializeExpense } from '@/lib/services/expenses';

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

    const expense = await reverseExpenseForShop({
      shopId: ctx.shopId,
      expenseId: id,
      actorUserId: ctx.user.id,
      reason: parsed.data.reason,
    });
    return NextResponse.json({ expense: serializeExpense(expense) });
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof ExpenseError ||
      error instanceof AccountingError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to reverse expense.' },
      { status: 500 }
    );
  }
}
