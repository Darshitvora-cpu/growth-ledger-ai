import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';

export class GrowthError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface ProductSuggestionDto {
  targetProductId: string;
  targetName: string;
  targetSku: string;
  targetUnit: string;
  sellingPricePaise: string;
  currentStockMilli: string;
  estimatedMarginPaise: string;
  ruleType: 'CROSS_SELL' | 'UP_SELL';
  confidencePct: number;
  reason: string;
}

/**
 * Generates live Cross-Sell & Up-Sell suggestions for a set of cart product IDs.
 * - Strictly filters to active products with currentStockMilli > 0.
 * - Never invents prices or stock.
 */
export async function getPosSuggestionsForShop(params: {
  shopId: string;
  cartProductIds: string[];
  dismissedIds?: string[];
}) {
  const { shopId, cartProductIds, dismissedIds = [] } = params;
  if (cartProductIds.length === 0) return [];

  const cartSet = new Set(cartProductIds);
  const dismissedSet = new Set(dismissedIds);

  const [products, manualRules, recentInvoices] = await Promise.all([
    prisma.product.findMany({
      where: { shopId, isActive: true, currentStockMilli: { gt: 0n } },
      select: {
        id: true,
        name: true,
        sku: true,
        unit: true,
        categoryName: true,
        purchasePricePaise: true,
        sellingPricePaise: true,
        currentStockMilli: true,
      },
    }),
    prisma.productRecommendationRule.findMany({
      where: { shopId, isActive: true, sourceProductId: { in: cartProductIds } },
      orderBy: [{ priority: 'asc' }, { confidencePct: 'desc' }],
    }),
    prisma.salesInvoice.findMany({
      where: { shopId, status: 'POSTED' },
      orderBy: { invoiceDate: 'desc' },
      take: 150,
      select: { items: { select: { productId: true } } },
    }),
  ]);

  const prodMap = new Map(products.map((p) => [p.id, p]));
  const suggestions = new Map<string, ProductSuggestionDto>();

  // 1. Manual configured rules
  for (const rule of manualRules) {
    if (cartSet.has(rule.targetProductId) || dismissedSet.has(rule.targetProductId)) continue;
    const target = prodMap.get(rule.targetProductId);
    if (!target) continue;
    const margin = target.sellingPricePaise - target.purchasePricePaise;
    suggestions.set(target.id, {
      targetProductId: target.id,
      targetName: target.name,
      targetSku: target.sku,
      targetUnit: target.unit,
      sellingPricePaise: target.sellingPricePaise.toString(),
      currentStockMilli: target.currentStockMilli.toString(),
      estimatedMarginPaise: (margin > 0n ? margin : 0n).toString(),
      ruleType: rule.ruleType === 'UP_SELL' ? 'UP_SELL' : 'CROSS_SELL',
      confidencePct: rule.confidencePct,
      reason: rule.reason || 'Configured shopkeeper recommendation',
    });
  }

  // 2. Co-occurrence from actual SalesInvoiceItem history (Frequently Bought Together)
  const coCounts = new Map<string, number>();
  for (const inv of recentInvoices) {
    const ids = inv.items.map((i) => i.productId);
    if (!ids.some((id) => cartSet.has(id))) continue;
    for (const id of ids) {
      if (cartSet.has(id) || dismissedSet.has(id)) continue;
      coCounts.set(id, (coCounts.get(id) ?? 0) + 1);
    }
  }
  const sortedCo = Array.from(coCounts.entries()).sort((a, b) => b[1] - a[1]);
  for (const [prodId, count] of sortedCo.slice(0, 4)) {
    if (suggestions.has(prodId)) continue;
    const target = prodMap.get(prodId);
    if (!target) continue;
    const margin = target.sellingPricePaise - target.purchasePricePaise;
    suggestions.set(target.id, {
      targetProductId: target.id,
      targetName: target.name,
      targetSku: target.sku,
      targetUnit: target.unit,
      sellingPricePaise: target.sellingPricePaise.toString(),
      currentStockMilli: target.currentStockMilli.toString(),
      estimatedMarginPaise: (margin > 0n ? margin : 0n).toString(),
      ruleType: 'CROSS_SELL',
      confidencePct: Math.min(95, 50 + count * 10),
      reason: `Frequently bought together (${count} recent bills)`,
    });
  }

  // 3. Up-Sell: Higher-price / higher-margin item in the same category
  for (const cid of cartProductIds) {
    const src = prodMap.get(cid);
    if (!src) continue;
    const upgrades = products
      .filter(
        (p) =>
          p.id !== src.id &&
          !cartSet.has(p.id) &&
          !dismissedSet.has(p.id) &&
          p.categoryName === src.categoryName &&
          p.sellingPricePaise > src.sellingPricePaise
      )
      .sort((a, b) => Number(b.sellingPricePaise - a.sellingPricePaise));
    const best = upgrades[0];
    if (best && !suggestions.has(best.id)) {
      const margin = best.sellingPricePaise - best.purchasePricePaise;
      suggestions.set(best.id, {
        targetProductId: best.id,
        targetName: best.name,
        targetSku: best.sku,
        targetUnit: best.unit,
        sellingPricePaise: best.sellingPricePaise.toString(),
        currentStockMilli: best.currentStockMilli.toString(),
        estimatedMarginPaise: (margin > 0n ? margin : 0n).toString(),
        ruleType: 'UP_SELL',
        confidencePct: 75,
        reason: `Higher-value ${best.categoryName} option vs ${src.name}`,
      });
    }
  }

  return Array.from(suggestions.values()).slice(0, 6);
}

export async function recordRecommendationOutcomeForShop(input: {
  shopId: string;
  actorUserId: string;
  sourceProductId?: string;
  targetProductId: string;
  salesInvoiceId?: string;
  ruleType: 'CROSS_SELL' | 'UP_SELL';
  outcome: 'ACCEPTED' | 'DISMISSED';
  incrementalRevenuePaise?: string;
  incrementalProfitPaise?: string;
}) {
  const evt = await prisma.recommendationEvent.create({
    data: {
      shopId: input.shopId,
      sourceProductId: input.sourceProductId ?? null,
      targetProductId: input.targetProductId,
      salesInvoiceId: input.salesInvoiceId ?? null,
      ruleType: input.ruleType,
      outcome: input.outcome,
      incrementalRevenuePaise: BigInt(input.incrementalRevenuePaise ?? '0'),
      incrementalProfitPaise: BigInt(input.incrementalProfitPaise ?? '0'),
    },
  });

  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: `GROWTH_RECOMMENDATION_${input.outcome}`,
    entityType: 'RecommendationEvent',
    entityId: evt.id,
    details: { targetProductId: input.targetProductId, ruleType: input.ruleType },
  });

  return evt;
}

export async function createRecommendationRuleForShop(input: {
  shopId: string;
  actorUserId: string;
  sourceProductId: string;
  targetProductId: string;
  ruleType: 'CROSS_SELL' | 'UP_SELL';
  reason?: string;
}) {
  if (input.sourceProductId === input.targetProductId) {
    throw new GrowthError('Source and target products must be different.');
  }
  const rule = await prisma.productRecommendationRule.upsert({
    where: {
      shopId_sourceProductId_targetProductId_ruleType: {
        shopId: input.shopId,
        sourceProductId: input.sourceProductId,
        targetProductId: input.targetProductId,
        ruleType: input.ruleType,
      },
    },
    update: { isActive: true, reason: input.reason?.trim() || null },
    create: {
      shopId: input.shopId,
      sourceProductId: input.sourceProductId,
      targetProductId: input.targetProductId,
      ruleType: input.ruleType,
      reason: input.reason?.trim() || null,
    },
  });

  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: 'GROWTH_RULE_SAVED',
    entityType: 'ProductRecommendationRule',
    entityId: rule.id,
    details: { sourceProductId: input.sourceProductId, targetProductId: input.targetProductId, ruleType: input.ruleType },
  });

  return rule;
}

export async function createGrowthOfferForShop(input: {
  shopId: string;
  actorUserId: string;
  title: string;
  offerType: string;
  discountPct: number;
  minMarginPct?: number;
  endDate?: string;
}) {
  if (input.discountPct < 0 || input.discountPct > 50) {
    throw new GrowthError('Discount percentage must be between 0% and 50%.');
  }
  const minMargin = input.minMarginPct ?? 5;
  if (minMargin < 0) {
    throw new GrowthError('Minimum margin percentage cannot be negative.');
  }
  const offer = await prisma.growthOffer.create({
    data: {
      shopId: input.shopId,
      title: input.title.trim(),
      offerType: input.offerType,
      discountPct: input.discountPct,
      minMarginPct: minMargin,
      endDate: input.endDate ? new Date(`${input.endDate}T23:59:59.000Z`) : null,
    },
  });

  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: 'GROWTH_OFFER_CREATED',
    entityType: 'GrowthOffer',
    entityId: offer.id,
    details: { title: offer.title, offerType: offer.offerType, discountPct: offer.discountPct },
  });

  return offer;
}

export async function getGrowthOverviewForShop(shopId: string) {
  const now = Date.now();
  const [events, rules, offers, customers, invoices] = await Promise.all([
    prisma.recommendationEvent.findMany({ where: { shopId }, orderBy: { createdAt: 'desc' }, take: 200 }),
    prisma.productRecommendationRule.findMany({ where: { shopId, isActive: true } }),
    prisma.growthOffer.findMany({ where: { shopId, isActive: true }, orderBy: { createdAt: 'desc' } }),
    prisma.party.findMany({
      where: { shopId, partyType: { in: ['CUSTOMER', 'BOTH'] } },
      select: { id: true, name: true, mobile: true, currentBalancePaise: true },
    }),
    prisma.salesInvoice.findMany({
      where: { shopId, status: 'POSTED', customerId: { not: null } },
      orderBy: { invoiceDate: 'desc' },
      take: 300,
      select: { customerId: true, invoiceDate: true, grandTotalPaise: true },
    }),
  ]);

  let acceptedCount = 0;
  let dismissedCount = 0;
  let incrementalRevenuePaise = 0n;
  let incrementalProfitPaise = 0n;
  for (const e of events) {
    if (e.outcome === 'ACCEPTED') {
      acceptedCount++;
      incrementalRevenuePaise += e.incrementalRevenuePaise;
      incrementalProfitPaise += e.incrementalProfitPaise;
    } else if (e.outcome === 'DISMISSED') {
      dismissedCount++;
    }
  }

  const totalShown = acceptedCount + dismissedCount;
  const conversionPct = totalShown > 0 ? Math.round((acceptedCount / totalShown) * 100) : 0;

  // Customer Intelligence & Reorder Estimates
  const custStats = new Map<string, { count: number; totalPaise: bigint; lastDate: Date }>();
  for (const inv of invoices) {
    if (!inv.customerId) continue;
    const prev = custStats.get(inv.customerId);
    if (!prev) {
      custStats.set(inv.customerId, {
        count: 1,
        totalPaise: inv.grandTotalPaise,
        lastDate: inv.invoiceDate,
      });
    } else {
      prev.count++;
      prev.totalPaise += inv.grandTotalPaise;
      if (inv.invoiceDate > prev.lastDate) prev.lastDate = inv.invoiceDate;
    }
  }

  const customerInsights = customers.map((c) => {
    const st = custStats.get(c.id);
    const daysSinceLast = st ? Math.floor((now - st.lastDate.getTime()) / 86400000) : null;
    const segment =
      !st
        ? 'NEW'
        : daysSinceLast !== null && daysSinceLast >= 30
        ? 'INACTIVE_DUE_REORDER'
        : st.count >= 3
        ? 'FREQUENT'
        : 'ACTIVE';
    return {
      id: c.id,
      name: c.name,
      mobile: c.mobile,
      orderCount: st?.count ?? 0,
      lifetimeRevenuePaise: (st?.totalPaise ?? 0n).toString(),
      lastPurchaseDate: st ? st.lastDate.toISOString().slice(0, 10) : null,
      daysSinceLast,
      segment,
    };
  });

  return {
    kpis: {
      acceptedCount,
      dismissedCount,
      conversionPct,
      incrementalRevenuePaise: incrementalRevenuePaise.toString(),
      incrementalProfitPaise: incrementalProfitPaise.toString(),
      activeRulesCount: rules.length,
      activeOffersCount: offers.length,
    },
    offers: offers.map((o) => ({
      id: o.id,
      title: o.title,
      offerType: o.offerType,
      discountPct: o.discountPct,
      minMarginPct: o.minMarginPct,
      endDate: o.endDate ? o.endDate.toISOString().slice(0, 10) : null,
    })),
    customerInsights,
  };
}

export async function recordLoyaltyPointsForShop(input: {
  shopId: string;
  actorUserId: string;
  partyId: string;
  pointsDelta: number;
  reason: string;
  referenceId?: string;
}) {
  if (input.pointsDelta === 0) {
    throw new GrowthError('Points delta must be non-zero.');
  }
  if (input.referenceId) {
    const dup = await prisma.customerLoyaltyLedger.findFirst({
      where: { shopId: input.shopId, referenceId: input.referenceId },
    });
    if (dup) {
      throw new GrowthError('Duplicate loyalty points transaction prevented.', 409);
    }
  }
  const entry = await prisma.customerLoyaltyLedger.create({
    data: {
      shopId: input.shopId,
      partyId: input.partyId,
      pointsDelta: input.pointsDelta,
      reason: input.reason.trim(),
      referenceId: input.referenceId ?? null,
    },
  });
  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: 'GROWTH_LOYALTY_RECORDED',
    entityType: 'CustomerLoyaltyLedger',
    entityId: entry.id,
    details: { partyId: input.partyId, pointsDelta: input.pointsDelta },
  });
  return entry;
}

export async function createReferralForShop(input: {
  shopId: string;
  actorUserId: string;
  referrerPartyId: string;
  referredName: string;
  referredMobile: string;
  rewardPoints?: number;
}) {
  const code = `REF-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const referral = await prisma.customerReferral.create({
    data: {
      shopId: input.shopId,
      referrerPartyId: input.referrerPartyId,
      referredName: input.referredName.trim(),
      referredMobile: input.referredMobile.trim(),
      referralCode: code,
      rewardPoints: input.rewardPoints ?? 50,
    },
  });
  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: 'GROWTH_REFERRAL_CREATED',
    entityType: 'CustomerReferral',
    entityId: referral.id,
    details: { referralCode: code, referrerPartyId: input.referrerPartyId },
  });
  return referral;
}

export async function upsertSalesTargetForShop(input: {
  shopId: string;
  actorUserId: string;
  period: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  periodKey: string;
  revenueTargetPaise: string;
  profitTargetPaise?: string;
}) {
  const rev = BigInt(input.revenueTargetPaise);
  const prof = BigInt(input.profitTargetPaise ?? '0');
  if (rev <= 0n) {
    throw new GrowthError('Revenue target must be greater than zero.');
  }
  const target = await prisma.salesTarget.upsert({
    where: {
      shopId_period_periodKey: {
        shopId: input.shopId,
        period: input.period,
        periodKey: input.periodKey,
      },
    },
    update: { revenueTargetPaise: rev, profitTargetPaise: prof },
    create: {
      shopId: input.shopId,
      period: input.period,
      periodKey: input.periodKey,
      revenueTargetPaise: rev,
      profitTargetPaise: prof,
    },
  });
  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: 'GROWTH_TARGET_SAVED',
    entityType: 'SalesTarget',
    entityId: target.id,
    details: { period: input.period, periodKey: input.periodKey },
  });
  return target;
}
