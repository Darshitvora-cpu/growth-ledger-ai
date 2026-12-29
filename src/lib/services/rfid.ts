import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';

export class RfidError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Modular Hardware Adapter Interface for EPC Gen2 / ISO 18000-63 (865-868 MHz) UHF RFID readers.
 * Concrete manufacturer SDKs (Bluetooth / USB) implement this interface without coupling to inventory.
 */
export interface RfidReadEvent {
  epc: string;
  rssi?: number;
  antennaPort?: number;
  readAt: string;
}

export interface RfidReaderAdapter {
  readonly brand: string;
  readonly band: '865-868 MHz';
  connect(): Promise<{ connected: boolean; batteryPct?: number }>;
  disconnect(): Promise<void>;
  readTags(): Promise<RfidReadEvent[]>;
}

export async function listRfidOverviewForShop(shopId: string) {
  const [devices, tags, counts] = await Promise.all([
    prisma.rfidDevice.findMany({ where: { shopId }, orderBy: { createdAt: 'desc' } }),
    prisma.rfidTag.findMany({ where: { shopId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.rfidStockCount.findMany({ where: { shopId }, orderBy: { createdAt: 'desc' }, take: 25 }),
  ]);
  return { devices, tags, counts };
}

export async function registerRfidDeviceForShop(input: {
  shopId: string;
  actorUserId: string;
  name: string;
  brand: string;
  connection: 'BLUETOOTH' | 'USB';
  band?: string;
}) {
  const device = await prisma.rfidDevice.create({
    data: {
      shopId: input.shopId,
      name: input.name.trim(),
      brand: input.brand.trim(),
      connection: input.connection,
      band: input.band?.trim() || '865-868 MHz',
    },
  });
  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: 'RFID_DEVICE_REGISTERED',
    entityType: 'RfidDevice',
    entityId: device.id,
    details: { name: device.name, brand: device.brand, connection: device.connection },
  });
  return device;
}

export async function registerRfidTagForShop(input: {
  shopId: string;
  actorUserId: string;
  productId: string;
  epc: string;
  serialNumber?: string;
  batchNumber?: string;
}) {
  const epc = input.epc.trim().toUpperCase();
  if (!epc) throw new RfidError('EPC identifier is required.');

  const existing = await prisma.rfidTag.findFirst({
    where: { shopId: input.shopId, epc },
  });
  if (existing) {
    throw new RfidError(`Duplicate EPC "${epc}" is already registered in this shop.`, 409);
  }

  const product = await prisma.product.findFirst({
    where: { id: input.productId, shopId: input.shopId },
    select: { id: true, name: true },
  });
  if (!product) {
    throw new RfidError('Product not found in this shop.', 404);
  }

  const tag = await prisma.rfidTag.create({
    data: {
      shopId: input.shopId,
      productId: product.id,
      epc,
      serialNumber: input.serialNumber?.trim() || null,
      batchNumber: input.batchNumber?.trim() || null,
    },
  });

  await recordAuditLog({
    shopId: input.shopId,
    actorUserId: input.actorUserId,
    action: 'RFID_TAG_REGISTERED',
    entityType: 'RfidTag',
    entityId: tag.id,
    details: { epc, productId: product.id, productName: product.name },
  });

  return tag;
}
