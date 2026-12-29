import type { RfidReadEvent, RfidReaderAdapter } from '@/lib/services/rfid';

/**
 * Suppresses repeated EPC reads within a scan batch, keeping the strongest RSSI read.
 */
export function deduplicateEpcReads(events: RfidReadEvent[]): {
  unique: RfidReadEvent[];
  duplicateCount: number;
} {
  const map = new Map<string, RfidReadEvent>();
  let duplicateCount = 0;
  for (const ev of events) {
    const epc = ev.epc.trim().toUpperCase();
    if (!epc) continue;
    const prev = map.get(epc);
    if (!prev) {
      map.set(epc, { ...ev, epc });
    } else {
      duplicateCount++;
      if ((ev.rssi ?? -999) > (prev.rssi ?? -999)) {
        map.set(epc, { ...ev, epc });
      }
    }
  }
  return { unique: Array.from(map.values()), duplicateCount };
}

export class IdentiumSl15Adapter implements RfidReaderAdapter {
  readonly brand = 'Identium ID-SL15';
  readonly band = '865-868 MHz' as const;

  async connect(): Promise<{ connected: boolean; batteryPct?: number }> {
    throw new Error('Identium ID-SL15 official Bluetooth SDK / Android companion bridge is required.');
  }
  async disconnect(): Promise<void> {}
  async readTags(): Promise<RfidReadEvent[]> {
    throw new Error('Identium ID-SL15 is not connected.');
  }
}

export class IdentiumCx2000Adapter implements RfidReaderAdapter {
  readonly brand = 'Identium CX-2000';
  readonly band = '865-868 MHz' as const;

  async connect(): Promise<{ connected: boolean; batteryPct?: number }> {
    throw new Error('Identium CX-2000 official Android SDK bridge is required.');
  }
  async disconnect(): Promise<void> {}
  async readTags(): Promise<RfidReadEvent[]> {
    throw new Error('Identium CX-2000 is not connected.');
  }
}
