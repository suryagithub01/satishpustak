import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingBag,
  MessageCircle,
  Sparkles,
  Truck,
  Gift,
  Clock,
  MapPin,
  Phone,
  Mail,
  SlidersHorizontal,
  BookOpen,
  PenTool,
  Palette,
  Calculator,
  Bookmark,
  Tag,
  Eye,
  ArrowRight,
  ShieldCheck,
  Upload,
  Heart,
  Download,
  Bell,
  CheckCircle2,
  Plus,
  Minus,
  ChevronLeft,
  ChevronRight,
  Flame,
} from 'lucide-react';
import { formatINR, buildWhatsAppChatUrl, buildWhatsAppProductUrl, getProductSlug, slugify } from '../utils/api';
import LegalPolicyModal from './LegalPolicyModal';

const ICON_MAP = {
  BookOpen,
  PenTool,
  Palette,
  Calculator,
  Gift,
  Bookmark,
  Tag,
};

export default function Storefront({
  settings,
  categories,
  products,
  cart = [],
  searchQuery,
  setSearchQuery,
  selectedCategorySlug = '',
  onSelectCategorySlug,
  onAddToCart,
  onUpdateQty,
  onSelectProduct,
  onOpenTracker,
  onOpenBooklist,
  wishlist = [],
  onToggleWishlist,
  isInstalledApp = false,
  canPromptInstall = false,
  onTriggerInstall,
  pushSubscribed = false,
  onEnablePush,
}) {
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [sortBy, setSortBy] = useState('featured');
  const [activePolicy, setActivePolicy] = useState(null);
  const newCollectionRailRef = useRef(null);

  useEffect(() => {
    if (!selectedCategorySlug) {
      setSelectedCategory('all');
      return;
    }
    const matched = categories.find(
      (c) => (c.slug || slugify(c.name)) === selectedCategorySlug || c.id === selectedCategorySlug
    );
    if (matched) setSelectedCategory(matched.id);
  }, [selectedCategorySlug, categories]);

  const categoryNameMap = useMemo(() => {
    const map = {};
    for (const c of categories) map[c.id] = c.name;
    return map;
  }, [categories]);

  const cartQtyMap = useMemo(() => {
    const map = {};
    for (const item of cart) map[item.productId] = item.quantity;
    return map;
  }, [cart]);

  const newCollectionProducts = useMemo(() => {
    const active = products.filter((p) => p.active !== false);
    const indexed = active.map((p, idx) => ({ p, idx }));
    indexed.sort((a, b) => {
      const aInStock = (a.p.stock || 0) > 0 ? 1 : 0;
      const bInStock = (b.p.stock || 0) > 0 ? 1 : 0;
      if (bInStock !== aInStock) return bInStock - aInStock;
      const aTime = a.p.createdAt ? new Date(a.p.createdAt).getTime() : 0;
      const bTime = b.p.createdAt ? new Date(b.p.createdAt).getTime() : 0;
      if (bTime !== aTime) return bTime - aTime;
      const aNew = /new/i.test(a.p.badge || '') ? 1 : 0;
      const bNew = /new/i.test(b.p.badge || '') ? 1 : 0;
      if (bNew !== aNew) return bNew - aNew;
      return a.idx - b.idx;
    });
    return indexed.slice(0, 8).map((x) => x.p);
  }, [products]);

  const scrollNewCollection = (direction) => {
    if (!newCollectionRailRef.current) return;
    const distance = Math.max(260, newCollectionRailRef.current.clientWidth * 0.72);
    newCollectionRailRef.current.scrollBy({
      left: direction * distance,
      behavior: 'smooth',
    });
  };

  const handleCategoryPick = (catId, catSlug = '', shouldScroll = false) => {
    setSelectedCategory(catId);
    onSelectCategorySlug?.(catSlug);
    if (shouldScroll) {
      const el = document.getElementById('catalog');
      if (el) {
        const y = el.getBoundingClientRect().top + window.scrollY - 140;
        if (window.scrollY > y) {
          window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
        }
      }
    }
  };

  const filteredProducts = useMemo(() => {
    let list = [...products];
    if (selectedCategory !== 'all') {
      list = list.filter((p) => p.categoryId === selectedCategory);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q) ||
          (categoryNameMap[p.categoryId] || '').toLowerCase().includes(q)
      );
    }
    if (sortBy === 'price_asc') list.sort((a, b) => a.price - b.price);
    else if (sortBy === 'price_desc') list.sort((a, b) => b.price - a.price);
    else if (sortBy === 'featured') list.sort((a, b) => Number(b.featured) - Number(a.featured));
    return list;
  }, [products, selectedCategory, searchQuery, sortBy, categoryNameMap]);

  const generalWaUrl = buildWhatsAppChatUrl(
    settings.whatsappNumber,
    `Namaste ${settings.shopName}! I would like help choosing stationery or gift items.`
  );

  const bulkWaUrl = buildWhatsAppChatUrl(
    settings.whatsappNumber,
    `Namaste ${settings.shopName}! I want to inquire about bulk school/office stationery or customized festive gift hampers.`
  );

  const { embedUrl: mapEmbedUrl, directionsUrl: mapDirectionsUrl } = useMemo(() => {
    const addr = (settings.address || 'Ekta chowk, Dalmianagar').trim();
    const fullAddr = /bihar|821305/i.test(addr) ? addr : `${addr}, Dehri, Bihar 821305`;
    const fallbackQuery = [settings.shopName, fullAddr].filter(Boolean).join(', ');
    const rawCustomEmbed = (settings.mapEmbedUrl || '').trim();
    const isEmbeddable =
      /^https:\/\/(www\.|maps\.)?google\.com\/maps(\/embed|\?.*output=embed)/i.test(
        rawCustomEmbed
      ) || /^https:\/\/www\.openstreetmap\.org\/export\/embed/i.test(rawCustomEmbed);
    const customEmbed = isEmbeddable ? rawCustomEmbed : '';
    const rawMapsUrl = (settings.googleMapsUrl || '').trim();
    const isPlaceholderUrl =
      rawMapsUrl === 'https://maps.google.com/?q=Main+Market+Road+Gandhi+Chowk' &&
      settings.address &&
      settings.address !== 'Main Market Road, Near Gandhi Chowk, City Center';
    const mapsUrl = isPlaceholderUrl ? '' : rawMapsUrl;

    let embedQuery = fallbackQuery;
    if (mapsUrl) {
      const coordMatch = mapsUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
      if (coordMatch) {
        embedQuery = `${coordMatch[1]},${coordMatch[2]}`;
      } else {
        try {
          const parsed = new URL(mapsUrl);
          const q = parsed.searchParams.get('q') || parsed.searchParams.get('query');
          if (q) embedQuery = q;
        } catch {
          // Use fullAddr if URL is malformed
        }
      }
    }

    const googleEmbedUrl = `https://maps.google.com/maps?q=${encodeURIComponent(
      embedQuery
    )}&t=&z=16&ie=UTF8&iwloc=&output=embed`;

    return {
      embedUrl: customEmbed || googleEmbedUrl,
      directionsUrl:
        mapsUrl ||
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackQuery)}`,
    };
  }, [settings.shopName, settings.address, settings.mapEmbedUrl, settings.googleMapsUrl]);

  return (
    <div id="top">
      {/* ENGAGING COMPACT NEW YEAR HERO SECTION */}
      <section className="relative overflow-hidden border-b border-[#EAE2D6] bg-[#142740]">
        <div className="absolute inset-0">
          <img
            src={settings.heroImageUrl || '/images/hero-banner.jpg'}
            alt={settings.shopName || 'Satish Pustak Bhandar Stationery & Gift Emporium'}
            className="h-full w-full object-cover object-center opacity-85"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0F2038]/96 via-[#163052]/88 to-[#1E3A5F]/60" />
          {/* Subtle warm New Year festive glow accents */}
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#D96B27]/25 blur-3xl" />
          <div className="pointer-events-none absolute bottom-0 left-1/3 h-40 w-72 rounded-full bg-[#FDE6C4]/15 blur-3xl" />
        </div>

        <div className="relative mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8 lg:py-11">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
            <div className="max-w-2xl">
              <div className="inline-flex max-w-full items-center gap-1.5 sm:gap-2 rounded-full border border-[#FDE6C4]/35 bg-white/10 px-3 py-1 text-[11px] sm:text-xs font-semibold tracking-wide text-[#FDE6C4] backdrop-blur-xs">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#F4A261]" />
                <span className="truncate">
                  New Year Collection • {settings.shopName || 'Satish Pustak Bhandar'}
                </span>
              </div>

              <h1 className="mt-3 font-display text-2xl font-bold leading-tight text-white sm:text-4xl lg:text-[42px]">
                {settings.heroTitle || 'New Year. New Goals. Everything You Need!'}
              </h1>

              <p className="mt-2.5 text-[13px] leading-relaxed text-[#E7EEF7]/95 sm:text-base">
                {settings.heroSubtitle ||
                  'From board exam preparation books and sports essentials to thoughtful gifts, discover everything you need for learning, playing and celebrating at Satish Pustak Bhandar.'}
              </p>

              <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
                <a
                  href="#new-collection"
                  className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 rounded-full bg-[#D96B27] px-5 py-2.5 sm:px-6 sm:py-3 text-xs sm:text-sm font-bold text-white shadow-lg shadow-[#D96B27]/25 transition hover:-translate-y-0.5 hover:bg-[#C15B1D]"
                >
                  Shop New Collection
                  <ArrowRight className="h-4 w-4" />
                </a>

                <a
                  href="#catalog"
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2.5 sm:px-5 sm:py-3 text-xs sm:text-sm font-semibold text-white backdrop-blur-xs transition hover:bg-white/20"
                >
                  Browse All
                </a>

                <a
                  href={generalWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#25D366] px-4 py-2.5 sm:px-5 sm:py-3 text-xs sm:text-sm font-semibold text-white shadow-md transition hover:bg-[#1EB958]"
                >
                  <MessageCircle className="h-4 w-4 shrink-0" />
                  <span>WhatsApp</span>
                </a>
              </div>
            </div>

            {/* Responsive Brand Highlights (Learning, Playing & Celebrating) */}
            <div className="grid grid-cols-3 gap-2 sm:gap-3 lg:w-72 lg:shrink-0 lg:grid-cols-1">
              <div className="flex flex-col items-center text-center sm:flex-row sm:items-center sm:text-left gap-1.5 sm:gap-2.5 rounded-2xl border border-white/15 bg-white/10 px-2.5 py-2.5 sm:px-3 text-white backdrop-blur-sm">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#D96B27]/25 text-[#FDE6C4]">
                  <BookOpen className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-bold leading-tight">
                    Exam Books &amp; Notes
                  </div>
                  <div className="hidden sm:block text-[10px] text-white/75">
                    Board guides, registers &amp; pens
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center text-center sm:flex-row sm:items-center sm:text-left gap-1.5 sm:gap-2.5 rounded-2xl border border-white/15 bg-white/10 px-2.5 py-2.5 sm:px-3 text-white backdrop-blur-sm">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F4A261]/25 text-[#FDE6C4]">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-bold leading-tight">
                    Sports Essentials
                  </div>
                  <div className="hidden sm:block text-[10px] text-white/75">
                    Everyday gear for active play
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center text-center sm:flex-row sm:items-center sm:text-left gap-1.5 sm:gap-2.5 rounded-2xl border border-white/15 bg-white/10 px-2.5 py-2.5 sm:px-3 text-white backdrop-blur-sm">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#25D366]/25 text-[#A7F3D0]">
                  <Gift className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-bold leading-tight">
                    Thoughtful Gifts
                  </div>
                  <div className="hidden sm:block text-[10px] text-white/75">
                    Custom wrapping &amp; hampers
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* TOP NEW COLLECTION SHOWCASE */}
      {!searchQuery.trim() && newCollectionProducts.length > 0 && (
        <section id="new-collection" className="mx-auto max-w-7xl px-4 pt-7 pb-4 sm:px-6 sm:pt-9 lg:px-8">
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#D96B27]">
                <Flame className="h-3.5 w-3.5" />
                Just Arrived for the New Year
              </div>
              <h2 className="mt-0.5 font-display text-xl font-bold text-[#1E3A5F] sm:text-2xl">
                New Collection
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => scrollNewCollection(-1)}
                  aria-label="Scroll New Collection left"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E2D9CB] bg-white text-[#1E3A5F] transition hover:border-[#1E3A5F] hover:bg-[#FAF7F2] cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollNewCollection(1)}
                  aria-label="Scroll New Collection right"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E2D9CB] bg-white text-[#1E3A5F] transition hover:border-[#1E3A5F] hover:bg-[#FAF7F2] cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <a
                href="#catalog"
                className="inline-flex items-center gap-1 text-xs font-bold text-[#D96B27] hover:underline"
              >
                View All
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          <div
            ref={newCollectionRailRef}
            className="mt-4 flex gap-3 sm:gap-4 overflow-x-auto pb-2 no-scrollbar snap-x scroll-smooth"
          >
            {newCollectionProducts.map((product) => {
              const discount =
                product.mrp > product.price
                  ? Math.round(((product.mrp - product.price) / product.mrp) * 100)
                  : 0;
              const outOfStock = product.stock <= 0;
              const qtyInCart = cartQtyMap[product.id] || 0;

              return (
                <div
                  key={`new-${product.id}`}
                  className="group snap-start shrink-0 w-44 sm:w-52 lg:w-56 flex flex-col overflow-hidden rounded-2xl border border-[#EAE2D6] bg-white shadow-xs transition duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div
                    onClick={() => onSelectProduct(product)}
                    className="relative aspect-square cursor-pointer overflow-hidden bg-white p-2 border-b border-[#F3EDE3]"
                  >
                    <img
                      src={product.image}
                      alt={product.imageAlt || product.name}
                      loading="lazy"
                      className="h-full w-full object-contain transition duration-500 group-hover:scale-105"
                    />
                    <div className="absolute left-2 top-2 flex flex-col gap-1">
                      <span className="w-fit rounded-full bg-[#D96B27] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                        {product.badge || 'NEW'}
                      </span>
                      {discount > 0 && (
                        <span className="w-fit rounded-full bg-[#1E3A5F] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                          {discount}% OFF
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleWishlist?.(product.id);
                      }}
                      className={`absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full shadow-xs transition cursor-pointer ${
                        wishlist.includes(product.id)
                          ? 'bg-rose-500 text-white'
                          : 'bg-white/90 text-[#6B7280] hover:text-rose-500'
                      }`}
                      title={wishlist.includes(product.id) ? 'Saved in Wishlist' : 'Save to Wishlist'}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${
                          wishlist.includes(product.id) ? 'fill-current' : ''
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-2.5 sm:p-3">
                    <div>
                      <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-[#9A9185]">
                        {categoryNameMap[product.categoryId] || 'Stationery'}
                      </div>
                      <h3 className="mt-0.5 line-clamp-2 text-xs sm:text-[13px] font-bold leading-snug text-[#1F242D] group-hover:text-[#1E3A5F]">
                        <a
                          href={`/product/${encodeURIComponent(getProductSlug(product))}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onSelectProduct(product);
                          }}
                          className="hover:underline"
                        >
                          {product.name}
                        </a>
                      </h3>
                      <div className="mt-1.5 flex items-baseline gap-1.5">
                        <span className="text-sm font-bold text-[#1E3A5F]">
                          {formatINR(product.price)}
                        </span>
                        {product.mrp > product.price && (
                          <span className="text-[11px] text-[#9A9185] line-through">
                            {formatINR(product.mrp)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5">
                      {outOfStock ? (
                        <button
                          disabled
                          className="w-full rounded-full bg-gray-200 py-1.5 text-[11px] font-semibold text-gray-500 cursor-not-allowed"
                        >
                          Sold Out
                        </button>
                      ) : qtyInCart > 0 ? (
                        <div className="flex w-full items-center justify-between rounded-full bg-[#1E3A5F] px-2 py-1 text-white shadow-xs">
                          <button
                            type="button"
                            onClick={() => onUpdateQty?.(product.id, qtyInCart - 1)}
                            aria-label={`Decrease quantity of ${product.name}`}
                            className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/15 cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="text-xs font-bold">{qtyInCart}</span>
                          <button
                            type="button"
                            disabled={qtyInCart >= (product.stock || 99)}
                            onClick={() => onUpdateQty?.(product.id, qtyInCart + 1)}
                            aria-label={`Increase quantity of ${product.name}`}
                            className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAddToCart(product, 1)}
                          className="flex w-full items-center justify-center gap-1 rounded-full border border-[#1E3A5F] bg-[#1E3A5F] py-1.5 text-[11px] font-bold text-white transition hover:bg-[#162C49] cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add to Cart
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* STICKY QUICK-SWITCH CATEGORY PILL BAR */}
      <div
        style={{ top: 'var(--header-h, 88px)' }}
        className="sticky z-30 border-y border-[#EAE2D6] bg-[#FAF7F2]/95 backdrop-blur-md"
      >
        <div className="mx-auto flex max-w-7xl items-center gap-2 overflow-x-auto px-4 py-2.5 sm:px-6 lg:px-8 no-scrollbar">
          <button
            type="button"
            onClick={() => handleCategoryPick('all', '', true)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              selectedCategory === 'all'
                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white shadow-xs'
                : 'border-[#E2D9CB] bg-white text-[#1E3A5F] hover:border-[#D96B27]/60'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            All Items
            <span
              className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                selectedCategory === 'all' ? 'bg-white/20 text-white' : 'bg-[#FAF7F2] text-[#8A8175]'
              }`}
            >
              {products.length}
            </span>
          </button>

          {categories.map((cat) => {
            const Icon = ICON_MAP[cat.icon] || Tag;
            const count = products.filter((p) => p.categoryId === cat.id).length;
            const active = selectedCategory === cat.id;
            const catSlug = cat.slug || slugify(cat.name);
            return (
              <a
                key={cat.id}
                href={`/category/${encodeURIComponent(catSlug)}`}
                onClick={(e) => {
                  e.preventDefault();
                  handleCategoryPick(cat.id, catSlug, true);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white shadow-xs'
                    : 'border-[#E2D9CB] bg-white text-[#1E3A5F] hover:border-[#D96B27]/60'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{cat.name}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    active ? 'bg-white/20 text-white' : 'bg-[#FAF7F2] text-[#8A8175]'
                  }`}
                >
                  {count}
                </span>
              </a>
            );
          })}
        </div>
      </div>

      {/* CATALOG GRID */}
      <section id="catalog" className="mx-auto max-w-7xl px-4 py-8 sm:py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#1E3A5F] sm:text-3xl">
              {selectedCategory === 'all'
                ? 'All Stationery & Gift Items'
                : categoryNameMap[selectedCategory] || 'Products'}
            </h2>
            <p className="mt-1 text-sm text-[#6B7280]">
              Showing {filteredProducts.length}{' '}
              {filteredProducts.length === 1 ? 'item' : 'items'}
              {searchQuery && (
                <>
                  {' '}
                  for "<span className="font-semibold text-[#1E3A5F]">{searchQuery}</span>"
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-[#8A8175]" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="rounded-full border border-[#E2D9CB] bg-white px-4 py-2 text-xs font-semibold text-[#1E3A5F] focus:border-[#1E3A5F] focus:outline-none sm:text-sm"
            >
              <option value="featured">Featured First</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-[#EAE2D6] bg-white p-12 text-center">
            <p className="font-display text-xl font-bold text-[#1E3A5F]">No matching items found</p>
            <p className="mt-2 text-sm text-[#6B7280]">
              Try clearing your search or ask us directly on WhatsApp — we stock thousands of items
              in-store!
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <button
                onClick={() => {
                  setSelectedCategory('all');
                  setSearchQuery('');
                }}
                className="rounded-full bg-[#1E3A5F] px-5 py-2.5 text-sm font-semibold text-white"
              >
                Reset Filters
              </button>
              <a
                href={generalWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-[#25D366] px-5 py-2.5 text-sm font-semibold text-white"
              >
                <MessageCircle className="h-4 w-4" />
                Ask on WhatsApp
              </a>
            </div>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
            {filteredProducts.map((product) => {
              const discount =
                product.mrp > product.price
                  ? Math.round(((product.mrp - product.price) / product.mrp) * 100)
                  : 0;
              const outOfStock = product.stock <= 0;

              return (
                <div
                  key={product.id}
                  className="group flex flex-col overflow-hidden rounded-xl sm:rounded-2xl border border-[#EAE2D6] bg-white shadow-xs transition duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  {/* Image */}
                  <div
                    onClick={() => onSelectProduct(product)}
                    className="relative aspect-square cursor-pointer overflow-hidden bg-white p-2 sm:p-3 border-b border-[#F3EDE3]"
                  >
                    <img
                      src={product.image}
                      alt={product.imageAlt || product.name}
                      loading="lazy"
                      className="h-full w-full object-contain transition duration-500 group-hover:scale-105"
                    />
                    {Array.isArray(product.images) && product.images.filter((im) => im?.url).length > 1 && (
                      <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                        {product.images.filter((im) => im?.url).length} Photos
                      </span>
                    )}
                    <div className="absolute left-2 top-2 sm:left-3 sm:top-3 flex flex-col gap-1">
                      {product.badge && (
                        <span className="rounded-full bg-[#D96B27] px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-white shadow-xs">
                          {product.badge}
                        </span>
                      )}
                      {discount > 0 && (
                        <span className="w-fit rounded-full bg-[#1E3A5F] px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-white shadow-xs">
                          {discount}% OFF
                        </span>
                      )}
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleWishlist?.(product.id);
                      }}
                      className={`absolute right-2 top-2 sm:right-3 sm:top-3 flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full shadow-xs transition ${
                        wishlist.includes(product.id)
                          ? 'bg-rose-500 text-white'
                          : 'bg-white/90 text-[#6B7280] hover:text-rose-500'
                      }`}
                      title={wishlist.includes(product.id) ? 'Saved in Wishlist' : 'Save to Wishlist'}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${
                          wishlist.includes(product.id) ? 'fill-current' : ''
                        }`}
                      />
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectProduct(product);
                      }}
                      className="hidden sm:flex absolute bottom-3 right-3 h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#1E3A5F] opacity-0 shadow-sm transition group-hover:opacity-100 hover:bg-[#1E3A5F] hover:text-white"
                      title="Quick View"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Body */}
                  <div className="flex flex-1 flex-col justify-between p-2.5 sm:p-4">
                    <div>
                      <div className="truncate text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[#9A9185]">
                        {categoryNameMap[product.categoryId] || 'Stationery'}
                      </div>
                      <h3 className="mt-1 line-clamp-2 text-xs sm:text-sm font-bold leading-snug text-[#1F242D] group-hover:text-[#1E3A5F]">
                        <a
                          href={`/product/${encodeURIComponent(getProductSlug(product))}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onSelectProduct(product);
                          }}
                          className="hover:underline"
                        >
                          {product.name}
                        </a>
                      </h3>

                      <div className="mt-1.5 sm:mt-2.5 flex flex-wrap items-baseline gap-1.5 sm:gap-2">
                        <span className="text-sm sm:text-lg font-bold text-[#1E3A5F]">
                          {formatINR(product.price)}
                        </span>
                        {product.mrp > product.price && (
                          <span className="text-[11px] sm:text-xs text-[#9A9185] line-through">
                            {formatINR(product.mrp)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 sm:mt-4 flex items-center gap-1.5 sm:gap-2">
                      {outOfStock ? (
                        <button
                          disabled
                          className="flex flex-1 items-center justify-center gap-1 rounded-full bg-gray-200 px-2.5 py-2 sm:px-3 sm:py-2.5 text-[11px] sm:text-xs font-semibold text-gray-500 cursor-not-allowed"
                        >
                          Sold Out
                        </button>
                      ) : (cartQtyMap[product.id] || 0) > 0 ? (
                        <div className="flex flex-1 items-center justify-between rounded-full bg-[#1E3A5F] px-2 py-1 sm:px-2.5 sm:py-1.5 text-white shadow-xs">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateQty?.(product.id, (cartQtyMap[product.id] || 1) - 1)
                            }
                            aria-label={`Decrease quantity of ${product.name}`}
                            className="flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full transition hover:bg-white/15 cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="text-xs sm:text-sm font-bold">
                            {cartQtyMap[product.id]}
                          </span>
                          <button
                            type="button"
                            disabled={(cartQtyMap[product.id] || 0) >= (product.stock || 99)}
                            onClick={() =>
                              onUpdateQty?.(product.id, (cartQtyMap[product.id] || 0) + 1)
                            }
                            aria-label={`Increase quantity of ${product.name}`}
                            className="flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full transition hover:bg-white/15 disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAddToCart(product, 1)}
                          className="flex flex-1 items-center justify-center gap-1 sm:gap-1.5 rounded-full bg-[#1E3A5F] px-2.5 py-2 sm:px-3 sm:py-2.5 text-[11px] sm:text-xs font-semibold text-white transition hover:bg-[#162C49] cursor-pointer"
                        >
                          <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">Add</span>
                          <span className="hidden sm:inline">to Cart</span>
                        </button>
                      )}

                      <a
                        href={buildWhatsAppProductUrl(
                          settings.whatsappNumber,
                          product,
                          settings.shopName
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Order this item on WhatsApp"
                        className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full border border-[#25D366]/40 bg-[#25D366]/10 text-[#128C7E] transition hover:bg-[#25D366] hover:text-white"
                      >
                        <MessageCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* BULK & CUSTOM GIFT HAMPERS BANNER */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-[#1E3A5F] px-6 py-10 text-white shadow-lg sm:px-12 sm:py-12">
          <div className="relative z-10 flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-[#FDE6C4]">
                <Gift className="h-3.5 w-3.5" />
                Bulk School Lists &amp; Custom Gift Hampers
              </span>
              <h2 className="mt-3 font-display text-2xl font-bold sm:text-3xl">
                Have a School Booklist or Festive Gift Order?
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#D9E4F2]">
                Simply snap a photo of your school stationery list or tell us your gift budget on
                WhatsApp. We pack everything neatly with custom gift wrapping and deliver it to your
                doorstep!
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                onClick={onOpenBooklist}
                className="inline-flex items-center gap-2 rounded-full bg-[#D96B27] px-6 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-[#C15B1D]"
              >
                <Upload className="h-4 w-4" />
                Upload Booklist Photo
              </button>
              <a
                href={bulkWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-[#25D366] px-6 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-[#1EB958]"
              >
                <MessageCircle className="h-5 w-5" />
                Send on WhatsApp
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* AEO / FAQ SECTION FOR SEARCH & AI ANSWER ENGINES */}
      <section id="faq" className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-[#EAE2D6] bg-white p-6 sm:p-10 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-widest text-[#D96B27]">
            Quick Answers
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold text-[#1E3A5F] sm:text-3xl">
            Frequently Asked Questions
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            {[
              {
                q: `Does ${settings.shopName || 'Satish Pustak Bhandar'} deliver in Dalmianagar & Dehri-on-Sone?`,
                a: `Yes! We offer fast local delivery across Dalmianagar and Dehri-on-Sone. Orders of ${formatINR(
                  settings.freeDeliveryAbove ?? 499
                )} or more get FREE delivery (${formatINR(
                  settings.deliveryCharge ?? 40
                )} below that).`,
              },
              {
                q: 'Can I order online and pick up from the shop?',
                a: `Yes. Choose "Store Pickup (FREE)" at checkout to pick up your packed bag in ~15 minutes from ${
                  settings.address || 'Ekta chowk, Dalmianagar'
                } with zero delivery charge.`,
              },
              {
                q: 'How do I order a school booklist or bulk stationery?',
                a: `Click "Upload Booklist Photo" above to send a picture of your booklist, or message us directly on WhatsApp (${
                  settings.phone || '+91 8709541447'
                }) for an instant quote.`,
              },
              {
                q: 'Which payment methods are accepted?',
                a: 'You can pay online via Razorpay (UPI, Cards, NetBanking), scan our UPI QR code (GPay, PhonePe, Paytm), or pay Cash on Delivery.',
              },
            ].map((item, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-[#EFE8DC] bg-[#FAF7F2] p-4 sm:p-5"
              >
                <h3 className="text-sm font-bold text-[#1E3A5F]">{item.q}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#4B5563]">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CONTACT & VISIT US SECTION */}
      <section id="contact" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-[#EAE2D6] bg-white p-6 sm:p-10 shadow-xs">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[#D96B27]">
                Get in Touch
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#1E3A5F] sm:text-3xl">
                Visit or Contact {settings.shopName}
              </h2>
            </div>
            <a
              href={mapDirectionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#1E3A5F] px-4 py-2 text-xs font-semibold text-[#1E3A5F] transition hover:bg-[#1E3A5F] hover:text-white"
            >
              <MapPin className="h-3.5 w-3.5" />
              Get Directions on Maps
            </a>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <a
              href={`tel:${(settings.phone || '').replace(/\s+/g, '')}`}
              className="flex flex-col justify-between rounded-2xl border border-[#EFE8DC] bg-[#FAF7F2] p-4 transition hover:border-[#D96B27]"
            >
              <Phone className="h-5 w-5 text-[#D96B27]" />
              <div className="mt-3">
                <div className="text-xs font-semibold uppercase text-[#8A8175]">Call Us</div>
                <div className="mt-0.5 text-sm font-bold text-[#1E3A5F]">{settings.phone}</div>
                {settings.alternatePhone && (
                  <div className="text-xs text-[#6B7280]">{settings.alternatePhone}</div>
                )}
              </div>
            </a>

            <a
              href={generalWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col justify-between rounded-2xl border border-[#25D366]/30 bg-[#25D366]/5 p-4 transition hover:border-[#25D366]"
            >
              <MessageCircle className="h-5 w-5 text-[#128C7E]" />
              <div className="mt-3">
                <div className="text-xs font-semibold uppercase text-[#128C7E]">WhatsApp Orders</div>
                <div className="mt-0.5 text-sm font-bold text-[#1E3A5F]">Chat Instantly</div>
                <div className="text-xs text-[#6B7280]">Quick quotes &amp; photo orders</div>
              </div>
            </a>

            <div className="flex flex-col justify-between rounded-2xl border border-[#EFE8DC] bg-[#FAF7F2] p-4">
              <MapPin className="h-5 w-5 text-[#D96B27]" />
              <div className="mt-3">
                <div className="text-xs font-semibold uppercase text-[#8A8175]">Store Address</div>
                <div className="mt-0.5 text-sm font-semibold text-[#1E3A5F]">
                  {settings.address}
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-[#EFE8DC] bg-[#FAF7F2] p-4">
              <Clock className="h-5 w-5 text-[#D96B27]" />
              <div className="mt-3">
                <div className="text-xs font-semibold uppercase text-[#8A8175]">Opening Hours</div>
                <div className="mt-0.5 text-xs font-semibold leading-relaxed text-[#1E3A5F]">
                  {settings.openingHours}
                </div>
              </div>
            </div>
          </div>

          {/* Embedded Interactive Store Location Map */}
          <div
            id="store-map"
            className="mt-6 overflow-hidden rounded-2xl border border-[#EAE2D6] bg-[#FAF7F2]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE2D6] bg-[#FAF7F2] px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1E3A5F]">
                <MapPin className="h-4 w-4 shrink-0 text-[#D96B27]" />
                <span>
                  Store Location — {settings.address}
                </span>
              </div>
              <a
                href={mapDirectionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-bold text-[#D96B27] hover:underline"
              >
                Open in Google Maps →
              </a>
            </div>
            <iframe
              title={`Map of ${settings.shopName || 'Satish Pustak Bhandar'}`}
              src={mapEmbedUrl}
              className="h-72 w-full border-0 sm:h-80"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-[#EAE2D6] bg-white pb-20 sm:pb-0">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-4 lg:px-8">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-[#E2D9CB] bg-white p-0.5">
                <img
                  src={settings.logoUrl || '/images/logo.jpg'}
                  alt={settings.shopName}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="font-display text-xl font-bold text-[#1E3A5F]">
                {settings.shopName}
              </div>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#6B7280]">
              {settings.tagline}. Your one-stop shop for school supplies, office stationery,
              art &amp; craft kits, books, and memorable gifts.
            </p>
            {settings.gstNumber && (
              <p className="mt-2 text-xs font-medium text-[#8A8175]">
                GSTIN: {settings.gstNumber}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {isInstalledApp ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  App Installed
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onTriggerInstall}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#152B47] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  {canPromptInstall ? 'Install App' : 'Get Mobile App'}
                </button>
              )}
              {isInstalledApp && !pushSubscribed && onEnablePush && (
                <button
                  type="button"
                  onClick={onEnablePush}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#D96B27]/40 bg-[#FFF4EC] px-3 py-1.5 text-xs font-semibold text-[#D96B27] transition hover:bg-[#FFE8D6] cursor-pointer"
                >
                  <Bell className="h-3.5 w-3.5" />
                  Enable Offer Alerts
                </button>
              )}
              {isInstalledApp && pushSubscribed && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE2D6] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#1E3A5F]">
                  <Bell className="h-3.5 w-3.5 text-[#D96B27]" />
                  Alerts On
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2.5 text-sm text-[#4B5563]">
            <h3 className="font-display text-base font-bold text-[#1E3A5F]">Visit Our Shop</h3>
            <p className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#D96B27]" />
              <span>{settings.address}</span>
            </p>
            <p className="flex items-center gap-2">
              <Clock className="h-4 w-4 shrink-0 text-[#D96B27]" />
              <span>{settings.openingHours}</span>
            </p>
            <p className="flex items-center gap-2">
              <Phone className="h-4 w-4 shrink-0 text-[#D96B27]" />
              <span>
                {settings.phone}
                {settings.alternatePhone ? ` / ${settings.alternatePhone}` : ''}
              </span>
            </p>
            <p className="flex items-center gap-2">
              <Mail className="h-4 w-4 shrink-0 text-[#D96B27]" />
              <span>{settings.email}</span>
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="font-display text-base font-bold text-[#1E3A5F]">Quick Links</h3>
            <div className="flex flex-col items-start gap-2 text-sm text-[#4B5563]">
              <button onClick={onOpenTracker} className="hover:text-[#D96B27]">
                Track Your Order
              </button>
              <button onClick={onOpenBooklist} className="hover:text-[#D96B27]">
                Upload School Booklist
              </button>
              <a
                href="/about"
                onClick={(e) => {
                  e.preventDefault();
                  window.history.pushState({}, '', '/about');
                  document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="hover:text-[#D96B27]"
              >
                About Our Store
              </a>
              <a
                href="/contact"
                onClick={(e) => {
                  e.preventDefault();
                  window.history.pushState({}, '', '/contact');
                  document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="hover:text-[#D96B27]"
              >
                Visit &amp; Contact Us
              </a>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="font-display text-base font-bold text-[#1E3A5F]">Follow Us</h3>
            <div className="flex flex-wrap items-center gap-3">
              {settings.instagramUrl && (
                <a
                  href={settings.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  title="Instagram"
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2D9CB] bg-[#FAF7F2] text-[#1E3A5F] transition hover:border-[#E1306C] hover:bg-[#E1306C] hover:text-white"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                  </svg>
                </a>
              )}
              {settings.facebookUrl && (
                <a
                  href={settings.facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  title="Facebook"
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2D9CB] bg-[#FAF7F2] text-[#1E3A5F] transition hover:border-[#1877F2] hover:bg-[#1877F2] hover:text-white"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                    <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
                  </svg>
                </a>
              )}
              <a
                href={generalWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="WhatsApp"
                title="WhatsApp"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2D9CB] bg-[#FAF7F2] text-[#128C7E] transition hover:border-[#25D366] hover:bg-[#25D366] hover:text-white"
              >
                <MessageCircle className="h-5 w-5" />
              </a>
            </div>
          </div>
        </div>
        <div className="border-t border-[#EFE8DC] bg-[#FAF7F2] px-4 py-4 text-center text-xs text-[#8A8175]">
          <div className="mb-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 font-medium text-[#57534E]">
            <button onClick={() => setActivePolicy('privacy')} className="hover:text-[#D96B27] hover:underline">
              Privacy Policy
            </button>
            <span aria-hidden="true">•</span>
            <button onClick={() => setActivePolicy('terms')} className="hover:text-[#D96B27] hover:underline">
              Terms of Service
            </button>
            <span aria-hidden="true">•</span>
            <button onClick={() => setActivePolicy('refund')} className="hover:text-[#D96B27] hover:underline">
              Refund &amp; Cancellation Policy
            </button>
          </div>
          © {new Date().getFullYear()} {(settings.shopName || 'Satish Pustak Bhandar').trim()}. All rights reserved.
        </div>
      </footer>

      <LegalPolicyModal
        activePolicy={activePolicy}
        onSelectPolicy={setActivePolicy}
        onClose={() => setActivePolicy(null)}
        settings={settings}
      />

      {/* FLOATING WHATSAPP BUTTON */}
      <a
        href={generalWaUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-4 left-4 sm:bottom-5 sm:left-5 z-40 flex h-12 w-12 sm:h-auto sm:w-auto items-center justify-center gap-2 rounded-full bg-[#25D366] sm:px-4 sm:py-3 text-sm font-bold text-white shadow-lg transition hover:scale-105 hover:bg-[#1EB958]"
        aria-label="Chat on WhatsApp"
      >
        <MessageCircle className="h-5 w-5" />
        <span className="hidden sm:inline">WhatsApp Us</span>
      </a>
    </div>
  );
}
