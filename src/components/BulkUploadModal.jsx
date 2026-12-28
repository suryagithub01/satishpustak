import React, { useMemo, useState } from 'react';
import {
  X,
  Upload,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, formatINR } from '../utils/api';

const HEADER_ALIASES = {
  name: 'name',
  'product name': 'name',
  'product title': 'name',
  title: 'name',
  item: 'name',
  'item name': 'name',
  sku: 'sku',
  'item code': 'sku',
  'product code': 'sku',
  code: 'sku',
  barcode: 'sku',
  isbn: 'sku',
  category: 'category',
  'category name': 'category',
  'category id': 'category',
  categoryid: 'category',
  price: 'price',
  'selling price': 'price',
  'sale price': 'price',
  'offer price': 'price',
  'our price': 'price',
  rate: 'price',
  mrp: 'mrp',
  'list price': 'mrp',
  'original price': 'mrp',
  stock: 'stock',
  qty: 'stock',
  quantity: 'stock',
  'stock qty': 'stock',
  'available stock': 'stock',
  badge: 'badge',
  tag: 'badge',
  featured: 'featured',
  active: 'active',
  description: 'description',
  desc: 'description',
  highlights: 'highlights',
  specs: 'highlights',
  features: 'highlights',
  image: 'image',
  'image url': 'image',
  imageurl: 'image',
  'photo url': 'image',
  photo: 'image',
  img: 'image',
};

function cleanHeaderKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, '') // strip "(₹)", "(INR)", "(optional)"
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumeric(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
  const cleaned = String(val ?? '')
    .replace(/[₹,]/g, '')
    .replace(/\b(rs\.?|inr)\b/gi, '')
    .trim();
  if (!cleaned) return NaN;
  return Number(cleaned);
}

function parseCsvText(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => String(cell || '').trim() !== ''));
}

function normalizeRows(rawObjects) {
  return rawObjects
    .map((obj, idx) => {
      const normalized = { __rowNum: idx + 2 };
      Object.entries(obj || {}).forEach(([k, v]) => {
        const key = HEADER_ALIASES[cleanHeaderKey(k)];
        if (key) normalized[key] = typeof v === 'string' ? v.trim() : v;
      });
      return normalized;
    })
    .filter((r) => r.name || r.sku || r.price || r.category);
}

function stripExt(filename) {
  return String(filename || '')
    .replace(/\.[^.]+$/, '')
    .trim()
    .toLowerCase();
}

export default function BulkUploadModal({
  isOpen,
  onClose,
  categories,
  existingProducts,
  onImported,
  showToast,
}) {
  const [fileName, setFileName] = useState('');
  const [rawRows, setRawRows] = useState([]);
  const [photoFiles, setPhotoFiles] = useState([]); // File[]
  const [mode, setMode] = useState('upsert'); // 'upsert' | 'skip-duplicates' | 'create-only'
  const [autoCreateCategories, setAutoCreateCategories] = useState(true);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [result, setResult] = useState(null);
  const [parseError, setParseError] = useState('');

  const existingSkuSet = useMemo(() => {
    const s = new Set();
    (existingProducts || []).forEach((p) => {
      const k = String(p.sku || '').trim().toLowerCase();
      if (k) s.add(k);
    });
    return s;
  }, [existingProducts]);

  const photoMap = useMemo(() => {
    const byStem = new Map();
    const byFull = new Map();
    photoFiles.forEach((f) => {
      byFull.set(f.name.trim().toLowerCase(), f);
      byStem.set(stripExt(f.name), f);
    });
    return { byStem, byFull };
  }, [photoFiles]);

  const resolveCategory = (raw) => {
    const key = String(raw || '').trim().toLowerCase();
    if (!key) return null;
    return (
      (categories || []).find(
        (c) =>
          String(c.id).toLowerCase() === key ||
          String(c.slug || '').toLowerCase() === key ||
          String(c.name || '').toLowerCase() === key
      ) || null
    );
  };

  const analyzedRows = useMemo(() => {
    return rawRows.map((row) => {
      const name = String(row.name || '').trim();
      const sku = String(row.sku || '').trim();
      const rawCatName = String(row.category || '').trim();
      const cat = resolveCategory(rawCatName);
      const rawPrice = parseNumeric(row.price);
      const rawMrp = parseNumeric(row.mrp);
      const price = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : rawMrp;
      const mrp = Number.isFinite(rawMrp) && rawMrp > 0 ? rawMrp : price;
      const parsedStock = parseNumeric(row.stock);
      const stock = Number.isFinite(parsedStock) ? Math.max(0, Math.round(parsedStock)) : 0;

      let error = '';
      if (!name) error = 'Missing product name';
      else if (!cat && (!autoCreateCategories || !rawCatName)) {
        error = rawCatName ? `Unknown category "${rawCatName}"` : 'Missing category';
      } else if (!Number.isFinite(price) || price <= 0) {
        error = 'Price must be > 0';
      }

      const skuKey = sku.toLowerCase();
      const isDuplicate = Boolean(skuKey && existingSkuSet.has(skuKey));

      // Match optional local photo by image filename or SKU stem
      const imgCell = String(row.image || '').trim();
      let matchedPhoto = null;
      if (imgCell && photoMap.byFull.has(imgCell.toLowerCase())) {
        matchedPhoto = photoMap.byFull.get(imgCell.toLowerCase());
      } else if (skuKey && photoMap.byStem.has(skuKey)) {
        matchedPhoto = photoMap.byStem.get(skuKey);
      }

      let action = 'new';
      if (error) action = 'error';
      else if (isDuplicate && mode === 'upsert') action = 'update';
      else if (isDuplicate && mode === 'skip-duplicates') action = 'skip';

      return {
        ...row,
        name,
        sku,
        rawCatName,
        categoryObj: cat,
        willCreateCategory: !cat && Boolean(autoCreateCategories && rawCatName),
        price,
        mrp,
        stock,
        error,
        action,
        matchedPhoto,
      };
    });
  }, [rawRows, categories, existingSkuSet, photoMap, mode, autoCreateCategories]);

  const stats = useMemo(() => {
    let validNew = 0;
    let validUpdate = 0;
    let willSkip = 0;
    let invalid = 0;
    let photosMatched = 0;
    analyzedRows.forEach((r) => {
      if (r.action === 'new') validNew++;
      else if (r.action === 'update') validUpdate++;
      else if (r.action === 'skip') willSkip++;
      else invalid++;
      if (r.matchedPhoto && !r.error) photosMatched++;
    });
    return { total: analyzedRows.length, validNew, validUpdate, willSkip, invalid, photosMatched };
  }, [analyzedRows]);

  if (!isOpen) return null;

  const handleDownloadTemplate = () => {
    const cat1 = categories?.[0]?.name || 'Notebooks & Registers';
    const cat2 = categories?.[1]?.name || 'Pens & Writing';
    const headers = [
      'name',
      'sku',
      'category',
      'price',
      'mrp',
      'stock',
      'badge',
      'featured',
      'active',
      'description',
      'highlights',
      'image',
    ];
    const sample1 = [
      'Classmate 6-Subject Spiral Notebook (300 Pages)',
      'SPB-NB-101',
      cat1,
      '180',
      '220',
      '45',
      'Bestseller',
      'true',
      'true',
      'Smooth 70 GSM pages with wire-o binding for school and college notes.',
      '300 Pages | 70 GSM Paper | Wire-O Binding',
      '',
    ];
    const sample2 = [
      'Pilot V5 Hi-Tecpoint Liquid Ink Pen (Pack of 3)',
      'SPB-PN-205',
      cat2,
      '210',
      '240',
      '60',
      'New',
      'false',
      'true',
      'Precision 0.5mm needle tip rollerball pens with vivid blue ink.',
      '0.5mm Tip | Pack of 3 | Smooth Ink Flow',
      '',
    ];
    const escapeCell = (v) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv =
      '\uFEFF' +
      [headers, sample1, sample2].map((r) => r.map(escapeCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'satish-pustak-bulk-template.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast?.('Sample CSV template downloaded!');
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError('');
    setResult(null);
    setParsing(true);
    setFileName(file.name);

    try {
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (ext === 'csv') {
        const text = await file.text();
        const matrix = parseCsvText(text);
        if (matrix.length < 2) {
          throw new Error('CSV must have a header row and at least 1 product row.');
        }
        const headers = matrix[0];
        const objs = matrix.slice(1).map((cells) => {
          const obj = {};
          headers.forEach((h, i) => {
            obj[h] = cells[i] ?? '';
          });
          return obj;
        });
        setRawRows(normalizeRows(objs));
      } else if (ext === 'xlsx' || ext === 'xls') {
        const XLSX = await import('xlsx');
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) throw new Error('Excel file has no sheets.');
        const objs = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
        if (objs.length === 0) throw new Error('Excel sheet has no product rows.');
        setRawRows(normalizeRows(objs));
      } else {
        throw new Error('Unsupported file type. Please upload a .csv, .xlsx, or .xls file.');
      }
    } catch (err) {
      setRawRows([]);
      setParseError(err.message || 'Could not read file.');
    } finally {
      setParsing(false);
      e.target.value = '';
    }
  };

  const handlePhotoFilesChange = (e) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    setPhotoFiles((prev) => {
      const map = new Map(prev.map((f) => [f.name.toLowerCase(), f]));
      files.forEach((f) => map.set(f.name.toLowerCase(), f));
      return Array.from(map.values());
    });
    e.target.value = '';
  };

  const handleImport = async () => {
    const actionable = analyzedRows.filter((r) => r.action === 'new' || r.action === 'update');
    if (actionable.length === 0) {
      showToast?.('No valid rows to import.');
      return;
    }

    setImporting(true);
    setResult(null);

    try {
      // Step 1: Upload any matched local photos in small batches of 3
      const uniquePhotos = new Map();
      actionable.forEach((r) => {
        if (r.matchedPhoto) uniquePhotos.set(r.matchedPhoto.name.toLowerCase(), r.matchedPhoto);
      });
      const photoList = Array.from(uniquePhotos.values());
      const uploadedUrlByName = new Map();

      for (let i = 0; i < photoList.length; i += 3) {
        const batch = photoList.slice(i, i + 3);
        setProgressText(`Uploading photos ${Math.min(i + batch.length, photoList.length)} / ${photoList.length}...`);
        await Promise.all(
          batch.map(async (file) => {
            const fd = new FormData();
            fd.append('image', file);
            const data = await apiFetch('/api/admin/upload', { method: 'POST', body: fd });
            if (data?.url) uploadedUrlByName.set(file.name.toLowerCase(), data.url);
          })
        );
      }

      // Step 2: Build payload and send in chunks of 200 rows
      const payloadRows = actionable.map((r) => {
        const uploadedUrl = r.matchedPhoto ? uploadedUrlByName.get(r.matchedPhoto.name.toLowerCase()) : null;
        const rawImage = String(r.image || '').trim();
        const isUrlOrPath = /^https?:\/\/|^\//i.test(rawImage);
        return {
          __rowNum: r.__rowNum,
          name: r.name,
          sku: r.sku,
          categoryId: r.categoryObj?.id || '',
          category: r.rawCatName || '',
          price: r.price,
          mrp: r.mrp,
          stock: r.stock,
          badge: r.badge || '',
          featured: r.featured,
          active: r.active,
          description: r.description || '',
          highlights: r.highlights || '',
          image: uploadedUrl || (isUrlOrPath ? rawImage : ''),
        };
      });

      const totals = { created: 0, updated: 0, skipped: stats.invalid + stats.willSkip, errors: [] };
      const CHUNK_SIZE = 200;
      for (let i = 0; i < payloadRows.length; i += CHUNK_SIZE) {
        const chunk = payloadRows.slice(i, i + CHUNK_SIZE);
        setProgressText(`Importing products ${Math.min(i + chunk.length, payloadRows.length)} / ${payloadRows.length}...`);
        const res = await apiFetch('/api/admin/products/bulk', {
          method: 'POST',
          body: JSON.stringify({ products: chunk, mode, autoCreateCategories }),
        });
        totals.created += res.created || 0;
        totals.updated += res.updated || 0;
        totals.skipped += res.skipped || 0;
        if (Array.isArray(res.errors)) totals.errors.push(...res.errors);
      }

      setResult(totals);
      showToast?.(`Bulk import complete: ${totals.created} created, ${totals.updated} updated!`);
      await onImported?.();
    } catch (err) {
      setParseError(err.message || 'Bulk import failed.');
    } finally {
      setImporting(false);
      setProgressText('');
    }
  };

  const resetAll = () => {
    setFileName('');
    setRawRows([]);
    setPhotoFiles([]);
    setResult(null);
    setParseError('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5 backdrop-blur-xs">
      <div className="relative flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#EAE2D6] bg-[#FAF7F2] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#EAE2D6] bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E3A5F] text-white">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-serif text-lg font-bold text-[#1E3A5F]">Bulk Product Upload</h3>
              <p className="text-xs text-[#6B7280]">
                Upload Excel (.xlsx) or CSV sheet + optional SKU-named product photos
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="rounded-full p-2 text-[#6B7280] hover:bg-[#F3EDE3] hover:text-[#1E3A5F]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Step 1: Template + File Upload + Optional Photo Drop */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {/* Download Template */}
            <div className="flex flex-col justify-between rounded-xl border border-[#EAE2D6] bg-white p-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#B45309]">Step 1</div>
                <div className="mt-1 text-sm font-bold text-[#1E3A5F]">Download Template</div>
                <p className="mt-1 text-xs text-[#6B7280]">
                  Pre-filled with your store categories &amp; example rows. Open in Excel or Google Sheets.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#1E3A5F] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Download Sample CSV
              </button>
            </div>

            {/* Upload CSV / Excel */}
            <label className="flex cursor-pointer flex-col justify-between rounded-xl border-2 border-dashed border-[#C7B9A5] bg-white p-4 transition hover:border-[#1E3A5F] hover:bg-[#FAF7F2]">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#B45309]">Step 2</div>
                <div className="mt-1 text-sm font-bold text-[#1E3A5F]">
                  {fileName ? fileName : 'Upload CSV / Excel'}
                </div>
                <p className="mt-1 text-xs text-[#6B7280]">
                  Supports <code className="font-mono">.csv</code>, <code className="font-mono">.xlsx</code>, <code className="font-mono">.xls</code>
                </p>
              </div>
              <div className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white">
                {parsing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {fileName ? 'Choose Another File' : 'Select Sheet File'}
              </div>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleFileChange}
                className="hidden"
                disabled={importing}
              />
            </label>

            {/* Optional Bulk Photos */}
            <label className="flex cursor-pointer flex-col justify-between rounded-xl border-2 border-dashed border-[#D6C9B8] bg-white p-4 transition hover:border-[#B45309] hover:bg-[#FAF7F2]">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">Optional</div>
                <div className="mt-1 text-sm font-bold text-[#1E3A5F]">
                  Bulk Product Photos ({photoFiles.length})
                </div>
                <p className="mt-1 text-xs text-[#6B7280]">
                  Name photos by SKU (e.g. <code className="font-mono">SPB-NB-101.jpg</code>) to auto-match rows.
                </p>
              </div>
              <div className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#EAE2D6] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#1E3A5F]">
                <ImageIcon className="h-3.5 w-3.5 text-[#B45309]" />
                {photoFiles.length > 0 ? 'Add More Photos' : 'Select Photos'}
              </div>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handlePhotoFilesChange}
                className="hidden"
                disabled={importing}
              />
            </label>
          </div>

          {/* Valid Categories Hint */}
          <div className="rounded-xl border border-[#EAE2D6] bg-white px-4 py-2.5 text-xs text-[#57534E]">
            <span className="font-semibold text-[#1E3A5F]">Accepted Categories: </span>
            {(categories || []).map((c) => c.name).join(' • ')}
          </div>

          {/* Parse / Upload Error */}
          {parseError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Import Result Banner */}
          {result && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
              <div className="flex items-center gap-2 text-sm font-bold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Bulk Import Finished
              </div>
              <div className="mt-2 flex flex-wrap gap-3 font-semibold">
                <span>Created: {result.created}</span>
                <span>Updated: {result.updated}</span>
                <span>Skipped: {result.skipped}</span>
              </div>
              {result.errors?.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-red-700">
                  {result.errors.slice(0, 5).map((e, i) => (
                    <li key={i}>
                      Row {e.row}: {e.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Preview & Duplicate Strategy */}
          {analyzedRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className="rounded-full bg-white border border-[#EAE2D6] px-2.5 py-1 text-[#1E3A5F]">
                    Total: {stats.total}
                  </span>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-emerald-800">
                    New: {stats.validNew}
                  </span>
                  <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-amber-800">
                    Updates: {stats.validUpdate}
                  </span>
                  {stats.invalid > 0 && (
                    <span className="rounded-full bg-red-50 border border-red-200 px-2.5 py-1 text-red-700">
                      Errors: {stats.invalid}
                    </span>
                  )}
                  {stats.photosMatched > 0 && (
                    <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-1 text-blue-800">
                      Photos Matched: {stats.photosMatched}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#1E3A5F]">
                    <input
                      type="checkbox"
                      checked={autoCreateCategories}
                      onChange={(e) => setAutoCreateCategories(e.target.checked)}
                      disabled={importing}
                    />
                    Auto-create missing categories
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-[#57534E]">If SKU exists:</label>
                    <select
                      value={mode}
                      onChange={(e) => setMode(e.target.value)}
                      disabled={importing}
                      className="rounded-lg border border-[#EAE2D6] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E3A5F]"
                    >
                      <option value="upsert">Update price/stock (Recommended)</option>
                      <option value="skip-duplicates">Skip duplicate SKU</option>
                      <option value="create-only">Always create new</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="max-h-64 overflow-auto rounded-xl border border-[#EAE2D6] bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-[#EFE8DC] bg-[#FAF7F2] text-[11px] font-semibold uppercase text-[#6B7280]">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Price / MRP</th>
                      <th className="px-3 py-2">Stock</th>
                      <th className="px-3 py-2">Photo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3EDE3]">
                    {analyzedRows.slice(0, 100).map((r, i) => (
                      <tr key={i} className={r.error ? 'bg-red-50/60' : ''}>
                        <td className="px-3 py-2 font-mono text-[#6B7280]">{r.__rowNum}</td>
                        <td className="px-3 py-2">
                          {r.action === 'new' && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              New
                            </span>
                          )}
                          {r.action === 'update' && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Update
                            </span>
                          )}
                          {r.action === 'skip' && (
                            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-600">
                              Skip
                            </span>
                          )}
                          {r.action === 'error' && (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700" title={r.error}>
                              {r.error}
                            </span>
                          )}
                        </td>
                        <td className="max-w-[180px] truncate px-3 py-2 font-semibold text-[#1E3A5F]">
                          {r.name || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-[#57534E]">{r.sku || 'Auto'}</td>
                        <td className="px-3 py-2 text-[#57534E]">
                          {r.categoryObj?.name || r.category || '—'}
                          {r.willCreateCategory && (
                            <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-bold text-blue-700">
                              + New Cat
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-semibold">
                          {Number.isFinite(r.price) && r.price > 0 ? (
                            <>
                              {formatINR(r.price)}
                              {r.mrp > r.price && (
                                <span className="ml-1 text-[10px] text-[#9CA3AF] line-through">
                                  {formatINR(r.mrp)}
                                </span>
                              )}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2">{r.stock}</td>
                        <td className="px-3 py-2">
                          {r.matchedPhoto ? (
                            <span className="text-[11px] font-semibold text-blue-700">Matched</span>
                          ) : r.image ? (
                            <span className="text-[11px] text-emerald-700">URL</span>
                          ) : (
                            <span className="text-[11px] text-[#9CA3AF]">Default</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {analyzedRows.length > 100 && (
                  <div className="border-t border-[#EFE8DC] bg-[#FAF7F2] px-3 py-2 text-center text-[11px] text-[#6B7280]">
                    Showing first 100 of {analyzedRows.length} rows. All valid rows will be imported.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE2D6] bg-white px-5 py-3.5">
          <div className="text-xs text-[#6B7280]">
            {progressText ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1E3A5F]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {progressText}
              </span>
            ) : rawRows.length > 0 ? (
              <button
                type="button"
                onClick={resetAll}
                disabled={importing}
                className="inline-flex items-center gap-1 font-semibold text-[#6B7280] hover:text-[#1E3A5F]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Clear &amp; Start Over
              </button>
            ) : (
              'Ready for CSV or Excel upload'
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={importing}
              className="rounded-full border border-[#EAE2D6] bg-white px-4 py-2 text-xs font-semibold text-[#57534E] hover:bg-[#FAF7F2]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={importing || stats.validNew + stats.validUpdate === 0}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1E3A5F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-45"
            >
              {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Import {stats.validNew + stats.validUpdate} Products
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
