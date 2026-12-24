import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';
import { assistantQuerySchema } from '@/lib/validation';
import { AssistantError, handleAssistantQuery } from '@/lib/assistant/service';

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'SHOP_READ' });
    const parsed = assistantQuerySchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid assistant command.' },
        { status: 400 }
      );
    }

    const reply = await handleAssistantQuery({
      shopId: ctx.shopId,
      userId: ctx.user.id,
      role: ctx.membership.role,
      message: parsed.data.message,
      language: parsed.data.language,
    });

    if (reply.mode === 'DENIED') {
      await recordAuditLog({
        shopId: ctx.shopId,
        actorUserId: ctx.user.id,
        action: 'ACCESS_DENIED_PERMISSION',
        entityType: 'AssistantQuery',
        entityId: reply.agentId,
        details: { role: ctx.membership.role, intent: reply.intent },
      });
      return NextResponse.json(reply, { status: 403 });
    }

    return NextResponse.json(reply);
  } catch (error) {
    if (error instanceof AuthError || error instanceof AssistantError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Assistant could not process request.' },
      { status: 500 }
    );
  }
}
