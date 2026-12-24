import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { AssistantError, cancelAssistantDraft } from '@/lib/assistant/service';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'SHOP_READ' });
    const { id } = await context.params;
    const result = await cancelAssistantDraft({
      shopId: ctx.shopId,
      userId: ctx.user.id,
      draftId: id,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AuthError || error instanceof AssistantError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not cancel draft.' },
      { status: 500 }
    );
  }
}
