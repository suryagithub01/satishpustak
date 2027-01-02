import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  ShoppingBag,
  PackageSearch,
  MessageCircle,
  User,
  X,
  Plus,
  Minus,
  ArrowRight,
} from 'lucide-react';
import { buildWhatsAppChatUrl, formatINR } from '../utils/api';

export default function Navbar({
  settings,
  user,
  products = [],
  categories = [],
  cart = [],
  searchQuery,
  setSearchQuery,
  cartCount,
  onAddToCart,
  onUpdateQty,
  onSelectProduct,
  onOpenCart,
  onOpenTracker,
  onOpenAuth,
  onOpenAccount,
}) {
  const [searchFocused, setSearchFocused] = useState(false);
  const headerRef = useRef(null);
  const desktopSearchRef = useRef(null);
  const mobileSearchRef = useRef(null);

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof window === 'undefined') return;
    const syncHeight = () => {
      document.documentElement.style.setProperty('--header-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    };
    syncHeight();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncHeight) : null;
    ro?.observe(el);
    window.addEventListener('resize', syncHeight);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, [settings.announcementBanner]);

  const waUrl = buildWhatsAppChatUrl(
    settings.whatsappNumber,
    `Hello ${settings.shopName}! I would like to inquire about stationery & gift items.`
  );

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

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (categoryNameMap[p.categoryId] || '').toLowerCase().includes(q)
    );
  }, [products, searchQuery, categoryNameMap]);

  useEffect(() => {
    const handleOutside = (e) => {
      const inDesktop = desktopSearchRef.current?.contains(e.target);
      const inMobile = mobileSearchRef.current?.contains(e.target);
      if (!inDesktop && !inMobile) {
        setSearchFocused(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setSearchFocused(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const showDropdown = searchFocused && searchQuery.trim().length > 0;

  const jumpToCatalogResults = () => {
    setSearchFocused(false);
    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const renderSearchDropdown = () => {
    if (!showDropdown) return null;
    const topMatches = searchMatches.slice(0, 6);
    return (
      <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-[#EAE2D6] bg-white shadow-2xl">
        {topMatches.length === 0 ? (
          <div className="p-4 text-center">
            <p className="text-xs font-semibold text-[#1E3A5F]">
              No matching items for "{searchQuery.trim()}"
            </p>
            <p className="mt-1 text-[11px] text-[#6B7280]">
              Try a different keyword or ask us directly on WhatsApp.
            </p>
          </div>
        ) : (
          <>
            <div className="max-h-80 divide-y divide-[#F3ECE1] overflow-y-auto">
              {topMatches.map((product) => {
                const qty = cartQtyMap[product.id] || 0;
                const outOfStock = product.stock <= 0;
                return (
                  <div
                    key={product.id}
                    className="flex items-center gap-3 px-3 py-2.5 transition hover:bg-[#FAF7F2]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSearchFocused(false);
                        onSelectProduct?.(product);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                    >
                      <img
                        src={product.image}
                        alt={product.name}
                        className="h-11 w-11 shrink-0 rounded-lg border border-[#EFE8DC] bg-white p-0.5 object-contain"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-[#1F242D]">
                          {product.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                          <span className="font-bold text-[#1E3A5F]">
                            {formatINR(product.price)}
                          </span>
                          {product.mrp > product.price && (
                            <span className="text-[#9A9185] line-through">
                              {formatINR(product.mrp)}
                            </span>
                          )}
                          <span className="truncate text-[10px] text-[#8A8175]">
                            • {categoryNameMap[product.categoryId] || 'Stationery'}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="shrink-0">
                      {outOfStock ? (
                        <span className="rounded-full bg-gray-100 px-2.5 py-1 text-[10px] font-semibold text-gray-500">
                          Sold Out
                        </span>
                      ) : qty > 0 ? (
                        <div className="flex items-center rounded-full bg-[#1E3A5F] text-white shadow-xs">
                          <button
                            type="button"
                            onClick={() => onUpdateQty?.(product.id, qty - 1)}
                            aria-label={`Decrease quantity of ${product.name}`}
                            className="p-1.5 hover:text-[#FDE6C4] cursor-pointer"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-5 text-center text-[11px] font-bold">{qty}</span>
                          <button
                            type="button"
                            disabled={qty >= (product.stock || 99)}
                            onClick={() => onUpdateQty?.(product.id, qty + 1)}
                            aria-label={`Increase quantity of ${product.name}`}
                            className="p-1.5 hover:text-[#FDE6C4] disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAddToCart?.(product, 1)}
                          className="rounded-full border border-[#1E3A5F] bg-white px-3 py-1 text-[11px] font-bold text-[#1E3A5F] transition hover:bg-[#1E3A5F] hover:text-white cursor-pointer"
                        >
                          + Add
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={jumpToCatalogResults}
              className="flex w-full items-center justify-center gap-1.5 border-t border-[#EFE8DC] bg-[#FAF7F2] px-3 py-2.5 text-xs font-bold text-[#D96B27] transition hover:bg-[#F4ECE0] cursor-pointer"
            >
              View all {searchMatches.length}{' '}
              {searchMatches.length === 1 ? 'matching item' : 'matching items'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    );
  };

  return (
    <header ref={headerRef} className="sticky top-0 z-40 border-b border-[#EAE2D6] bg-[#FAF7F2]/95 backdrop-blur-md">
      {/* Announcement Strip */}
      {settings.announcementBanner && (
        <div className="bg-[#1E3A5F] px-3 py-1.5 text-center text-[11px] sm:text-xs font-medium leading-snug tracking-wide text-[#FAF7F2]">
          {settings.announcementBanner}
        </div>
      )}

      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 sm:gap-4 px-3 py-2.5 sm:px-6 sm:py-3 lg:px-8">
        {/* Brand */}
        <a
          href="#top"
          className="flex min-w-0 flex-1 sm:flex-none items-center gap-2 sm:gap-3 group"
        >
          <div className="flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E2D9CB] bg-white p-0.5 shadow-xs transition-transform group-hover:scale-105">
            <img
              src={settings.logoUrl || '/images/logo.jpg'}
              alt={settings.shopName || 'Shop Logo'}
              className="h-full w-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-bold leading-tight text-[#1E3A5F] sm:text-xl">
              {settings.shopName || 'Satish Pustak Bhandar'}
            </div>
            <div className="hidden text-[11px] font-medium tracking-wide text-[#6B7280] sm:block">
              {settings.tagline || 'Books, Fine Stationery & Thoughtful Gifts'}
            </div>
          </div>
        </a>

        {/* Desktop Search with Instant Dropdown */}
        <div ref={desktopSearchRef} className="relative hidden max-w-md flex-1 lg:block">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8175]" />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchFocused(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchQuery.trim()) jumpToCatalogResults();
            }}
            placeholder="Search books, notebooks, pens, sports, gifts..."
            className="w-full rounded-full border border-[#E2D9CB] bg-white py-2.5 pl-10 pr-9 text-sm text-[#1F242D] placeholder-[#9A9185] shadow-xs transition focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8A8175] hover:text-[#1F242D]"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {renderSearchDropdown()}
        </div>

        {/* Actions */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          <button
            onClick={onOpenTracker}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E2D9CB] bg-white px-2.5 py-2 text-xs font-semibold text-[#1E3A5F] transition hover:border-[#1E3A5F] hover:bg-[#F5EFE6] sm:px-3.5 sm:text-sm cursor-pointer"
            title="Track Order"
          >
            <PackageSearch className="h-4 w-4" />
            <span className="hidden lg:inline">Track Order</span>
          </button>

          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Chat on WhatsApp"
            className="hidden items-center gap-1.5 rounded-full bg-[#25D366]/12 px-3.5 py-2 text-xs font-semibold text-[#128C7E] transition hover:bg-[#25D366]/20 sm:inline-flex sm:text-sm"
          >
            <MessageCircle className="h-4 w-4" />
            <span className="hidden xl:inline">WhatsApp</span>
          </a>

          {user ? (
            <button
              onClick={onOpenAccount}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F]/25 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E3A5F] transition hover:border-[#1E3A5F] hover:bg-[#F5EFE6] sm:px-3 sm:text-sm cursor-pointer"
              title="My Account"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D96B27] text-[11px] font-bold text-white">
                {(user.name || 'U').charAt(0).toUpperCase()}
              </span>
              <span className="hidden sm:inline max-w-[90px] truncate">
                {user.name.split(' ')[0]}
              </span>
            </button>
          ) : (
            <button
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E2D9CB] bg-white px-2.5 py-2 text-xs font-semibold text-[#1E3A5F] transition hover:border-[#1E3A5F] hover:bg-[#F5EFE6] sm:px-3.5 sm:text-sm cursor-pointer"
              title="Sign In / Sign Up"
            >
              <User className="h-4 w-4" />
              <span className="hidden sm:inline">Sign In</span>
            </button>
          )}

          <button
            onClick={onOpenCart}
            className="relative inline-flex items-center gap-1.5 rounded-full bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#162C49] sm:gap-2 sm:px-4 sm:text-sm cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="hidden sm:inline">Cart</span>
            {cartCount > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D96B27] px-1.5 text-[11px] font-bold text-white">
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Search with Instant Dropdown */}
      <div className="border-t border-[#EFE8DC] px-3 py-2 lg:hidden">
        <div ref={mobileSearchRef} className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8175]" />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchFocused(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchQuery.trim()) jumpToCatalogResults();
            }}
            placeholder="Search books, stationery, sports & gifts..."
            className="w-full rounded-full border border-[#E2D9CB] bg-white py-2 pl-10 pr-8 text-sm focus:border-[#1E3A5F] focus:outline-none"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8A8175]"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {renderSearchDropdown()}
        </div>
      </div>
    </header>
  );
}
