'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

const SUPPORTED_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] as const;

export default function BarcodeScannerModal({
  open,
  title = 'Scan Product Barcode',
  onClose,
  onDetected,
}: {
  open: boolean;
  title?: string;
  onClose: () => void;
  onDetected: (barcode: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    async function startCamera() {
      setCameraError('');
      const hasDetector = typeof window !== 'undefined' && 'BarcodeDetector' in window;
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access is not available in this browser. Use manual entry below.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        if (!hasDetector) {
          setCameraError('Live barcode detection is not supported in this browser. Enter barcode manually below.');
          return;
        }
        const DetectorCtor = (window as unknown as {
          BarcodeDetector: new (opts: { formats: readonly string[] }) => {
            detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
          };
        }).BarcodeDetector;
        const detector = new DetectorCtor({ formats: SUPPORTED_FORMATS });
        timer = setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const results = await detector.detect(videoRef.current);
            const code = results[0]?.rawValue?.trim();
            if (code) {
              onDetected(code);
              onClose();
            }
          } catch {
            // ignore transient frame decode errors
          }
        }, 350);
      } catch {
        setCameraError('Unable to access camera. Check permissions or use manual entry below.');
      }
    }

    startCamera();
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, onClose, onDetected]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Supports EAN-13, EAN-8, UPC-A, UPC-E, and Code 128.
        </p>

        <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-video flex items-center justify-center">
          <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
        </div>

        {cameraError && (
          <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg p-2">
            {cameraError}
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const code = manualCode.trim();
            if (!code) return;
            onDetected(code);
            setManualCode('');
            onClose();
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Manual barcode entry..."
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono"
          />
          <button
            type="submit"
            className="px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
          >
            Use Code
          </button>
        </form>
      </div>
    </div>
  );
}
