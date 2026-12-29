'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Radio, Plus } from 'lucide-react';

interface ProductOption {
  id: string;
  name: string;
  sku: string;
}

interface RfidDeviceDto {
  id: string;
  name: string;
  brand: string;
  connection: string;
  band: string;
  status: string;
}

interface RfidTagDto {
  id: string;
  productId: string;
  epc: string;
  serialNumber: string | null;
  status: string;
}

export default function RfidManagementSection({
  shopId,
  products,
  canManage,
}: {
  shopId: string;
  products: ProductOption[];
  canManage: boolean;
}) {
  const [devices, setDevices] = useState<RfidDeviceDto[]>([]);
  const [tags, setTags] = useState<RfidTagDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [devName, setDevName] = useState('');
  const [devBrand, setDevBrand] = useState('');
  const [devConn, setDevConn] = useState<'BLUETOOTH' | 'USB'>('BLUETOOTH');
  const [deviceStatusMsg, setDeviceStatusMsg] = useState('');

  async function handleDiscoverHardware(type: 'BLUETOOTH' | 'USB') {
    setError('');
    setDeviceStatusMsg('');
    if (type === 'BLUETOOTH') {
      const nav = navigator as Navigator & { bluetooth?: { requestDevice: (opts: unknown) => Promise<{ name?: string }> } };
      if (!nav.bluetooth) {
        setError('Web Bluetooth is not supported in this browser, or Identium ID-SL15 requires the Android companion bridge.');
        return;
      }
      try {
        const dev = await nav.bluetooth.requestDevice({ acceptAllDevices: true });
        setDeviceStatusMsg(`Discovered Bluetooth device: ${dev.name || 'Unnamed Reader'}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Bluetooth discovery cancelled or failed.');
      }
    } else {
      const nav = navigator as Navigator & { usb?: { requestDevice: (opts: unknown) => Promise<{ productName?: string }> } };
      if (!nav.usb) {
        setError('WebUSB is not supported in this browser.');
        return;
      }
      try {
        const dev = await nav.usb.requestDevice({ filters: [] });
        setDeviceStatusMsg(`Discovered USB device: ${dev.productName || 'USB Reader'}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'USB discovery cancelled or failed.');
      }
    }
  }

  const [tagProductId, setTagProductId] = useState('');
  const [tagEpc, setTagEpc] = useState('');
  const [tagSerial, setTagSerial] = useState('');

  const loadRfid = useCallback(async () => {
    try {
      const res = await fetch('/api/rfid/tags', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setDevices(d.devices ?? []);
        setTags(d.tags ?? []);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    loadRfid();
  }, [shopId, loadRfid]);

  async function handleAddDevice(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/rfid/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: devName, brand: devBrand, connection: devConn }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || 'Failed to register RFID device');
        return;
      }
      setNotice(`Registered RFID reader "${devName}".`);
      setDevName('');
      setDevBrand('');
      await loadRfid();
    } finally {
      setBusy(false);
    }
  }

  async function handleAddTag(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/rfid/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: tagProductId,
          epc: tagEpc,
          serialNumber: tagSerial || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || 'Failed to register RFID tag');
        return;
      }
      setNotice(`Mapped EPC ${tagEpc.toUpperCase()} to product.`);
      setTagEpc('');
      setTagSerial('');
      await loadRfid();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 text-xs">
      <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200">
        <p className="font-bold flex items-center gap-1.5">
          <Radio className="w-4 h-4" /> UHF RFID Hardware Status (EPC Gen2 / ISO 18000-63 • 865–868 MHz)
        </p>
        <p className="mt-1">
          Standard mobile cameras cannot read UHF RFID tags. Register compatible Bluetooth/USB UHF readers and physical EPC tags below; live bulk scanning requires physical RFID reader pairing.
        </p>
      </div>

      {error && <div className="p-2.5 rounded bg-red-50 text-red-700 font-semibold">{error}</div>}
      {notice && <div className="p-2.5 rounded bg-emerald-50 text-emerald-800 font-semibold">{notice}</div>}

      {canManage && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleAddDevice} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2">
            <h3 className="font-bold">Register UHF RFID Reader</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input required placeholder="Reader Name" value={devName} onChange={(e) => setDevName(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-900" />
              <input required placeholder="Brand (e.g. Zebra)" value={devBrand} onChange={(e) => setDevBrand(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-900" />
              <select value={devConn} onChange={(e) => setDevConn(e.target.value as 'BLUETOOTH' | 'USB')} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-900">
                <option value="BLUETOOTH">Bluetooth</option>
                <option value="USB">USB</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold inline-flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Register Reader
              </button>
              <button type="button" onClick={() => handleDiscoverHardware('BLUETOOTH')} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-semibold">
                Discover Bluetooth
              </button>
              <button type="button" onClick={() => handleDiscoverHardware('USB')} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-semibold">
                Discover USB
              </button>
            </div>
            {deviceStatusMsg && <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">{deviceStatusMsg}</p>}
          </form>

          <form onSubmit={handleAddTag} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2">
            <h3 className="font-bold">Register &amp; Map RFID EPC Tag</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select required value={tagProductId} onChange={(e) => setTagProductId(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-900">
                <option value="">Select Product...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                ))}
              </select>
              <input required placeholder="Unique EPC (Hex)" value={tagEpc} onChange={(e) => setTagEpc(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-900 font-mono uppercase" />
              <input placeholder="Serial (Optional)" value={tagSerial} onChange={(e) => setTagSerial(e.target.value)} className="border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 bg-white dark:bg-slate-900" />
            </div>
            <button type="submit" disabled={busy} className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold inline-flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Register EPC Tag
            </button>
          </form>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <h3 className="font-bold">Registered Readers ({devices.length})</h3>
          {devices.length === 0 ? (
            <p className="text-slate-500">No RFID readers registered yet.</p>
          ) : (
            devices.map((d) => (
              <div key={d.id} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-semibold">{d.name} ({d.brand})</span>
                <span className="font-mono text-[11px]">{d.connection} • {d.band} • {d.status}</span>
              </div>
            ))
          )}
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <h3 className="font-bold">Mapped EPC Tags ({tags.length})</h3>
          {tags.length === 0 ? (
            <p className="text-slate-500">No RFID tags mapped yet.</p>
          ) : (
            tags.map((t) => (
              <div key={t.id} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-mono font-semibold">{t.epc}</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{t.status}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
