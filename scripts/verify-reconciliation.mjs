import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const shops = await prisma.shop.findMany({ select: { id: true, name: true } });
  let allOk = true;

  for (const shop of shops) {
    const lines = await prisma.journalLine.findMany({
      where: { journalEntry: { shopId: shop.id } },
      select: { debitPaise: true, creditPaise: true },
    });
    let debit = 0n;
    let credit = 0n;
    for (const l of lines) {
      debit += l.debitPaise;
      credit += l.creditPaise;
    }
    const balanced = debit === credit;
    if (!balanced) allOk = false;
    console.log(
      `[${balanced ? 'OK' : 'FAIL'}] Shop ${shop.name} (${shop.id}): Debit=${debit.toString()} Credit=${credit.toString()}`
    );
  }

  await prisma.$disconnect();
  if (!allOk) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
