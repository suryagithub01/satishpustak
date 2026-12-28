import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Camera,
  ScanBarcode,
  Search,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  RotateCcw,
  Pencil,
  Plus,
  Sparkles,
} from 'lucide-react';
import { apiFetch, formatINR } from '../utils/api';

const SCANNER_REGION_ID = 'spb-barcode-camera-region';

function compressImageForUpload(file, maxDim = 1280, quality = 0.82) {
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(new File([blob], 'product-scan.jpg', { type: 'image/jpeg' }));
          } else {
            resolve(file);
          }
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

function playScanBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1150;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.11);
    setTimeout(() => ctx.close().catch(() => {}), 250);
  } catch {
    /* ignore audio errors */
  }
}

export default function BarcodeScannerModal({
  isOpen,
  onClose,
  onUseSuggestion,
  onEditExisting,
  showToast,
}) {
  const scannerRef = useRef(null);
  const busyScanRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [aiScanning, setAiScanning] = useState(false);
  const [importingImage, setImportingImage] = useState(false);
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupError, setLookupError] = useState('');

  const stopCamera = async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    setCameraActive(false);
    if (!instance) return;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
      await instance.clear();
    } catch {
      /* ignore stop errors */
    }
  };

  const runLookup = async (rawCode) => {
    const code = String(rawCode || '').trim();
    if (!code) return;
    setLookupError('');
    setLookupResult(null);
    setLookingUp(true);
    try {
      const data = await apiFetch(`/api/admin/barcode-lookup/${encodeURIComponent(code)}`);
      setLookupResult(data);
    } catch (err) {
      setLookupError(err.message || 'Could not look up barcode.');
    } finally {
      setLookingUp(false);
      busyScanRef.current = false;
    }
  };

  const startCamera = async () => {
    setCameraError('');
    setLookupError('');
    setLookupResult(null);
    await stopCamera();

    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      const formats = [
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.ITF,
        Html5QrcodeSupportedFormats.QR_CODE,
      ];
      const qr = new Html5Qrcode(SCANNER_REGION_ID, { formatsToSupport: formats, verbose: false });
      scannerRef.current = qr;
      busyScanRef.current = false;

      await qr.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: (vw, vh) => ({
            width: Math.min(280, Math.floor(vw * 0.82)),
            height: Math.min(140, Math.floor(vh * 0.45)),
          }),
        },
        async (decodedText) => {
          if (busyScanRef.current) return;
          busyScanRef.current = true;
          playScanBeep();
          navigator.vibrate?.(100);
          setManualCode(decodedText);
          await stopCamera();
          await runLookup(decodedText);
        },
        () => {}
      );
      setCameraActive(true);
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (/permission|NotAllowed/i.test(msg)) {
        setCameraError('Camera permission denied. Allow camera access or scan from a photo / enter the barcode below.');
      } else {
        setCameraError('Could not start rear camera on this device. You can scan from a photo or type the barcode below.');
      }
      await stopCamera();
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setLookupResult(null);
      setLookupError('');
      setCameraError('');
      setManualCode('');
      return;
    }
    const timer = setTimeout(() => {
      startCamera();
    }, 120);
    return () => {
      clearTimeout(timer);
      stopCamera();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handlePhotoFileScan = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError('');
    setLookupError('');
    await stopCamera();
    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      const qr = new Html5Qrcode(SCANNER_REGION_ID, { verbose: false });
      const decoded = await qr.scanFile(file, false);
      await qr.clear();
      playScanBeep();
      setManualCode(decoded);
      await runLookup(decoded);
    } catch {
      setLookupError('Could not detect a clear barcode in that photo. Try a sharper close-up or type the number manually.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAiPhotoAutoFill = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLookupError('');
    setAiScanning(true);
    await stopCamera();
    try {
      const uploadFile = await compressImageForUpload(file);
      const fd = new FormData();
      fd.append('image', uploadFile);
      const skuToAttach = lookupResult?.code || manualCode.trim();
      if (skuToAttach) fd.append('sku', skuToAttach);
      const res = await apiFetch('/api/admin/ai-scan-product', {
        method: 'POST',
        body: fd,
      });
      if (res?.suggestion) {
        showToast?.('AI extracted product details & saved photo!');
        onUseSuggestion(res.suggestion);
        onClose();
      }
    } catch (err) {
      setLookupError(err.message || 'AI photo scan failed. Check Gemini API Key in Settings.');
    } finally {
      setAiScanning(false);
      e.target.value = '';
    }
  };

  const handleProceedWithSuggestion = async () => {
    if (!lookupResult?.suggestion) return;
    let finalSuggestion = { ...lookupResult.suggestion };

    // Import remote cover image to permanent Vercel Blob / local storage so it never breaks
    if (finalSuggestion.image && /^https?:\/\//i.test(finalSuggestion.image)) {
      setImportingImage(true);
      try {
        const res = await apiFetch('/api/admin/import-image-url', {
          method: 'POST',
          body: JSON.stringify({ url: finalSuggestion.image }),
        });
        if (res?.url) {
          finalSuggestion.image = res.url;
        }
      } catch {
        // Keep fallback or blank if external cover fails
        showToast?.('Could not auto-download cover image — you can upload a photo manually.');
        finalSuggestion.image = '';
      } finally {
        setImportingImage(false);
      }
    }

    await stopCamera();
    onUseSuggestion(finalSuggestion);
    onClose();
  };

  const sourceLabel = {
    'google-books': 'Google Books',
    'open-library': 'Open Library',
    'open-products-facts': 'Open Products Facts',
    upcitemdb: 'UPC Database',
    'store-db': 'Your Store Catalog',
    manual: 'Manual Entry',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#EAE2D6] bg-[#FAF7F2] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#EAE2D6] bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E3A5F] text-white">
              <ScanBarcode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-[#1E3A5F]">
                Scan Product Barcode / ISBN
              </h3>
              <p className="text-xs text-[#6B7280]">
                Point camera at any book ISBN or stationery barcode
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-[#6B7280] hover:bg-[#F3EDE3] hover:text-[#1E3A5F]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Quick AI Photo-to-Product Banner (Best for Indian Stationery & Local Books) */}
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#D96B27]/35 bg-gradient-to-r from-[#FFF8F0] to-[#FAF7F2] px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#1E3A5F]">
                <Sparkles className="h-3.5 w-3.5 text-[#D96B27]" />
                AI Photo Auto-Fill (Works on Any Item)
              </div>
              <p className="mt-0.5 text-[11px] text-[#6B7280]">
                Snap product front photo — AI reads Name, MRP, Category &amp; Description automatically.
              </p>
            </div>
            <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[#D96B27] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#C15B1D]">
              {aiScanning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Scanning...
                </>
              ) : (
                <>
                  <Camera className="h-3.5 w-3.5" />
                  Snap Photo
                </>
              )}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={aiScanning}
                onChange={handleAiPhotoAutoFill}
                className="hidden"
              />
            </label>
          </div>

          {/* Camera Viewfinder */}
          {!lookupResult && (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-2xl border-2 border-[#1E3A5F]/20 bg-[#111827] min-h-[220px]">
                <div id={SCANNER_REGION_ID} className="w-full" />
                {!cameraActive && !cameraError && !lookingUp && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/80 text-xs">
                    <Loader2 className="h-6 w-6 animate-spin text-[#F4A261]" />
                    <span>Starting camera...</span>
                  </div>
                )}
              </div>

              {cameraError && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>{cameraError}</span>
                </div>
              )}

              {/* Action row: Restart Camera / Scan from Photo */}
              <div className="flex flex-wrap items-center gap-2">
                {!cameraActive && (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E3A5F] bg-white px-3.5 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                  >
                    <Camera className="h-4 w-4" />
                    Start Camera
                  </button>
                )}
                <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#E2D9CB] bg-white px-3.5 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#F5EFE6]">
                  <ImageIcon className="h-4 w-4 text-[#D96B27]" />
                  Scan from Photo
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoFileScan}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Manual Barcode / ISBN Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              stopCamera();
              runLookup(manualCode);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Or type ISBN / Barcode (e.g. 9780143442295)"
              className="flex-1 rounded-xl border border-[#E2D9CB] bg-white px-3.5 py-2.5 font-mono text-xs sm:text-sm focus:border-[#1E3A5F] focus:outline-none"
            />
            <button
              type="submit"
              disabled={lookingUp || !manualCode.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-50"
            >
              {lookingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Lookup
            </button>
          </form>

          {lookupError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {lookupError}
            </div>
          )}

          {/* Lookup Result Card */}
          {lookupResult && (
            <div className="rounded-2xl border border-[#EAE2D6] bg-white p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF7F2] px-2.5 py-1 font-mono text-[11px] font-bold text-[#1E3A5F] border border-[#EAE2D6]">
                  {lookupResult.code}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    lookupResult.existsInStore
                      ? 'bg-amber-100 text-amber-800'
                      : lookupResult.found
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {sourceLabel[lookupResult.source] || lookupResult.source}
                </span>
              </div>

              {lookupResult.existsInStore && lookupResult.product ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    {lookupResult.product.image && (
                      <img
                        src={lookupResult.product.image}
                        alt={lookupResult.product.name}
                        className="h-16 w-16 shrink-0 rounded-xl border border-[#EAE2D6] object-cover"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-amber-700">Already in Your Store!</div>
                      <div className="truncate text-sm font-bold text-[#1E3A5F]">
                        {lookupResult.product.name}
                      </div>
                      <div className="mt-0.5 text-xs text-[#6B7280]">
                        Price: <strong>{formatINR(lookupResult.product.price)}</strong> · Stock:{' '}
                        <strong>{lookupResult.product.stock}</strong>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onEditExisting(lookupResult.product);
                        onClose();
                      }}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1E3A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#162C49]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit Stock / Price
                    </button>
                    <button
                      type="button"
                      onClick={startCamera}
                      className="inline-flex items-center gap-1 rounded-full border border-[#E2D9CB] px-3.5 py-2.5 text-xs font-semibold text-[#4B5563] hover:bg-[#FAF7F2]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Scan Again
                    </button>
                  </div>
                </div>
              ) : lookupResult.found && lookupResult.suggestion ? (
                <div className="space-y-3">
                  <div className="flex gap-3">
                    {lookupResult.suggestion.image ? (
                      <img
                        src={lookupResult.suggestion.image}
                        alt={lookupResult.suggestion.name}
                        className="h-24 w-20 shrink-0 rounded-xl border border-[#EAE2D6] bg-[#FAF7F2] object-contain p-1"
                      />
                    ) : (
                      <div className="flex h-24 w-20 shrink-0 items-center justify-center rounded-xl border border-[#EAE2D6] bg-[#FAF7F2] text-[#9A9185]">
                        <ImageIcon className="h-6 w-6" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-xs font-bold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Product Details Found
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-[#1E3A5F] line-clamp-2">
                        {lookupResult.suggestion.name}
                      </div>
                      {lookupResult.suggestion.highlights?.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {lookupResult.suggestion.highlights.slice(0, 3).map((h, i) => (
                            <span
                              key={i}
                              className="rounded-md bg-[#FAF7F2] px-2 py-0.5 text-[10px] font-medium text-[#4B5563] border border-[#EAE2D6]"
                            >
                              {h}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={importingImage}
                      onClick={handleProceedWithSuggestion}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1E3A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#162C49] disabled:opacity-60"
                    >
                      {importingImage ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Importing Cover Image...
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          Use Details &amp; Add Product
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={startCamera}
                      className="inline-flex items-center gap-1 rounded-full border border-[#E2D9CB] px-3.5 py-2.5 text-xs font-semibold text-[#4B5563] hover:bg-[#FAF7F2]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Rescan
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs text-[#4B5563]">
                    <strong>Barcode captured!</strong> Free online databases don&rsquo;t list most
                    Indian stationery / local items, but you can <strong>add it to your product listing right now</strong> with this barcode saved as SKU and upload a photo.
                  </div>
                  <div className="flex flex-col gap-2">
                    <label className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#1E3A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#162C49]">
                      {aiScanning ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          AI Reading Product Photo...
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5 text-[#F4A261]" />
                          Snap Product Front (AI Auto-Fill + SKU)
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={aiScanning}
                        onChange={handleAiPhotoAutoFill}
                        className="hidden"
                      />
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleProceedWithSuggestion}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#D96B27] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#C15B1D]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Manually (SKU Ready)
                      </button>
                      <button
                        type="button"
                        onClick={startCamera}
                        className="inline-flex items-center gap-1 rounded-full border border-[#E2D9CB] px-3.5 py-2.5 text-xs font-semibold text-[#4B5563] hover:bg-[#FAF7F2]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Rescan
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
