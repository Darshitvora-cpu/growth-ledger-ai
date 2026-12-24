import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { createExpenseSchema } from '@/lib/validation';
import {
  ExpenseError,
  listExpensesForShop,
  postExpenseForShop,
  serializeExpense,
} from '@/lib/services/expenses';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'REPORTS_PROFIT_READ',
    });

    const data = await listExpensesForShop({
      shopId: ctx.shopId,
      classification: url.searchParams.get('classification') ?? undefined,
      category: url.searchParams.get('category') ?? undefined,
      paymentMethod: url.searchParams.get('paymentMethod') ?? undefined,
      search: url.searchParams.get('q') ?? undefined,
      fromDate: url.searchParams.get('from') ?? undefined,
      toDate: url.searchParams.get('to') ?? undefined,
    });
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof AuthError || error instanceof ExpenseError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load expenses.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_EXPENSE_CONFIRM' });
    const parsed = createExpenseSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid expense details.' },
        { status: 400 }
      );
    }

    const expense = await postExpenseForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      ...parsed.data,
    });
    return NextResponse.json({ expense: serializeExpense(expense) }, { status: 201 });
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof ExpenseError ||
      error instanceof AccountingError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to post expense.' },
      { status: 500 }
    );
  }
}
