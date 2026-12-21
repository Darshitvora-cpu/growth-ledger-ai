import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from './prisma';

export type DbClient = PrismaClient | Prisma.TransactionClient;

export async function recordAuditLog(
  input: {
    shopId?: string | null;
    actorUserId: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: Record<string, unknown>;
  },
  db: DbClient = prisma
) {
  return db.auditLog.create({
    data: {
      shopId: input.shopId ?? null,
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      detailsJson: JSON.stringify(input.details ?? {}),
    },
  });
}
