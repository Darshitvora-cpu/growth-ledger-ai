import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { updatePartySchema } from '@/lib/validation';
import { PartyError, updatePartyForShop } from '@/lib/services/parties';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PARTY_MANAGE' });
    const { id } = await context.params;
    const parsed = updatePartySchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid contact update.' },
        { status: 400 }
      );
    }

    const canLedger = hasPermission(ctx.membership.role, 'PARTY_LEDGER_READ');
    const touchesLedgerFields =
      parsed.data.creditLimit !== undefined ||
      parsed.data.openingBalanceAmount !== undefined ||
      parsed.data.openingBalanceDirection !== undefined ||
      parsed.data.openingBalanceDate !== undefined;
    if (!canLedger && touchesLedgerFields) {
      return NextResponse.json(
        { error: `Your role (${ctx.membership.role}) cannot modify opening balances or credit limits.` },
        { status: 403 }
      );
    }

    const updated = await updatePartyForShop({
      shopId: ctx.shopId,
      partyId: id,
      actorUserId: ctx.user.id,
      data: parsed.data,
    });

    return NextResponse.json({
      party: {
        ...updated,
        creditLimitPaise: canLedger ? updated.creditLimitPaise.toString() : null,
        openingBalancePaise: canLedger ? updated.openingBalancePaise.toString() : null,
        currentBalancePaise: canLedger ? updated.currentBalancePaise.toString() : null,
        openingBalanceDate:
          canLedger && updated.openingBalanceDate
            ? updated.openingBalanceDate.toISOString().slice(0, 10)
            : null,
      },
    });
  } catch (error) {
    if (error instanceof AuthError || error instanceof PartyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to update contact.' },
      { status: 500 }
    );
  }
}
