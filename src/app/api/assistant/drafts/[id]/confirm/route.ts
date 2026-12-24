import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AccountingError } from '@/lib/accounting';
import { InventoryError } from '@/lib/inventory';
import { PurchaseError } from '@/lib/services/purchases';
import { SalesError } from '@/lib/services/sales';
import { ExpenseError } from '@/lib/services/expenses';
import { PaymentError } from '@/lib/services/payments';
import { PartyError } from '@/lib/services/parties';
import { AssistantError, confirmAssistantDraft } from '@/lib/assistant/service';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'SHOP_READ' });
    const { id } = await context.params;
    const result = await confirmAssistantDraft({
      shopId: ctx.shopId,
      userId: ctx.user.id,
      role: ctx.membership.role,
      draftId: id,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof AssistantError ||
      error instanceof AccountingError ||
      error instanceof InventoryError ||
      error instanceof PurchaseError ||
      error instanceof SalesError ||
      error instanceof ExpenseError ||
      error instanceof PaymentError ||
      error instanceof PartyError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not confirm draft.' },
      { status: 500 }
    );
  }
}
