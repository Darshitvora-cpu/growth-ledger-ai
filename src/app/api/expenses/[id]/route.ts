import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { updateExpenseSchema } from '@/lib/validation';
import { ExpenseError, serializeExpense, updateExpenseForShop } from '@/lib/services/expenses';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_EXPENSE_CONFIRM' });
    const { id } = await context.params;
    const parsed = updateExpenseSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid expense update.' },
        { status: 400 }
      );
    }

    const result = await updateExpenseForShop({
      shopId: ctx.shopId,
      expenseId: id,
      actorUserId: ctx.user.id,
      ...parsed.data,
    });

    return NextResponse.json({
      replaced: result.replaced,
      reversedExpenseId: result.reversedExpenseId,
      expense: serializeExpense(result.expense),
    });
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof ExpenseError ||
      error instanceof AccountingError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to update expense.' },
      { status: 500 }
    );
  }
}
