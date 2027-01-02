import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { put } from '@vercel/blob';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = process.env.VERCEL ? '/tmp/spb-data' : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'store.json');
const DEV_SECRET_FILE = path.join(DATA_DIR, '.dev-secret');

function resolveAuthSecret() {
  const envSecret = (process.env.AUTH_SECRET || '').trim();
  if (envSecret.length >= 32) return envSecret;
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
    throw new Error(
      'SECURITY ERROR: AUTH_SECRET environment variable (min 32 chars) must be set in production.'
    );
  }
  // Local development only: persist a random secret outside Git so dev tokens survive restarts
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DEV_SECRET_FILE)) {
    const saved = fs.readFileSync(DEV_SECRET_FILE, 'utf8').trim();
    if (saved.length >= 32) return saved;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(DEV_SECRET_FILE, generated, { mode: 0o600 });
  return generated;
}

const DEFAULT_SECRET = resolveAuthSecret();

let pgPool = null;
let pgInitPromise = null;

const DB_VERSION = Symbol('spb_db_version');

export function getPgPool() {
  const connStr = (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();
  if (!connStr) return null;
  if (!pgPool) {
    const isLocal = /localhost|127\.0\.0\.1/i.test(connStr);
    pgPool = new Pool({
      connectionString: connStr,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 5,
    });
  }
  return pgPool;
}

export async function ensurePgSchema(pool) {
  if (!pgInitPromise) {
    pgInitPromise = pool
      .query(`
        CREATE TABLE IF NOT EXISTS spb_store (
          id TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          version BIGINT NOT NULL DEFAULT 1,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE spb_store ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1;
        CREATE TABLE IF NOT EXISTS spb_rate_limits (
          key TEXT PRIMARY KEY,
          window_start BIGINT NOT NULL,
          count INT NOT NULL DEFAULT 1
        );
      `)
      .catch((err) => {
        pgInitPromise = null;
        throw err;
      });
  }
  return pgInitPromise;
}

const DEFAULT_SETTINGS = {
  shopName: 'Satish Pustak Bhandar',
  tagline: 'Books, Fine Stationery & Thoughtful Gifts',
  logoUrl: '/images/logo.jpg',
  heroImageUrl: '/images/hero-banner.jpg',
  heroTitle: 'Satish Pustak Bhandar',
  heroSubtitle:
    'From crisp exam registers, fountain pens, and artist watercolor kits to ribbon-tied festive gift hampers — shop everything online or order directly on WhatsApp.',
  whatsappNumber: '919876543210',
  phone: '+91 98765 43210',
  alternatePhone: '',
  email: 'orders@satishpustakbhandar.in',
  address: 'Main Market Road, Near Gandhi Chowk, City Center',
  googleMapsUrl: '',
  mapEmbedUrl: '',
  openingHours: 'Mon–Sat: 9:30 AM – 8:30 PM | Sun: 11:00 AM – 6:00 PM',
  instagramUrl: '',
  facebookUrl: '',
  gstNumber: '',
  freeDeliveryAbove: 499,
  deliveryCharge: 40,
  homeDeliveryEnabled: true,
  codEnabled: false,
  payOnStoreEnabled: true,
  deliveryAreas: [],
  announcementBanner:
    'Free Local Delivery on orders above ₹499  •  Instant WhatsApp Ordering & Gift Wrapping Available',
  upiId: 'satishpustak@upi',
  razorpayKeyId: '',
  razorpayKeySecret: '',
  smtpHost: '',
  smtpPort: 587,
  smtpUser: '',
  smtpPass: '',
  smtpFrom: '',
  ga4MeasurementId: '',
  gscVerificationCode: '',
  googleBooksApiKey: '',
  geminiApiKey: '',
};

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, key] = storedHash.split(':');
  if (!salt || !key || !/^[0-9a-f]+$/i.test(key)) return false;
  const keyBuf = Buffer.from(key, 'hex');
  const derivedBuf = crypto.scryptSync(String(password || ''), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function isBlobEnabled() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export function isDatabaseConfigured() {
  return Boolean((process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim());
}

export function createSeedData() {
  return {
    nextOrderSeq: 1001,
    admin: {
      username: process.env.ADMIN_USERNAME || 'satish_admin',
      passwordHash: hashPassword(
        process.env.ADMIN_PASSWORD || crypto.randomBytes(12).toString('hex')
      ),
      secret: DEFAULT_SECRET,
      tokenVersion: 1,
    },
    settings: { ...DEFAULT_SETTINGS },
    categories: [
      { id: 'cat-notebooks', name: 'Notebooks & Registers', slug: 'notebooks-registers', icon: 'BookOpen' },
      { id: 'cat-pens', name: 'Pens & Writing', slug: 'pens-writing', icon: 'PenTool' },
      { id: 'cat-art', name: 'Art & Craft Supplies', slug: 'art-craft', icon: 'Palette' },
      { id: 'cat-school', name: 'School & Office', slug: 'school-office', icon: 'Calculator' },
      { id: 'cat-gifts', name: 'Gift Items & Hampers', slug: 'gift-hampers', icon: 'Gift' },
      { id: 'cat-books', name: 'Books & Planners', slug: 'books-planners', icon: 'Bookmark' },
    ],
    products: [
      {
        id: 'prod-1',
        name: 'Heritage Hardcover Notebook & Spiral Pack (Set of 4)',
        sku: 'SPB-NB-001',
        categoryId: 'cat-notebooks',
        price: 349,
        mrp: 450,
        stock: 42,
        image: '/images/products/notebooks-set.jpg',
        featured: true,
        badge: 'Bestseller',
        description:
          'Smooth 100 GSM ivory acid-free pages ideal for fountain pens, gel pens, and daily study notes. Includes 2 stitched leatherette hardcover journals and 2 wire-o spiral notebooks.',
        highlights: ['100 GSM bleed-resistant paper', 'Set of 4 assorted sizes (A5 & B5)', 'Lay-flat binding with ribbon bookmark'],
        active: true,
      },
      {
        id: 'prod-2',
        name: 'Royal Brass & Lacquer Fountain Pen Gift Box',
        sku: 'SPB-PN-002',
        categoryId: 'cat-pens',
        price: 799,
        mrp: 1099,
        stock: 18,
        image: '/images/products/fountain-pen-set.jpg',
        featured: true,
        badge: 'Gift Pick',
        description:
          'Precision German-iridium medium nib fountain pen paired with a matching rollerball pen and 30ml royal blue ink bottle inside a velvet-lined wooden presentation box.',
        highlights: ['Velvet-lined wooden gift case', 'Includes ink bottle & converter', 'Complimentary gift wrapping available'],
        active: true,
      },
      {
        id: 'prod-3',
        name: 'Master Artist 24-Shade Watercolor & Brush Studio Kit',
        sku: 'SPB-AR-003',
        categoryId: 'cat-art',
        price: 649,
        mrp: 850,
        stock: 25,
        image: '/images/products/art-watercolor-kit.jpg',
        featured: true,
        badge: 'Top Rated',
        description:
          'Richly pigmented 24-pan artist watercolor set with 6 synthetic sable brushes, 12 blending colored pencils, and a 300 GSM cold-pressed cotton sketchbook.',
        highlights: ['24 vibrant artist-grade shades', 'Includes 300 GSM watercolor pad', 'Ideal for students & hobbyists'],
        active: true,
      },
      {
        id: 'prod-4',
        name: 'Festive Luxury Gift Hamper Box (Diary, Pen & Candle)',
        sku: 'SPB-GF-004',
        categoryId: 'cat-gifts',
        price: 1199,
        mrp: 1599,
        stock: 14,
        image: '/images/products/gift-hamper.jpg',
        featured: true,
        badge: 'Festive Special',
        description:
          'Curated celebration hamper wrapped in our signature marigold satin ribbon. Features an embossed A5 journal, matte metallic pen, soy-wax vanilla candle, and handwritten greeting card.',
        highlights: ['Ready-to-gift luxury rigid box', 'Free personalized message card', 'Perfect for birthdays, teachers & corporate gifting'],
        active: true,
      },
      {
        id: 'prod-5',
        name: 'Walnut & Brass Executive Desk Organizer Set',
        sku: 'SPB-OF-005',
        categoryId: 'cat-school',
        price: 899,
        mrp: 1150,
        stock: 11,
        image: '/images/products/desk-organizer.jpg',
        featured: true,
        badge: 'New Arrival',
        description:
          'Keep your study table or office desk clutter-free with this handcrafted wooden caddy complete with brass scissors, tape dispenser, stapler, sticky notes, and pen stand.',
        highlights: ['Solid seasoned wood finish', '6-piece desk accessory bundle', 'Non-slip felt base'],
        active: true,
      },
      {
        id: 'prod-6',
        name: 'Precision Geometry Box & Scientific Calculator Combo',
        sku: 'SPB-SC-006',
        categoryId: 'cat-school',
        price: 575,
        mrp: 720,
        stock: 36,
        image: '/images/products/geometry-school-kit.jpg',
        featured: false,
        badge: 'Exam Ready',
        description:
          'Everything a high-school or engineering student needs: rust-proof stainless steel compass & divider set paired with a 240-function dual-line scientific calculator.',
        highlights: ['240-function exam-approved calculator', 'Self-centering steel compass', 'Shatterproof transparent rulers'],
        active: true,
      },
      {
        id: 'prod-7',
        name: '2026–27 Linen Hardcover Daily Planner & Highlighter Set',
        sku: 'SPB-BK-007',
        categoryId: 'cat-books',
        price: 499,
        mrp: 650,
        stock: 29,
        image: '/images/products/daily-planner.jpg',
        featured: true,
        badge: 'Popular',
        description:
          'Plan your academic year, habits, and goals with a tactile woven-linen hardcover daily planner, gold ribbon marker, monthly tabs, and 4 pastel mildliners.',
        highlights: ['Monthly, weekly & habit trackers', 'Includes 4 pastel highlighters', 'Expandable back pocket for receipts'],
        active: true,
      },
      {
        id: 'prod-8',
        name: 'Handcrafted Greeting Cards & Boutique Gift Wrap Pack',
        sku: 'SPB-GF-008',
        categoryId: 'cat-gifts',
        price: 299,
        mrp: 399,
        stock: 55,
        image: '/images/products/greeting-cards-wrap.jpg',
        featured: false,
        badge: 'Value Pack',
        description:
          'Assorted pack of 8 artisanal textured greeting cards with envelopes, 4 thick designer wrapping sheets, and 2 spools of satin ribbon for every celebration.',
        highlights: ['8 blank-inside occasion cards', '4 jumbo 120 GSM wrap sheets', 'Matching gold & marigold ribbons'],
        active: true,
      },
      {
        id: 'prod-9',
        name: 'Curated Classic Literature & Study Reference Bundle',
        sku: 'SPB-BK-009',
        categoryId: 'cat-books',
        price: 949,
        mrp: 1299,
        stock: 9,
        image: '/images/products/books-bundle.jpg',
        featured: false,
        badge: 'Collector Set',
        description:
          'A handpicked bundle of 5 cloth-bound timeless classics and motivational study guides tied in natural twine — makes a memorable gift for avid readers.',
        highlights: ['5 cloth-bound collector editions', 'Includes free brass bookmark', 'Ideal library starter pack'],
        active: true,
      },
      {
        id: 'prod-10',
        name: 'Classmate & Premium Exam Register Bundle (6 × 300 Pages)',
        sku: 'SPB-NB-010',
        categoryId: 'cat-notebooks',
        price: 420,
        mrp: 510,
        stock: 60,
        image: '/images/products/notebooks-set.jpg',
        featured: false,
        badge: 'Bulk Save',
        description:
          'Extra-long ruled registers with bright white 70 GSM pages and laminated water-resistant covers built for heavy college and coaching notes.',
        highlights: ['6 jumbo 300-page registers', 'Smudge-free bright white paper', 'Strong center-stitched spine'],
        active: true,
      },
      {
        id: 'prod-11',
        name: 'Calligraphy Dip Pen & Smooth Gel Pen Pack (12 pcs)',
        sku: 'SPB-PN-011',
        categoryId: 'cat-pens',
        price: 249,
        mrp: 320,
        stock: 48,
        image: '/images/products/fountain-pen-set.jpg',
        featured: false,
        badge: '',
        description:
          'Ultra-smooth 0.5mm waterproof gel pens in blue, black, and red plus a beginner calligraphy pen for neat exam presentation and journaling.',
        highlights: ['Quick-dry waterproof ink', 'Ergonomic soft rubber grip', 'Pack of 12 assorted pens'],
        active: true,
      },
      {
        id: 'prod-12',
        name: 'Complete School Art & Craft Project Box',
        sku: 'SPB-AR-012',
        categoryId: 'cat-art',
        price: 399,
        mrp: 499,
        stock: 15,
        image: '/images/products/art-watercolor-kit.jpg',
        featured: false,
        badge: '',
        description:
          'All-in-one craft kit containing origami sheets, oil pastels, glitter glue, safety scissors, sketch pens, and an A4 drawing book for school projects.',
        highlights: ['Non-toxic child-safe colors', '50 colorful origami & chart sheets', 'Sturdy carry handle box'],
        active: true,
      },
    ],
    // Clean production slate: zero fake orders, zero fake customers, zero fake quotes
    orders: [],
    coupons: [
      {
        id: 'cpn-1',
        code: 'WELCOME50',
        type: 'flat',
        value: 50,
        minOrder: 299,
        description: 'Flat ₹50 off on orders above ₹299',
        active: true,
      },
      {
        id: 'cpn-2',
        code: 'FESTIVE10',
        type: 'percent',
        value: 10,
        minOrder: 500,
        description: '10% off on festive & school orders above ₹500',
        active: true,
      },
    ],
    booklistQuotes: [],
    users: [],
    pendingSignups: [],
    suppliers: [],
    purchaseOrders: [],
    nextPoSeq: 1001,
  };
}

function normalizeDB(data) {
  data.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  data.settings.homeDeliveryEnabled = data.settings.homeDeliveryEnabled !== false;
  data.settings.codEnabled = Boolean(data.settings.codEnabled);
  data.settings.payOnStoreEnabled = data.settings.payOnStoreEnabled !== false;
  if (!Array.isArray(data.settings.deliveryAreas)) data.settings.deliveryAreas = [];
  if (data.admin) {
    data.admin.secret = DEFAULT_SECRET;
    if (!Number.isInteger(data.admin.tokenVersion)) data.admin.tokenVersion = 1;
  }
  if (!Array.isArray(data.products)) data.products = [];
  if (!Array.isArray(data.categories)) data.categories = [];
  if (!Array.isArray(data.orders)) data.orders = [];
  if (!Array.isArray(data.coupons)) data.coupons = [];
  if (!Array.isArray(data.booklistQuotes)) data.booklistQuotes = [];
  if (!Array.isArray(data.users)) data.users = [];
  if (!Array.isArray(data.pendingSignups)) data.pendingSignups = [];
  if (!Array.isArray(data.suppliers)) data.suppliers = [];
  if (!Array.isArray(data.purchaseOrders)) data.purchaseOrders = [];
  if (!Array.isArray(data.pwaInstalls)) data.pwaInstalls = [];
  if (!Array.isArray(data.pushSubscriptions)) data.pushSubscriptions = [];
  if (!Array.isArray(data.appNotifications)) data.appNotifications = [];
  if (!data.pwaVapid || typeof data.pwaVapid !== 'object') data.pwaVapid = null;
  if (!data.nextPoSeq) data.nextPoSeq = 1001;
  return data;
}

export async function loadDB() {
  const pool = getPgPool();
  if (pool) {
    await ensurePgSchema(pool);
    const result = await pool.query('SELECT data, version FROM spb_store WHERE id = $1 LIMIT 1', ['main']);
    if (result.rows.length > 0 && result.rows[0].data) {
      const normalized = normalizeDB(result.rows[0].data);
      normalized[DB_VERSION] = Number(result.rows[0].version || 1);
      return normalized;
    }
    const seed = createSeedData();
    await saveDB(seed);
    return seed;
  }

  if (process.env.VERCEL && !loadDB._warnedNoDb) {
    loadDB._warnedNoDb = true;
    console.warn(
      'SECURITY WARNING: DATABASE_URL is not configured. Using ephemeral /tmp storage instead of public Blob.'
    );
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const seed = createSeedData();
    await saveDB(seed);
    return seed;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  return normalizeDB(JSON.parse(raw));
}

export async function saveDB(data) {
  const expectedVersion = data?.[DB_VERSION];
  const normalized = normalizeDB(data);
  const pool = getPgPool();
  if (pool) {
    await ensurePgSchema(pool);
    const payload = JSON.stringify(normalized);
    if (Number.isFinite(expectedVersion) && expectedVersion > 0) {
      const updated = await pool.query(
        `UPDATE spb_store
         SET data = $2::jsonb, version = version + 1, updated_at = NOW()
         WHERE id = $1 AND version = $3
         RETURNING version`,
        ['main', payload, expectedVersion]
      );
      if (updated.rowCount === 0) {
        const conflictErr = new Error('Concurrent store update detected. Please retry your request.');
        conflictErr.code = 'DB_CONFLICT';
        conflictErr.status = 409;
        throw conflictErr;
      }
      normalized[DB_VERSION] = Number(updated.rows[0].version);
      return;
    }
    const inserted = await pool.query(
      `INSERT INTO spb_store (id, data, version, updated_at)
       VALUES ($1, $2::jsonb, 1, NOW())
       ON CONFLICT (id) DO UPDATE
       SET data = EXCLUDED.data, version = spb_store.version + 1, updated_at = NOW()
       RETURNING version`,
      ['main', payload]
    );
    if (inserted.rows[0]?.version) {
      normalized[DB_VERSION] = Number(inserted.rows[0].version);
    }
    return;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(normalized, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

/**
 * Execute a DB read-modify-write with automatic retry on optimistic lock conflicts.
 */
export async function mutateDB(mutatorFn, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const db = await loadDB();
    const result = await mutatorFn(db);
    try {
      await saveDB(db);
      return { db, result };
    } catch (err) {
      if (err?.code === 'DB_CONFLICT' && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
}

export async function savePublicFile(folder, filename, buffer, contentType = 'application/octet-stream') {
  if (isBlobEnabled()) {
    const blob = await put(`${folder}/${filename}`, buffer, {
      access: 'public',
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType,
    });
    return blob.url;
  }
  const dir = path.join(__dirname, 'uploads', folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), buffer);
  return `/uploads/${folder}/${filename}`;
}
