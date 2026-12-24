import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { getPartyLedgerForShop, PartyError } from '@/lib/services/parties';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'PARTY_LEDGER_READ' });
    const { id } = await context.params;
    const data = await getPartyLedgerForShop({
      shopId: ctx.shopId,
      partyId: id,
    });
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof AuthError || error instanceof PartyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load contact ledger.' },
      { status: 500 }
    );
  }
}
