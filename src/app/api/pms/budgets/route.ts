import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { PmsError, upsertExpenseBudgetForShop } from '@/lib/services/pms';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_EXPENSE_CONFIRM' });
    const body = await request.json();
    const budget = await upsertExpenseBudgetForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      month: body.month || new Date().toISOString().slice(0, 7),
      category: body.category,
      budgetAmount: body.budgetAmount,
      alertThresholdPct: body.alertThresholdPct ? Number(body.alertThresholdPct) : 80,
    });
    return NextResponse.json(
      { budget: { ...budget, budgetPaise: budget.budgetPaise.toString() } },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AuthError || err instanceof PmsError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to save budget' }, { status: 500 });
  }
}
