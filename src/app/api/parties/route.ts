import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { createPartySchema } from '@/lib/validation';
import { createPartyForShop, listPartiesForShop, PartyError } from '@/lib/services/parties';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'PARTY_READ',
    });

    const data = await listPartiesForShop({
      shopId: ctx.shopId,
      search: url.searchParams.get('q') ?? undefined,
      partyType: url.searchParams.get('type') ?? undefined,
      balanceFilter: url.searchParams.get('balance') ?? undefined,
      includeLedgerSummary: hasPermission(ctx.membership.role, 'PARTY_LEDGER_READ'),
    });

    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load contacts.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PARTY_MANAGE' });
    const parsed = createPartySchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid contact details.' },
        { status: 400 }
      );
    }

    const canLedger = hasPermission(ctx.membership.role, 'PARTY_LEDGER_READ');
    if (
      !canLedger &&
      (Number(parsed.data.openingBalanceAmount) > 0 || Number(parsed.data.creditLimit) > 0)
    ) {
      return NextResponse.json(
        { error: `Your role (${ctx.membership.role}) cannot set opening balances or credit limits.` },
        { status: 403 }
      );
    }

    const party = await createPartyForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      ...parsed.data,
      creditLimit: canLedger ? parsed.data.creditLimit : '0',
      openingBalanceAmount: canLedger ? parsed.data.openingBalanceAmount : '0',
      openingBalanceDirection: canLedger ? parsed.data.openingBalanceDirection : 'NONE',
      openingBalanceDate: canLedger ? parsed.data.openingBalanceDate : '',
    });

    return NextResponse.json(
      {
        party: {
          ...party,
          creditLimitPaise: canLedger ? party.creditLimitPaise.toString() : null,
          openingBalancePaise: canLedger ? party.openingBalancePaise.toString() : null,
          currentBalancePaise: canLedger ? party.currentBalancePaise.toString() : null,
          openingBalanceDate:
            canLedger && party.openingBalanceDate
              ? party.openingBalanceDate.toISOString().slice(0, 10)
              : null,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof AuthError || error instanceof PartyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to create contact.' },
      { status: 500 }
    );
  }
}
