import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { AuthError, requireShopContext } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { whatsappPreviewSchema } from '@/lib/validation';
import { getSalesInvoiceForShop, SalesError } from '@/lib/services/sales';
import { getPartyLedgerForShop, PartyError } from '@/lib/services/parties';
import {
  buildWhatsAppCustomerReminderPreview,
  buildWhatsAppInvoicePreview,
  buildWhatsAppSupplierReminderPreview,
} from '@/lib/whatsapp';

/**
 * Generate a user-initiated WhatsApp `wa.me` preview from verified DB records.
 * Never sends messages automatically and never creates financial transactions.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'SHOP_READ' });
    const parsed = whatsappPreviewSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid WhatsApp preview request.' },
        { status: 400 }
      );
    }

    const shop = await prisma.shop.findUniqueOrThrow({
      where: { id: ctx.shopId },
      select: { name: true, gstin: true },
    });

    if (parsed.data.kind === 'INVOICE') {
      const canBill = hasPermission(ctx.membership.role, 'AI_SALE_CONFIRM');
      const canProfit = hasPermission(ctx.membership.role, 'REPORTS_PROFIT_READ');
      if (!canBill && !canProfit) {
        return NextResponse.json(
          { error: `Your role (${ctx.membership.role}) cannot share sales invoices.` },
          { status: 403 }
        );
      }

      // Never include COGS/profit in customer-facing WhatsApp messages
      const inv = await getSalesInvoiceForShop(ctx.shopId, parsed.data.invoiceId, false);
      const preview = buildWhatsAppInvoicePreview({
        shopName: shop.name,
        gstin: shop.gstin,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        customerName: inv.customerName,
        customerMobile: inv.customerMobile,
        taxablePaise: inv.taxablePaise,
        totalGstPaise: inv.totalGstPaise,
        grandTotalPaise: inv.grandTotalPaise,
        creditDuePaise: inv.creditDuePaise,
        paymentMethod: inv.paymentMethod,
        items: inv.items,
      });

      return NextResponse.json({ kind: 'INVOICE', ...preview });
    }

    if (!hasPermission(ctx.membership.role, 'PARTY_LEDGER_READ')) {
      return NextResponse.json(
        { error: `Your role (${ctx.membership.role}) cannot view or share party balances.` },
        { status: 403 }
      );
    }

    const ledger = await getPartyLedgerForShop({
      shopId: ctx.shopId,
      partyId: parsed.data.partyId,
    });
    const signedBal = BigInt(ledger.party.currentBalancePaise);

    if (parsed.data.kind === 'CUSTOMER_REMINDER') {
      if (signedBal <= 0n) {
        return NextResponse.json(
          { error: `No receivable balance is due from "${ledger.party.name}".` },
          { status: 400 }
        );
      }
      const preview = buildWhatsAppCustomerReminderPreview({
        shopName: shop.name,
        partyName: ledger.party.name,
        partyMobile: ledger.party.mobile,
        outstandingPaise: signedBal.toString(),
      });
      return NextResponse.json({ kind: 'CUSTOMER_REMINDER', ...preview });
    }

    if (signedBal >= 0n) {
      return NextResponse.json(
        { error: `No payable balance is due to "${ledger.party.name}".` },
        { status: 400 }
      );
    }
    const preview = buildWhatsAppSupplierReminderPreview({
      shopName: shop.name,
      partyName: ledger.party.name,
      partyMobile: ledger.party.mobile,
      outstandingPaise: (-signedBal).toString(),
    });
    return NextResponse.json({ kind: 'SUPPLIER_REMINDER', ...preview });
  } catch (error) {
    if (error instanceof AuthError || error instanceof SalesError || error instanceof PartyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to prepare WhatsApp preview.' },
      { status: 500 }
    );
  }
}
