import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Camera,
  Image as ImageIcon,
  Sparkles,
  Loader2,
  Plus,
  Minus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  AlertCircle,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

function compressImage(file, maxDim = 1280, quality = 0.82) {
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
            resolve(new File([blob], 'product-photo.jpg', { type: 'image/jpeg' }));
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

const STOCK_PRESETS = [5, 10, 25, 50];
const BADGE_PRESETS = ['New Arrival', 'Bestseller', 'Gift Pick', 'Popular'];

export default function MobileQuickAddModal({
  isOpen,
  onClose,
  categories = [],
  onProductCreated,
  showToast,
}) {
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '');
  const [price, setPrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [stock, setStock] = useState(10);
  const [imageUrl, setImageUrl] = useState('');
  const [lastPhotoFile, setLastPhotoFile] = useState(null);
  const [description, setDescription] = useState('');
  const [badge, setBadge] = useState('New Arrival');
  const [showMore, setShowMore] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [aiFilling, setAiFilling] = useState(false);
  const [savingMode, setSavingMode] = useState(''); // '' | 'publish' | 'next'
  const [error, setError] = useState('');
  const [addedCount, setAddedCount] = useState(0);

  const bodyRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      if (!categoryId && categories[0]?.id) {
        setCategoryId(categories[0].id);
      }
      setError('');
    } else {
      setAddedCount(0);
    }
  }, [isOpen, categories, categoryId]);

  if (!isOpen) return null;

  const resetForNext = () => {
    setName('');
    setPrice('');
    setMrp('');
    setStock(10);
    setImageUrl('');
    setLastPhotoFile(null);
    setDescription('');
    setBadge('New Arrival');
    setShowMore(false);
    setError('');
    bodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePhotoSelected = async (e) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;

    setError('');
    setUploading(true);
    try {
      const compressed = await compressImage(rawFile);
      setLastPhotoFile(compressed);
      const fd = new FormData();
      fd.append('file', compressed);
      const token = localStorage.getItem('spb_admin_token') || '';
      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Photo upload failed');
      setImageUrl(data.url);
    } catch (err) {
      setError(err.message || 'Could not upload photo. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleAiAutoFill = async () => {
    if (!lastPhotoFile) {
      setError('Take or choose a product photo first to auto-fill details.');
      return;
    }
    setError('');
    setAiFilling(true);
    try {
      const fd = new FormData();
      fd.append('file', lastPhotoFile);
      const token = localStorage.getItem('spb_admin_token') || '';
      const res = await fetch('/api/admin/ai-scan-product', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI auto-fill unavailable');
      const s = data.suggestion || {};
      if (s.name) setName(s.name);
      if (s.categoryId) setCategoryId(s.categoryId);
      if (s.mrp) {
        setMrp(String(s.mrp));
        if (!price) setPrice(String(s.price || s.mrp));
      } else if (s.price) {
        setPrice(String(s.price));
      }
      if (s.description) setDescription(s.description);
      showToast?.('Details auto-filled from photo!');
    } catch (err) {
      setError(err.message || 'Could not auto-fill from photo. You can type the name manually.');
    } finally {
      setAiFilling(false);
    }
  };

  const handleSave = async (mode) => {
    setError('');
    const trimmedName = name.trim();
    const numPrice = Number(price);
    const numMrp = Number(mrp) || numPrice;
    const numStock = Math.max(0, parseInt(stock, 10) || 0);

    if (!trimmedName) {
      setError('Please enter the product name.');
      return;
    }
    if (!categoryId) {
      setError('Please pick a category.');
      return;
    }
    if (!numPrice || numPrice <= 0) {
      setError('Please enter a valid selling price (₹).');
      return;
    }
    if (!imageUrl) {
      setError('Please take a photo or choose one from your gallery.');
      return;
    }

    setSavingMode(mode);
    try {
      const payload = {
        name: trimmedName,
        categoryId,
        price: numPrice,
        mrp: Math.max(numMrp, numPrice),
        stock: numStock,
        image: imageUrl,
        imageAlt: trimmedName,
        images: [{ label: 'Front Photo', url: imageUrl, alt: trimmedName }],
        badge: badge.trim(),
        description:
          description.trim() ||
          `${trimmedName} — available at Satish Pustak Bhandar for quick pickup and local delivery.`,
        featured: false,
        active: true,
      };

      const res = await apiFetch('/api/admin/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      onProductCreated?.(res.product);
      setAddedCount((c) => c + 1);

      if (mode === 'next') {
        showToast?.(`"${trimmedName}" published! Ready for next item.`);
        resetForNext();
      } else {
        showToast?.(`"${trimmedName}" is now live in your store!`);
        onClose();
      }
    } catch (err) {
      setError(err.message || 'Could not save product. Please try again.');
    } finally {
      setSavingMode('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-[#FAF7F2] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-[#EAE2D6] bg-white px-4 py-3.5 sm:px-5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
                Snap &amp; Add Product
              </h2>
              {addedCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" />
                  {addedCount} added
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#6B7280]">
              Take a photo, enter price &amp; stock — live in 15 seconds
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick add"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FAF7F2] text-[#57534E] hover:bg-[#EFE8DC] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div ref={bodyRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: PHOTO */}
          <div className="rounded-2xl border border-[#EAE2D6] bg-white p-3.5 shadow-xs">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#D96B27]">
                1. Product Photo *
              </span>
              {imageUrl && (
                <span className="text-[11px] font-semibold text-emerald-700">Photo ready</span>
              )}
            </div>

            {imageUrl ? (
              <div className="space-y-2.5">
                <div className="relative overflow-hidden rounded-2xl border border-[#EFE8DC] bg-[#FAF7F2]">
                  <img
                    src={imageUrl}
                    alt="Product preview"
                    className="h-44 w-full object-contain bg-[#FAF7F2]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {lastPhotoFile && (
                    <button
                      type="button"
                      disabled={aiFilling}
                      onClick={handleAiAutoFill}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#D96B27] px-3 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#C15B1D] disabled:opacity-60 cursor-pointer"
                    >
                      {aiFilling ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      {aiFilling ? 'Reading photo...' : 'Auto-Fill Name & Price'}
                    </button>
                  )}
                  <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#E2D9CB] bg-[#FAF7F2] px-3.5 py-2.5 text-xs font-bold text-[#1E3A5F] hover:bg-[#EFE8DC]">
                    <Camera className="h-4 w-4" />
                    Retake
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePhotoSelected}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#D96B27]/50 bg-[#FFF8F2] px-3 py-5 text-center transition hover:bg-[#FFF1E6]">
                  {uploading ? (
                    <Loader2 className="h-7 w-7 animate-spin text-[#D96B27]" />
                  ) : (
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#D96B27] text-white shadow-sm">
                      <Camera className="h-5 w-5" />
                    </span>
                  )}
                  <span className="text-xs font-bold text-[#1E3A5F]">
                    {uploading ? 'Uploading...' : 'Take Photo'}
                  </span>
                  <span className="text-[10px] text-[#6B7280]">Opens camera directly</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={uploading}
                    onChange={handlePhotoSelected}
                    className="hidden"
                  />
                </label>

                <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#E2D9CB] bg-[#FAF7F2] px-3 py-5 text-center transition hover:bg-[#F3ECE1]">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1E3A5F] text-white shadow-sm">
                    <ImageIcon className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-bold text-[#1E3A5F]">From Gallery</span>
                  <span className="text-[10px] text-[#6B7280]">Pick saved photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploading}
                    onChange={handlePhotoSelected}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>

          {/* STEP 2: 4 SIMPLE FIELDS */}
          <div className="space-y-3.5 rounded-2xl border border-[#EAE2D6] bg-white p-3.5 shadow-xs">
            <div className="text-xs font-bold uppercase tracking-wider text-[#D96B27]">
              2. Basic Details
            </div>

            {/* Product Name */}
            <div>
              <label className="mb-1 block text-xs font-bold text-[#1E3A5F]">
                Product Name *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Classmate 172 Page Register"
                className="w-full rounded-xl border border-[#E2D9CB] bg-[#FAF7F2]/60 px-3.5 py-3 text-sm font-medium text-[#1F242D] focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Category Chips */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#1E3A5F]">
                Category *
              </label>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => {
                  const active = categoryId === cat.id;
                  return (
                    <button
                      type="button"
                      key={cat.id}
                      onClick={() => setCategoryId(cat.id)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white shadow-xs'
                          : 'border-[#E2D9CB] bg-[#FAF7F2] text-[#1E3A5F] hover:border-[#D96B27]'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Price & MRP */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#1E3A5F]">
                  Selling Price (₹) *
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="₹ 120"
                  className="w-full rounded-xl border border-[#E2D9CB] bg-[#FAF7F2]/60 px-3.5 py-3 text-base font-bold text-[#1E3A5F] focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#6B7280]">
                  MRP ₹ (Optional)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={mrp}
                  onChange={(e) => setMrp(e.target.value)}
                  placeholder="Same as price"
                  className="w-full rounded-xl border border-[#E2D9CB] bg-[#FAF7F2]/60 px-3.5 py-3 text-base font-semibold text-[#4B5563] focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {/* Stock Quantity */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#1E3A5F]">
                Stock Quantity
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-xl border border-[#E2D9CB] bg-[#FAF7F2]">
                  <button
                    type="button"
                    onClick={() => setStock((s) => Math.max(0, Number(s) - 1))}
                    aria-label="Decrease stock"
                    className="flex h-10 w-10 items-center justify-center text-[#1E3A5F] hover:text-[#D96B27] cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    value={stock}
                    onChange={(e) => setStock(Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="w-14 bg-transparent text-center text-sm font-bold text-[#1E3A5F] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setStock((s) => Number(s) + 1)}
                    aria-label="Increase stock"
                    className="flex h-10 w-10 items-center justify-center text-[#1E3A5F] hover:text-[#D96B27] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {STOCK_PRESETS.map((n) => (
                    <button
                      type="button"
                      key={n}
                      onClick={() => setStock(n)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-bold transition cursor-pointer ${
                        Number(stock) === n
                          ? 'border-[#D96B27] bg-[#FFF4EC] text-[#D96B27]'
                          : 'border-[#E2D9CB] bg-white text-[#57534E]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Optional Extra Details Accordion */}
          <div className="rounded-2xl border border-[#EAE2D6] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="flex w-full items-center justify-between px-3.5 py-3 text-xs font-bold text-[#57534E] hover:bg-[#FAF7F2] cursor-pointer"
            >
              <span>Add Description or Badge (Optional)</span>
              {showMore ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {showMore && (
              <div className="space-y-3 border-t border-[#EFE8DC] px-3.5 py-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Badge Tag
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {BADGE_PRESETS.map((b) => (
                      <button
                        type="button"
                        key={b}
                        onClick={() => setBadge(badge === b ? '' : b)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          badge === b
                            ? 'border-[#D96B27] bg-[#D96B27] text-white'
                            : 'border-[#E2D9CB] bg-[#FAF7F2] text-[#57534E]'
                        }`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Short Description
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional notes about size, pages, brand, etc."
                    className="w-full rounded-xl border border-[#E2D9CB] px-3 py-2 text-xs focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Bottom Publish Bar */}
        <div className="grid grid-cols-2 gap-2.5 border-t border-[#EAE2D6] bg-white px-4 py-3 sm:px-5">
          <button
            type="button"
            disabled={Boolean(savingMode) || uploading}
            onClick={() => handleSave('next')}
            className="flex items-center justify-center gap-1.5 rounded-full border-2 border-[#1E3A5F] bg-white px-3 py-3 text-xs sm:text-sm font-bold text-[#1E3A5F] transition hover:bg-[#FAF7F2] disabled:opacity-50 cursor-pointer"
          >
            {savingMode === 'next' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Save &amp; Add Next
          </button>

          <button
            type="button"
            disabled={Boolean(savingMode) || uploading}
            onClick={() => handleSave('publish')}
            className="flex items-center justify-center gap-1.5 rounded-full bg-[#D96B27] px-3 py-3 text-xs sm:text-sm font-bold text-white shadow-md transition hover:bg-[#C15B1D] disabled:opacity-50 cursor-pointer"
          >
            {savingMode === 'publish' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Publish Product
          </button>
        </div>
      </div>
    </div>
  );
}
