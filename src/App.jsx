import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  ShoppingBag,
  ArrowRight,
  Trash2,
  Download,
  X,
  Bell,
  Sparkles,
} from 'lucide-react';
import Navbar from './components/Navbar';
import Storefront from './components/Storefront';
import { apiFetch, formatINR, getProductSlug, slugify, trackGaEvent } from './utils/api';

const ProductModal = lazy(() => import('./components/ProductModal'));
const CartDrawer = lazy(() => import('./components/CartDrawer'));
const CheckoutModal = lazy(() => import('./components/CheckoutModal'));
const OrderTrackerModal = lazy(() => import('./components/OrderTrackerModal'));
const BooklistQuoteModal = lazy(() => import('./components/BooklistQuoteModal'));
const AuthModal = lazy(() => import('./components/AuthModal'));
const UserAccountModal = lazy(() => import('./components/UserAccountModal'));
const AdminPanel = lazy(() => import('./components/AdminPanel'));

function resolveRoute() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/admin' || path.startsWith('/admin/') || window.location.hash === '#admin') {
    return 'admin';
  }
  if (
    path === '/' ||
    path === '/login' ||
    path === '/account' ||
    path === '/cart' ||
    path === '/about' ||
    path === '/contact' ||
    path.startsWith('/category/') ||
    path.startsWith('/product/')
  ) {
    return 'store';
  }
  return 'not-found';
}

function readStoreCache() {
  try {
    return JSON.parse(localStorage.getItem('spb_store_cache') || 'null');
  } catch {
    return null;
  }
}

function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem('spb_device_id');
    if (!id || id.length < 8) {
      id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `dev_${crypto.randomUUID().replace(/-/g, '')}`
          : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem('spb_device_id', id);
    }
    return id;
  } catch {
    return `dev_${Date.now()}`;
  }
}

function detectDeviceInfo() {
  if (typeof window === 'undefined') {
    return { deviceType: 'desktop', isMobileOrTablet: false, platform: 'Unknown', isIos: false };
  }
  const ua = navigator.userAgent || '';
  const isIpad = /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isIos = /iPhone|iPod/i.test(ua) || isIpad;
  const isAndroid = /Android/i.test(ua);
  const isTabletUa = isIpad || (isAndroid && !/Mobile/i.test(ua)) || /Tablet|Silk|Kindle|PlayBook/i.test(ua);
  const isMobileUa = /iPhone|iPod|Android.*Mobile|Windows Phone|BlackBerry|Mobile/i.test(ua);
  const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches || false;
  const width = window.innerWidth || 1280;

  let deviceType = 'desktop';
  if (isTabletUa || (coarsePointer && width > 640 && width <= 1080)) {
    deviceType = 'tablet';
  } else if (isMobileUa || (coarsePointer && width <= 640)) {
    deviceType = 'mobile';
  }

  const platform = isIos
    ? isIpad
      ? 'iPadOS'
      : 'iOS'
    : isAndroid
      ? 'Android'
      : /Win/i.test(navigator.platform || ua)
        ? 'Windows'
        : /Mac/i.test(navigator.platform || ua)
          ? 'macOS'
          : /Linux/i.test(navigator.platform || ua)
            ? 'Linux'
            : 'Web';

  return {
    deviceType,
    isMobileOrTablet: deviceType === 'mobile' || deviceType === 'tablet',
    platform,
    isIos,
  };
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function App() {
  const initialCache = readStoreCache();

  const [view, setView] = useState(() => resolveRoute());
  const [loading, setLoading] = useState(() => !initialCache);
  const [settings, setSettings] = useState(
    () =>
      initialCache?.settings || {
        shopName: 'Satish Pustak Bhandar',
        tagline: 'Books, Fine Stationery & Thoughtful Gifts',
        whatsappNumber: '919876543210',
      }
  );
  const [categories, setCategories] = useState(() => initialCache?.categories || []);
  const [products, setProducts] = useState(() => initialCache?.products || []);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [trackerOpen, setTrackerOpen] = useState(false);
  const [booklistOpen, setBooklistOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authPrompt, setAuthPrompt] = useState('');
  const [pendingCheckout, setPendingCheckout] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [user, setUser] = useState(null);
  const [toast, setToast] = useState('');
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installDismissed, setInstallDismissed] = useState(
    () => sessionStorage.getItem('spb_pwa_dismissed') === '1'
  );
  const [deviceInfo, setDeviceInfo] = useState(() => detectDeviceInfo());
  const [isStandalone, setIsStandalone] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true
    );
  });
  // Customer-only Happy New Year welcome splash when opening the installed mobile web app (never shown in Admin)
  const [showNewYearSplash, setShowNewYearSplash] = useState(() => {
    if (typeof window === 'undefined') return false;
    const isAdminPath =
      window.location.pathname.startsWith('/admin') || window.location.hash === '#admin';
    if (isAdminPath) return false;
    const standalone =
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true;
    try {
      return standalone && sessionStorage.getItem('spb_ny_splash_seen') !== '1';
    } catch {
      return standalone;
    }
  });

  useEffect(() => {
    if (!showNewYearSplash) return;
    try {
      sessionStorage.setItem('spb_ny_splash_seen', '1');
    } catch {
      // ignore
    }
    const timer = setTimeout(() => setShowNewYearSplash(false), 2800);
    return () => clearTimeout(timer);
  }, [showNewYearSplash]);
  const [isInstalledApp, setIsInstalledApp] = useState(() => {
    try {
      return (
        localStorage.getItem('spb_pwa_installed') === '1' ||
        window.matchMedia?.('(display-mode: standalone)')?.matches ||
        window.navigator?.standalone === true
      );
    } catch {
      return false;
    }
  });
  const [pushSubscribed, setPushSubscribed] = useState(
    () => localStorage.getItem('spb_push_subscribed') === '1'
  );
  const [appNotifications, setAppNotifications] = useState([]);
  const [readNotifIds, setReadNotifIds] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('spb_read_notifs') || '[]');
    } catch {
      return [];
    }
  });

  const recordInstallToServer = async (info = detectDeviceInfo()) => {
    try {
      localStorage.setItem('spb_pwa_installed', '1');
    } catch {
      // ignore storage errors
    }
    setIsInstalledApp(true);
    try {
      await apiFetch('/api/pwa/install', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: getOrCreateDeviceId(),
          deviceType: info.deviceType,
          platform: info.platform,
        }),
      });
    } catch {
      // best-effort telemetry
    }
  };

  const handleEnablePush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
      showToast('Push notifications are not supported on this browser. You will still see alerts inside the app.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        showToast('Notification permission was declined. You can enable it anytime in browser settings.');
        return;
      }
      const { publicKey } = await apiFetch('/api/pwa/vapid-public-key');
      if (!publicKey) return;
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }
      const info = detectDeviceInfo();
      await apiFetch('/api/pwa/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: getOrCreateDeviceId(),
          deviceType: info.deviceType,
          subscription: sub.toJSON(),
        }),
      });
      localStorage.setItem('spb_push_subscribed', '1');
      setPushSubscribed(true);
      showToast('Store offer & message alerts enabled!');
    } catch {
      showToast('Could not enable push alerts right now. Please try again.');
    }
  };

  const handleTriggerInstall = async () => {
    if (isStandalone) {
      showToast('App is already installed on your device!');
      return;
    }
    if (installPrompt) {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') {
        setInstallPrompt(null);
      }
      return;
    }
    if (deviceInfo.isIos) {
      showToast('On iPhone/iPad: Tap the Share icon → "Add to Home Screen" to install.');
    } else {
      showToast('Open your browser menu (⋮) and tap "Install App" or "Add to Home screen".');
    }
  };

  useEffect(() => {
    const onResize = () => setDeviceInfo(detectDeviceInfo());
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setIsStandalone(true);
      recordInstallToServer(detectDeviceInfo());
      showToast('App installed on your home screen!');
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    // If opened in installed standalone mode (including iOS Add to Home Screen), ensure install is counted
    const standaloneNow =
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true;
    if (standaloneNow) {
      setIsStandalone(true);
      recordInstallToServer(detectDeviceInfo());
    }

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    const fetchNotifications = async () => {
      try {
        const data = await apiFetch('/api/notifications');
        setAppNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
      } catch {
        // ignore
      }
    };
    fetchNotifications();
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchNotifications();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const unreadAppNotification = isInstalledApp
    ? appNotifications.find((n) => !readNotifIds.includes(n.id))
    : null;

  const dismissAppNotification = (id) => {
    const next = Array.from(new Set([...readNotifIds, id])).slice(-50);
    setReadNotifIds(next);
    try {
      localStorage.setItem('spb_read_notifs', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const [cart, setCart] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('spb_cart') || '[]');
    } catch {
      return [];
    }
  });

  const loadStore = async () => {
    try {
      const data = await apiFetch('/api/store');
      setSettings(data.settings || {});
      setCategories(data.categories || []);
      setProducts(data.products || []);
      try {
        localStorage.setItem(
          'spb_store_cache',
          JSON.stringify({
            settings: data.settings || {},
            categories: data.categories || [],
            products: data.products || [],
          })
        );
      } catch {
        // ignore storage quota errors
      }
    } catch (err) {
      console.error('Failed to load store:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStore();
    if (localStorage.getItem('spb_user_token')) {
      apiFetch('/api/auth/me')
        .then((d) => setUser(d.user))
        .catch(() => localStorage.removeItem('spb_user_token'));
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('spb_cart', JSON.stringify(cart));
  }, [cart]);

  const [selectedCategorySlug, setSelectedCategorySlug] = useState(() => {
    const p = window.location.pathname;
    return p.startsWith('/category/') ? decodeURIComponent(p.slice('/category/'.length)).replace(/\/+$/, '') : '';
  });

  useEffect(() => {
    const applyDeepLink = () => {
      const nextView = resolveRoute();
      setView(nextView);
      const path = window.location.pathname.replace(/\/+$/, '') || '/';
      if (path === '/login') setAuthOpen(true);
      else if (path === '/account') setAccountOpen(true);
      else if (path === '/cart') setCartOpen(true);
      else if (path.startsWith('/category/')) {
        const slug = decodeURIComponent(path.slice('/category/'.length)).replace(/\/+$/, '');
        setSelectedCategorySlug(slug);
        setTimeout(() => {
          document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
        }, 150);
      } else if (path === '/') {
        setSelectedCategorySlug('');
      } else if (path === '/contact' || path === '/about') {
        setTimeout(() => {
          document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
        }, 150);
      }
    };
    applyDeepLink();
    window.addEventListener('popstate', applyDeepLink);
    window.addEventListener('hashchange', applyDeepLink);
    return () => {
      window.removeEventListener('popstate', applyDeepLink);
      window.removeEventListener('hashchange', applyDeepLink);
    };
  }, []);

  useEffect(() => {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    if (path.startsWith('/product/') && products.length > 0) {
      const slug = decodeURIComponent(path.slice('/product/'.length)).replace(/\/+$/, '');
      const matched = products.find(
        (p) => getProductSlug(p) === slug || p.id === slug || slugify(p.name) === slug
      );
      if (matched) {
        setSelectedProduct(matched);
        document.title =
          matched.seoTitle ||
          `${matched.name} — ₹${matched.price} | ${settings.shopName || 'Satish Pustak Bhandar'}`;
        trackGaEvent('view_item', {
          currency: 'INR',
          value: matched.price,
          items: [{ item_id: matched.id, item_name: matched.name, price: matched.price }],
        });
      }
    } else if (path.startsWith('/category/') && categories.length > 0) {
      const cat = categories.find(
        (c) => (c.slug || slugify(c.name)) === selectedCategorySlug || c.id === selectedCategorySlug
      );
      if (cat) {
        document.title = `${cat.name} — ${settings.shopName || 'Satish Pustak Bhandar'}`;
      }
    } else if (path === '/about') {
      document.title = `About ${settings.shopName || 'Satish Pustak Bhandar'} — Dalmianagar`;
    } else if (path === '/contact') {
      document.title = `Contact & Visit ${settings.shopName || 'Satish Pustak Bhandar'} — Ekta Chowk, Dalmianagar`;
    } else if (path === '/') {
      document.title = `${settings.shopName || 'Satish Pustak Bhandar'} — Stationery, Books & Gift Emporium`;
    }
  }, [products, categories, selectedCategorySlug, settings.shopName]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2400);
  };

  const backToStore = () => {
    window.history.pushState({}, '', '/');
    setView('store');
    loadStore();
  };

  const handleAddToCart = (product, qty = 1) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        return prev.map((i) =>
          i.productId === product.id
            ? { ...i, quantity: Math.min(product.stock || 99, i.quantity + qty) }
            : i
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          price: product.price,
          image: product.image,
          quantity: qty,
        },
      ];
    });
    showToast(`Added "${product.name}" to bag`);
    trackGaEvent('add_to_cart', {
      currency: 'INR',
      value: product.price * qty,
      items: [{ item_id: product.id, item_name: product.name, price: product.price, quantity: qty }],
    });
  };

  const handleUpdateQty = (productId, newQty) => {
    if (newQty <= 0) {
      setCart((prev) => prev.filter((i) => i.productId !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, quantity: newQty } : i))
    );
  };

  const handleRemoveCart = (productId) => {
    setCart((prev) => prev.filter((i) => i.productId !== productId));
  };

  const handleOpenCheckout = () => {
    setCartOpen(false);
    setCheckoutOpen(true);
    trackGaEvent('begin_checkout', {
      currency: 'INR',
      value: cart.reduce((s, i) => s + i.price * i.quantity, 0),
      items: cart.map((i) => ({
        item_id: i.productId,
        item_name: i.name,
        price: i.price,
        quantity: i.quantity,
      })),
    });
  };

  const handleBuyNow = (product, qty = 1) => {
    handleAddToCart(product, qty);
    setSelectedProduct(null);
    if (window.location.pathname.startsWith('/product/')) {
      const restoreUrl = selectedCategorySlug
        ? `/category/${encodeURIComponent(selectedCategorySlug)}`
        : '/';
      window.history.pushState({}, '', restoreUrl);
    }
    setCheckoutOpen(true);
  };

  const handleOrderPlaced = (data) => {
    setCart([]);
    loadStore();
    if (data?.order) {
      trackGaEvent('purchase', {
        transaction_id: data.order.orderNumber,
        currency: 'INR',
        value: data.order.total,
        shipping: data.order.deliveryCharge || 0,
        items: (data.order.items || []).map((i) => ({
          item_id: i.productId,
          item_name: i.name,
          price: i.price,
          quantity: i.quantity,
        })),
      });
    }
    if (data?.token) {
      localStorage.setItem('spb_user_token', data.token);
    }
    if (data?.user) {
      setUser(data.user);
    } else if (localStorage.getItem('spb_user_token')) {
      apiFetch('/api/auth/me').then((d) => setUser(d.user)).catch(() => {});
    }
  };

  const handleToggleWishlist = async (productId) => {
    if (!user) {
      setAuthOpen(true);
      showToast('Sign in to save items to your wishlist');
      return;
    }
    try {
      const data = await apiFetch(`/api/auth/wishlist/${productId}`, { method: 'POST' });
      setUser(data.user);
      const saved = (data.wishlist || []).includes(productId);
      showToast(saved ? 'Saved to your wishlist' : 'Removed from wishlist');
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleUserLogout = () => {
    localStorage.removeItem('spb_user_token');
    setUser(null);
    showToast('Signed out');
  };

  if (view === 'admin') {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] text-[#1E3A5F]">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        }
      >
        <AdminPanel onBackToStore={backToStore} onStoreMutated={loadStore} />
      </Suspense>
    );
  }

  if (view === 'not-found') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF7F2] px-4 text-center">
        <div className="max-w-md rounded-3xl border border-[#EAE2D6] bg-white p-8 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-widest text-[#D96B27]">404 Error</div>
          <h1 className="mt-2 font-display text-3xl font-bold text-[#1E3A5F]">Page Not Found</h1>
          <p className="mt-2 text-sm text-[#6B7280]">
            The page <code className="rounded bg-[#FAF7F2] px-1.5 py-0.5 text-xs">{window.location.pathname}</code> does not exist.
          </p>
          <button
            onClick={backToStore}
            className="mt-6 rounded-full bg-[#1E3A5F] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#162C49]"
          >
            Back to Store
          </button>
        </div>
      </div>
    );
  }

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const freeAbove = settings.freeDeliveryAbove ?? 499;
  const remainingForFree = Math.max(0, freeAbove - cartTotal);
  const categoryNameMap = Object.fromEntries(categories.map((c) => [c.id, c.name]));

  return (
    <div className="min-h-screen bg-[#FAF7F2]">
      {/* Customer Installed Web App — Happy New Year Welcome Splash (Storefront Only, Never Admin) */}
      {showNewYearSplash && view === 'store' && (
        <div
          onClick={() => setShowNewYearSplash(false)}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-gradient-to-br from-[#0F2038] via-[#1E3A5F] to-[#142740] px-6 text-center text-white"
        >
          <div className="pointer-events-none absolute -top-20 -right-20 h-64 w-64 rounded-full bg-[#D96B27]/30 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-20 h-64 w-64 rounded-full bg-[#FDE6C4]/20 blur-3xl" />

          <div className="relative flex max-w-sm flex-col items-center">
            <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-3xl border-2 border-[#FDE6C4]/40 bg-white p-2 shadow-2xl">
              <img
                src={settings.logoUrl || '/images/logo.jpg'}
                alt={settings.shopName || 'Satish Pustak Bhandar'}
                className="h-full w-full object-contain"
              />
            </div>

            <div className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-[#FDE6C4]/40 bg-white/10 px-4 py-1 text-xs font-bold tracking-wider text-[#FDE6C4] uppercase">
              <Sparkles className="h-3.5 w-3.5 text-[#F4A261]" />
              Warm Festive Wishes
            </div>

            <h1 className="mt-3 font-display text-3xl font-bold leading-tight text-white">
              Happy New Year!
            </h1>

            <p className="mt-2.5 text-sm leading-relaxed text-[#E7EEF7]/90">
              Wishing you a bright, joyful &amp; successful year ahead from{' '}
              <strong className="text-[#FDE6C4]">
                {settings.shopName || 'Satish Pustak Bhandar'}
              </strong>
              .
            </p>

            <button
              type="button"
              onClick={() => setShowNewYearSplash(false)}
              className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#D96B27] px-7 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-[#C15B1D] cursor-pointer"
            >
              Enter Store
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <Navbar
        settings={settings}
        user={user}
        products={products}
        categories={categories}
        cart={cart}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        cartCount={cartCount}
        onAddToCart={handleAddToCart}
        onUpdateQty={handleUpdateQty}
        onSelectProduct={(p) => {
          setSelectedProduct(p);
          if (p) {
            window.history.pushState({}, '', `/product/${encodeURIComponent(getProductSlug(p))}`);
          }
        }}
        onOpenCart={() => setCartOpen(true)}
        onOpenTracker={() => setTrackerOpen(true)}
        onOpenAuth={() => {
          setAuthPrompt('');
          setPendingCheckout(false);
          setAuthOpen(true);
        }}
        onOpenAccount={() => setAccountOpen(true)}
      />

      {loading ? (
        <div className="flex h-[60vh] items-center justify-center text-[#1E3A5F]">
          <Loader2 className="h-9 w-9 animate-spin" />
        </div>
      ) : (
        <Storefront
          settings={settings}
          categories={categories}
          products={products}
          cart={cart}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          selectedCategorySlug={selectedCategorySlug}
          onSelectCategorySlug={(slug) => {
            setSelectedCategorySlug(slug);
            const nextUrl = slug ? `/category/${encodeURIComponent(slug)}` : '/';
            window.history.pushState({}, '', nextUrl);
          }}
          onAddToCart={handleAddToCart}
          onUpdateQty={handleUpdateQty}
          onSelectProduct={(p) => {
            setSelectedProduct(p);
            if (p) {
              window.history.pushState({}, '', `/product/${encodeURIComponent(getProductSlug(p))}`);
            }
          }}
          onOpenTracker={() => setTrackerOpen(true)}
          onOpenBooklist={() => setBooklistOpen(true)}
          wishlist={user?.wishlist || []}
          onToggleWishlist={handleToggleWishlist}
          isInstalledApp={isInstalledApp}
          canPromptInstall={Boolean(installPrompt)}
          onTriggerInstall={handleTriggerInstall}
          pushSubscribed={pushSubscribed}
          onEnablePush={handleEnablePush}
        />
      )}

      <Suspense fallback={null}>
        {selectedProduct && (
          <ProductModal
            product={selectedProduct}
            categoryName={categoryNameMap[selectedProduct.categoryId] || ''}
            settings={settings}
            user={user}
            onOpenAuth={() => {
              setAuthPrompt('Sign in with your account to leave verified buyer feedback.');
              setAuthOpen(true);
            }}
            onClose={() => {
              setSelectedProduct(null);
              if (window.location.pathname.startsWith('/product/')) {
                const restoreUrl = selectedCategorySlug
                  ? `/category/${encodeURIComponent(selectedCategorySlug)}`
                  : '/';
                window.history.pushState({}, '', restoreUrl);
              }
            }}
            onAddToCart={handleAddToCart}
            onBuyNow={handleBuyNow}
            onProductUpdated={(updated) => {
              setSelectedProduct(updated);
              setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            }}
          />
        )}

        {cartOpen && (
          <CartDrawer
            isOpen={cartOpen}
            onClose={() => setCartOpen(false)}
            cart={cart}
            settings={settings}
            onUpdateQty={handleUpdateQty}
            onRemove={handleRemoveCart}
            onCheckout={handleOpenCheckout}
          />
        )}

        {checkoutOpen && (
          <CheckoutModal
            isOpen={checkoutOpen}
            onClose={() => setCheckoutOpen(false)}
            cart={cart}
            settings={settings}
            user={user}
            onOrderPlaced={handleOrderPlaced}
            onOpenAuth={() => {
              setCheckoutOpen(false);
              setPendingCheckout(true);
              setAuthPrompt('Sign up & verify your email OTP to place your order.');
              setAuthOpen(true);
            }}
            onUserVerified={setUser}
            onOpenAccount={() => {
              setCheckoutOpen(false);
              setAccountOpen(true);
            }}
          />
        )}

        {trackerOpen && (
          <OrderTrackerModal isOpen={trackerOpen} onClose={() => setTrackerOpen(false)} />
        )}

        {booklistOpen && (
          <BooklistQuoteModal
            isOpen={booklistOpen}
            onClose={() => setBooklistOpen(false)}
            settings={settings}
          />
        )}

        {authOpen && (
          <AuthModal
            isOpen={authOpen}
            onClose={() => {
              setAuthOpen(false);
              setAuthPrompt('');
              setPendingCheckout(false);
            }}
            settings={settings}
            promptMessage={authPrompt}
            onAuthSuccess={(u) => {
              setUser(u);
              setAuthPrompt('');
              showToast(`Welcome, ${u.name}!`);
              if (pendingCheckout) {
                setPendingCheckout(false);
                setCheckoutOpen(true);
              }
            }}
          />
        )}

        {accountOpen && (
          <UserAccountModal
            isOpen={accountOpen}
            onClose={() => setAccountOpen(false)}
            user={user}
            products={products}
            settings={settings}
            onUserUpdated={setUser}
            onLogout={handleUserLogout}
            onAddToCart={handleAddToCart}
            onToggleWishlist={handleToggleWishlist}
          />
        )}
      </Suspense>

      {/* Installed-User Store Message Notification Banner */}
      {unreadAppNotification && (
        <div className="fixed left-1/2 top-16 z-50 w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2">
          <div className="rounded-2xl border border-[#D96B27]/30 bg-white p-3.5 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF4EC] text-[#D96B27]">
                <Bell className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#1E3A5F] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                    {unreadAppNotification.badge || 'Update'}
                  </span>
                  <span className="truncate text-xs font-bold text-[#1E3A5F]">
                    {unreadAppNotification.title}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                  {unreadAppNotification.message}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {!pushSubscribed && typeof window !== 'undefined' && 'Notification' in window && (
                    <button
                      type="button"
                      onClick={handleEnablePush}
                      className="rounded-full bg-[#D96B27] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#C15B1D] cursor-pointer"
                    >
                      Enable Instant Alerts
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => dismissAppNotification(unreadAppNotification.id)}
                    className="rounded-full border border-[#E2D9CB] px-3 py-1 text-[11px] font-semibold text-[#57534E] hover:bg-[#FAF7F2] cursor-pointer"
                  >
                    Got it
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissAppNotification(unreadAppNotification.id)}
                aria-label="Dismiss notification"
                className="p-1 text-[#9A9185] hover:text-[#1E3A5F] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1-Tap Mobile & Tablet PWA Install Prompt (hidden on Desktop/Laptop) */}
      {deviceInfo.isMobileOrTablet &&
        !isStandalone &&
        installPrompt &&
        !installDismissed &&
        cartCount === 0 &&
        !cartOpen &&
        !checkoutOpen && (
          <div className="fixed bottom-4 right-4 z-40 max-w-xs">
            <div className="flex items-center gap-2.5 rounded-2xl border border-[#EAE2D6] bg-white px-3.5 py-2.5 shadow-xl">
              <img
                src="/icons/icon-192.png"
                alt="Satish Pustak App"
                className="h-9 w-9 shrink-0 rounded-xl border border-[#EAE2D6] object-contain"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-bold text-[#1E3A5F]">
                  Install {settings.shopName || 'Satish Pustak'} App
                </div>
                <div className="text-[10px] text-[#6B7280]">Faster ordering on your device</div>
              </div>
              <button
                type="button"
                onClick={handleTriggerInstall}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1E3A5F] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#162C49] cursor-pointer"
              >
                <Download className="h-3 w-3" />
                Install
              </button>
              <button
                type="button"
                onClick={() => {
                  setInstallDismissed(true);
                  sessionStorage.setItem('spb_pwa_dismissed', '1');
                }}
                aria-label="Dismiss install prompt"
                className="p-1 text-[#9A9185] hover:text-[#1E3A5F] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* Swiggy / E-commerce Style Floating Bottom Cart Bar */}
      {cartCount > 0 && !cartOpen && !checkoutOpen && (
        <div className="fixed bottom-4 left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2">
          <div className="flex w-full items-center justify-between gap-2.5 rounded-2xl border border-white/15 bg-[#1E3A5F] px-3.5 py-3 text-white shadow-[0_14px_36px_-8px_rgba(20,39,64,0.65)]">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D96B27] text-white shadow-xs">
                <ShoppingBag className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-bold leading-tight">
                  <span>
                    {cartCount} {cartCount === 1 ? 'Item' : 'Items'}
                  </span>
                  <span className="text-white/40">|</span>
                  <span className="text-[#FDE6C4]">{formatINR(cartTotal)}</span>
                </div>
                <div className="mt-0.5 truncate text-[11px] text-[#CBD5E1]">
                  {settings.homeDeliveryEnabled === false
                    ? 'FREE 15-min Store Pickup available'
                    : remainingForFree > 0
                      ? `Add ${formatINR(remainingForFree)} more for FREE delivery`
                      : 'FREE local delivery unlocked!'}
                </div>
              </div>
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={handleOpenCheckout}
                className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-[#1E3A5F] shadow-xs transition hover:bg-[#FAF7F2] cursor-pointer"
              >
                Checkout
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  showToast('Cart cleared');
                }}
                title="Clear all items from cart"
                aria-label="Clear all items from cart"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-white/10 text-rose-200 transition hover:bg-rose-500 hover:border-rose-500 hover:text-white cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#1E3A5F] px-5 py-2.5 text-xs font-semibold text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-[#25D366]" />
          {toast}
        </div>
      )}
    </div>
  );
}
