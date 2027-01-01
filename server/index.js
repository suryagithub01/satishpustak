import express from 'express';
import cors from 'cors';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import * as webpushModule from 'web-push';
const webpush = webpushModule.default || webpushModule;
import { loadDB, saveDB, savePublicFile, hashPassword, verifyPassword, createSeedData } from './db.js';
import { sendOrderConfirmationEmail, sendPromoEmail, sendActivityEmail } from './mailer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const UPLOADS_DIR = process.env.VERCEL ? '/tmp/spb-uploads' : path.join(__dirname, 'uploads');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const SERVER_BUILD_ID = String(
  process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || `local-${Date.now()}`
).slice(0, 24);

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const app = express();
app.disable('x-powered-by');
const PORT = process.env.PORT || 5050;

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (
        origin === 'https://satish-pustak1.vercel.app' ||
        /^https:\/\/satish-pustak1-[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
        /^http:\/\/localhost:\d+$/i.test(origin) ||
        /^http:\/\/127\.0\.0\.1:\d+$/i.test(origin) ||
        ALLOWED_ORIGINS.includes(origin)
      ) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);

app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://*.public.blob.vercel-storage.com https://*.openstreetmap.org https://www.google-analytics.com https://www.googletagmanager.com; frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://www.openstreetmap.org https://maps.google.com https://www.google.com; connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com https://checkout.razorpay.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com;"
  );
  next();
});

// Sliding-window in-memory rate limiter (per IP + optional key)
const rateLimitBuckets = new Map();
function createRateLimiter({ windowMs, max, keyPrefix, keyFn }) {
  return (req, res, next) => {
    const now = Date.now();
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const extra = keyFn ? String(keyFn(req) || '') : '';
    const key = `${keyPrefix}:${ip}${extra ? `:${extra}` : ''}`;

    // Periodic cleanup when map grows large
    if (rateLimitBuckets.size > 5000) {
      for (const [k, stamps] of rateLimitBuckets.entries()) {
        const fresh = stamps.filter((t) => now - t < windowMs);
        if (fresh.length === 0) rateLimitBuckets.delete(k);
        else rateLimitBuckets.set(k, fresh);
      }
    }

    const recent = (rateLimitBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      const retrySec = Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        error: `Too many requests. Please wait ${retrySec}s and try again.`,
      });
    }
    recent.push(now);
    rateLimitBuckets.set(key, recent);
    next();
  };
}

const loginRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'login',
});
const adminLoginRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 8,
  keyPrefix: 'admin-login',
});
const otpRequestRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyPrefix: 'otp-req',
});
const otpVerifyRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'otp-verify',
});
const trackRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  keyPrefix: 'track',
});
const quoteRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyPrefix: 'quote',
});
const orderRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  keyPrefix: 'order',
});
const pwaRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 30,
  keyPrefix: 'pwa',
});
app.use(express.json({ limit: '5mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

// Ensure real-time fresh API data (never stale CDN/browser cache)
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Verify actual file magic bytes so spoofed MIME types or SVG/HTML payloads are rejected
function detectVerifiedImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

// Memory storage so uploaded images go straight to permanent Vercel Blob (or local disk)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (ALLOWED_IMAGE_MIMES.has(mime)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, and WebP images are allowed'));
    }
  },
});

// HMAC token auth with tokenVersion revocation for Admin & Customers
function signToken(username, secret, role = 'admin', userId = null, tokenVersion = 1, ttlDays = 7) {
  const safeTtlDays = Math.min(30, Math.max(1, Number(ttlDays) || 7));
  const payload = Buffer.from(
    JSON.stringify({
      u: username,
      role,
      userId,
      tv: Number(tokenVersion) || 1,
      exp: Date.now() + safeTtlDays * 24 * 60 * 60 * 1000,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token, secret) {
  try {
    if (!token || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

async function requireAdmin(req, res, next) {
  try {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const db = await loadDB();
    const decoded = verifyToken(token, db.admin.secret);
    const expectedTv = db.admin.tokenVersion || 1;
    if (!decoded || decoded.role !== 'admin' || decoded.tv !== expectedTv) {
      return res.status(401).json({ error: 'Unauthorized. Please log in as admin.' });
    }
    req.adminUser = decoded.u;
    req.db = db;
    next();
  } catch (err) {
    next(err);
  }
}

function getOptionalCustomer(req, db) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const decoded = verifyToken(token, db.admin.secret);
  if (!decoded || decoded.role !== 'customer' || !decoded.userId) return null;
  const user = (db.users || []).find((u) => u.id === decoded.userId) || null;
  if (!user) return null;
  const expectedTv = user.tokenVersion || 1;
  if (decoded.tv !== expectedTv) return null;
  return user;
}

async function requireCustomer(req, res, next) {
  try {
    const db = await loadDB();
    const user = getOptionalCustomer(req, db);
    if (!user) {
      return res.status(401).json({ error: 'Please sign in to access your account.' });
    }
    req.customer = user;
    req.db = db;
    next();
  } catch (err) {
    next(err);
  }
}

function sanitizeUser(u) {
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    email: u.email || '',
    emailVerified: Boolean(u.emailVerified),
    address: u.address || '',
    city: u.city || '',
    pincode: u.pincode || '',
    preferredPayment: u.preferredPayment || 'COD',
    savedUpiId: u.savedUpiId || '',
    wishlist: Array.isArray(u.wishlist) ? u.wishlist : [],
    activityLog: Array.isArray(u.activityLog) ? u.activityLog.slice(0, 20) : [],
    createdAt: u.createdAt,
  };
}

function addUserActivity(user, title, detail = '', emailPreviewUrl = '') {
  if (!user) return;
  if (!Array.isArray(user.activityLog)) user.activityLog = [];
  user.activityLog.unshift({
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    detail,
    emailPreviewUrl,
    at: new Date().toISOString(),
  });
  user.activityLog = user.activityLog.slice(0, 25);
}

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(code, secret) {
  return crypto.createHmac('sha256', secret).update(String(code || '').trim()).digest('hex');
}

function verifyOtpHash(code, storedHash, secret) {
  if (!code || !storedHash || !/^[0-9a-f]+$/i.test(storedHash)) return false;
  const candidate = hashOtp(code, secret);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const SECRET_MASK = '••••••••';
function sanitizeAdminSettings(settings = {}) {
  return {
    ...settings,
    smtpPass: settings.smtpPass ? SECRET_MASK : '',
    razorpayKeySecret: settings.razorpayKeySecret ? SECRET_MASK : '',
    googleBooksApiKey: settings.googleBooksApiKey ? SECRET_MASK : '',
    geminiApiKey: settings.geminiApiKey ? SECRET_MASK : '',
  };
}

function safeEmailResponse(resObj) {
  if (!resObj || typeof resObj !== 'object') return resObj;
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
    const { previewUrl, ...rest } = resObj;
    return rest;
  }
  return resObj;
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '').slice(-10);
}

function calculateCouponDiscount(db, code, subtotal) {
  if (!code || !String(code).trim()) return { coupon: null, discount: 0 };
  const normalized = String(code).trim().toUpperCase();
  const coupon = (db.coupons || []).find(
    (c) => c.code.toUpperCase() === normalized && c.active !== false
  );
  if (!coupon) return { error: 'Invalid or expired coupon code.' };
  if (subtotal < (coupon.minOrder || 0)) {
    return { error: `Minimum order of ₹${coupon.minOrder} required for ${coupon.code}.` };
  }
  const discount =
    coupon.type === 'percent'
      ? Math.round((subtotal * coupon.value) / 100)
      : Math.min(subtotal, coupon.value);
  return { coupon, discount };
}

function buildCustomersList(db) {
  const map = new Map();
  for (const u of db.users || []) {
    const key = normalizePhone(u.phone) || u.email || u.id;
    map.set(key, {
      id: u.id,
      name: u.name,
      phone: u.phone,
      email: u.email || '',
      address: u.address || '',
      city: u.city || '',
      pincode: u.pincode || '',
      preferredPayment: u.preferredPayment || 'COD',
      totalOrders: 0,
      totalSpent: 0,
      lastOrderAt: null,
      lastOrderNumber: '',
      createdAt: u.createdAt,
    });
  }
  for (const o of db.orders || []) {
    const key = normalizePhone(o.phone) || o.customerEmail || o.id;
    let rec = map.get(key);
    if (!rec) {
      rec = {
        id: `cust-${key}`,
        name: o.customerName,
        phone: o.phone,
        email: o.customerEmail || '',
        address: o.address || '',
        city: o.city || '',
        pincode: o.pincode || '',
        preferredPayment: o.paymentMethod || 'COD',
        totalOrders: 0,
        totalSpent: 0,
        lastOrderAt: null,
        lastOrderNumber: '',
        createdAt: o.createdAt,
      };
      map.set(key, rec);
    }
    if (!rec.email && o.customerEmail) rec.email = o.customerEmail;
    if (!rec.address && o.address) rec.address = o.address;
    if (!rec.city && o.city) rec.city = o.city;
    if (o.status !== 'Cancelled') {
      rec.totalOrders += 1;
      rec.totalSpent += Number(o.total || 0);
    }
    if (!rec.lastOrderAt || new Date(o.createdAt) > new Date(rec.lastOrderAt)) {
      rec.lastOrderAt = o.createdAt;
      rec.lastOrderNumber = o.orderNumber;
    }
  }
  return Array.from(map.values()).sort((a, b) => (b.totalSpent || 0) - (a.totalSpent || 0));
}

function buildPwaSummary(db) {
  const installs = Array.isArray(db.pwaInstalls) ? db.pwaInstalls : [];
  const subs = Array.isArray(db.pushSubscriptions) ? db.pushSubscriptions : [];
  let mobileInstalls = 0;
  let tabletInstalls = 0;
  let desktopInstalls = 0;
  for (const item of installs) {
    if (item.deviceType === 'tablet') tabletInstalls++;
    else if (item.deviceType === 'desktop') desktopInstalls++;
    else mobileInstalls++;
  }
  const recentInstalls = [...installs]
    .sort((a, b) => new Date(b.installedAt || 0) - new Date(a.installedAt || 0))
    .slice(0, 20)
    .map((item) => ({
      deviceId: String(item.deviceId || '').slice(0, 8),
      deviceType: item.deviceType || 'mobile',
      platform: item.platform || 'Unknown',
      installedAt: item.installedAt,
      lastSeenAt: item.lastSeenAt || item.installedAt,
    }));
  return {
    totalInstalls: installs.length,
    mobileInstalls,
    tabletInstalls,
    desktopInstalls,
    pushSubscribers: subs.length,
    recentInstalls,
  };
}

async function ensureVapidKeys(db) {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }
  if (db.pwaVapid?.publicKey && db.pwaVapid?.privateKey) {
    return db.pwaVapid;
  }
  const generated = webpush.generateVAPIDKeys();
  db.pwaVapid = { publicKey: generated.publicKey, privateKey: generated.privateKey };
  await saveDB(db);
  return db.pwaVapid;
}

function buildDashboardData(db) {
  const validOrders = db.orders.filter((o) => o.status !== 'Cancelled');
  const totalRevenue = validOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  const pendingOrders = db.orders.filter((o) => o.status === 'Pending').length;
  const lowStockProducts = db.products.filter((p) => p.stock <= 10);
  const pwaSummary = buildPwaSummary(db);

  const statusCounts = {
    Pending: 0,
    Confirmed: 0,
    Packed: 0,
    Shipped: 0,
    Delivered: 0,
    Cancelled: 0,
  };
  for (const o of db.orders) {
    if (statusCounts[o.status] !== undefined) statusCounts[o.status]++;
  }

  return {
    stats: {
      totalRevenue,
      totalOrders: db.orders.length,
      pendingOrders,
      totalProducts: db.products.length,
      totalCategories: db.categories.length,
      lowStockCount: lowStockProducts.length,
      newQuotesCount: (db.booklistQuotes || []).filter((q) => q.status === 'New').length,
      totalAppInstalls: pwaSummary.totalInstalls,
      pushSubscribers: pwaSummary.pushSubscribers,
    },
    pwaSummary,
    statusCounts,
    lowStockProducts,
    recentOrders: db.orders.slice(0, 6),
  };
}

// ==========================================
// PUBLIC STOREFRONT ENDPOINTS
// ==========================================

app.get('/api/app-version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({ buildId: SERVER_BUILD_ID });
});

app.get('/api/store', async (_req, res) => {
  const db = await loadDB();
  const {
    smtpPass,
    smtpUser,
    smtpHost,
    smtpPort,
    smtpFrom,
    razorpayKeySecret,
    googleBooksApiKey,
    geminiApiKey,
    ...publicSettings
  } = db.settings || {};
  const rzpKeyId = (publicSettings.razorpayKeyId || process.env.RAZORPAY_KEY_ID || '').trim();
  const rzpKeySecret = (razorpayKeySecret || process.env.RAZORPAY_KEY_SECRET || '').trim();
  res.setHeader('Cache-Control', 'public, max-age=10, stale-while-revalidate=60');
  res.json({
    settings: {
      ...publicSettings,
      razorpayKeyId: rzpKeyId,
      razorpayEnabled: Boolean(rzpKeyId && rzpKeySecret),
    },
    categories: db.categories,
    products: db.products.filter((p) => p.active !== false),
  });
});

app.get('/api/products', async (req, res) => {
  const db = await loadDB();
  const { category, search, featured, sort } = req.query;
  let list = db.products.filter((p) => p.active !== false);

  if (category && category !== 'all') {
    list = list.filter((p) => p.categoryId === category);
  }
  if (featured === 'true') {
    list = list.filter((p) => p.featured);
  }
  if (search) {
    const q = String(search).toLowerCase().trim();
    list = list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q)
    );
  }
  if (sort === 'price_asc') list.sort((a, b) => a.price - b.price);
  else if (sort === 'price_desc') list.sort((a, b) => b.price - a.price);

  res.json({ products: list });
});

app.post('/api/coupons/validate', async (req, res) => {
  const { code, subtotal } = req.body || {};
  const db = await loadDB();
  const result = calculateCouponDiscount(db, code, Number(subtotal) || 0);
  if (result.error) return res.status(400).json({ error: result.error });
  if (!result.coupon) return res.status(400).json({ error: 'Please enter a coupon code.' });
  res.json({ coupon: result.coupon, discount: result.discount });
});

app.post('/api/booklist-quotes', quoteRateLimit, upload.single('photo'), async (req, res) => {
  const { customerName, phone, schoolOrClass, notes } = req.body || {};
  const cleanP = normalizePhone(phone);
  if (!customerName?.trim() || cleanP.length !== 10) {
    return res.status(400).json({ error: 'Your name and a valid 10-digit mobile number are required.' });
  }
  let imageUrl = '';
  if (req.file) {
    const verified = detectVerifiedImage(req.file.buffer);
    if (!verified) {
      return res.status(400).json({ error: 'Invalid image file. Only genuine JPEG, PNG, or WebP photos are allowed.' });
    }
    const fname = `booklist-${crypto.randomUUID()}${verified.ext}`;
    imageUrl = await savePublicFile('booklists', fname, req.file.buffer, verified.mime);
  }
  const db = await loadDB();
  const quote = {
    id: `bq-${Date.now()}`,
    customerName: customerName.trim(),
    phone: phone.trim(),
    schoolOrClass: (schoolOrClass || '').trim(),
    notes: (notes || '').trim(),
    imageUrl,
    status: 'New',
    createdAt: new Date().toISOString(),
  };
  db.booklistQuotes.unshift(quote);
  const adminNotifyEmail = (db.settings?.email || db.settings?.smtpUser || '').trim();
  const tasks = [saveDB(db)];
  if (adminNotifyEmail && adminNotifyEmail.includes('@')) {
    tasks.push(
      sendActivityEmail({
        to: adminNotifyEmail,
        customerName: 'Admin',
        badge: 'New Booklist Quote',
        title: `New Booklist Request from ${quote.customerName}`,
        details: [
          `Customer: <strong>${quote.customerName}</strong> (${quote.phone})`,
          ...(quote.schoolOrClass ? [`School / Class: <strong>${quote.schoolOrClass}</strong>`] : []),
          ...(quote.notes ? [`Notes: ${quote.notes}`] : []),
        ],
        settings: db.settings,
      }).catch(() => null)
    );
  }
  await Promise.all(tasks);
  res.status(201).json({ quote });
});

function getRazorpayCredentials(settings) {
  const keyId = (settings?.razorpayKeyId || process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (settings?.razorpayKeySecret || process.env.RAZORPAY_KEY_SECRET || '').trim();
  return { keyId, keySecret };
}

function verifyRazorpaySignature(orderId, paymentId, signature, keySecret) {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(String(signature), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function computeOrderTotals(db, items, couponCode, deliveryType = 'delivery', deliveryAreaId = '') {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: 'Your cart is empty.' };
  }
  const resolvedItems = [];
  let subtotal = 0;

  for (const item of items) {
    const product = db.products.find((p) => p.id === item.productId);
    if (!product) {
      return { error: `Product not found: ${item.productId}` };
    }
    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    if (product.stock < qty) {
      return { error: `Only ${product.stock} left in stock for "${product.name}".` };
    }
    resolvedItems.push({
      productId: product.id,
      name: product.name,
      price: product.price,
      quantity: qty,
      image: product.image,
    });
    subtotal += product.price * qty;
  }

  const couponResult = calculateCouponDiscount(db, couponCode, subtotal);
  if (couponResult.error) {
    return { error: couponResult.error };
  }
  const discount = couponResult.discount || 0;
  const discountedSubtotal = Math.max(0, subtotal - discount);

  const areas = Array.isArray(db.settings?.deliveryAreas) ? db.settings.deliveryAreas : [];
  const matchedArea =
    deliveryType === 'delivery' && deliveryAreaId
      ? areas.find((a) => String(a.id) === String(deliveryAreaId))
      : null;

  const effectiveCharge = matchedArea ? Math.max(0, Number(matchedArea.charge) || 0) : (db.settings.deliveryCharge ?? 40);
  const effectiveFreeAbove =
    matchedArea && matchedArea.freeAbove !== '' && matchedArea.freeAbove !== null && matchedArea.freeAbove !== undefined
      ? Math.max(0, Number(matchedArea.freeAbove) || 0)
      : (db.settings.freeDeliveryAbove ?? 499);

  const deliveryCharge =
    deliveryType === 'pickup'
      ? 0
      : effectiveFreeAbove > 0 && discountedSubtotal >= effectiveFreeAbove
        ? 0
        : effectiveCharge;
  const total = discountedSubtotal + deliveryCharge;

  return {
    resolvedItems,
    subtotal,
    discount,
    couponCode: couponResult.coupon ? couponResult.coupon.code : '',
    deliveryCharge,
    deliveryAreaName: matchedArea ? matchedArea.name : '',
    total,
  };
}

app.post('/api/payments/razorpay/order', orderRateLimit, requireCustomer, async (req, res) => {
  if (!req.customer.emailVerified) {
    return res.status(403).json({ error: 'Please verify your email OTP before paying.', code: 'EMAIL_NOT_VERIFIED' });
  }
  const { items, couponCode, deliveryType, deliveryAreaId } = req.body || {};
  const db = req.db;
  const { keyId, keySecret } = getRazorpayCredentials(db.settings);
  if (!keyId || !keySecret) {
    return res.status(400).json({ error: 'Razorpay is not configured yet in store settings.' });
  }

  const resolvedDelType = deliveryType === 'pickup' ? 'pickup' : 'delivery';
  if (resolvedDelType === 'delivery' && db.settings?.homeDeliveryEnabled === false) {
    return res.status(400).json({ error: 'Home Delivery is currently disabled. Please choose Store Pickup.' });
  }
  const totals = computeOrderTotals(
    db,
    items,
    couponCode,
    resolvedDelType,
    deliveryAreaId || ''
  );
  if (totals.error) {
    return res.status(400).json({ error: totals.error });
  }
  if (totals.total <= 0) {
    return res.status(400).json({ error: 'Order amount must be greater than ₹0 for online payment.' });
  }

  try {
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(totals.total * 100),
        currency: 'INR',
        receipt: `spb_${Date.now()}`,
      }),
    });
    const rzpData = await rzpRes.json();
    if (!rzpRes.ok) {
      return res.status(400).json({
        error: rzpData?.error?.description || 'Failed to initialize Razorpay payment.',
      });
    }
    res.json({
      orderId: rzpData.id,
      amount: rzpData.amount,
      currency: rzpData.currency,
      keyId,
    });
  } catch (err) {
    res.status(502).json({ error: err.message || 'Could not reach Razorpay gateway.' });
  }
});

app.post('/api/orders', orderRateLimit, requireCustomer, async (req, res) => {
  if (!req.customer.emailVerified) {
    return res.status(403).json({
      error: 'Please verify your email OTP before placing an order.',
      code: 'EMAIL_NOT_VERIFIED',
    });
  }

  const {
    customerName,
    customerEmail,
    phone,
    address,
    city,
    pincode,
    notes,
    deliveryType,
    deliveryAreaId,
    paymentMethod,
    couponCode,
    items,
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  } = req.body || {};

  const resolvedDeliveryType = deliveryType === 'pickup' ? 'pickup' : 'delivery';
  const cleanP = normalizePhone(phone || req.customer.phone);
  const resolvedName = (customerName || req.customer.name || '').trim();
  if (!resolvedName || cleanP.length !== 10 || (resolvedDeliveryType !== 'pickup' && !address?.trim())) {
    return res.status(400).json({ error: 'Name, valid 10-digit mobile number, and delivery address are required.' });
  }
  const db = req.db;
  if (resolvedDeliveryType === 'delivery' && db.settings?.homeDeliveryEnabled === false) {
    return res.status(400).json({
      error: 'Home Delivery is currently disabled. Please choose Store Pickup.',
    });
  }
  const requestedPayment =
    paymentMethod ||
    (db.settings?.payOnStoreEnabled
      ? 'Pay on Store'
      : db.settings?.codEnabled
        ? 'COD'
        : 'WhatsApp UPI');
  if (requestedPayment === 'COD' && !db.settings?.codEnabled) {
    return res.status(400).json({
      error: 'Cash on Delivery is currently disabled. Please choose another payment method.',
    });
  }
  if (requestedPayment === 'Pay on Store' && db.settings?.payOnStoreEnabled === false) {
    return res.status(400).json({
      error: 'Pay on Store is currently disabled. Please choose another payment method.',
    });
  }
  const loggedInUser = req.customer;
  const resolvedEmail = (loggedInUser.email || customerEmail || '').trim().toLowerCase();
  if (!resolvedEmail || !resolvedEmail.includes('@')) {
    return res.status(400).json({ error: 'A verified email address is required for order confirmation.' });
  }
  const totals = computeOrderTotals(db, items, couponCode, resolvedDeliveryType, deliveryAreaId || '');
  if (totals.error) {
    return res.status(400).json({ error: totals.error });
  }
  const {
    resolvedItems,
    subtotal,
    discount,
    couponCode: appliedCouponCode,
    deliveryCharge,
    deliveryAreaName,
    total,
  } = totals;

  if (paymentMethod === 'Razorpay') {
    const { keySecret } = getRazorpayCredentials(db.settings);
    if (!verifyRazorpaySignature(razorpayOrderId, razorpayPaymentId, razorpaySignature, keySecret)) {
      return res.status(400).json({ error: 'Razorpay payment verification failed. Please contact support if amount was debited.' });
    }
  }

  for (const ri of resolvedItems) {
    const prod = db.products.find((p) => p.id === ri.productId);
    if (prod) prod.stock = Math.max(0, prod.stock - ri.quantity);
  }

  const seq = db.nextOrderSeq || 1001;
  db.nextOrderSeq = seq + 1;

  const issuedToken = null;
  const isNewAccount = false;

  loggedInUser.name = resolvedName;
  if (resolvedDeliveryType !== 'pickup' && address?.trim()) {
    loggedInUser.address = address.trim();
    if (city?.trim()) loggedInUser.city = city.trim();
    if (pincode?.trim()) loggedInUser.pincode = pincode.trim();
  }
  loggedInUser.preferredPayment = paymentMethod || loggedInUser.preferredPayment || 'COD';

  const order = {
    id: `ord-${crypto.randomUUID()}`,
    orderNumber: `SPB-${seq}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    userId: loggedInUser.id,
    customerName: resolvedName,
    customerEmail: resolvedEmail,
    phone: cleanP,
    deliveryType: resolvedDeliveryType,
    deliveryArea: deliveryAreaName || '',
    address:
      resolvedDeliveryType === 'pickup'
        ? `Store Pickup (${db.settings?.address || 'Ekta chowk, Dalmianagar'})`
        : address.trim(),
    city: resolvedDeliveryType === 'pickup' ? '' : (city || '').trim(),
    pincode: resolvedDeliveryType === 'pickup' ? '' : (pincode || '').trim(),
    notes: (notes || '').trim(),
    paymentMethod: requestedPayment,
    paymentStatus:
      requestedPayment === 'Razorpay'
        ? 'Paid (Razorpay)'
        : requestedPayment === 'WhatsApp UPI'
          ? 'UPI Pending Verification'
          : requestedPayment === 'Pay on Store'
            ? 'Pay on Store'
            : 'Pay on Delivery',
    ...(paymentMethod === 'Razorpay'
      ? { razorpayOrderId, razorpayPaymentId }
      : {}),
    status: 'Pending',
    items: resolvedItems,
    subtotal,
    discount,
    couponCode: appliedCouponCode,
    deliveryCharge,
    total,
    createdAt: new Date().toISOString(),
  };

  db.orders.unshift(order);

  const adminNotifyEmail = (db.settings?.email || db.settings?.smtpUser || '').trim();
  const tasks = [
    saveDB(db),
    sendOrderConfirmationEmail(order, db.settings),
  ];
  if (adminNotifyEmail && adminNotifyEmail.includes('@')) {
    tasks.push(
      sendActivityEmail({
        to: adminNotifyEmail,
        customerName: 'Admin',
        badge: 'New Order Alert',
        title: `New Order ${order.orderNumber} (₹${Number(order.total || 0).toLocaleString('en-IN')})`,
        details: [
          `Customer: <strong>${order.customerName}</strong> (${order.phone})`,
          `Payment: <strong>${order.paymentMethod}</strong> (${order.paymentStatus})`,
          `Address: ${order.address}${order.city ? `, ${order.city}` : ''}${order.pincode ? ` - ${order.pincode}` : ''}`,
          `Items: ${order.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}`,
        ],
        settings: db.settings,
      }).catch(() => null)
    );
  }

  // Send high-priority Web Push notification to any subscribed Admin / SPB Manager phones
  if (Array.isArray(db.adminPushSubscriptions) && db.adminPushSubscriptions.length > 0) {
    tasks.push(
      (async () => {
        try {
          const vapid = await ensureVapidKeys(db);
          const subject = db.settings?.email
            ? `mailto:${db.settings.email}`
            : 'mailto:orders@satishpustakbhandar.in';
          webpush.setVapidDetails(subject, vapid.publicKey, vapid.privateKey);
          const itemsCount = (order.items || []).reduce((s, i) => s + (Number(i.quantity) || 1), 0);
          const payload = JSON.stringify({
            title: `New Order ${order.orderNumber} — ₹${Math.round(Number(order.total) || 0)}`,
            body: `${order.customerName} • ${itemsCount} ${itemsCount === 1 ? 'item' : 'items'} • Tap to view order`,
            url: '/admin?tab=orders',
            vibrate: [300, 120, 300, 120, 500],
            requireInteraction: true,
            tag: 'spb-new-order',
            renotify: true,
            order: {
              id: order.id,
              orderNumber: order.orderNumber,
              customerName: order.customerName,
              total: order.total,
              itemsCount,
              createdAt: order.createdAt,
            },
          });
          const expiredAdminEndpoints = new Set();
          await Promise.all(
            db.adminPushSubscriptions.map(async (sub) => {
              try {
                await webpush.sendNotification(
                  { endpoint: sub.endpoint, keys: sub.keys },
                  payload,
                  { TTL: 3600, urgency: 'high' }
                );
              } catch (err) {
                if (err?.statusCode === 404 || err?.statusCode === 410) {
                  expiredAdminEndpoints.add(sub.endpoint);
                }
              }
            })
          );
          if (expiredAdminEndpoints.size > 0) {
            db.adminPushSubscriptions = db.adminPushSubscriptions.filter(
              (s) => !expiredAdminEndpoints.has(s.endpoint)
            );
            await saveDB(db).catch(() => null);
          }
        } catch {
          // non-blocking push notification
        }
      })()
    );
  }

  // Run permanent DB save and confirmation emails in parallel for fastest checkout response
  const [, emailStatus] = await Promise.all(tasks);

  res.status(201).json({
    order,
    emailStatus,
    ...(issuedToken ? { token: issuedToken } : {}),
    user: loggedInUser ? sanitizeUser(loggedInUser) : null,
    isNewAccount,
  });
});

app.get('/api/orders/track/:orderNumber', trackRateLimit, async (req, res) => {
  const db = await loadDB();
  const query = String(req.params.orderNumber || '').trim().toUpperCase();
  const contact = String(req.query.contact || '').trim();
  if (!query || !contact) {
    return res
      .status(400)
      .json({ error: 'Please enter both your Order ID and registered phone number or email.' });
  }
  const cleanContactPhone = normalizePhone(contact);
  const contactLower = contact.toLowerCase();
  const order = db.orders.find((o) => {
    if (o.orderNumber.toUpperCase() !== query) return false;
    const phoneMatch = cleanContactPhone.length === 10 && normalizePhone(o.phone) === cleanContactPhone;
    const emailMatch = o.customerEmail && o.customerEmail.toLowerCase() === contactLower;
    return phoneMatch || emailMatch;
  });
  if (!order) {
    return res.status(404).json({
      error: 'No matching order found. Please check your Order ID and registered phone or email.',
    });
  }
  res.json({ order });
});

// ==========================================
// CUSTOMER AUTH & ACCOUNT ENDPOINTS
// ==========================================

app.post('/api/auth/signup/request-otp', otpRequestRateLimit, async (req, res) => {
  const { name, phone, email, password } = req.body || {};
  const cleanP = normalizePhone(phone);
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (
    !name?.trim() ||
    !/^[6-9]\d{9}$/.test(cleanP) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ||
    String(password || '').trim().length < 8
  ) {
    return res.status(400).json({
      error: 'Full name, valid 10-digit Indian mobile, valid email, and password (min 8 chars) are required.',
    });
  }

  const db = await loadDB();
  const exists = (db.users || []).find(
    (u) =>
      normalizePhone(u.phone) === cleanP ||
      (u.email && u.email.toLowerCase() === cleanEmail)
  );
  if (exists) {
    return res.status(400).json({ error: 'An account with this phone or email already exists. Please sign in.' });
  }

  const now = Date.now();
  db.pendingSignups = (db.pendingSignups || []).filter((p) => p.exp > now);

  const existingPending = db.pendingSignups.find(
    (p) => p.email === cleanEmail || p.phone === cleanP
  );
  if (existingPending && existingPending.lastSentAt && now - existingPending.lastSentAt < 60 * 1000) {
    return res.status(429).json({ error: 'Please wait 60 seconds before requesting another OTP.' });
  }

  const otp = generateOtp();
  const pendingRecord = {
    name: name.trim(),
    phone: cleanP,
    email: cleanEmail,
    passwordHash: hashPassword(String(password).trim()),
    otpHash: hashOtp(otp, db.admin.secret),
    exp: now + 10 * 60 * 1000,
    attempts: 0,
    lastSentAt: now,
  };

  db.pendingSignups = [
    pendingRecord,
    ...db.pendingSignups.filter((p) => p.email !== cleanEmail && p.phone !== cleanP),
  ].slice(0, 200);

  const emailRes = await sendActivityEmail({
    to: cleanEmail,
    customerName: pendingRecord.name,
    badge: 'Signup OTP Verification',
    title: 'Verify Your Account',
    highlightCode: otp,
    details: [
      `Enter this 6-digit OTP to complete your registration at <strong>${db.settings?.shopName || 'Satish Pustak Bhandar'}</strong>.`,
      `This OTP expires in 10 minutes. Mobile: ${cleanP}`,
    ],
    settings: db.settings,
  });

  await saveDB(db);
  const [local, domain] = cleanEmail.split('@');
  const maskedEmail = `${local.slice(0, 2)}***@${domain}`;
  res.json({
    ok: true,
    maskedEmail,
    emailRes: safeEmailResponse(emailRes),
  });
});

app.post('/api/auth/signup/verify-otp', otpVerifyRateLimit, async (req, res) => {
  const { email, code } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanCode = String(code || '').trim();
  if (!cleanEmail || !/^\d{6}$/.test(cleanCode)) {
    return res.status(400).json({ error: 'Please enter your email and the 6-digit OTP code.' });
  }

  const db = await loadDB();
  const now = Date.now();
  const pending = (db.pendingSignups || []).find((p) => p.email === cleanEmail);
  if (!pending || pending.exp < now) {
    return res.status(400).json({ error: 'OTP has expired or was not found. Please request a new OTP.' });
  }
  if ((pending.attempts || 0) >= 5) {
    db.pendingSignups = db.pendingSignups.filter((p) => p.email !== cleanEmail);
    await saveDB(db);
    return res.status(429).json({ error: 'Too many invalid OTP attempts. Please sign up again.' });
  }
  if (!verifyOtpHash(cleanCode, pending.otpHash, db.admin.secret)) {
    pending.attempts = (pending.attempts || 0) + 1;
    await saveDB(db);
    return res.status(400).json({ error: 'Invalid OTP code. Please check your email and try again.' });
  }

  const duplicate = (db.users || []).find(
    (u) => normalizePhone(u.phone) === pending.phone || (u.email && u.email.toLowerCase() === pending.email)
  );
  if (duplicate) {
    db.pendingSignups = db.pendingSignups.filter((p) => p.email !== cleanEmail);
    await saveDB(db);
    return res.status(400).json({ error: 'An account with this phone or email already exists.' });
  }

  const user = {
    id: `usr-${Date.now()}`,
    name: pending.name,
    phone: pending.phone,
    email: pending.email,
    emailVerified: true,
    verificationCode: '',
    verificationCodeExp: 0,
    verificationAttempts: 0,
    otpLastSentAt: pending.lastSentAt,
    tokenVersion: 1,
    passwordHash: pending.passwordHash,
    address: '',
    city: '',
    pincode: '',
    preferredPayment: 'COD',
    savedUpiId: '',
    wishlist: [],
    activityLog: [],
    createdAt: new Date().toISOString(),
  };

  addUserActivity(user, 'Account Verified & Created', `Verified ${user.email} & ${user.phone}`, '');
  db.users = [user, ...(db.users || [])];
  db.pendingSignups = (db.pendingSignups || []).filter((p) => p.email !== cleanEmail);
  await saveDB(db);

  const token = signToken(user.phone, db.admin.secret, 'customer', user.id, user.tokenVersion);
  res.status(201).json({ token, user: sanitizeUser(user) });
});

app.post('/api/auth/signup', (_req, res) => {
  return res.status(400).json({
    error: 'OTP verification is required before account creation. Please verify your email OTP.',
  });
});

app.post('/api/auth/login', loginRateLimit, async (req, res) => {
  const { identifier, password } = req.body || {};
  const idStr = String(identifier || '').trim();
  const cleanP = normalizePhone(idStr);
  const db = await loadDB();
  const user = (db.users || []).find(
    (u) =>
      (cleanP.length === 10 && normalizePhone(u.phone) === cleanP) ||
      (u.email && u.email.toLowerCase() === idStr.toLowerCase())
  );
  if (!user || !verifyPassword(String(password || '').trim(), user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid phone/email or password.' });
  }
  let loginEmail = null;
  if (user.email) {
    loginEmail = await sendActivityEmail({
      to: user.email,
      customerName: user.name,
      badge: 'Security & Login Alert',
      title: 'New Sign-In to Your Account',
      details: [
        `Account: <strong>${user.name}</strong> (${user.phone})`,
        `Signed in at ${new Date().toLocaleString('en-IN')}`,
      ],
      settings: db.settings,
    });
  }
  addUserActivity(user, 'Signed In', 'Successful account login', '');
  await saveDB(db);
  const token = signToken(user.phone, db.admin.secret, 'customer', user.id, user.tokenVersion || 1);
  res.json({ token, user: sanitizeUser(user), loginEmail: safeEmailResponse(loginEmail) });
});

app.post('/api/auth/logout', requireCustomer, async (req, res) => {
  req.customer.tokenVersion = (req.customer.tokenVersion || 1) + 1;
  await saveDB(req.db);
  res.json({ ok: true });
});

app.post('/api/auth/forgot-password', otpRequestRateLimit, async (req, res) => {
  const { identifier } = req.body || {};
  const idStr = String(identifier || '').trim();
  if (!idStr) {
    return res.status(400).json({ error: 'Please enter your registered phone number or email.' });
  }
  const cleanP = normalizePhone(idStr);
  const db = await loadDB();
  const user = (db.users || []).find(
    (u) =>
      (cleanP.length === 10 && normalizePhone(u.phone) === cleanP) ||
      (u.email && u.email.toLowerCase() === idStr.toLowerCase())
  );
  // Generic response prevents account enumeration
  if (!user || !user.email) {
    return res.json({
      ok: true,
      message: 'If an account with a verified email exists, a 6-digit recovery code has been sent.',
    });
  }
  if (user.otpLastSentAt && Date.now() - user.otpLastSentAt < 60 * 1000) {
    return res.status(429).json({ error: 'Please wait 60 seconds before requesting another code.' });
  }
  const code = generateOtp();
  user.resetCode = hashOtp(code, db.admin.secret);
  user.resetCodeExp = Date.now() + 10 * 60 * 1000;
  user.resetAttempts = 0;
  user.otpLastSentAt = Date.now();
  const emailRes = await sendActivityEmail({
    to: user.email,
    customerName: user.name,
    badge: 'Password Recovery',
    title: 'Reset Your Account Password',
    highlightCode: code,
    details: [
      'Enter this 6-digit recovery code to set a new password.',
      'This code expires in 10 minutes.',
    ],
    settings: db.settings,
  });
  addUserActivity(user, 'Password Reset Requested', `Recovery code sent to ${user.email}`, '');
  await saveDB(db);
  const [local, domain] = user.email.split('@');
  const maskedEmail = `${local.slice(0, 2)}***@${domain}`;
  res.json({ ok: true, maskedEmail, emailRes: safeEmailResponse(emailRes) });
});

app.post('/api/auth/reset-password', otpVerifyRateLimit, async (req, res) => {
  const { identifier, code, newPassword } = req.body || {};
  const idStr = String(identifier || '').trim();
  const cleanPass = String(newPassword || '').trim();
  if (!idStr || !code || cleanPass.length < 8) {
    return res.status(400).json({
      error: 'Phone/email, 6-digit recovery code, and new password (min 8 characters) are required.',
    });
  }
  const cleanP = normalizePhone(idStr);
  const db = await loadDB();
  const user = (db.users || []).find(
    (u) =>
      (cleanP.length === 10 && normalizePhone(u.phone) === cleanP) ||
      (u.email && u.email.toLowerCase() === idStr.toLowerCase())
  );
  if (!user || !user.resetCode || !user.resetCodeExp || user.resetCodeExp < Date.now()) {
    return res.status(400).json({ error: 'Invalid or expired recovery code. Please request a new one.' });
  }
  if ((user.resetAttempts || 0) >= 5) {
    user.resetCode = '';
    user.resetCodeExp = 0;
    await saveDB(db);
    return res.status(429).json({ error: 'Too many invalid attempts. Please request a new recovery code.' });
  }
  if (!verifyOtpHash(code, user.resetCode, db.admin.secret)) {
    user.resetAttempts = (user.resetAttempts || 0) + 1;
    await saveDB(db);
    return res.status(400).json({ error: 'Invalid recovery code.' });
  }
  user.passwordHash = hashPassword(cleanPass);
  user.passwordNeedsSetup = false;
  user.resetCode = '';
  user.resetCodeExp = 0;
  user.resetAttempts = 0;
  user.tokenVersion = (user.tokenVersion || 1) + 1;
  addUserActivity(user, 'Password Reset', 'Account password updated via recovery code');
  await saveDB(db);
  const token = signToken(user.phone, db.admin.secret, 'customer', user.id, user.tokenVersion);
  res.json({ ok: true, token, user: sanitizeUser(user) });
});

app.post('/api/auth/verify-email', otpVerifyRateLimit, requireCustomer, async (req, res) => {
  const { code } = req.body || {};
  const user = req.customer;
  if (!user.verificationCode || !user.verificationCodeExp || user.verificationCodeExp < Date.now()) {
    return res.status(400).json({ error: 'Verification code has expired. Please request a new one.' });
  }
  if ((user.verificationAttempts || 0) >= 5) {
    user.verificationCode = '';
    user.verificationCodeExp = 0;
    await saveDB(req.db);
    return res.status(429).json({ error: 'Too many invalid attempts. Please request a new code.' });
  }
  if (!code || !verifyOtpHash(code, user.verificationCode, req.db.admin.secret)) {
    user.verificationAttempts = (user.verificationAttempts || 0) + 1;
    await saveDB(req.db);
    return res.status(400).json({ error: 'Invalid verification code. Please check your email.' });
  }
  user.emailVerified = true;
  user.verificationCode = '';
  user.verificationCodeExp = 0;
  user.verificationAttempts = 0;
  const emailRes = await sendActivityEmail({
    to: user.email,
    customerName: user.name,
    badge: 'Verified Account',
    title: 'Your Email Is Now Verified!',
    details: [`Email <strong>${user.email}</strong> has been verified successfully.`],
    settings: req.db.settings,
  });
  addUserActivity(user, 'Email Verified', `${user.email} verified`, '');
  await saveDB(req.db);
  res.json({ user: sanitizeUser(user), emailRes: safeEmailResponse(emailRes) });
});

app.post('/api/auth/resend-verification', otpRequestRateLimit, requireCustomer, async (req, res) => {
  const user = req.customer;
  if (!user.email) {
    return res.status(400).json({ error: 'Please add an email address in your profile first.' });
  }
  if (user.otpLastSentAt && Date.now() - user.otpLastSentAt < 60 * 1000) {
    return res.status(429).json({ error: 'Please wait 60 seconds before requesting another code.' });
  }
  const otp = generateOtp();
  user.verificationCode = hashOtp(otp, req.db.admin.secret);
  user.verificationCodeExp = Date.now() + 10 * 60 * 1000;
  user.verificationAttempts = 0;
  user.otpLastSentAt = Date.now();
  user.emailVerified = false;
  const emailRes = await sendActivityEmail({
    to: user.email,
    customerName: user.name,
    badge: 'Email Verification',
    title: 'Your New Verification Code',
    highlightCode: otp,
    details: [`Use this 6-digit code to verify <strong>${user.email}</strong>. Expires in 10 minutes.`],
    settings: req.db.settings,
  });
  addUserActivity(user, 'Verification Code Sent', `Sent to ${user.email}`, '');
  await saveDB(req.db);
  res.json({ user: sanitizeUser(user), emailRes: safeEmailResponse(emailRes) });
});

app.get('/api/auth/me', requireCustomer, (req, res) => {
  res.json({ user: sanitizeUser(req.customer) });
});

app.put('/api/auth/profile', requireCustomer, async (req, res) => {
  const { name, email, address, city, pincode, preferredPayment, savedUpiId, newPassword } =
    req.body || {};
  const user = req.customer;
  if (name !== undefined && String(name).trim()) user.name = String(name).trim();
  if (email !== undefined) user.email = String(email).trim().toLowerCase();
  if (address !== undefined) user.address = String(address).trim();
  if (city !== undefined) user.city = String(city).trim();
  if (pincode !== undefined) user.pincode = String(pincode).trim();
  if (preferredPayment !== undefined) user.preferredPayment = String(preferredPayment).trim();
  if (savedUpiId !== undefined) user.savedUpiId = String(savedUpiId).trim();
  if (newPassword !== undefined && String(newPassword).trim() !== '') {
    if (String(newPassword).trim().length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }
    user.passwordHash = hashPassword(String(newPassword).trim());
    user.passwordNeedsSetup = false;
  }
  let activityEmail = null;
  if (user.email) {
    activityEmail = await sendActivityEmail({
      to: user.email,
      customerName: user.name,
      badge: 'Profile Update',
      title: newPassword ? 'Your Profile & Password Were Updated' : 'Your Account Profile Was Updated',
      details: [
        `Name: ${user.name}`,
        user.address ? `Saved Address: ${user.address}${user.city ? `, ${user.city}` : ''}` : null,
      ],
      settings: req.db.settings,
    });
  }
  addUserActivity(
    user,
    newPassword ? 'Profile & Password Updated' : 'Profile Updated',
    'Saved account details updated',
    activityEmail?.previewUrl || ''
  );
  await saveDB(req.db);
  res.json({ user: sanitizeUser(user), activityEmail });
});

app.post('/api/auth/wishlist/:productId', requireCustomer, async (req, res) => {
  const pid = req.params.productId;
  const user = req.customer;
  user.wishlist = Array.isArray(user.wishlist) ? user.wishlist : [];
  if (user.wishlist.includes(pid)) {
    user.wishlist = user.wishlist.filter((id) => id !== pid);
  } else {
    user.wishlist.push(pid);
  }
  await saveDB(req.db);
  res.json({ wishlist: user.wishlist, user: sanitizeUser(user) });
});

app.get('/api/auth/orders', requireCustomer, (req, res) => {
  const user = req.customer;
  const userPhone = normalizePhone(user.phone);
  const myOrders = (req.db.orders || []).filter(
    (o) => o.userId === user.id || (userPhone && normalizePhone(o.phone) === userPhone)
  );
  res.json({ orders: myOrders });
});

// ==========================================
// ADMIN AUTH & DASHBOARD
// ==========================================

app.post('/api/admin/login', adminLoginRateLimit, async (req, res) => {
  const { username, password, rememberMe = true } = req.body || {};
  const db = await loadDB();
  if (
    String(username || '').trim() === db.admin.username &&
    verifyPassword(String(password || '').trim(), db.admin.passwordHash)
  ) {
    const ttlDays = rememberMe === false ? 7 : 30;
    const token = signToken(
      db.admin.username,
      db.admin.secret,
      'admin',
      null,
      db.admin.tokenVersion || 1,
      ttlDays
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ token, username: db.admin.username, ttlDays });
  }
  return res.status(401).json({ error: 'Invalid username or password.' });
});

app.post('/api/admin/refresh-token', adminLoginRateLimit, requireAdmin, (req, res) => {
  const token = signToken(
    req.db.admin.username,
    req.db.admin.secret,
    'admin',
    null,
    req.db.admin.tokenVersion || 1,
    30
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ token, username: req.db.admin.username, ttlDays: 30 });
});

app.post('/api/admin/logout', requireAdmin, async (req, res) => {
  req.db.admin.tokenVersion = (req.db.admin.tokenVersion || 1) + 1;
  await saveDB(req.db);
  res.json({ ok: true });
});

// Lightweight 5-second live polling endpoint (~200 bytes) for instant real-time order alerts
app.get('/api/admin/live-ping', requireAdmin, (req, res) => {
  const db = req.db;
  const orders = db.orders || [];
  const quotes = db.booklistQuotes || [];
  const latest = orders[0] || null;
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    orderCount: orders.length,
    pendingOrders: orders.filter((o) => o.status === 'Pending').length,
    latestOrder: latest
      ? {
          id: latest.id,
          orderNumber: latest.orderNumber,
          customerName: latest.customerName,
          total: latest.total,
          itemsCount: (latest.items || []).reduce((s, i) => s + (Number(i.quantity) || 1), 0),
          createdAt: latest.createdAt,
        }
      : null,
    quoteCount: quotes.length,
    latestQuoteId: quotes[0]?.id || null,
  });
});

// Subscribe owner's phone (SPB Manager) for background high-priority new-order push notifications
app.post('/api/admin/push/subscribe', requireAdmin, async (req, res) => {
  const { subscription } = req.body || {};
  const endpoint = String(subscription?.endpoint || '').trim();
  const p256dh = String(subscription?.keys?.p256dh || '').trim();
  const auth = String(subscription?.keys?.auth || '').trim();
  if (!endpoint.startsWith('https://') || !p256dh || !auth) {
    return res.status(400).json({ error: 'Valid Web Push subscription required.' });
  }
  const db = req.db;
  if (!Array.isArray(db.adminPushSubscriptions)) db.adminPushSubscriptions = [];
  const existingIdx = db.adminPushSubscriptions.findIndex((s) => s.endpoint === endpoint);
  const record = {
    endpoint,
    keys: { p256dh, auth },
    updatedAt: new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    db.adminPushSubscriptions[existingIdx] = record;
  } else {
    db.adminPushSubscriptions.unshift(record);
    db.adminPushSubscriptions = db.adminPushSubscriptions.slice(0, 20);
  }
  await saveDB(db);
  res.json({ ok: true, count: db.adminPushSubscriptions.length });
});

// Send a real high-priority test push (optional 5s delay so owner can lock phone to verify)
app.post('/api/admin/push/test', requireAdmin, async (req, res) => {
  const db = req.db;
  const subs = Array.isArray(db.adminPushSubscriptions) ? db.adminPushSubscriptions : [];
  if (subs.length === 0) {
    return res.status(400).json({
      error: 'No phone subscribed yet. Tap "Enable Phone Push" first, then try again.',
    });
  }
  const rawDelay = Number(req.body?.delayMs);
  const delayMs = Number.isFinite(rawDelay) ? Math.min(6000, Math.max(0, rawDelay)) : 0;
  if (delayMs > 0) {
    await new Promise((r) => setTimeout(r, delayMs));
  }

  const vapid = await ensureVapidKeys(db);
  const subject = db.settings?.email
    ? `mailto:${db.settings.email}`
    : 'mailto:orders@satishpustakbhandar.in';
  webpush.setVapidDetails(subject, vapid.publicKey, vapid.privateKey);

  const payload = JSON.stringify({
    title: 'Test Order Alert — SPB Manager',
    body: 'Lock-screen & background order alerts are working on this phone!',
    url: '/admin?tab=orders',
    vibrate: [300, 120, 300, 120, 500],
    requireInteraction: true,
    tag: 'spb-test-order',
    renotify: true,
    isTest: true,
  });

  let sent = 0;
  let failed = 0;
  const errors = [];
  const expiredEndpoints = new Set();

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          payload,
          { TTL: 300, urgency: 'high' }
        );
        sent++;
      } catch (err) {
        failed++;
        errors.push(err?.statusCode ? `HTTP ${err.statusCode}` : err?.message || 'Push failed');
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          expiredEndpoints.add(sub.endpoint);
        }
      }
    })
  );

  if (expiredEndpoints.size > 0) {
    db.adminPushSubscriptions = subs.filter((s) => !expiredEndpoints.has(s.endpoint));
    await saveDB(db);
  }

  res.json({ ok: sent > 0, sent, failed, devices: db.adminPushSubscriptions.length, errors });
});

app.get('/api/admin/bootstrap', requireAdmin, (req, res) => {
  const db = req.db;
  res.json({
    dashboard: buildDashboardData(db),
    products: db.products || [],
    categories: db.categories || [],
    orders: db.orders || [],
    settings: sanitizeAdminSettings(db.settings || {}),
    coupons: db.coupons || [],
    quotes: db.booklistQuotes || [],
    customers: buildCustomersList(db),
    suppliers: db.suppliers || [],
    purchaseOrders: db.purchaseOrders || [],
    appNotifications: db.appNotifications || [],
  });
});

// ==========================================
// PWA INSTALL TRACKING & PUSH NOTIFICATIONS
// ==========================================

app.post('/api/pwa/install', pwaRateLimit, async (req, res) => {
  const rawId = String(req.body?.deviceId || '').trim();
  if (rawId.length < 8 || rawId.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(rawId)) {
    return res.status(400).json({ error: 'Invalid device identifier.' });
  }
  const rawType = String(req.body?.deviceType || 'mobile').toLowerCase();
  const deviceType = ['mobile', 'tablet', 'desktop'].includes(rawType) ? rawType : 'mobile';
  const platform = String(req.body?.platform || 'Unknown').trim().slice(0, 60);
  const now = new Date().toISOString();

  const db = await loadDB();
  const existing = db.pwaInstalls.find((i) => i.deviceId === rawId);
  if (existing) {
    existing.lastSeenAt = now;
    existing.deviceType = deviceType;
    if (platform) existing.platform = platform;
  } else {
    db.pwaInstalls.unshift({
      deviceId: rawId,
      deviceType,
      platform,
      installedAt: now,
      lastSeenAt: now,
    });
    if (db.pwaInstalls.length > 5000) db.pwaInstalls = db.pwaInstalls.slice(0, 5000);
  }
  await saveDB(db);
  res.json({ ok: true, totalInstalls: db.pwaInstalls.length });
});

app.get('/api/pwa/vapid-public-key', async (_req, res) => {
  const db = await loadDB();
  const vapid = await ensureVapidKeys(db);
  res.json({ publicKey: vapid.publicKey });
});

app.post('/api/pwa/subscribe', pwaRateLimit, async (req, res) => {
  const sub = req.body?.subscription;
  const endpoint = String(sub?.endpoint || '').trim();
  const p256dh = String(sub?.keys?.p256dh || '').trim();
  const auth = String(sub?.keys?.auth || '').trim();
  if (!endpoint.startsWith('https://') || !p256dh || !auth) {
    return res.status(400).json({ error: 'Invalid push subscription.' });
  }
  const deviceId = String(req.body?.deviceId || '').trim().slice(0, 80);
  const rawType = String(req.body?.deviceType || 'mobile').toLowerCase();
  const deviceType = ['mobile', 'tablet', 'desktop'].includes(rawType) ? rawType : 'mobile';

  const db = await loadDB();
  const existing = db.pushSubscriptions.find((s) => s.endpoint === endpoint);
  const now = new Date().toISOString();
  if (existing) {
    existing.keys = { p256dh, auth };
    existing.deviceId = deviceId || existing.deviceId;
    existing.deviceType = deviceType;
    existing.updatedAt = now;
  } else {
    db.pushSubscriptions.unshift({
      id: `ps-${crypto.randomUUID()}`,
      deviceId,
      deviceType,
      endpoint,
      keys: { p256dh, auth },
      createdAt: now,
    });
    if (db.pushSubscriptions.length > 5000) {
      db.pushSubscriptions = db.pushSubscriptions.slice(0, 5000);
    }
  }
  await saveDB(db);
  res.json({ ok: true });
});

app.get('/api/notifications', async (_req, res) => {
  const db = await loadDB();
  const activeList = (db.appNotifications || [])
    .filter((n) => n.active !== false)
    .slice(0, 10)
    .map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      badge: n.badge || 'Update',
      url: n.url || '/',
      createdAt: n.createdAt,
    }));
  res.json({ notifications: activeList });
});

app.post('/api/admin/app-notifications', requireAdmin, async (req, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const message = String(req.body?.message || '').trim().slice(0, 500);
  const badge = String(req.body?.badge || 'Offer').trim().slice(0, 30);
  const rawUrl = String(req.body?.url || '/').trim();
  const safeUrl = rawUrl.startsWith('/') ? rawUrl : '/';

  if (!title || !message) {
    return res.status(400).json({ error: 'Title and message are required.' });
  }

  const db = req.db;
  const vapid = await ensureVapidKeys(db);
  const contactEmail = (db.settings?.email || 'orders@satishpustakbhandar.in').trim();
  const subject = contactEmail.includes('@') ? `mailto:${contactEmail}` : 'https://satish-pustak1.vercel.app';

  const notif = {
    id: `notif-${crypto.randomUUID()}`,
    title,
    message,
    badge: badge || 'Offer',
    url: safeUrl,
    active: true,
    pushSentCount: 0,
    createdAt: new Date().toISOString(),
  };

  let pushSentCount = 0;
  let pushFailedCount = 0;
  const expiredEndpoints = new Set();

  if (Array.isArray(db.pushSubscriptions) && db.pushSubscriptions.length > 0) {
    webpush.setVapidDetails(subject, vapid.publicKey, vapid.privateKey);
    const payload = JSON.stringify({
      title: notif.title,
      body: notif.message,
      badge: notif.badge,
      url: notif.url,
    });
    await Promise.all(
      db.pushSubscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: sub.keys },
            payload,
            { TTL: 86400 }
          );
          pushSentCount++;
        } catch (err) {
          pushFailedCount++;
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            expiredEndpoints.add(sub.endpoint);
          }
        }
      })
    );
    if (expiredEndpoints.size > 0) {
      db.pushSubscriptions = db.pushSubscriptions.filter((s) => !expiredEndpoints.has(s.endpoint));
    }
  }

  notif.pushSentCount = pushSentCount;
  db.appNotifications.unshift(notif);
  if (db.appNotifications.length > 100) {
    db.appNotifications = db.appNotifications.slice(0, 100);
  }
  await saveDB(db);
  res.status(201).json({
    notification: notif,
    pushSentCount,
    pushFailedCount,
    totalSubscribers: db.pushSubscriptions.length,
    pwaSummary: buildPwaSummary(db),
  });
});

app.patch('/api/admin/app-notifications/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  const notif = (db.appNotifications || []).find((n) => n.id === req.params.id);
  if (!notif) return res.status(404).json({ error: 'Notification not found.' });
  if (typeof req.body?.active === 'boolean') notif.active = req.body.active;
  await saveDB(db);
  res.json({ notification: notif });
});

app.delete('/api/admin/app-notifications/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  const before = (db.appNotifications || []).length;
  db.appNotifications = (db.appNotifications || []).filter((n) => n.id !== req.params.id);
  if (db.appNotifications.length === before) {
    return res.status(404).json({ error: 'Notification not found.' });
  }
  await saveDB(db);
  res.json({ ok: true });
});

app.get('/api/admin/dashboard', requireAdmin, (req, res) => {
  res.json(buildDashboardData(req.db));
});

// ==========================================
// ADMIN IMAGE UPLOAD (PERMANENT BLOB)
// ==========================================

app.post('/api/admin/upload', requireAdmin, upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No image file uploaded.' });
  }
  const verified = detectVerifiedImage(req.file.buffer);
  if (!verified) {
    return res.status(400).json({ error: 'Invalid image file. Only genuine JPEG, PNG, or WebP images are allowed.' });
  }
  const fname = `media-${crypto.randomUUID()}${verified.ext}`;
  const url = await savePublicFile('media', fname, req.file.buffer, verified.mime);
  res.json({ url });
});

// ==========================================
// ADMIN BARCODE / ISBN LOOKUP & IMAGE IMPORT
// ==========================================

async function fetchJsonWithTimeout(url, timeoutMs = 5500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'SatishPustakBhandar/1.0 (Admin Barcode Lookup)' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isSafeExternalImageUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function suggestCategoryId(categories, hintText = '', isBook = false) {
  const list = Array.isArray(categories) ? categories : [];
  if (list.length === 0) return '';
  const text = String(hintText || '').toLowerCase();
  if (isBook) {
    const bookCat = list.find((c) => /book|novel|guide|planner/i.test(`${c.name} ${c.slug}`));
    if (bookCat) return bookCat.id;
  }
  const rules = [
    [/notebook|register|diary|copy|pad|paper/i, /notebook|register/i],
    [/pen|pencil|marker|highlighter|ink|gel/i, /pen|writing/i],
    [/paint|brush|sketch|canvas|pastel|crayon|art|craft|colour|color/i, /art|craft/i],
    [/geometry|calculator|ruler|compass|stapler|file|folder|school|office/i, /school|office/i],
    [/gift|hamper|card|wrap|ribbon|box/i, /gift|hamper/i],
    [/book|planner|atlas|dictionary|exam|ncert/i, /book|planner/i],
  ];
  for (const [hintRe, catRe] of rules) {
    if (hintRe.test(text)) {
      const matched = list.find((c) => catRe.test(`${c.name} ${c.slug}`));
      if (matched) return matched.id;
    }
  }
  return list[0].id;
}

app.post('/api/admin/import-image-url', requireAdmin, async (req, res) => {
  const { url } = req.body || {};
  if (!isSafeExternalImageUrl(url)) {
    return res.status(400).json({ error: 'Invalid or unsafe image URL.' });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const imgRes = await fetch(String(url).trim().replace(/^http:\/\//i, 'https://'), {
      signal: controller.signal,
      headers: { 'User-Agent': 'SatishPustakBhandar/1.0' },
    });
    if (!imgRes.ok) {
      return res.status(400).json({ error: 'Could not download remote image.' });
    }
    const contentType = (imgRes.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      return res.status(400).json({ error: 'Remote URL did not return an image.' });
    }
    const arrBuf = await imgRes.arrayBuffer();
    const buf = Buffer.from(arrBuf);
    if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'Image is empty or exceeds 5 MB limit.' });
    }
    const verified = detectVerifiedImage(buf);
    if (!verified) {
      return res.status(400).json({ error: 'Remote file is not a valid JPEG, PNG, or WebP image.' });
    }
    const fname = `barcode-${crypto.randomUUID()}${verified.ext}`;
    const savedUrl = await savePublicFile('media', fname, buf, verified.mime);
    res.json({ url: savedUrl });
  } catch {
    res.status(400).json({ error: 'Failed to import image from URL.' });
  } finally {
    clearTimeout(timer);
  }
});

app.get('/api/admin/barcode-lookup/:code', requireAdmin, async (req, res) => {
  const rawCode = String(req.params.code || '').trim();
  const cleanCode = rawCode.replace(/[\s-]+/g, '').toUpperCase();
  if (!cleanCode || cleanCode.length < 4 || cleanCode.length > 32) {
    return res.status(400).json({ error: 'Please scan or enter a valid barcode / ISBN.' });
  }

  const db = req.db;
  const existing = (db.products || []).find((p) => {
    const skuNorm = String(p.sku || '').replace(/[\s-]+/g, '').toUpperCase();
    return skuNorm === cleanCode;
  });
  if (existing) {
    return res.json({
      found: true,
      existsInStore: true,
      source: 'store-db',
      code: cleanCode,
      product: existing,
    });
  }

  const isIsbn = /^(97[89]\d{10}|\d{9}[\dX])$/.test(cleanCode);
  let suggestion = null;
  let source = '';

  if (isIsbn) {
    // 1) Optional Google Books API (configured in Admin Settings or GOOGLE_BOOKS_API_KEY env var)
    const gbKey = (db.settings?.googleBooksApiKey || process.env.GOOGLE_BOOKS_API_KEY || '').trim();
    if (gbKey) {
      const gb = await fetchJsonWithTimeout(
        `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(cleanCode)}&key=${encodeURIComponent(gbKey)}`
      );
      const vol = gb?.items?.[0]?.volumeInfo;
      if (vol?.title) {
        const authors = Array.isArray(vol.authors) ? vol.authors.join(', ') : '';
        const rawThumb =
          vol.imageLinks?.large ||
          vol.imageLinks?.medium ||
          vol.imageLinks?.thumbnail ||
          vol.imageLinks?.smallThumbnail ||
          '';
        const cover = rawThumb ? rawThumb.replace(/^http:\/\//i, 'https://').replace('&edge=curl', '') : '';
        const highlights = [
          authors ? `Author: ${authors}` : '',
          vol.publisher ? `Publisher: ${vol.publisher}` : '',
          vol.pageCount ? `${vol.pageCount} Pages` : '',
          vol.publishedDate ? `Edition: ${vol.publishedDate}` : '',
          `ISBN: ${cleanCode}`,
        ].filter(Boolean);
        suggestion = {
          name: vol.subtitle ? `${vol.title} — ${vol.subtitle}` : vol.title,
          sku: cleanCode,
          categoryId: suggestCategoryId(db.categories, `${vol.title} ${(vol.categories || []).join(' ')}`, true),
          description: String(vol.description || '').replace(/<[^>]+>/g, '').slice(0, 500),
          highlights,
          image: cover,
          imageAlt: vol.title,
        };
        source = 'google-books';
      }
    }

    // 2) Open Library Books API (100% free, no API key needed)
    if (!suggestion || !suggestion.image) {
      const ol = await fetchJsonWithTimeout(
        `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(cleanCode)}&format=json&jscmd=data`
      );
      const book = ol?.[`ISBN:${cleanCode}`];
      if (book?.title) {
        const olCover = book.cover?.large || book.cover?.medium || book.cover?.small || '';
        if (!suggestion) {
          const authors = Array.isArray(book.authors) ? book.authors.map((a) => a.name).join(', ') : '';
          const pub = Array.isArray(book.publishers) ? book.publishers[0]?.name : '';
          suggestion = {
            name: book.subtitle ? `${book.title} — ${book.subtitle}` : book.title,
            sku: cleanCode,
            categoryId: suggestCategoryId(db.categories, book.title, true),
            description:
              typeof book.notes === 'string'
                ? book.notes.slice(0, 500)
                : `${book.title}${authors ? ` by ${authors}` : ''}${pub ? ` (${pub})` : ''}.`,
            highlights: [
              authors ? `Author: ${authors}` : '',
              pub ? `Publisher: ${pub}` : '',
              book.number_of_pages ? `${book.number_of_pages} Pages` : '',
              `ISBN: ${cleanCode}`,
            ].filter(Boolean),
            image: olCover || `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(cleanCode)}-L.jpg?default=false`,
            imageAlt: book.title,
          };
          source = 'open-library';
        } else if (olCover) {
          suggestion.image = olCover;
        }
      }
    }

    // 3) Fallback to Open Library Search API (catches ISBNs indexed under edition search)
    if (!suggestion) {
      const olSearch = await fetchJsonWithTimeout(
        `https://openlibrary.org/search.json?isbn=${encodeURIComponent(cleanCode)}&limit=1`
      );
      const doc = olSearch?.docs?.[0];
      if (doc?.title) {
        const authors = Array.isArray(doc.author_name) ? doc.author_name.join(', ') : '';
        const pub = Array.isArray(doc.publisher) ? doc.publisher[0] : '';
        const cover = doc.cover_i
          ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`
          : '';
        suggestion = {
          name: doc.title,
          sku: cleanCode,
          categoryId: suggestCategoryId(db.categories, doc.title, true),
          description: `${doc.title}${authors ? ` by ${authors}` : ''}${pub ? ` (${pub})` : ''}.`,
          highlights: [
            authors ? `Author: ${authors}` : '',
            pub ? `Publisher: ${pub}` : '',
            doc.first_publish_year ? `Published: ${doc.first_publish_year}` : '',
            `ISBN: ${cleanCode}`,
          ].filter(Boolean),
          image: cover,
          imageAlt: doc.title,
        };
        source = 'open-library';
      }
    }
  } else {
    // Non-ISBN stationery / product EAN-13 / UPC lookup
    const opf = await fetchJsonWithTimeout(
      `https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(cleanCode)}.json`
    );
    const prod = opf?.status === 1 ? opf.product : null;
    if (prod?.product_name) {
      const title = prod.brands
        ? `${prod.brands} ${prod.product_name}`.trim()
        : prod.product_name.trim();
      suggestion = {
        name: title,
        sku: cleanCode,
        categoryId: suggestCategoryId(db.categories, `${title} ${prod.categories || ''}`, false),
        description: String(prod.generic_name || prod.categories || '').slice(0, 400),
        highlights: [
          prod.brands ? `Brand: ${prod.brands}` : '',
          prod.quantity ? `Pack: ${prod.quantity}` : '',
          `Barcode: ${cleanCode}`,
        ].filter(Boolean),
        image: prod.image_front_url || prod.image_url || '',
        imageAlt: title,
      };
      source = 'open-products-facts';
    }

    if (!suggestion) {
      const upc = await fetchJsonWithTimeout(
        `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(cleanCode)}`
      );
      const item = upc?.items?.[0];
      if (item?.title) {
        const img = Array.isArray(item.images) ? item.images.find((u) => /^https?:\/\//i.test(u)) || '' : '';
        suggestion = {
          name: item.title.trim(),
          sku: cleanCode,
          categoryId: suggestCategoryId(db.categories, `${item.title} ${item.category || ''}`, false),
          description: String(item.description || '').slice(0, 450),
          highlights: [
            item.brand ? `Brand: ${item.brand}` : '',
            item.model ? `Model: ${item.model}` : '',
            `Barcode: ${cleanCode}`,
          ].filter(Boolean),
          image: img,
          imageAlt: item.title.trim(),
        };
        source = 'upcitemdb';
      }
    }
  }

  res.json({
    found: Boolean(suggestion),
    existsInStore: false,
    source: source || 'manual',
    code: cleanCode,
    suggestion: suggestion || {
      name: '',
      sku: cleanCode,
      categoryId: db.categories?.[0]?.id || '',
      description: '',
      highlights: [],
      image: '',
      imageAlt: '',
    },
  });
});

app.post('/api/admin/ai-scan-product', requireAdmin, upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please capture or upload a product photo.' });
  }
  const db = req.db;
  const apiKey = (db.settings?.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(400).json({
      error: 'Gemini API Key is not configured yet. Add your free key in Admin → Settings first.',
    });
  }

  const verified = detectVerifiedImage(req.file.buffer);
  if (!verified) {
    return res.status(400).json({ error: 'Invalid image file. Only genuine JPEG, PNG, or WebP photos are allowed.' });
  }
  const sku = String(req.body?.sku || '').trim();
  const fname = `ai-prod-${crypto.randomUUID()}${verified.ext}`;
  const savedImageUrl = await savePublicFile('media', fname, req.file.buffer, verified.mime);

  const catList = (db.categories || []).map((c) => `${c.id} (${c.name})`).join(', ');
  const prompt = [
    'You are an assistant for an Indian stationery, books, and gift shop ("Satish Pustak Bhandar").',
    'Inspect this product photo and extract accurate retail listing details.',
    `Available categories (choose ONE exact id): ${catList}`,
    'Return ONLY a valid raw JSON object (no markdown fences, no commentary) with these exact keys:',
    '{',
    '  "name": "Clear product title with brand, model, or pack size",',
    '  "mrp": 0,',
    '  "categoryId": "matching category id from list above",',
    '  "description": "Concise 1-2 sentence customer-friendly product description",',
    '  "highlights": ["Short bullet 1", "Short bullet 2", "Short bullet 3"],',
    '  "badge": "Optional short tag like New Arrival, Exam Ready, Gift Pick, or empty string"',
    '}',
    'Rules: If MRP (in INR) is clearly printed on the box/cover, put that number in "mrp", otherwise 0. Keep highlights factual based on what is visible.',
  ].join('\n');

  try {
    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      input: [
        {
          type: 'image',
          mime_type: verified.mime,
          data: req.file.buffer.toString('base64'),
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
    });

    const rawText = String(interaction?.output_text || '').trim();
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};

    const validCategoryIds = new Set((db.categories || []).map((c) => c.id));
    const categoryId = validCategoryIds.has(parsed.categoryId)
      ? parsed.categoryId
      : suggestCategoryId(db.categories, `${parsed.name || ''} ${parsed.description || ''}`, false);

    const mrpNum = Math.max(0, Math.round(Number(parsed.mrp) || 0));
    const cleanName = String(parsed.name || '').trim();
    const highlights = Array.isArray(parsed.highlights)
      ? parsed.highlights.map((h) => String(h).trim()).filter(Boolean).slice(0, 5)
      : [];

    res.json({
      ok: true,
      suggestion: {
        name: cleanName,
        sku,
        categoryId,
        mrp: mrpNum > 0 ? mrpNum : '',
        price: mrpNum > 0 ? mrpNum : '',
        badge: String(parsed.badge || '').trim().slice(0, 24),
        description: String(parsed.description || '').trim().slice(0, 500),
        highlights,
        image: savedImageUrl,
        imageAlt: cleanName || 'Product photo',
      },
    });
  } catch (err) {
    res.status(502).json({
      error: `AI scan failed (${err?.message || 'check Gemini API key'}). Your photo was saved — you can still add manually.`,
      savedImageUrl,
    });
  }
});

// ==========================================
// ADMIN PRODUCTS CRUD
// ==========================================

app.get('/api/admin/products', requireAdmin, (req, res) => {
  res.json({ products: req.db.products });
});

app.post('/api/admin/products/seed-empty', requireAdmin, async (req, res) => {
  const db = req.db;
  const seed = createSeedData();
  const occupiedCategoryIds = new Set(
    (db.products || []).filter((p) => p.active !== false).map((p) => p.categoryId)
  );
  const existingIds = new Set((db.products || []).map((p) => p.id));
  const toAdd = (seed.products || []).filter(
    (sp) => !occupiedCategoryIds.has(sp.categoryId) && !existingIds.has(sp.id)
  );
  if (toAdd.length > 0) {
    db.products = [...(db.products || []), ...toAdd];
    await saveDB(db);
  }
  res.json({ addedCount: toAdd.length, products: db.products });
});

const PHOTO_LABELS = ['Front Photo', 'Back Photo', 'Photo 3', 'Photo 4'];

function normalizeProductImages(rawImages, fallbackUrl = '', fallbackAlt = '') {
  const arr = Array.isArray(rawImages) ? rawImages.slice(0, 4) : [];
  const normalized = PHOTO_LABELS.map((label, idx) => {
    const item = arr[idx] || {};
    const url = idx === 0 ? String(item.url || fallbackUrl || '').trim() : String(item.url || '').trim();
    const alt = idx === 0 ? String(item.alt || fallbackAlt || '').trim() : String(item.alt || '').trim();
    return { label: item.label || label, url, alt };
  });
  return normalized.filter((img, idx) => idx === 0 || Boolean(img.url));
}

app.post('/api/admin/products', requireAdmin, async (req, res) => {
  const db = req.db;
  const {
    name,
    sku,
    categoryId,
    price,
    mrp,
    stock,
    image,
    imageAlt,
    images,
    featured,
    badge,
    description,
    highlights,
    seoTitle,
    seoDescription,
    active,
  } = req.body || {};

  if (!name?.trim() || !categoryId || Number(price) <= 0) {
    return res.status(400).json({ error: 'Product name, category, and valid price are required.' });
  }

  const normalizedImages = normalizeProductImages(
    images,
    image?.trim() || '/images/products/notebooks-set.jpg',
    imageAlt?.trim() || ''
  );
  const primaryUrl = normalizedImages[0]?.url || image?.trim() || '/images/products/notebooks-set.jpg';
  const primaryAlt = normalizedImages[0]?.alt || (imageAlt || '').trim();

  const product = {
    id: `prod-${Date.now()}`,
    name: name.trim(),
    sku: (sku || `SPB-${Math.floor(1000 + Math.random() * 9000)}`).trim(),
    categoryId,
    price: Number(price),
    mrp: Number(mrp) || Number(price),
    stock: Math.max(0, parseInt(stock, 10) || 0),
    image: primaryUrl,
    imageAlt: primaryAlt,
    images: normalizedImages,
    featured: Boolean(featured),
    badge: (badge || '').trim(),
    description: (description || '').trim(),
    seoTitle: (seoTitle || '').trim(),
    seoDescription: (seoDescription || '').trim(),
    reviews: [],
    highlights: Array.isArray(highlights)
      ? highlights.map((h) => String(h).trim()).filter(Boolean)
      : String(highlights || '')
          .split('\n')
          .map((h) => h.trim())
          .filter(Boolean),
    active: active !== false,
    createdAt: new Date().toISOString(),
  };

  db.products.unshift(product);
  await saveDB(db);
  res.status(201).json({ product });
});

function parseBoolFlag(val, defaultVal = false) {
  if (typeof val === 'boolean') return val;
  if (val === undefined || val === null || val === '') return defaultVal;
  const s = String(val).trim().toLowerCase();
  if (['true', '1', 'yes', 'y'].includes(s)) return true;
  if (['false', '0', 'no', 'n'].includes(s)) return false;
  return defaultVal;
}

function escapeCsvCell(val) {
  let s = val === undefined || val === null ? '' : String(val);
  // Prevent CSV/Excel formula injection
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

app.get('/api/admin/products/export-csv', requireAdmin, async (req, res) => {
  const db = req.db;
  const catNameById = new Map((db.categories || []).map((c) => [c.id, c.name]));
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
  const rows = (db.products || []).map((p) =>
    [
      p.name || '',
      p.sku || '',
      catNameById.get(p.categoryId) || p.categoryId || '',
      p.price ?? '',
      p.mrp ?? '',
      p.stock ?? 0,
      p.badge || '',
      p.featured ? 'true' : 'false',
      p.active === false ? 'false' : 'true',
      p.description || '',
      Array.isArray(p.highlights) ? p.highlights.join(' | ') : '',
      p.image || '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="satish-pustak-products.csv"');
  res.send(csv);
});

app.post('/api/admin/products/bulk', requireAdmin, async (req, res) => {
  const db = req.db;
  const { products: incoming, mode = 'upsert', autoCreateCategories = false } = req.body || {};

  if (!Array.isArray(incoming) || incoming.length === 0) {
    return res.status(400).json({ error: 'Please provide at least one product to import.' });
  }
  if (incoming.length > 500) {
    return res.status(400).json({ error: 'Maximum 500 products per batch. Split larger files into batches.' });
  }

  if (!Array.isArray(db.categories)) db.categories = [];
  const categories = db.categories;
  const resolveOrCreateCategoryId = (rawId, rawName) => {
    const candidates = [rawId, rawName].map((v) => String(v || '').trim()).filter(Boolean);
    for (const c of candidates) {
      const key = c.toLowerCase();
      const match = categories.find(
        (cat) =>
          String(cat.id).toLowerCase() === key ||
          String(cat.slug || '').toLowerCase() === key ||
          String(cat.name || '').toLowerCase() === key
      );
      if (match) return match.id;
    }
    const newName = String(rawName || rawId || '').trim();
    if (autoCreateCategories && newName) {
      const slug = slugify(newName) || `cat-${Date.now()}`;
      const newCat = {
        id: `cat-${slug}-${Math.floor(100 + Math.random() * 900)}`,
        name: newName,
        slug,
        icon: /book|exam|novel|guide/i.test(newName)
          ? 'Bookmark'
          : /pen|pencil|writing/i.test(newName)
            ? 'PenTool'
            : /art|craft|paint/i.test(newName)
              ? 'Palette'
              : /gift|hamper/i.test(newName)
                ? 'Gift'
                : 'BookOpen',
      };
      categories.push(newCat);
      return newCat.id;
    }
    return null;
  };

  const existingBySku = new Map();
  (db.products || []).forEach((p, idx) => {
    const k = String(p.sku || '').trim().toLowerCase();
    if (k) existingBySku.set(k, idx);
  });

  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors = [];
  const newProducts = [];
  const baseTs = Date.now();

  const parseNum = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    const cleaned = String(v ?? '').replace(/[₹,]/g, '').replace(/\b(rs\.?|inr)\b/gi, '').trim();
    return cleaned ? Number(cleaned) : NaN;
  };

  incoming.forEach((raw, idx) => {
    const rowNum = raw?.__rowNum || idx + 2;
    const name = String(raw?.name || '').trim();
    const categoryId = resolveOrCreateCategoryId(raw?.categoryId, raw?.category);
    const rawPrice = parseNum(raw?.price);
    const rawMrp = parseNum(raw?.mrp);
    const price = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : rawMrp;
    const mrp = Number.isFinite(rawMrp) && rawMrp > 0 ? rawMrp : price;
    const parsedStock = parseNum(raw?.stock);
    const stock = Number.isFinite(parsedStock) ? Math.max(0, Math.round(parsedStock)) : 0;

    if (!name) {
      errors.push({ row: rowNum, message: 'Missing product name.' });
      skipped++;
      return;
    }
    if (!categoryId) {
      errors.push({
        row: rowNum,
        name,
        message: `Unknown category "${raw?.category || raw?.categoryId || ''}".`,
      });
      skipped++;
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      errors.push({ row: rowNum, name, message: 'Invalid price (must be > 0).' });
      skipped++;
      return;
    }

    const sku = String(raw?.sku || `SPB-${Math.floor(1000 + Math.random() * 9000)}-${idx}`).trim();
    const skuKey = sku.toLowerCase();
    const imageUrl = String(raw?.image || '').trim() || '/images/products/notebooks-set.jpg';
    const imageAlt = String(raw?.imageAlt || '').trim();
    const normalizedImages = normalizeProductImages(raw?.images, imageUrl, imageAlt);
    const primaryUrl = normalizedImages[0]?.url || imageUrl;
    const primaryAlt = normalizedImages[0]?.alt || imageAlt;

    const highlights = Array.isArray(raw?.highlights)
      ? raw.highlights.map((h) => String(h).trim()).filter(Boolean)
      : String(raw?.highlights || '')
          .split(/\||\r?\n/)
          .map((h) => h.trim())
          .filter(Boolean);

    const existingIdx = existingBySku.get(skuKey);
    if (existingIdx !== undefined && mode === 'skip-duplicates') {
      skipped++;
      return;
    }

    if (existingIdx !== undefined && existingIdx >= 0 && mode === 'upsert') {
      const prev = db.products[existingIdx];
      const keepImage = !String(raw?.image || '').trim();
      db.products[existingIdx] = {
        ...prev,
        name,
        sku,
        categoryId,
        price,
        mrp,
        stock,
        image: keepImage ? prev.image : primaryUrl,
        imageAlt: keepImage ? prev.imageAlt : primaryAlt,
        images: keepImage ? prev.images : normalizedImages,
        featured: raw?.featured !== undefined && raw?.featured !== '' ? parseBoolFlag(raw.featured, prev.featured) : prev.featured,
        badge: raw?.badge !== undefined && raw?.badge !== '' ? String(raw.badge).trim() : prev.badge,
        description: raw?.description !== undefined && raw?.description !== '' ? String(raw.description).trim() : prev.description,
        highlights: highlights.length > 0 ? highlights : prev.highlights,
        active: raw?.active !== undefined && raw?.active !== '' ? parseBoolFlag(raw.active, prev.active !== false) : prev.active,
      };
      updated++;
      return;
    }

    const product = {
      id: `prod-${baseTs}-${idx}`,
      name,
      sku,
      categoryId,
      price,
      mrp,
      stock,
      image: primaryUrl,
      imageAlt: primaryAlt,
      images: normalizedImages,
      featured: parseBoolFlag(raw?.featured, false),
      badge: String(raw?.badge || '').trim(),
      description: String(raw?.description || '').trim(),
      seoTitle: String(raw?.seoTitle || '').trim(),
      seoDescription: String(raw?.seoDescription || '').trim(),
      reviews: [],
      highlights,
      active: parseBoolFlag(raw?.active, true),
      createdAt: new Date().toISOString(),
    };
    newProducts.push(product);
    existingBySku.set(skuKey, -1); // prevent duplicate SKU within same batch from double-creating if upsert
    created++;
  });

  if (newProducts.length > 0) {
    db.products = [...newProducts, ...(db.products || [])];
  }

  if (created > 0 || updated > 0) {
    await saveDB(db);
  }

  res.status(200).json({
    created,
    updated,
    skipped,
    errors,
    totalProcessed: incoming.length,
  });
});

app.put('/api/admin/products/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  const idx = db.products.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Product not found.' });

  const prev = db.products[idx];
  const body = req.body || {};
  const highlights =
    body.highlights !== undefined
      ? Array.isArray(body.highlights)
        ? body.highlights.map((h) => String(h).trim()).filter(Boolean)
        : String(body.highlights)
            .split('\n')
            .map((h) => h.trim())
            .filter(Boolean)
      : prev.highlights;

  const normalizedImages =
    body.images !== undefined
      ? normalizeProductImages(
          body.images,
          body.image !== undefined ? String(body.image).trim() : prev.image,
          body.imageAlt !== undefined ? String(body.imageAlt).trim() : prev.imageAlt || ''
        )
      : prev.images;

  const primaryImage =
    normalizedImages?.[0]?.url || (body.image !== undefined ? String(body.image).trim() : prev.image);
  const primaryAlt =
    normalizedImages?.[0]?.alt ?? (body.imageAlt !== undefined ? String(body.imageAlt).trim() : prev.imageAlt || '');

  db.products[idx] = {
    ...prev,
    name: body.name !== undefined ? String(body.name).trim() : prev.name,
    sku: body.sku !== undefined ? String(body.sku).trim() : prev.sku,
    categoryId: body.categoryId ?? prev.categoryId,
    price: body.price !== undefined ? Number(body.price) : prev.price,
    mrp: body.mrp !== undefined ? Number(body.mrp) : prev.mrp,
    stock: body.stock !== undefined ? Math.max(0, parseInt(body.stock, 10) || 0) : prev.stock,
    image: primaryImage,
    imageAlt: primaryAlt,
    ...(normalizedImages ? { images: normalizedImages } : {}),
    featured: body.featured !== undefined ? Boolean(body.featured) : prev.featured,
    badge: body.badge !== undefined ? String(body.badge).trim() : prev.badge,
    description: body.description !== undefined ? String(body.description).trim() : prev.description,
    seoTitle: body.seoTitle !== undefined ? String(body.seoTitle).trim() : prev.seoTitle || '',
    seoDescription:
      body.seoDescription !== undefined ? String(body.seoDescription).trim() : prev.seoDescription || '',
    highlights,
    active: body.active !== undefined ? Boolean(body.active) : prev.active,
  };

  await saveDB(db);
  res.json({ product: db.products[idx] });
});

app.post('/api/products/:id/reviews', requireCustomer, async (req, res) => {
  const { rating, comment } = req.body || {};
  const user = req.customer;
  const numRating = Math.min(5, Math.max(1, parseInt(rating, 10) || 0));
  const cleanComment = String(comment || '').trim();
  if (numRating < 1 || !cleanComment) {
    return res.status(400).json({ error: 'Rating (1-5) and review comment are required.' });
  }
  const db = req.db;
  const product = (db.products || []).find((p) => p.id === req.params.id && p.active !== false);
  if (!product) {
    return res.status(404).json({ error: 'Product not found.' });
  }

  const userPhone = normalizePhone(user.phone);
  const userEmail = (user.email || '').toLowerCase();
  const hasPurchased = (db.orders || []).some((o) => {
    if (o.status === 'Cancelled') return false;
    const ownerMatch =
      (o.userId && o.userId === user.id) ||
      (userPhone.length === 10 && normalizePhone(o.phone) === userPhone) ||
      (userEmail && o.customerEmail && o.customerEmail.toLowerCase() === userEmail);
    if (!ownerMatch) return false;
    return (o.items || []).some((it) => it.productId === product.id);
  });

  if (!hasPurchased) {
    return res.status(403).json({
      error: 'Only verified customers who have purchased this product can leave feedback.',
    });
  }

  const review = {
    id: `rev-${Date.now()}`,
    userId: user.id,
    authorName: user.name || 'Customer',
    authorPhone: user.phone || '',
    authorEmail: user.email || '',
    verifiedPurchase: true,
    rating: numRating,
    comment: cleanComment.slice(0, 500),
    createdAt: new Date().toISOString(),
  };
  product.reviews = [review, ...(Array.isArray(product.reviews) ? product.reviews : [])].slice(0, 50);
  await saveDB(db);
  res.status(201).json({ product, review });
});

app.delete('/api/admin/products/:productId/reviews/:reviewId', requireAdmin, async (req, res) => {
  const db = req.db;
  const product = (db.products || []).find((p) => p.id === req.params.productId);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  product.reviews = (product.reviews || []).filter((r) => r.id !== req.params.reviewId);
  await saveDB(db);
  res.json({ ok: true, product });
});

app.delete('/api/admin/products/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  const before = db.products.length;
  db.products = db.products.filter((p) => p.id !== req.params.id);
  if (db.products.length === before) return res.status(404).json({ error: 'Product not found.' });
  await saveDB(db);
  res.json({ ok: true });
});

// ==========================================
// ADMIN CATEGORIES CRUD
// ==========================================

app.get('/api/admin/categories', requireAdmin, (req, res) => {
  res.json({ categories: req.db.categories });
});

app.post('/api/admin/categories', requireAdmin, async (req, res) => {
  const { name, icon } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Category name is required.' });
  const db = req.db;
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const category = {
    id: `cat-${Date.now()}`,
    name: name.trim(),
    slug: slug || `category-${Date.now()}`,
    icon: icon || 'Tag',
  };
  db.categories.push(category);
  await saveDB(db);
  res.status(201).json({ category });
});

app.delete('/api/admin/categories/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  const inUse = db.products.some((p) => p.categoryId === req.params.id);
  if (inUse) {
    return res
      .status(400)
      .json({ error: 'Cannot delete a category that still has products. Move or delete those products first.' });
  }
  db.categories = db.categories.filter((c) => c.id !== req.params.id);
  await saveDB(db);
  res.json({ ok: true });
});

// ==========================================
// ADMIN ORDERS MANAGEMENT
// ==========================================

app.get('/api/admin/orders', requireAdmin, (req, res) => {
  res.json({ orders: req.db.orders });
});

app.delete('/api/admin/orders/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  const idx = db.orders.findIndex((o) => o.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Order not found.' });
  db.orders.splice(idx, 1);
  await saveDB(db);
  res.json({ ok: true });
});

app.patch('/api/admin/orders/:id/status', requireAdmin, async (req, res) => {
  const { status } = req.body || {};
  const allowed = ['Pending', 'Confirmed', 'Packed', 'Shipped', 'Delivered', 'Cancelled'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid order status.' });
  }
  const db = req.db;
  const order = db.orders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });

  order.status = status;
  order.updatedAt = new Date().toISOString();

  // Notify customer by email & record activity when order status changes
  if (order.customerEmail) {
    const emailRes = await sendActivityEmail({
      to: order.customerEmail,
      customerName: order.customerName,
      badge: 'Order Status Update',
      title: `Order ${order.orderNumber} is now ${status}`,
      details: [
        `Order ID: <strong>${order.orderNumber}</strong>`,
        `Current Status: <strong>${status}</strong>`,
        `Order Total: ₹${Number(order.total || 0).toLocaleString('en-IN')} (${order.paymentMethod})`,
      ],
      settings: db.settings,
    });
    const matchedUser = (db.users || []).find(
      (u) => u.id === order.userId || normalizePhone(u.phone) === normalizePhone(order.phone)
    );
    if (matchedUser) {
      addUserActivity(
        matchedUser,
        `Order ${order.orderNumber} → ${status}`,
        `Order status updated to ${status}`,
        emailRes?.previewUrl || ''
      );
    }
  }

  await saveDB(db);
  res.json({ order });
});

// ==========================================
// ADMIN COUPONS CRUD
// ==========================================

app.get('/api/admin/coupons', requireAdmin, (req, res) => {
  res.json({ coupons: req.db.coupons || [] });
});

app.post('/api/admin/coupons', requireAdmin, async (req, res) => {
  const { code, type, value, minOrder, description } = req.body || {};
  if (!code?.trim() || Number(value) <= 0) {
    return res.status(400).json({ error: 'Coupon code and valid discount value are required.' });
  }
  const db = req.db;
  const normalized = code.trim().toUpperCase().replace(/\s+/g, '');
  if ((db.coupons || []).some((c) => c.code.toUpperCase() === normalized)) {
    return res.status(400).json({ error: 'A coupon with this code already exists.' });
  }
  const coupon = {
    id: `cpn-${Date.now()}`,
    code: normalized,
    type: type === 'percent' ? 'percent' : 'flat',
    value: Number(value),
    minOrder: Math.max(0, Number(minOrder) || 0),
    description: (description || '').trim(),
    active: true,
  };
  db.coupons = [coupon, ...(db.coupons || [])];
  await saveDB(db);
  res.status(201).json({ coupon });
});

app.patch('/api/admin/coupons/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  const coupon = (db.coupons || []).find((c) => c.id === req.params.id);
  if (!coupon) return res.status(404).json({ error: 'Coupon not found.' });
  if (req.body.active !== undefined) coupon.active = Boolean(req.body.active);
  await saveDB(db);
  res.json({ coupon });
});

app.delete('/api/admin/coupons/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  db.coupons = (db.coupons || []).filter((c) => c.id !== req.params.id);
  await saveDB(db);
  res.json({ ok: true });
});

// ==========================================
// ADMIN BOOKLIST QUOTES MANAGEMENT
// ==========================================

app.get('/api/admin/booklist-quotes', requireAdmin, (req, res) => {
  res.json({ quotes: req.db.booklistQuotes || [] });
});

app.patch('/api/admin/booklist-quotes/:id/status', requireAdmin, async (req, res) => {
  const { status } = req.body || {};
  const allowed = ['New', 'Quoted', 'Completed'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  const db = req.db;
  const q = (db.booklistQuotes || []).find((item) => item.id === req.params.id);
  if (!q) return res.status(404).json({ error: 'Quote request not found.' });
  q.status = status;
  await saveDB(db);
  res.json({ quote: q });
});

app.delete('/api/admin/booklist-quotes/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  db.booklistQuotes = (db.booklistQuotes || []).filter((item) => item.id !== req.params.id);
  await saveDB(db);
  res.json({ ok: true });
});

// ==========================================
// ADMIN CUSTOMERS CRM & UPSELL CAMPAIGNS
// ==========================================

app.get('/api/admin/customers', requireAdmin, (req, res) => {
  res.json({ customers: buildCustomersList(req.db) });
});

app.post('/api/admin/customers/send-email', requireAdmin, async (req, res) => {
  const { recipients, subject, message, couponCode } = req.body || {};
  if (!subject?.trim() || !message?.trim()) {
    return res.status(400).json({ error: 'Email subject and message are required.' });
  }
  const result = await sendPromoEmail({
    recipients,
    subject: subject.trim(),
    message: message.trim(),
    couponCode: (couponCode || '').trim().toUpperCase(),
    settings: req.db.settings,
  });
  if (result.sentCount === 0 && result.error) {
    return res.status(400).json({ error: result.error, previewUrl: result.previewUrl });
  }
  res.json(result);
});

// ==========================================
// ADMIN SUPPLIERS & PURCHASE ORDERS (PO)
// ==========================================

app.get('/api/admin/suppliers', requireAdmin, (req, res) => {
  res.json({ suppliers: req.db.suppliers || [] });
});

app.post('/api/admin/suppliers', requireAdmin, async (req, res) => {
  const { name, company, whatsapp, email, city, gstin, category, notes } = req.body || {};
  if (!name?.trim() || !whatsapp?.trim()) {
    return res.status(400).json({ error: 'Supplier name and WhatsApp number are required.' });
  }
  const db = req.db;
  const supplier = {
    id: `sup-${Date.now()}`,
    name: name.trim(),
    company: (company || '').trim(),
    whatsapp: whatsapp.trim(),
    email: (email || '').trim(),
    city: (city || '').trim(),
    gstin: (gstin || '').trim(),
    category: (category || '').trim(),
    notes: (notes || '').trim(),
    createdAt: new Date().toISOString(),
  };
  db.suppliers = [supplier, ...(db.suppliers || [])];
  await saveDB(db);
  res.status(201).json({ supplier });
});

app.put('/api/admin/suppliers/:id', requireAdmin, async (req, res) => {
  const { name, company, whatsapp, email, city, gstin, category, notes } = req.body || {};
  if (!name?.trim() || !whatsapp?.trim()) {
    return res.status(400).json({ error: 'Supplier name and WhatsApp number are required.' });
  }
  const db = req.db;
  const supplier = (db.suppliers || []).find((s) => s.id === req.params.id);
  if (!supplier) return res.status(404).json({ error: 'Supplier not found.' });
  supplier.name = name.trim();
  supplier.company = (company || '').trim();
  supplier.whatsapp = whatsapp.trim();
  supplier.email = (email || '').trim();
  supplier.city = (city || '').trim();
  supplier.gstin = (gstin || '').trim();
  supplier.category = (category || '').trim();
  supplier.notes = (notes || '').trim();
  supplier.updatedAt = new Date().toISOString();
  await saveDB(db);
  res.json({ supplier });
});

app.delete('/api/admin/suppliers/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  db.suppliers = (db.suppliers || []).filter((s) => s.id !== req.params.id);
  await saveDB(db);
  res.json({ ok: true });
});

app.get('/api/admin/purchase-orders', requireAdmin, (req, res) => {
  res.json({ purchaseOrders: req.db.purchaseOrders || [] });
});

app.delete('/api/admin/purchase-orders/:id', requireAdmin, async (req, res) => {
  const db = req.db;
  const before = (db.purchaseOrders || []).length;
  db.purchaseOrders = (db.purchaseOrders || []).filter((p) => p.id !== req.params.id);
  if (db.purchaseOrders.length === before) {
    return res.status(404).json({ error: 'Purchase Order not found.' });
  }
  await saveDB(db);
  res.json({ ok: true });
});

app.post('/api/admin/purchase-orders', requireAdmin, async (req, res) => {
  const { supplierId, supplierName, supplierWhatsapp, notes, items } = req.body || {};
  if (!supplierName?.trim() || !supplierWhatsapp?.trim()) {
    return res.status(400).json({ error: 'Supplier name and WhatsApp number are required.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Add at least one item to the Purchase Order.' });
  }
  const db = req.db;
  const seq = db.nextPoSeq || 1001;
  db.nextPoSeq = seq + 1;

  const cleanItems = items
    .filter((it) => it.name?.trim() && Number(it.quantity) > 0)
    .map((it) => ({
      productId: it.productId || '',
      sku: it.sku || '',
      name: it.name.trim(),
      quantity: Math.max(1, parseInt(it.quantity, 10) || 1),
      unitCost: Math.max(0, Number(it.unitCost) || 0),
    }));

  const estimatedTotal = cleanItems.reduce((s, it) => s + it.quantity * it.unitCost, 0);

  const po = {
    id: `po-${seq}`,
    poNumber: `PO-${seq}`,
    supplierId: supplierId || '',
    supplierName: supplierName.trim(),
    supplierWhatsapp: supplierWhatsapp.trim(),
    notes: (notes || '').trim(),
    items: cleanItems,
    estimatedTotal,
    status: 'Sent',
    stockAdded: false,
    createdAt: new Date().toISOString(),
  };

  db.purchaseOrders = [po, ...(db.purchaseOrders || [])];
  await saveDB(db);
  res.status(201).json({ purchaseOrder: po });
});

app.patch('/api/admin/purchase-orders/:id/status', requireAdmin, async (req, res) => {
  const { status } = req.body || {};
  const allowed = ['Draft', 'Sent', 'Received', 'Cancelled'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid PO status.' });
  const db = req.db;
  const po = (db.purchaseOrders || []).find((p) => p.id === req.params.id);
  if (!po) return res.status(404).json({ error: 'Purchase Order not found.' });

  // Automatically restock inventory when PO is marked Received for the first time!
  if (status === 'Received' && !po.stockAdded) {
    for (const it of po.items || []) {
      if (it.productId) {
        const prod = db.products.find((p) => p.id === it.productId);
        if (prod) prod.stock = (prod.stock || 0) + (it.quantity || 0);
      }
    }
    po.stockAdded = true;
  }

  po.status = status;
  po.updatedAt = new Date().toISOString();
  await saveDB(db);
  res.json({ purchaseOrder: po });
});

// ==========================================
// ADMIN STORE SETTINGS
// ==========================================

app.get('/api/admin/settings', requireAdmin, (req, res) => {
  res.json({ settings: sanitizeAdminSettings(req.db.settings) });
});

app.get('/api/admin/database/export', requireAdmin, (req, res) => {
  const db = req.db;
  const { smtpPass, razorpayKeySecret, googleBooksApiKey, geminiApiKey, ...safeSettings } = db.settings || {};
  const payload = {
    exportedAt: new Date().toISOString(),
    settings: safeSettings,
    categories: db.categories || [],
    products: db.products || [],
    orders: db.orders || [],
    coupons: db.coupons || [],
    booklistQuotes: db.booklistQuotes || [],
    suppliers: db.suppliers || [],
    purchaseOrders: db.purchaseOrders || [],
    users: (db.users || []).map(({ passwordHash, verificationCode, ...u }) => u),
  };
  const dateStr = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="satish-pustak-backup-${dateStr}.json"`
  );
  res.send(JSON.stringify(payload, null, 2));
});

app.get('/api/admin/orders/export-csv', requireAdmin, (req, res) => {
  const orders = req.db.orders || [];
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const header = [
    'Order Number',
    'Date',
    'Customer Name',
    'Phone',
    'Email',
    'Payment Method',
    'Payment Status',
    'Order Status',
    'Subtotal',
    'Discount',
    'Delivery Charge',
    'Total',
    'Address',
    'Items',
  ].join(',');
  const rows = orders.map((o) => {
    const fullAddr = [o.address, o.city, o.pincode].filter(Boolean).join(', ');
    const itemList = (o.items || []).map((i) => `${i.name} x${i.quantity}`).join('; ');
    return [
      esc(o.orderNumber),
      esc(o.createdAt),
      esc(o.customerName),
      esc(o.phone),
      esc(o.customerEmail),
      esc(o.paymentMethod),
      esc(o.paymentStatus),
      esc(o.status),
      o.subtotal ?? 0,
      o.discount ?? 0,
      o.deliveryCharge ?? 0,
      o.total ?? 0,
      esc(fullAddr),
      esc(itemList),
    ].join(',');
  });
  const dateStr = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="orders-${dateStr}.csv"`);
  res.send(`\uFEFF${[header, ...rows].join('\n')}`);
});

app.delete('/api/admin/database/clear', requireAdmin, async (req, res) => {
  const { target } = req.body || {};
  const db = req.db;
  let removedCount = 0;

  if (target === 'cancelled_orders') {
    const before = (db.orders || []).length;
    db.orders = (db.orders || []).filter((o) => o.status !== 'Cancelled');
    removedCount = before - db.orders.length;
  } else if (target === 'all_orders') {
    removedCount = (db.orders || []).length;
    db.orders = [];
  } else if (target === 'quotes') {
    removedCount = (db.booklistQuotes || []).length;
    db.booklistQuotes = [];
  } else if (target === 'purchase_orders') {
    removedCount = (db.purchaseOrders || []).length;
    db.purchaseOrders = [];
  } else if (target === 'customers') {
    removedCount = (db.users || []).length;
    db.users = [];
  } else {
    return res.status(400).json({ error: 'Invalid cleanup target.' });
  }

  await saveDB(db);
  res.json({ ok: true, target, removedCount });
});

app.post('/api/admin/test-email', requireAdmin, async (req, res) => {
  const { smtpHost, smtpPort, smtpUser, smtpPass, to } = req.body || {};
  const resolvedPass =
    smtpPass !== undefined && String(smtpPass).trim() !== SECRET_MASK
      ? String(smtpPass).trim()
      : req.db.settings?.smtpPass || '';
  const mergedSettings = {
    ...req.db.settings,
    ...(smtpHost !== undefined ? { smtpHost: String(smtpHost).trim() } : {}),
    ...(smtpPort !== undefined ? { smtpPort: Number(smtpPort) || 587 } : {}),
    ...(smtpUser !== undefined ? { smtpUser: String(smtpUser).trim() } : {}),
    smtpPass: resolvedPass,
  };
  const recipient = (to || mergedSettings.email || mergedSettings.smtpUser || '').trim();
  if (!recipient || !recipient.includes('@')) {
    return res.status(400).json({ error: 'Please enter a valid Shop Email or SMTP Email to receive the test.' });
  }
  const result = await sendActivityEmail({
    to: recipient,
    customerName: 'Admin',
    badge: 'SMTP Test',
    title: 'Your Store Email Automation is Working!',
    details: [
      `Shop: <strong>${mergedSettings.shopName || 'Satish Pustak Bhandar'}</strong>`,
      `Sent at ${new Date().toLocaleString('en-IN')}`,
    ],
    settings: mergedSettings,
  });
  if (result.mode !== 'smtp' || !result.sent) {
    return res.status(400).json({
      error: result.error || 'SMTP credentials are incomplete or failed to connect. Check host, port, email, and App Password.',
    });
  }
  res.json({ ok: true, to: recipient, mode: result.mode });
});

app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  const db = req.db;
  const body = req.body || {};
  const fields = [
    'shopName',
    'tagline',
    'logoUrl',
    'heroImageUrl',
    'heroTitle',
    'heroSubtitle',
    'whatsappNumber',
    'phone',
    'alternatePhone',
    'email',
    'address',
    'googleMapsUrl',
    'mapEmbedUrl',
    'openingHours',
    'instagramUrl',
    'facebookUrl',
    'gstNumber',
    'announcementBanner',
    'upiId',
    'razorpayKeyId',
    'razorpayKeySecret',
    'smtpHost',
    'smtpUser',
    'smtpPass',
    'smtpFrom',
    'ga4MeasurementId',
    'gscVerificationCode',
    'googleBooksApiKey',
    'geminiApiKey',
  ];
  for (const f of fields) {
    if (body[f] === undefined) continue;
    const val = String(body[f]).trim();
    if (
      (f === 'smtpPass' ||
        f === 'razorpayKeySecret' ||
        f === 'googleBooksApiKey' ||
        f === 'geminiApiKey') &&
      val === SECRET_MASK
    ) {
      continue;
    }
    db.settings[f] = val;
  }
  if (body.smtpPort !== undefined) {
    db.settings.smtpPort = Number(body.smtpPort) || 587;
  }
  if (body.freeDeliveryAbove !== undefined) {
    db.settings.freeDeliveryAbove = Math.max(0, Number(body.freeDeliveryAbove) || 0);
  }
  if (body.deliveryCharge !== undefined) {
    db.settings.deliveryCharge = Math.max(0, Number(body.deliveryCharge) || 0);
  }
  if (body.homeDeliveryEnabled !== undefined) {
    db.settings.homeDeliveryEnabled = Boolean(body.homeDeliveryEnabled);
  }
  if (body.codEnabled !== undefined) {
    db.settings.codEnabled = Boolean(body.codEnabled);
  }
  if (body.payOnStoreEnabled !== undefined) {
    db.settings.payOnStoreEnabled = Boolean(body.payOnStoreEnabled);
  }
  if (Array.isArray(body.deliveryAreas)) {
    db.settings.deliveryAreas = body.deliveryAreas
      .map((a, idx) => ({
        id: String(a?.id || `area-${Date.now()}-${idx}`).trim(),
        name: String(a?.name || '').trim(),
        pincode: String(a?.pincode || '').trim(),
        charge: Math.max(0, Number(a?.charge) || 0),
        freeAbove:
          a?.freeAbove === '' || a?.freeAbove === null || a?.freeAbove === undefined
            ? ''
            : Math.max(0, Number(a.freeAbove) || 0),
      }))
      .filter((a) => a.name);
  }
  if (body.newPassword && String(body.newPassword).trim() !== '') {
    if (String(body.newPassword).trim().length < 8) {
      return res.status(400).json({ error: 'New admin password must be at least 8 characters.' });
    }
    db.admin.passwordHash = hashPassword(String(body.newPassword).trim());
    db.admin.tokenVersion = (db.admin.tokenVersion || 1) + 1;
  }
  await saveDB(db);
  res.json({ settings: sanitizeAdminSettings(db.settings) });
});

// ==========================================
// SEO, AEO, GEO, AIO, SITEMAP, ROBOTS & LLMS.TXT
// ==========================================

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function getProductSlug(product) {
  const base = slugify(product?.name || 'item');
  return `${base}-${product.id}`;
}

function getBaseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'satish-pustak1.vercel.app';
  const proto = req.headers['x-forwarded-proto'] || (host.includes('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildFaqEntries(settings) {
  const shop = settings?.shopName || 'Satish Pustak Bhandar';
  const addr = settings?.address || 'Ekta chowk, Dalmianagar, Dehri, Bihar 821305';
  const freeAbove = settings?.freeDeliveryAbove ?? 499;
  const charge = settings?.deliveryCharge ?? 40;
  return [
    {
      q: `Does ${shop} deliver in Dalmianagar and Dehri-on-Sone?`,
      a: `Yes, ${shop} offers fast local delivery across Dalmianagar and Dehri-on-Sone. Orders of ₹${freeAbove} or above qualify for free delivery; orders below ₹${freeAbove} have a ₹${charge} delivery fee.`,
    },
    {
      q: `Can I order online and pick up from ${shop} at Ekta Chowk?`,
      a: `Yes! Select "Store Pickup (FREE)" at checkout to pick up your packed order at ${addr} in about 15 minutes with zero delivery charge.`,
    },
    {
      q: `How do I order a school booklist or bulk stationery?`,
      a: `You can upload a photo of your school booklist directly on our website using "Upload Booklist Photo" or send it to our WhatsApp (${settings?.phone || '+91 8709541447'}) for an instant quote.`,
    },
    {
      q: `What payment methods are accepted at ${shop}?`,
      a: `We accept Online Payments via Razorpay (UPI, Credit/Debit Cards, NetBanking), Scan UPI QR (GPay, PhonePe, Paytm), and Cash on Delivery.`,
    },
  ];
}

app.get('/robots.txt', (req, res) => {
  const baseUrl = getBaseUrl(req);
  res.type('text/plain; charset=utf-8');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /api/admin',
      '',
      'User-agent: Googlebot',
      'Allow: /',
      '',
      'User-agent: OAI-SearchBot',
      'Allow: /',
      '',
      'User-agent: ChatGPT-User',
      'Allow: /',
      '',
      'User-agent: PerplexityBot',
      'Allow: /',
      '',
      'User-agent: ClaudeBot',
      'Allow: /',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
    ].join('\n')
  );
});

app.get('/sitemap.xml', async (req, res) => {
  const db = await loadDB();
  const baseUrl = getBaseUrl(req);
  const now = new Date().toISOString().slice(0, 10);
  const activeProducts = (db.products || []).filter((p) => p.active !== false);
  const categories = db.categories || [];

  const urls = [
    { loc: `${baseUrl}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${baseUrl}/about`, changefreq: 'monthly', priority: '0.6' },
    { loc: `${baseUrl}/contact`, changefreq: 'monthly', priority: '0.7' },
    ...categories.map((c) => ({
      loc: `${baseUrl}/category/${encodeURIComponent(c.slug || slugify(c.name))}`,
      changefreq: 'weekly',
      priority: '0.8',
    })),
    ...activeProducts.map((p) => ({
      loc: `${baseUrl}/product/${encodeURIComponent(getProductSlug(p))}`,
      changefreq: 'weekly',
      priority: '0.9',
      image: p.image?.startsWith('http') ? p.image : p.image ? `${baseUrl}${p.image}` : '',
      title: p.name,
    })),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls
  .map(
    (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${now}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>${
      u.image
        ? `\n    <image:image>\n      <image:loc>${escapeXml(u.image)}</image:loc>\n      <image:title>${escapeXml(
            u.title || ''
          )}</image:title>\n    </image:image>`
        : ''
    }
  </url>`
  )
  .join('\n')}
</urlset>`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(xml);
});

app.get('/llms.txt', async (req, res) => {
  const db = await loadDB();
  const baseUrl = getBaseUrl(req);
  const s = db.settings || {};
  const shopName = s.shopName || 'Satish Pustak Bhandar';
  const categories = db.categories || [];
  const products = (db.products || []).filter((p) => p.active !== false);
  const catMap = Object.fromEntries(categories.map((c) => [c.id, c.name]));
  const faqs = buildFaqEntries(s);

  const lines = [
    `# ${shopName}`,
    '',
    `> ${s.tagline || 'Books, Fine Stationery & Thoughtful Gifts'} — Local stationery, school books, exam guides, art supplies, and gift emporium in Dalmianagar, Dehri-on-Sone, Rohtas, Bihar (821305), India.`,
    '',
    '## Store Information',
    `- Website: ${baseUrl}/`,
    `- Address: ${s.address || 'Ekta chowk, Dalmianagar'}, Dehri, Bihar 821305, India`,
    `- Phone / WhatsApp: ${s.phone || '+91 8709541447'}`,
    `- Email: ${s.email || 'orders@satishpustakbhandar.in'}`,
    `- Opening Hours: ${s.openingHours || 'Mon–Sat: 9:30 AM – 8:30 PM'}`,
    `- Delivery: Free local delivery above ₹${s.freeDeliveryAbove ?? 499} (₹${s.deliveryCharge ?? 40} below), plus Free Store Pickup in 15 minutes.`,
    '',
    '## Categories',
    ...categories.map(
      (c) => `- [${c.name}](${baseUrl}/category/${c.slug || slugify(c.name)})`
    ),
    '',
    '## Products Catalog',
    ...products.map(
      (p) =>
        `- [${p.name}](${baseUrl}/product/${getProductSlug(p)}) — ₹${p.price}${
          p.mrp && p.mrp > p.price ? ` (MRP ₹${p.mrp})` : ''
        } | Category: ${catMap[p.categoryId] || 'Stationery'} | ${
          p.stock > 0 ? 'In Stock' : 'Out of Stock'
        }${p.sku ? ` | SKU: ${p.sku}` : ''}`
    ),
    '',
    '## Frequently Asked Questions',
    ...faqs.flatMap((f) => [`### ${f.q}`, f.a, '']),
  ];

  res.type('text/plain; charset=utf-8');
  res.send(lines.join('\n'));
});

function readHtmlTemplate() {
  const shellHtml = path.join(DIST_DIR, '_shell.html');
  if (fs.existsSync(shellHtml)) {
    return fs.readFileSync(shellHtml, 'utf8');
  }
  const distHtml = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(distHtml)) {
    return fs.readFileSync(distHtml, 'utf8');
  }
  const rootHtml = path.join(ROOT_DIR, 'index.html');
  if (fs.existsSync(rootHtml)) {
    return fs.readFileSync(rootHtml, 'utf8');
  }
  return null;
}

async function renderSeoHtml(req, res) {
  const template = readHtmlTemplate();
  if (!template) {
    return res.status(404).send('App build not found.');
  }
  const db = await loadDB();
  const s = db.settings || {};
  const baseUrl = getBaseUrl(req);
  const shopName = s.shopName || 'Satish Pustak Bhandar';
  const addr = s.address || 'Ekta chowk, Dalmianagar, Dehri, Bihar 821305';
  const reqPath = req.path || '/';

  let title = `${shopName} — Stationery, Books & Gift Emporium in Dalmianagar`;
  let description =
    s.heroSubtitle ||
    `Shop books, notebooks, pens, art supplies, school kits, and gift hampers online at ${shopName}, ${addr}. Free local delivery above ₹${s.freeDeliveryAbove ?? 499} & Free Store Pickup.`;
  let ogType = 'website';
  let ogImage = s.logoUrl || '/images/logo.jpg';
  if (ogImage && !ogImage.startsWith('http')) ogImage = `${baseUrl}${ogImage}`;
  const canonicalUrl = `${baseUrl}${reqPath === '/' ? '/' : reqPath}`;

  const jsonLdBlocks = [];

  // Always include LocalBusiness + WebSite schema
  jsonLdBlocks.push({
    '@context': 'https://schema.org',
    '@type': 'BookStore',
    name: shopName,
    url: `${baseUrl}/`,
    image: ogImage,
    logo: s.logoUrl
      ? s.logoUrl.startsWith('http')
        ? s.logoUrl
        : `${baseUrl}${s.logoUrl}`
      : `${baseUrl}/images/logo.jpg`,
    telephone: s.phone || '',
    email: s.email || '',
    priceRange: '₹',
    address: {
      '@type': 'PostalAddress',
      streetAddress: s.address || 'Ekta chowk, Dalmianagar',
      addressLocality: 'Dehri',
      addressRegion: 'Bihar',
      postalCode: '821305',
      addressCountry: 'IN',
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: 24.9272,
      longitude: 84.1883,
    },
    areaServed: ['Dalmianagar', 'Dehri-on-Sone', 'Rohtas', 'Bihar'],
    potentialAction: {
      '@type': 'SearchAction',
      target: `${baseUrl}/?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  });

  if (reqPath.startsWith('/product/')) {
    const slugParam = decodeURIComponent(reqPath.slice('/product/'.length)).replace(/\/+$/, '');
    const product = (db.products || []).find(
      (p) =>
        p.active !== false &&
        (getProductSlug(p) === slugParam || p.id === slugParam || slugify(p.name) === slugParam)
    );
    if (product) {
      const cat = (db.categories || []).find((c) => c.id === product.categoryId);
      title = product.seoTitle || `${product.name} — ₹${product.price} | ${shopName}`;
      description =
        product.seoDescription ||
        product.description ||
        `Buy ${product.name} online for ₹${product.price} at ${shopName}, Dalmianagar. ${
          product.stock > 0 ? 'In stock for fast local delivery or Store Pickup.' : ''
        }`;
      ogType = 'product';
      if (product.image) {
        ogImage = product.image.startsWith('http') ? product.image : `${baseUrl}${product.image}`;
      }
      const reviews = Array.isArray(product.reviews) ? product.reviews : [];
      const avgRating =
        reviews.length > 0
          ? Number((reviews.reduce((s, r) => s + (Number(r.rating) || 5), 0) / reviews.length).toFixed(1))
          : 0;
      const galleryUrls = (Array.isArray(product.images) ? product.images : [])
        .map((im) => im?.url)
        .filter(Boolean)
        .map((u) => (u.startsWith('http') ? u : `${baseUrl}${u}`));
      const productImages = galleryUrls.length > 0 ? galleryUrls : [ogImage];
      jsonLdBlocks.push({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.name,
        description,
        image: productImages.length === 1 ? productImages[0] : productImages,
        sku: product.sku || product.id,
        category: cat?.name || 'Stationery & Books',
        brand: { '@type': 'Brand', name: shopName },
        ...(reviews.length > 0
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: avgRating,
                reviewCount: reviews.length,
              },
              review: reviews.slice(0, 5).map((r) => ({
                '@type': 'Review',
                author: { '@type': 'Person', name: r.authorName },
                reviewRating: {
                  '@type': 'Rating',
                  ratingValue: r.rating,
                  bestRating: 5,
                  worstRating: 1,
                },
                reviewBody: r.comment,
                datePublished: (r.createdAt || '').slice(0, 10),
              })),
            }
          : {}),
        offers: {
          '@type': 'Offer',
          url: canonicalUrl,
          priceCurrency: 'INR',
          price: product.price,
          availability:
            product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          seller: { '@type': 'Organization', name: shopName },
        },
      });
      jsonLdBlocks.push({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
          ...(cat
            ? [
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: cat.name,
                  item: `${baseUrl}/category/${cat.slug || slugify(cat.name)}`,
                },
              ]
            : []),
          { '@type': 'ListItem', position: cat ? 3 : 2, name: product.name, item: canonicalUrl },
        ],
      });
    }
  } else if (reqPath.startsWith('/category/')) {
    const slugParam = decodeURIComponent(reqPath.slice('/category/'.length)).replace(/\/+$/, '');
    const cat = (db.categories || []).find(
      (c) => (c.slug || slugify(c.name)) === slugParam || c.id === slugParam
    );
    if (cat) {
      const catProducts = (db.products || []).filter(
        (p) => p.active !== false && p.categoryId === cat.id
      );
      title = `${cat.name} — Shop Online at ${shopName}, Dalmianagar`;
      description = `Browse ${catProducts.length} ${cat.name} items at ${shopName}, Dalmianagar. Fast local delivery & free Store Pickup.`;
      jsonLdBlocks.push({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: cat.name,
        description,
        url: canonicalUrl,
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: catProducts.map((p, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            url: `${baseUrl}/product/${getProductSlug(p)}`,
            name: p.name,
          })),
        },
      });
    }
  } else if (reqPath === '/about') {
    title = `About ${shopName} — Books, Stationery & Gift Emporium in Dalmianagar`;
    description = `Learn about ${shopName} at ${addr}. Serving students, schools, offices, and families in Dalmianagar & Dehri-on-Sone with quality stationery, books, and gift hampers.`;
    jsonLdBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'AboutPage',
      name: `About ${shopName}`,
      url: canonicalUrl,
      description,
    });
    jsonLdBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
        { '@type': 'ListItem', position: 2, name: 'About Us', item: canonicalUrl },
      ],
    });
  } else if (reqPath === '/contact') {
    title = `Contact & Visit ${shopName} — Ekta Chowk, Dalmianagar`;
    description = `Visit ${shopName} at ${addr}. Call or WhatsApp ${s.phone || '+91 8709541447'}. Open ${s.openingHours || 'Mon–Sat: 7:30 AM – 9:30 PM'}.`;
    jsonLdBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'ContactPage',
      name: `Contact ${shopName}`,
      url: canonicalUrl,
      description,
    });
    jsonLdBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
        { '@type': 'ListItem', position: 2, name: 'Contact & Directions', item: canonicalUrl },
      ],
    });
  } else {
    // Homepage: add AEO FAQPage schema
    const faqs = buildFaqEntries(s);
    jsonLdBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    });
  }

  const gscCode = (s.gscVerificationCode || process.env.GSC_VERIFICATION_CODE || '').trim();
  const ga4Id = (s.ga4MeasurementId || process.env.GA4_MEASUREMENT_ID || '').trim();

  const headInject = [
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large" />`,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:type" content="${escapeHtml(ogType)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(shopName)}" />`,
    `<meta property="og:locale" content="en_IN" />`,
    `<meta property="og:site_name" content="${escapeHtml(shopName)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(ogImage)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(shopName)}" />`,
    gscCode ? `<meta name="google-site-verification" content="${escapeHtml(gscCode)}" />` : '',
    ga4Id && /^G-[A-Z0-9]+$/i.test(ga4Id)
      ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${escapeHtml(
          ga4Id
        )}"></script>\n    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${escapeHtml(
          ga4Id
        )}');</script>`
      : '',
    ...jsonLdBlocks.map(
      (b) => `<script type="application/ld+json">${JSON.stringify(b)}</script>`
    ),
  ]
    .filter(Boolean)
    .join('\n    ');

  const isAdminRoute = reqPath === '/admin' || reqPath.startsWith('/admin/');
  let html = template
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(isAdminRoute ? `SPB Manager — ${shopName}` : title)}</title>`)
    .replace('</head>', `    ${headInject}\n  </head>`);

  if (isAdminRoute) {
    html = html
      .replace(/href="\/manifest\.webmanifest"/i, 'href="/admin-manifest.webmanifest"')
      .replace(/name="apple-mobile-web-app-title"\s+content="[^"]*"/i, 'name="apple-mobile-web-app-title" content="SPB Manager"')
      .replace(/name="theme-color"\s+content="[^"]*"/i, 'name="theme-color" content="#D96B27"')
      .replace('</head>', '    <meta name="robots" content="noindex, nofollow" />\n  </head>');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader(
    'Cache-Control',
    isAdminRoute ? 'no-store, no-cache, must-revalidate' : 'public, max-age=0, must-revalidate'
  );
  res.send(html);
}

app.get(['/', '/about', '/contact', '/category/:slug', '/product/:slug'], (req, res, next) => {
  renderSeoHtml(req, res).catch(next);
});

// Serve built frontend in production
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res, next) => {
    renderSeoHtml(req, res).catch(next);
  });
}

app.use((err, _req, res, _next) => {
  res.status(400).json({ error: err.message || 'Server error' });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Satish Pustak Bhandar API server running on http://localhost:${PORT}`);
  });
}

export default app;
