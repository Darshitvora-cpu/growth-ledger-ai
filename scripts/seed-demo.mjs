import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  if (process.env.VERCEL_ENV === 'production') {
    throw new Error('Refusing to run demo seed in production environment.');
  }
  if (process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Set ALLOW_DEMO_SEED=true to run the investor demo seed.');
  }

  const demoEmail = 'demo.investor@growthledger.ai';
  const demoPassword = process.env.DEMO_USER_PASSWORD || 'DemoShop@2026';
  const existing = await prisma.user.findUnique({ where: { email: demoEmail } });
  if (existing) {
    console.log('Demo shop already seeded for', demoEmail);
    return;
  }

  const passwordHash = await bcrypt.hash(demoPassword, 10);
  const shop = await prisma.shop.create({
    data: {
      name: 'Shree Ganesh Kirana (Demo)',
      category: 'Grocery & Kirana',
      state: 'Gujarat',
      gstin: '24AAACS1234A1Z5',
      costingMethod: 'FIFO',
      language: 'hi',
    },
  });

  const owner = await prisma.user.create({
    data: {
      fullName: 'Rajesh Sharma (Demo)',
      mobile: '9999900001',
      email: demoEmail,
      passwordHash,
      memberships: { create: { shopId: shop.id, role: 'OWNER' } },
    },
  });

  const coa = [
    ['1001', 'Cash in Hand', 'ASSET'],
    ['1010', 'Bank Account', 'ASSET'],
    ['1100', 'Accounts Receivable', 'ASSET'],
    ['1200', 'Inventory', 'ASSET'],
    ['1300', 'Input GST Receivable', 'ASSET'],
    ['2001', 'Accounts Payable', 'LIABILITY'],
    ['2100', 'Output GST Payable', 'LIABILITY'],
    ['3001', 'Opening Balance Equity', 'EQUITY'],
    ['4001', 'Sales Revenue', 'INCOME'],
    ['5001', 'Cost of Goods Sold', 'EXPENSE'],
    ['6001', 'Operating Expenses', 'EXPENSE'],
  ];
  const accMap = new Map();
  for (const [code, name, type] of coa) {
    const a = await prisma.account.create({
      data: { shopId: shop.id, code, name, accountType: type },
    });
    accMap.set(code, a.id);
  }

  const products = [
    ['Basmati Rice 1kg', 'DEMO-01', '8901058000101', 8500n, 11000n, 5, 20000n],
    ['Toor Dal 1kg', 'DEMO-02', '8901058000102', 11000n, 14000n, 5, 15000n],
    ['Refined Oil 1L', 'DEMO-03', '8901058000103', 12000n, 14500n, 5, 25000n],
    ['Sugar 1kg', 'DEMO-04', '8901058000104', 3800n, 4600n, 5, 30000n],
    ['Wheat Flour 5kg', 'DEMO-05', '8901058000105', 18000n, 22000n, 5, 12000n],
    ['Masala Chai 250g', 'DEMO-06', '8901058000106', 9500n, 12500n, 5, 18000n],
    ['Maggi Noodles Pack', 'DEMO-07', '8901058000107', 1100n, 1400n, 12, 40000n],
    ['Bath Soap 100g', 'DEMO-08', '8901058000108', 2500n, 3500n, 18, 25000n],
    ['Detergent Powder 1kg', 'DEMO-09', '8901058000109', 7000n, 9500n, 18, 16000n],
    ['Biscuits Family Pack', 'DEMO-10', '8901058000110', 2200n, 3000n, 18, 35000n],
  ];

  let totalInvValue = 0n;
  for (const [name, sku, barcode, buy, sell, gst, qty] of products) {
    const val = (buy * qty) / 1000n;
    totalInvValue += val;
    const p = await prisma.product.create({
      data: {
        shopId: shop.id,
        name,
        sku,
        barcode,
        unit: 'pcs',
        purchasePricePaise: buy,
        sellingPricePaise: sell,
        gstRatePercent: gst,
        taxInclusive: true,
        openingStockMilli: qty,
        currentStockMilli: qty,
        stockValuePaise: val,
        minStockMilli: 5000n,
      },
    });
    await prisma.inventoryLot.create({
      data: {
        shopId: shop.id,
        productId: p.id,
        sourceType: 'OPENING',
        receivedDate: new Date('2026-12-01T00:00:00.000Z'),
        unitCostPaise: buy,
        initialQtyMilli: qty,
        remainingQtyMilli: qty,
      },
    });
  }

  // Opening inventory GL
  await prisma.journalEntry.create({
    data: {
      shopId: shop.id,
      entryNumber: 'JE-DEMO-001',
      entryDate: new Date('2026-12-01T00:00:00.000Z'),
      sourceType: 'OPENING_STOCK',
      sourceId: 'demo-opening',
      description: 'Demo opening inventory',
      createdByUserId: owner.id,
      lines: {
        create: [
          { accountId: accMap.get('1200'), debitPaise: totalInvValue, creditPaise: 0n },
          { accountId: accMap.get('3001'), debitPaise: 0n, creditPaise: totalInvValue },
        ],
      },
    },
  });

  // 3 Customers & 2 Suppliers
  await prisma.party.createMany({
    data: [
      { shopId: shop.id, partyType: 'CUSTOMER', name: 'Amit Patel', mobile: '9876500001' },
      { shopId: shop.id, partyType: 'CUSTOMER', name: 'Priya Desai', mobile: '9876500002' },
      { shopId: shop.id, partyType: 'CUSTOMER', name: 'Suresh Mehta', mobile: '9876500003' },
      { shopId: shop.id, partyType: 'SUPPLIER', name: 'Metro Wholesale', mobile: '9876500004' },
      { shopId: shop.id, partyType: 'SUPPLIER', name: 'Gujarat Agro Traders', mobile: '9876500005' },
    ],
  });

  // Sample Cash Sale + Expense for meaningful P&L
  await prisma.journalEntry.create({
    data: {
      shopId: shop.id,
      entryNumber: 'JE-DEMO-002',
      entryDate: new Date('2026-12-25T00:00:00.000Z'),
      sourceType: 'SALE',
      sourceId: 'demo-sale-1',
      description: 'Demo cash sale',
      createdByUserId: owner.id,
      lines: {
        create: [
          { accountId: accMap.get('1001'), debitPaise: 110000n, creditPaise: 0n },
          { accountId: accMap.get('4001'), debitPaise: 0n, creditPaise: 104762n },
          { accountId: accMap.get('2100'), debitPaise: 0n, creditPaise: 5238n },
        ],
      },
    },
  });
  await prisma.journalEntry.create({
    data: {
      shopId: shop.id,
      entryNumber: 'JE-DEMO-003',
      entryDate: new Date('2026-12-25T00:00:00.000Z'),
      sourceType: 'EXPENSE',
      sourceId: 'demo-exp-1',
      description: 'Demo electricity expense',
      createdByUserId: owner.id,
      lines: {
        create: [
          { accountId: accMap.get('6001'), debitPaise: 25000n, creditPaise: 0n },
          { accountId: accMap.get('1001'), debitPaise: 0n, creditPaise: 25000n },
        ],
      },
    },
  });

  console.log('Seeded investor demo shop:', shop.name, 'Login:', demoEmail, 'Pass: DemoShop@2026');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
