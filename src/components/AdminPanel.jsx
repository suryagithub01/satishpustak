import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Tags,
  Settings,
  LogOut,
  Plus,
  Pencil,
  Trash2,
  Upload,
  MessageCircle,
  ArrowLeft,
  AlertTriangle,
  IndianRupee,
  CheckCircle2,
  Clock,
  Lock,
  Loader2,
  X,
  Menu,
  Image as ImageIcon,
  Globe,
  PhoneCall,
  Printer,
  TicketPercent,
  ClipboardList,
  Users,
  Mail,
  Download,
  Send,
  ExternalLink,
  Truck,
  Bell,
  Volume2,
  VolumeX,
  CheckCheck,
  Star,
  ScanBarcode,
  Smartphone,
  Camera,
  Minus,
} from 'lucide-react';
import { apiFetch, formatINR, buildWhatsAppCustomerUpdateUrl, buildWhatsAppChatUrl } from '../utils/api';
import {
  unlockOrderAudio,
  playLoudOrderBuzzer,
  triggerStrongVibration,
  announceNewOrderVoice,
  fireNewOrderAlert,
} from '../utils/orderAlerts';

const InvoiceModal = lazy(() => import('./InvoiceModal'));
const SupplierPoTab = lazy(() => import('./SupplierPoTab'));
const BulkUploadModal = lazy(() => import('./BulkUploadModal'));
const AppAlertsTab = lazy(() => import('./AppAlertsTab'));
const MobileQuickAddModal = lazy(() => import('./MobileQuickAddModal'));
const BarcodeScannerModal = lazy(() => import('./BarcodeScannerModal'));

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

const ORDER_STATUSES = ['Pending', 'Confirmed', 'Packed', 'Shipped', 'Delivered', 'Cancelled'];

const STATUS_BADGE = {
  Pending: 'bg-amber-100 text-amber-800',
  Confirmed: 'bg-blue-100 text-blue-800',
  Packed: 'bg-indigo-100 text-indigo-800',
  Shipped: 'bg-purple-100 text-purple-800',
  Delivered: 'bg-emerald-100 text-emerald-800',
  Cancelled: 'bg-rose-100 text-rose-700',
};

export default function AdminPanel({ onBackToStore, onStoreMutated }) {
  const [token, setToken] = useState(() => localStorage.getItem('spb_admin_token') || '');
  const [loginForm, setLoginForm] = useState({ username: '', password: '', rememberMe: true });
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState(() => {
    if (typeof window === 'undefined') return 'dashboard';
    const params = new URLSearchParams(window.location.search);
    const urlTab = params.get('tab');
    if (urlTab && ['dashboard', 'products', 'orders', 'categories', 'settings'].includes(urlTab)) {
      return urlTab;
    }
    return window.innerWidth < 768 ? 'products' : 'dashboard';
  });
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [updatingStockId, setUpdatingStockId] = useState('');
  const [adminInstallPrompt, setAdminInstallPrompt] = useState(null);
  const isNativeAndroidApp =
    typeof window !== 'undefined' && Boolean(window.SpbNativeBridge?.isNativeApp?.());
  const [isAdminStandalone, setIsAdminStandalone] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      Boolean(window.SpbNativeBridge?.isNativeApp?.()) ||
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true
    );
  });
  const [adminInstallDismissed, setAdminInstallDismissed] = useState(
    () => sessionStorage.getItem('spb_admin_pwa_dismissed') === '1'
  );
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');

  const [dashboard, setDashboard] = useState(null);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [promoForm, setPromoForm] = useState({
    target: 'all',
    subject: 'Festive & Back-to-School Sale at Satish Pustak Bhandar!',
    message:
      'Namaste! Enjoy special discounts on notebooks, fountain pen gift sets, art supplies, and festive gift hampers. Visit our store or order online today!',
    couponCode: 'FESTIVE10',
  });
  const [sendingPromo, setSendingPromo] = useState(false);
  const [promoResult, setPromoResult] = useState(null);
  const [coupons, setCoupons] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [appNotifications, setAppNotifications] = useState([]);
  const [settings, setSettings] = useState(null);
  const [invoiceOrder, setInvoiceOrder] = useState(null);
  const [invoiceMode, setInvoiceMode] = useState('invoice'); // 'invoice' | 'label'
  const [couponForm, setCouponForm] = useState({
    code: '',
    type: 'flat',
    value: '',
    minOrder: 299,
    description: '',
  });

  // Filters & Modals
  const [orderFilter, setOrderFilter] = useState('All');
  const [productSearch, setProductSearch] = useState('');
  const [editingProduct, setEditingProduct] = useState(null); // null | 'new' | product obj
  const [bulkUploadOpen, setBulkUploadOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [productForm, setProductForm] = useState({});
  const [uploadingImg, setUploadingImg] = useState(false);
  const [uploadingBrand, setUploadingBrand] = useState(''); // '' | 'logoUrl' | 'heroImageUrl'
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newArea, setNewArea] = useState({ name: '', pincode: '', charge: '', freeAbove: '' });
  const [newPassword, setNewPassword] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('spb_admin_sound') !== 'false');
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const prevOrderCountRef = useRef(null);
  const prevQuoteCountRef = useRef(null);
  const audioCtxRef = useRef(null);

  const unlockAudio = () => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const [voiceEnabled, setVoiceEnabled] = useState(
    () => localStorage.getItem('spb_admin_voice') !== 'false'
  );
  const [voiceLang, setVoiceLang] = useState(
    () => localStorage.getItem('spb_admin_voice_lang') || 'en-IN'
  );
  const [adminPushEnabled, setAdminPushEnabled] = useState(
    () => localStorage.getItem('spb_admin_push_enabled') === '1'
  );
  const [testingLockPush, setTestingLockPush] = useState(false);
  const [adminPushDismissed, setAdminPushDismissed] = useState(
    () => sessionStorage.getItem('spb_admin_push_dismissed') === '1'
  );
  const [incomingOrderAlert, setIncomingOrderAlert] = useState(null);
  const latestOrderIdRef = useRef(null);
  const voicePrefsRef = useRef({ soundEnabled: true, voiceEnabled: true, voiceLang: 'en-IN' });

  useEffect(() => {
    voicePrefsRef.current = { soundEnabled, voiceEnabled, voiceLang };
    try {
      window.SpbNativeBridge?.syncAlertPrefs?.(soundEnabled, voiceEnabled, voiceLang);
    } catch {
      // ignore if outside native app
    }
  }, [soundEnabled, voiceEnabled, voiceLang]);

  const playOrderChime = (force = false, order = null) => {
    if (!force && !soundEnabled && !voiceEnabled) return;
    if (order) {
      fireNewOrderAlert(order, {
        soundEnabled: force ? true : soundEnabled,
        voiceEnabled: force ? voiceEnabled : voiceEnabled,
        voiceLang,
      });
    } else {
      triggerStrongVibration();
      if (force || soundEnabled) playLoudOrderBuzzer();
    }
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    localStorage.setItem('spb_admin_sound', String(next));
    if (next) {
      triggerStrongVibration();
      playLoudOrderBuzzer();
      showToast('Loud order buzzer enabled');
    } else {
      showToast('Order buzzer muted');
    }
  };

  const toggleVoice = () => {
    const next = !voiceEnabled;
    setVoiceEnabled(next);
    localStorage.setItem('spb_admin_voice', String(next));
    if (next) {
      announceNewOrderVoice({ orderNumber: '1025', customerName: 'Test Customer', total: 450 }, voiceLang);
      showToast(`Voice order announcements ON (${voiceLang === 'hi-IN' ? 'Hindi' : 'English'})`);
    } else {
      showToast('Voice order announcements muted');
    }
  };

  const toggleVoiceLang = () => {
    const next = voiceLang === 'en-IN' ? 'hi-IN' : 'en-IN';
    setVoiceLang(next);
    localStorage.setItem('spb_admin_voice_lang', next);
    if (voiceEnabled) {
      announceNewOrderVoice({ orderNumber: '1025', customerName: 'Rahul', total: 450 }, next);
    }
    showToast(`Voice language set to ${next === 'hi-IN' ? 'Hindi' : 'English'}`);
  };

  const handleEnableAdminPush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
      showToast('Background push is not supported on this browser. Keep SPB Manager open for live voice alerts.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        showToast('Notification permission declined. Allow notifications in Chrome / App Settings.');
        return;
      }
      const { publicKey } = await apiFetch('/api/pwa/vapid-public-key');
      if (!publicKey) throw new Error('Push key unavailable on server.');

      // Ensure service worker is registered before waiting for ready
      await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
      const reg = await navigator.serviceWorker.ready;

      // Cleanly re-subscribe so stale/mismatched VAPID subscriptions are replaced
      const existingSub = await reg.pushManager.getSubscription();
      if (existingSub) {
        await existingSub.unsubscribe().catch(() => {});
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      await apiFetch('/api/admin/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      localStorage.setItem('spb_admin_push_enabled', '1');
      setAdminPushEnabled(true);
      triggerStrongVibration();
      showToast('Lock-screen alerts enabled! Tap "Test Lock-Screen (5s)" and lock your phone to verify.');
    } catch (err) {
      showToast(err.message || 'Could not enable background alerts right now.');
    }
  };

  const handleTestLockScreenPush = async () => {
    setTestingLockPush(true);
    showToast('Sending test alert in 5 seconds — lock your phone now!');
    try {
      const res = await apiFetch('/api/admin/push/test', {
        method: 'POST',
        body: JSON.stringify({ delayMs: 5000 }),
      });
      if (res.sent > 0) {
        showToast(`Lock-screen push delivered to ${res.sent} device(s)!`);
      } else {
        showToast(`Push failed (${(res.errors || []).join(', ') || 'check phone notification settings'}).`);
      }
    } catch (err) {
      showToast(err.message || 'Could not send test push.');
    } finally {
      setTestingLockPush(false);
    }
  };

  // Keep existing push subscription synced with server & listen for instant SW push messages
  useEffect(() => {
    if (!token || typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    // Verify real browser push status and silently re-sync active subscription
    if ('Notification' in window && Notification.permission === 'granted') {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          if (sub) {
            setAdminPushEnabled(true);
            localStorage.setItem('spb_admin_push_enabled', '1');
            apiFetch('/api/admin/push/subscribe', {
              method: 'POST',
              body: JSON.stringify({ subscription: sub.toJSON() }),
            }).catch(() => {});
          } else {
            setAdminPushEnabled(false);
            localStorage.removeItem('spb_admin_push_enabled');
          }
        })
        .catch(() => {});
    }

    const onSwMessage = (event) => {
      if (event.data?.type !== 'SPB_PUSH_RECEIVED') return;
      const order = event.data?.data?.order;
      if (order && order.id && order.id !== latestOrderIdRef.current) {
        latestOrderIdRef.current = order.id;
        setIncomingOrderAlert(order);
        fireNewOrderAlert(order, voicePrefsRef.current);
        loadAllAdminData({ silent: true });
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [token]);

  useEffect(() => {
    const handleUnlock = () => unlockOrderAudio();
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const loadAllAdminData = async ({ silent = false } = {}) => {
    if (!silent && !dashboard) setLoading(true);
    try {
      const data = await apiFetch('/api/admin/bootstrap');
      setDashboard(data.dashboard);
      setProducts(data.products || []);
      setCategories(data.categories || []);
      const nextOrders = data.orders || [];
      const nextQuotes = data.quotes || [];
      prevOrderCountRef.current = nextOrders.length;
      prevQuoteCountRef.current = nextQuotes.length;
      latestOrderIdRef.current = nextOrders[0]?.id || null;
      const pendingItems = [
        ...nextOrders
          .filter((o) => o.status === 'Pending')
          .map((o) => ({
            id: `ord-${o.id}`,
            type: 'order',
            title: `Pending Order ${o.orderNumber}`,
            subtitle: `${o.customerName} • ${formatINR(o.total)}`,
            time: o.createdAt,
            tab: 'orders',
            read: false,
          })),
        ...nextQuotes
          .filter((q) => q.status === 'New')
          .map((q) => ({
            id: `quote-${q.id}`,
            type: 'quote',
            title: `New Booklist from ${q.customerName}`,
            subtitle: q.schoolOrClass || q.phone,
            time: q.createdAt,
            tab: 'quotes',
            read: false,
          })),
      ];
      setNotifications(pendingItems);
      if (pendingItems.length > 0) {
        playOrderChime();
      }
      setOrders(nextOrders);
      setSettings(data.settings || {});
      setCoupons(data.coupons || []);
      setQuotes(nextQuotes);
      setCustomers(data.customers || []);
      setSuppliers(data.suppliers || []);
      setPurchaseOrders(data.purchaseOrders || []);
      setAppNotifications(data.appNotifications || []);
    } catch (err) {
      if (String(err.message).toLowerCase().includes('unauthorized')) {
        localStorage.removeItem('spb_admin_token');
        setToken('');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    loadAllAdminData();

    const checkLiveUpdates = async () => {
      if (document.hidden) return;
      try {
        const ping = await apiFetch('/api/admin/live-ping');
        const hasNewOrder =
          ping.latestOrder &&
          ((latestOrderIdRef.current !== null && ping.latestOrder.id !== latestOrderIdRef.current) ||
            (prevOrderCountRef.current !== null && ping.orderCount > prevOrderCountRef.current));
        const hasNewQuote =
          prevQuoteCountRef.current !== null && ping.quoteCount > prevQuoteCountRef.current;

        if (hasNewOrder) {
          latestOrderIdRef.current = ping.latestOrder.id;
          prevOrderCountRef.current = ping.orderCount;
          setIncomingOrderAlert(ping.latestOrder);
          fireNewOrderAlert(ping.latestOrder, voicePrefsRef.current);
          setNotifications((prev) =>
            [
              {
                id: `ord-${ping.latestOrder.id}-${Date.now()}`,
                type: 'order',
                title: `New Order ${ping.latestOrder.orderNumber}`,
                subtitle: `${ping.latestOrder.customerName} • ${formatINR(ping.latestOrder.total)}`,
                time: ping.latestOrder.createdAt,
                tab: 'orders',
                read: false,
              },
              ...prev,
            ].slice(0, 20)
          );
          showToast(`New order received (${ping.latestOrder.orderNumber})!`);
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(`New Order ${ping.latestOrder.orderNumber}`, {
              body: `${ping.latestOrder.customerName} • ${formatINR(ping.latestOrder.total)}`,
            });
          }
          await loadAllAdminData({ silent: true });
        } else if (hasNewQuote) {
          prevQuoteCountRef.current = ping.quoteCount;
          triggerStrongVibration();
          if (voicePrefsRef.current.soundEnabled) playLoudOrderBuzzer();
          showToast('New school booklist quote received!');
          await loadAllAdminData({ silent: true });
        }
      } catch {
        // ignore transient polling errors
      }
    };

    const timer = setInterval(checkLiveUpdates, 5000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkLiveUpdates();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [token]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const data = await apiFetch('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify(loginForm),
      });
      localStorage.setItem('spb_admin_token', data.token);
      setToken(data.token);
    } catch (err) {
      setLoginError(err.message || 'Login failed');
    } finally {
      setLoggingIn(false);
    }
  };

  // Switch page manifest to Admin-only PWA manifest & capture install prompt
  useEffect(() => {
    if (typeof window === 'undefined') return;
    document.title = 'SPB Manager — Shop Admin';
    const manifestLink = document.querySelector('link[rel="manifest"]');
    const prevHref = manifestLink?.getAttribute('href');
    if (manifestLink) manifestLink.setAttribute('href', '/admin-manifest.webmanifest');

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setAdminInstallPrompt(e);
    };
    const onInstalled = () => {
      setAdminInstallPrompt(null);
      setIsAdminStandalone(true);
      showToast('SPB Manager App installed on your home screen!');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    return () => {
      if (manifestLink && prevHref) manifestLink.setAttribute('href', prevHref);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Sync admin session token with native Android SPB Manager background service (if running in APK)
  useEffect(() => {
    try {
      if (token) {
        window.SPBAndroid?.setAdminToken?.(token);
      } else {
        window.SPBAndroid?.clearAdminToken?.();
      }
    } catch {
      // ignore bridge errors outside Android WebView
    }
  }, [token]);

  // Silently refresh 30-day sliding admin session, sync to native Android APK & handle shortcuts
  useEffect(() => {
    if (!token) {
      try {
        window.SpbNativeBridge?.clearAuthToken?.();
      } catch {
        // ignore
      }
      return;
    }
    try {
      window.SpbNativeBridge?.syncAuthToken?.(token);
      window.SpbNativeBridge?.syncAlertPrefs?.(soundEnabled, voiceEnabled, voiceLang);
    } catch {
      // ignore
    }
    apiFetch('/api/admin/refresh-token', { method: 'POST' })
      .then((res) => {
        if (res?.token) {
          localStorage.setItem('spb_admin_token', res.token);
          try {
            window.SpbNativeBridge?.syncAuthToken?.(res.token);
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'quick-add') {
      setTab('products');
      setQuickAddOpen(true);
      window.history.replaceState({}, '', '/admin');
    }
  }, [token]);

  const handleInstallAdminApp = async () => {
    if (isAdminStandalone) {
      showToast('SPB Manager App is already installed!');
      return;
    }
    if (adminInstallPrompt) {
      adminInstallPrompt.prompt();
      const choice = await adminInstallPrompt.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') {
        setAdminInstallPrompt(null);
      }
      return;
    }
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    if (isIos) {
      showToast('On iPhone: Tap the Share icon → "Add to Home Screen" to install SPB Manager.');
    } else {
      showToast('Tap browser menu (⋮) → "Install app" or "Add to Home screen" for SPB Manager.');
    }
  };

  const handleQuickStockAdjust = async (product, delta) => {
    const nextStock = Math.max(0, (Number(product.stock) || 0) + delta);
    if (nextStock === Number(product.stock)) return;
    setUpdatingStockId(product.id);
    setProducts((prev) =>
      prev.map((p) => (p.id === product.id ? { ...p, stock: nextStock } : p))
    );
    try {
      await apiFetch(`/api/admin/products/${product.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...product, stock: nextStock }),
      });
      onStoreMutated?.();
      showToast(`Stock updated: ${product.name} → ${nextStock}`);
    } catch (err) {
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, stock: product.stock } : p))
      );
      showToast(err.message || 'Could not update stock');
    } finally {
      setUpdatingStockId('');
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // still clear local session even if network/token already expired
    }
    try {
      window.SpbNativeBridge?.clearAuthToken?.();
    } catch {
      // ignore
    }
    localStorage.removeItem('spb_admin_token');
    setToken('');
  };

  // Product modal handlers
  const PHOTO_SLOTS = [
    { label: 'Front Photo *', key: 0, required: true },
    { label: 'Back Photo (Optional)', key: 1, required: false },
    { label: 'Photo 3 (Optional)', key: 2, required: false },
    { label: 'Photo 4 (Optional)', key: 3, required: false },
  ];

  const buildImageSlots = (p = {}) => {
    const existing = Array.isArray(p.images) ? p.images : [];
    return PHOTO_SLOTS.map((slot, idx) => {
      const found = existing[idx] || {};
      return {
        label: slot.label,
        url: idx === 0 ? found.url || p.image || '' : found.url || '',
        alt: idx === 0 ? found.alt || p.imageAlt || '' : found.alt || '',
      };
    });
  };

  const openNewProduct = () => {
    setProductForm({
      name: '',
      sku: '',
      categoryId: categories[0]?.id || '',
      price: '',
      mrp: '',
      stock: 20,
      image: '/images/products/notebooks-set.jpg',
      imageAlt: '',
      images: buildImageSlots({ image: '/images/products/notebooks-set.jpg' }),
      featured: false,
      badge: '',
      description: '',
      seoTitle: '',
      seoDescription: '',
      highlights: '',
      active: true,
    });
    setEditingProduct('new');
  };

  const openNewProductFromBarcode = (suggestion) => {
    const imgUrl = suggestion?.image || '/images/products/notebooks-set.jpg';
    const imgAlt = suggestion?.imageAlt || suggestion?.name || '';
    setProductForm({
      name: suggestion?.name || '',
      sku: suggestion?.sku || '',
      categoryId: suggestion?.categoryId || categories[0]?.id || '',
      price: suggestion?.price ?? '',
      mrp: suggestion?.mrp ?? '',
      stock: 10,
      image: imgUrl,
      imageAlt: imgAlt,
      images: buildImageSlots({ image: imgUrl, imageAlt: imgAlt }),
      featured: false,
      badge: suggestion?.badge || '',
      description: suggestion?.description || '',
      seoTitle: '',
      seoDescription: '',
      highlights: Array.isArray(suggestion?.highlights)
        ? suggestion.highlights.join('\n')
        : String(suggestion?.highlights || ''),
      active: true,
    });
    setTab('products');
    setEditingProduct('new');
  };

  const openEditProduct = (p) => {
    setProductForm({
      ...p,
      images: buildImageSlots(p),
      highlights: Array.isArray(p.highlights) ? p.highlights.join('\n') : p.highlights || '',
    });
    setEditingProduct(p);
  };

  const handleImageUpload = async (e, slotIdx = 0) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(slotIdx);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const data = await apiFetch('/api/admin/upload', { method: 'POST', body: fd });
      setProductForm((prev) => {
        const nextImages = buildImageSlots(prev);
        nextImages[slotIdx] = { ...nextImages[slotIdx], url: data.url };
        return {
          ...prev,
          ...(slotIdx === 0 ? { image: data.url } : {}),
          images: nextImages,
        };
      });
      showToast('Image uploaded!');
    } catch (err) {
      showToast(`Upload error: ${err.message}`);
    } finally {
      setUploadingImg(false);
    }
  };

  const handleBrandImageUpload = async (field, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBrand(field);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const data = await apiFetch('/api/admin/upload', { method: 'POST', body: fd });
      setSettings((prev) => ({ ...prev, [field]: data.url }));
      showToast(field === 'logoUrl' ? 'Logo uploaded! Click Save Settings to publish.' : 'Hero banner uploaded! Click Save Settings to publish.');
    } catch (err) {
      showToast(`Upload error: ${err.message}`);
    } finally {
      setUploadingBrand('');
    }
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setSavingProduct(true);
    try {
      if (editingProduct === 'new') {
        const res = await apiFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(productForm),
        });
        if (res?.product) {
          setProducts((prev) => [res.product, ...prev]);
        }
        showToast('Product added!');
      } else {
        const res = await apiFetch(`/api/admin/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify(productForm),
        });
        if (res?.product) {
          setProducts((prev) => prev.map((p) => (p.id === res.product.id ? res.product : p)));
        }
        showToast('Product updated!');
      }
      setEditingProduct(null);
      onStoreMutated();
    } catch (err) {
      showToast(err.message);
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (id) => {
    if (!window.confirm('Delete this product permanently?')) return;
    const prevProducts = products;
    setProducts((curr) => curr.filter((p) => p.id !== id));
    try {
      await apiFetch(`/api/admin/products/${id}`, { method: 'DELETE' });
      showToast('Product deleted.');
      onStoreMutated();
    } catch (err) {
      setProducts(prevProducts);
      showToast(err.message);
    }
  };

  const handleUpdateOrderStatus = async (orderId, status) => {
    const prevOrders = orders;
    setOrders((curr) => curr.map((o) => (o.id === orderId ? { ...o, status } : o)));
    try {
      await apiFetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showToast(`Order marked as ${status}`);
      loadAllAdminData();
    } catch (err) {
      setOrders(prevOrders);
      showToast(err.message);
    }
  };

  const handleDeleteOrder = async (order) => {
    if (!window.confirm(`Delete order ${order.orderNumber} (${order.customerName})? This cannot be undone.`)) {
      return;
    }
    const prevOrders = orders;
    setOrders((curr) => curr.filter((o) => o.id !== order.id));
    try {
      await apiFetch(`/api/admin/orders/${order.id}`, { method: 'DELETE' });
      showToast(`Order ${order.orderNumber} deleted.`);
      loadAllAdminData();
    } catch (err) {
      setOrders(prevOrders);
      showToast(err.message);
    }
  };

  const handleDownloadExport = async (endpoint, fallbackFilename) => {
    try {
      const adminToken = localStorage.getItem('spb_admin_token') || token;
      const res = await fetch(endpoint, {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
      });
      if (!res.ok) throw new Error('Export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fallbackFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Downloaded ${fallbackFilename}`);
    } catch (err) {
      showToast(err.message || 'Could not export data.');
    }
  };

  const handleClearDatabase = async (target, label) => {
    if (
      !window.confirm(
        `Are you sure you want to permanently delete ${label}? Consider exporting a database backup first.`
      )
    ) {
      return;
    }
    try {
      const res = await apiFetch('/api/admin/database/clear', {
        method: 'DELETE',
        body: JSON.stringify({ target }),
      });
      showToast(`Deleted ${res.removedCount} item(s) from ${label}.`);
      await loadAllAdminData();
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleAddCategory = async (e) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    try {
      const res = await apiFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCategoryName.trim(), icon: 'Tag' }),
      });
      if (res?.category) {
        setCategories((prev) => [...prev, res.category]);
      }
      setNewCategoryName('');
      showToast('Category added!');
      onStoreMutated();
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleDeleteCategory = async (id) => {
    const prevCats = categories;
    setCategories((curr) => curr.filter((c) => c.id !== id));
    try {
      await apiFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
      showToast('Category deleted.');
      onStoreMutated();
    } catch (err) {
      setCategories(prevCats);
      showToast(err.message);
    }
  };

  const handleAddCoupon = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify(couponForm),
      });
      if (res?.coupon) {
        setCoupons((prev) => [res.coupon, ...prev]);
      }
      setCouponForm({ code: '', type: 'flat', value: '', minOrder: 299, description: '' });
      showToast('Coupon created!');
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleToggleCoupon = async (c) => {
    const prevCoupons = coupons;
    setCoupons((curr) => curr.map((item) => (item.id === c.id ? { ...item, active: !c.active } : item)));
    try {
      await apiFetch(`/api/admin/coupons/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !c.active }),
      });
    } catch (err) {
      setCoupons(prevCoupons);
      showToast(err.message);
    }
  };

  const handleDeleteCoupon = async (id) => {
    const prevCoupons = coupons;
    setCoupons((curr) => curr.filter((c) => c.id !== id));
    try {
      await apiFetch(`/api/admin/coupons/${id}`, { method: 'DELETE' });
      showToast('Coupon deleted.');
    } catch (err) {
      setCoupons(prevCoupons);
      showToast(err.message);
    }
  };

  const handleUpdateQuoteStatus = async (id, status) => {
    const prevQuotes = quotes;
    setQuotes((curr) => curr.map((q) => (q.id === id ? { ...q, status } : q)));
    try {
      await apiFetch(`/api/admin/booklist-quotes/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showToast(`Quote marked as ${status}`);
    } catch (err) {
      setQuotes(prevQuotes);
      showToast(err.message);
    }
  };

  const handleDeleteQuote = async (id) => {
    const prevQuotes = quotes;
    setQuotes((curr) => curr.filter((q) => q.id !== id));
    try {
      await apiFetch(`/api/admin/booklist-quotes/${id}`, { method: 'DELETE' });
      showToast('Quote removed.');
    } catch (err) {
      setQuotes(prevQuotes);
      showToast(err.message);
    }
  };

  const handleExportCustomersCSV = () => {
    const header = ['Name', 'Phone', 'Email', 'Address', 'City', 'Pincode', 'Total Orders', 'Total Spent (INR)'];
    const rows = customers.map((c) => [
      `"${(c.name || '').replace(/"/g, '""')}"`,
      `"${c.phone || ''}"`,
      `"${c.email || ''}"`,
      `"${(c.address || '').replace(/"/g, '""')}"`,
      `"${c.city || ''}"`,
      `"${c.pincode || ''}"`,
      c.totalOrders || 0,
      c.totalSpent || 0,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'satish-pustak-bhandar-customers.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSendPromoEmail = async (e) => {
    e.preventDefault();
    setSendingPromo(true);
    setPromoResult(null);
    try {
      const recipients =
        promoForm.target === 'all'
          ? customers.map((c) => c.email).filter(Boolean)
          : [promoForm.target];
      const res = await apiFetch('/api/admin/customers/send-email', {
        method: 'POST',
        body: JSON.stringify({
          recipients,
          subject: promoForm.subject,
          message: promoForm.message,
          couponCode: promoForm.couponCode,
        }),
      });
      setPromoResult(res);
      showToast(`Offer email ready/sent for ${res.sentCount} customer(s)!`);
    } catch (err) {
      showToast(err.message);
    } finally {
      setSendingPromo(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...settings,
          ...(newPassword.trim() ? { newPassword: newPassword.trim() } : {}),
        }),
      });
      if (res?.settings) {
        setSettings(res.settings);
      }
      setNewPassword('');
      showToast('Store settings saved to server!');
      await Promise.all([loadAllAdminData(), onStoreMutated()]);
    } catch (err) {
      showToast(err.message || 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  // ==========================================
  // LOGIN VIEW
  // ==========================================
  if (!token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] px-4">
        <div className="w-full max-w-md rounded-3xl border border-[#EAE2D6] bg-white p-8 shadow-xl">
          <button
            onClick={onBackToStore}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B7280] hover:text-[#1E3A5F]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Storefront
          </button>

          <div className="mt-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1E3A5F] text-white">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-[#1E3A5F]">
            Satish Pustak Bhandar
          </h1>
          <p className="mt-1 text-sm text-[#6B7280]">Authorized Store Manager Sign In</p>

          {loginError && (
            <div className="mt-4 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#374151]">Username</label>
              <input
                required
                type="text"
                name="username"
                autoComplete="username"
                value={loginForm.username}
                onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                placeholder="Enter store admin username"
                className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#374151]">Password</label>
              <input
                required
                type="password"
                name="password"
                autoComplete="current-password"
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                placeholder="Enter store admin password"
                className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-[#4B5563] cursor-pointer">
              <input
                type="checkbox"
                checked={loginForm.rememberMe !== false}
                onChange={(e) => setLoginForm({ ...loginForm, rememberMe: e.target.checked })}
                className="h-4 w-4 rounded border-[#E2D9CB] text-[#1E3A5F]"
              />
              Keep me signed in on this phone (30 days)
            </label>
            <button
              type="submit"
              disabled={loggingIn}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1E3A5F] py-3 text-sm font-semibold text-white transition hover:bg-[#162C49]"
            >
              {loggingIn && <Loader2 className="h-4 w-4 animate-spin" />}
              Sign In to Admin Panel
            </button>
          </form>
        </div>
      </div>
    );
  }

  const catMap = Object.fromEntries(categories.map((c) => [c.id, c.name]));
  const filteredAdminProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
      (p.sku || '').toLowerCase().includes(productSearch.toLowerCase())
  );
  const filteredOrders =
    orderFilter === 'All' ? orders : orders.filter((o) => o.status === orderFilter);

  const allReviews = products
    .flatMap((p) =>
      (Array.isArray(p.reviews) ? p.reviews : []).map((r) => ({
        ...r,
        productId: p.id,
        productName: p.name,
        productImage: p.image,
      }))
    )
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  const handleDeleteReview = async (productId, reviewId) => {
    if (!window.confirm('Delete this customer review?')) return;
    const prevProducts = products;
    setProducts((curr) =>
      curr.map((p) =>
        p.id === productId
          ? { ...p, reviews: (p.reviews || []).filter((r) => r.id !== reviewId) }
          : p
      )
    );
    try {
      await apiFetch(`/api/admin/products/${productId}/reviews/${reviewId}`, {
        method: 'DELETE',
      });
      showToast('Review deleted.');
      onStoreMutated();
    } catch (err) {
      setProducts(prevProducts);
      showToast(err.message);
    }
  };

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'products', label: `Products (${products.length})`, icon: Package },
    { id: 'orders', label: `Orders (${orders.length})`, icon: ShoppingCart },
    { id: 'suppliers', label: `Suppliers & PO (${purchaseOrders.length})`, icon: Truck },
    { id: 'customers', label: `Customers (${customers.length})`, icon: Users },
    { id: 'reviews', label: `Feedback (${allReviews.length})`, icon: Star },
    { id: 'quotes', label: `Booklist Quotes (${quotes.length})`, icon: ClipboardList },
    {
      id: 'app-alerts',
      label: `App & Alerts (${dashboard?.pwaSummary?.totalInstalls || 0})`,
      icon: Smartphone,
    },
    { id: 'coupons', label: `Coupons (${coupons.length})`, icon: TicketPercent },
    { id: 'categories', label: 'Categories', icon: Tags },
    { id: 'settings', label: 'Logo, Contact & Shop', icon: Settings },
  ];

  const unreadCount = notifications.filter((n) => !n.read).length;

  const renderBellButton = (isDarkHeader = false) => (
    <div className="relative">
      <button
        type="button"
        onClick={() => setBellOpen((o) => !o)}
        aria-label="Admin notifications"
        className={`relative flex items-center justify-center rounded-full p-2 transition ${
          isDarkHeader
            ? 'bg-white/10 text-white hover:bg-white/20'
            : 'border border-[#E2D9CB] bg-white text-[#1E3A5F] hover:bg-[#FAF7F2]'
        }`}
      >
        <Bell className="h-4 w-4 sm:h-5 sm:w-5" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D96B27] px-1 text-[10px] font-bold text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {bellOpen && (
        <div className="fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80 rounded-2xl border border-[#EAE2D6] bg-white p-3 text-[#1F242D] shadow-xl z-50">
          <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-2">
            <span className="font-display text-sm font-bold text-[#1E3A5F]">
              Live Order Alerts ({unreadCount})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  fireNewOrderAlert(
                    { orderNumber: '1025', customerName: 'Rahul', total: 450 },
                    { soundEnabled: true, voiceEnabled: true, voiceLang }
                  )
                }
                className="text-[11px] font-bold text-[#D96B27] hover:underline cursor-pointer"
              >
                Test Voice &amp; Buzzer
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A5F] hover:underline cursor-pointer"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark read
                </button>
              )}
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-[#FAF7F2] px-2.5 py-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleVoice}
                className={`rounded-full px-2.5 py-1 font-bold transition cursor-pointer ${
                  voiceEnabled
                    ? 'bg-[#1E3A5F] text-white'
                    : 'border border-[#E2D9CB] bg-white text-[#6B7280]'
                }`}
              >
                Voice: {voiceEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={toggleVoiceLang}
                className="rounded-full border border-[#E2D9CB] bg-white px-2.5 py-1 font-bold text-[#1E3A5F] hover:bg-[#EFE8DC] cursor-pointer"
                title="Switch voice announcement language"
              >
                {voiceLang === 'hi-IN' ? 'Hindi' : 'English'}
              </button>
            </div>
            <button
              type="button"
              onClick={
                isNativeAndroidApp
                  ? () => {
                      window.SpbNativeBridge?.testNativeAlert?.();
                      showToast('Native lock-screen alert triggered!');
                    }
                  : handleEnableAdminPush
              }
              className={`rounded-full px-2.5 py-1 font-bold transition cursor-pointer ${
                isNativeAndroidApp || adminPushEnabled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-[#D96B27] text-white hover:bg-[#C15B1D]'
              }`}
            >
              {isNativeAndroidApp
                ? 'Test Native Alert'
                : adminPushEnabled
                  ? 'Phone Push ON'
                  : 'Enable Phone Push'}
            </button>
          </div>
          {isNativeAndroidApp && (
            <button
              type="button"
              onClick={() => window.SpbNativeBridge?.requestBatteryUnrestricted?.()}
              className="mt-1.5 w-full rounded-xl border border-[#1E3A5F]/20 bg-[#FAF7F2] px-3 py-1.5 text-[11px] font-bold text-[#1E3A5F] hover:bg-[#EFE8DC] cursor-pointer"
            >
              Allow Unrestricted Background Battery
            </button>
          )}
          {!isNativeAndroidApp && adminPushEnabled && (
            <button
              type="button"
              disabled={testingLockPush}
              onClick={handleTestLockScreenPush}
              className="mt-1.5 w-full rounded-xl border border-[#1E3A5F]/20 bg-[#FAF7F2] px-3 py-1.5 text-[11px] font-bold text-[#1E3A5F] hover:bg-[#EFE8DC] disabled:opacity-60 cursor-pointer"
            >
              {testingLockPush
                ? 'Sending in 5s — lock your phone now...'
                : 'Test Lock-Screen Push (5s delay)'}
            </button>
          )}
          {typeof window !== 'undefined' && window.SPBAndroid?.isNativeApp?.() && (
            <button
              type="button"
              onClick={() => {
                window.SPBAndroid?.testLockScreenAlert?.();
                showToast('Android lock-screen alert scheduled in 5s — lock your phone now!');
              }}
              className="mt-1.5 w-full rounded-xl border border-emerald-600/30 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
            >
              Test Android Lock-Screen Alert (5s)
            </button>
          )}

          <div className="mt-2 max-h-64 overflow-y-auto divide-y divide-[#F3EDE2]">
            {notifications.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#6B7280]">
                All caught up! No pending orders or quotes.
              </div>
            ) : (
              notifications.map((n) => (
                <button
                  type="button"
                  key={n.id}
                  onClick={() => {
                    setNotifications((prev) =>
                      prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
                    );
                    setTab(n.tab || 'orders');
                    setBellOpen(false);
                  }}
                  className={`w-full rounded-lg px-2.5 py-2 text-left transition hover:bg-[#FAF7F2] ${
                    !n.read ? 'bg-[#D96B27]/5' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#1E3A5F]">{n.title}</span>
                    {!n.read && <span className="h-2 w-2 shrink-0 rounded-full bg-[#D96B27]" />}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#6B7280]">{n.subtitle}</div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F5F2EC] flex flex-col lg:flex-row">
      {/* Mobile Top Bar */}
      <div className="sticky top-0 z-30 flex items-center justify-between bg-[#1E3A5F] px-3.5 py-3 text-white shadow-sm lg:hidden">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open all admin tabs and settings"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>
          <img
            src={settings?.logoUrl || '/images/logo.jpg'}
            alt="Logo"
            className="h-8 w-8 rounded-lg bg-white object-contain p-0.5 shrink-0"
          />
          <div className="truncate">
            <div className="truncate font-display text-sm sm:text-base font-bold leading-tight">
              {settings?.shopName || 'Satish Pustak Bhandar'}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-white/65">
              {isAdminStandalone ? 'SPB Manager' : 'Admin Panel'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundEnabled ? 'Mute order sound' : 'Enable order sound'}
            className="rounded-full bg-white/10 p-2 text-white hover:bg-white/20 cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          {renderBellButton(true)}
        </div>
      </div>

      {/* Mobile Slide-Over Backdrop */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* Sidebar (Desktop always visible; Mobile smooth slide-over side drawer with ALL Dashboard & Settings tabs) */}
      <aside
        className={`${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        } fixed inset-y-0 left-0 z-50 flex w-72 max-w-[82vw] flex-col justify-between bg-[#1E3A5F] text-white shadow-2xl transition-transform duration-200 ease-out lg:static lg:z-auto lg:w-64 lg:translate-x-0 lg:shadow-none shrink-0 lg:sticky lg:top-0 lg:h-screen`}
      >
        <div className="flex-1 overflow-y-auto">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-4 lg:px-5 lg:py-5">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={settings?.logoUrl || '/images/logo.jpg'}
                alt="Shop Logo"
                className="h-9 w-9 lg:h-10 lg:w-10 rounded-xl bg-white object-contain p-1 shrink-0"
              />
              <div className="min-w-0">
                <div className="truncate font-display text-sm lg:text-base font-bold leading-snug">
                  {settings?.shopName || 'Satish Pustak Bhandar'}
                </div>
                <div className="text-[10px] lg:text-[11px] uppercase tracking-wider text-white/65">
                  {isAdminStandalone ? 'SPB Manager' : 'Admin Control Center'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close side menu"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 lg:hidden cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="p-3 flex flex-col gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    active ? 'bg-[#D96B27] text-white shadow-xs' : 'text-white/80 hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-white/10 p-3 flex lg:flex-col gap-2">
          <button
            onClick={onBackToStore}
            className="hidden lg:flex flex-1 items-center justify-start gap-2 rounded-xl bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            View Storefront
          </button>
          <button
            onClick={handleLogout}
            className="flex flex-1 items-center justify-center lg:justify-start gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-8 overflow-y-auto">
        {/* 1-Tap Lock-Screen / Closed-App Order Alerts Banner (Mobile Web only — Native APK already monitors natively) */}
        {!isNativeAndroidApp &&
          !adminPushEnabled &&
          !adminPushDismissed &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          'serviceWorker' in navigator && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-[#1E3A5F]/20 bg-white px-3.5 py-3 shadow-xs lg:hidden">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1E3A5F] text-[#FDE6C4] shadow-xs">
                  <Bell className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-[#1E3A5F]">
                    Enable Lock-Screen Order Alerts
                  </div>
                  <div className="text-[11px] text-[#6B7280]">
                    Get vibration &amp; alert even when phone is locked or app is closed
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={handleEnableAdminPush}
                  className="rounded-full bg-[#D96B27] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#C15B1D] cursor-pointer"
                >
                  Enable
                </button>
                <button
                  type="button"
                  aria-label="Dismiss lock-screen alerts banner"
                  onClick={() => {
                    setAdminPushDismissed(true);
                    sessionStorage.setItem('spb_admin_push_dismissed', '1');
                  }}
                  className="p-1 text-[#9A9185] hover:text-[#1E3A5F] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

        {/* Pulsing Real-Time New Order Alert Banner */}
        {incomingOrderAlert && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#D96B27] bg-gradient-to-r from-[#1E3A5F] to-[#142740] px-4 py-3 text-white shadow-xl">
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-10 w-10 shrink-0 animate-bounce items-center justify-center rounded-xl bg-[#D96B27] text-white">
                <Bell className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-[#FDE6C4]">
                  New Order Received!
                </div>
                <div className="truncate text-sm font-bold">
                  {incomingOrderAlert.orderNumber} • {incomingOrderAlert.customerName} •{' '}
                  {formatINR(incomingOrderAlert.total)}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setTab('orders');
                  setIncomingOrderAlert(null);
                }}
                className="rounded-full bg-[#D96B27] px-4 py-2 text-xs font-bold text-white hover:bg-[#C15B1D] cursor-pointer"
              >
                View Order
              </button>
              <button
                type="button"
                onClick={() => setIncomingOrderAlert(null)}
                className="rounded-full border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {/* Desktop Admin Header with Notification Bell & Sound Toggle */}
        <div className="hidden lg:flex items-center justify-between gap-4 mb-6 pb-4 border-b border-[#E6DDD0]">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
            {navItems.find((i) => i.id === tab)?.label || 'Admin Panel'}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleSound}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                soundEnabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-[#E2D9CB] bg-white text-[#6B7280] hover:bg-[#FAF7F2]'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              {soundEnabled ? 'Sound On' : 'Sound Muted'}
            </button>
            {renderBellButton(false)}
          </div>
        </div>

        {toast && (
          <div className="fixed right-6 top-6 z-50 rounded-xl bg-[#1E3A5F] px-4 py-3 text-sm font-semibold text-white shadow-lg">
            {toast}
          </div>
        )}

        {loading && !dashboard ? (
          <div className="flex h-64 items-center justify-center text-[#1E3A5F]">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        ) : null}

        {/* DASHBOARD TAB */}
        {tab === 'dashboard' && dashboard && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">Shop Overview</h1>
                <p className="text-sm text-[#6B7280]">
                  Real-time sales, order queue, and inventory health.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F] bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#162C49]"
                >
                  <ScanBarcode className="h-4 w-4" />
                  Scan Barcode
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('products');
                    setBulkUploadOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F] bg-white px-4 py-2.5 text-xs font-semibold text-[#1E3A5F] shadow-xs hover:bg-[#1E3A5F] hover:text-white"
                >
                  <Upload className="h-4 w-4" />
                  Bulk Upload Items
                </button>
                <button
                  onClick={() => {
                    setTab('products');
                    openNewProduct();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#D96B27] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#C15B1D]"
                >
                  <Plus className="h-4 w-4" />
                  Add New Item
                </button>
              </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5">
              <div className="rounded-2xl border border-[#EAE2D6] bg-white p-4 sm:p-5">
                <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-[#6B7280]">
                  <span>Total Revenue</span>
                  <IndianRupee className="h-4 w-4 text-emerald-600 shrink-0" />
                </div>
                <div className="mt-2 text-lg sm:text-2xl font-bold text-[#1E3A5F]">
                  {formatINR(dashboard.stats.totalRevenue)}
                </div>
              </div>

              <div className="rounded-2xl border border-[#EAE2D6] bg-white p-4 sm:p-5">
                <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-[#6B7280]">
                  <span>Total Orders</span>
                  <ShoppingCart className="h-4 w-4 text-[#1E3A5F] shrink-0" />
                </div>
                <div className="mt-2 text-lg sm:text-2xl font-bold text-[#1E3A5F]">
                  {dashboard.stats.totalOrders}
                </div>
              </div>

              <div className="rounded-2xl border border-[#EAE2D6] bg-white p-4 sm:p-5">
                <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-[#6B7280]">
                  <span>Pending Orders</span>
                  <Clock className="h-4 w-4 text-amber-600 shrink-0" />
                </div>
                <div className="mt-2 text-lg sm:text-2xl font-bold text-amber-600">
                  {dashboard.stats.pendingOrders}
                </div>
              </div>

              <div className="rounded-2xl border border-[#EAE2D6] bg-white p-4 sm:p-5">
                <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-[#6B7280]">
                  <span>Low Stock Items</span>
                  <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0" />
                </div>
                <div className="mt-2 text-lg sm:text-2xl font-bold text-rose-600">
                  {dashboard.stats.lowStockCount}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setTab('app-alerts')}
                className="col-span-2 xl:col-span-1 rounded-2xl border border-[#EAE2D6] bg-white p-4 sm:p-5 text-left transition hover:border-[#D96B27]/50 cursor-pointer"
              >
                <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-[#6B7280]">
                  <span>App Installs</span>
                  <Smartphone className="h-4 w-4 text-[#D96B27] shrink-0" />
                </div>
                <div className="mt-2 text-lg sm:text-2xl font-bold text-[#1E3A5F]">
                  {dashboard.pwaSummary?.totalInstalls || 0}
                </div>
                <div className="mt-1 text-[11px] font-medium text-[#D96B27]">
                  {dashboard.pwaSummary?.pushSubscribers || 0} push alerts • Send message →
                </div>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              {/* Recent Orders */}
              <div className="xl:col-span-2 rounded-2xl border border-[#EAE2D6] bg-white p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-bold text-[#1E3A5F]">Recent Orders</h2>
                  <button
                    onClick={() => setTab('orders')}
                    className="text-xs font-semibold text-[#D96B27] hover:underline"
                  >
                    Manage All
                  </button>
                </div>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#EFE8DC] text-xs text-[#6B7280]">
                        <th className="pb-2.5">Order ID</th>
                        <th className="pb-2.5">Customer</th>
                        <th className="pb-2.5">Total</th>
                        <th className="pb-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3EDE3]">
                      {dashboard.recentOrders.map((o) => (
                        <tr key={o.id}>
                          <td className="py-3 font-semibold text-[#1E3A5F]">{o.orderNumber}</td>
                          <td className="py-3">
                            <div className="font-medium text-[#1F242D]">{o.customerName}</div>
                            <div className="text-xs text-[#8A8175]">{o.phone}</div>
                          </td>
                          <td className="py-3 font-semibold">{formatINR(o.total)}</td>
                          <td className="py-3">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                STATUS_BADGE[o.status] || 'bg-gray-100'
                              }`}
                            >
                              {o.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Low Stock Alert */}
              <div className="rounded-2xl border border-[#EAE2D6] bg-white p-5">
                <h2 className="font-display text-lg font-bold text-[#1E3A5F]">Low Stock Alerts</h2>
                <p className="text-xs text-[#6B7280]">Items with 10 or fewer units remaining</p>
                <div className="mt-4 space-y-3">
                  {dashboard.lowStockProducts.length === 0 ? (
                    <div className="flex items-center gap-2 text-sm text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      All products are well stocked!
                    </div>
                  ) : (
                    dashboard.lowStockProducts.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#EFE8DC] p-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={p.image}
                            alt={p.name}
                            className="h-10 w-10 rounded-lg object-cover shrink-0"
                          />
                          <div className="truncate">
                            <div className="truncate text-xs font-semibold text-[#1F242D]">
                              {p.name}
                            </div>
                            <div className="text-[11px] font-bold text-rose-600">
                              Only {p.stock} left
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            setTab('products');
                            openEditProduct(p);
                          }}
                          className="shrink-0 rounded-full bg-[#FAF7F2] px-3 py-1 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                        >
                          Restock
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* PRODUCTS TAB */}
        {tab === 'products' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">
                  Products &amp; Inventory
                </h1>
                <p className="text-sm text-[#6B7280]">
                  Add, edit, upload images, and update stock or pricing.
                </p>
              </div>
              <div className="flex w-full sm:w-auto flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Search name or SKU..."
                  className="flex-1 sm:flex-none rounded-full border border-[#E2D9CB] bg-white px-4 py-2 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
                {categories.some((c) => !products.some((p) => p.categoryId === c.id && p.active !== false)) && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await apiFetch('/api/admin/products/seed-empty', { method: 'POST' });
                        showToast(`Added ${res.addedCount} sample products to empty categories!`);
                        await Promise.all([loadAllAdminData(), onStoreMutated()]);
                      } catch (err) {
                        showToast(err.message);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F] bg-white px-4 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                  >
                    Stock Empty Categories
                  </button>
                )}
                <button
                  type="button"
                  disabled={exportingCsv}
                  onClick={async () => {
                    setExportingCsv(true);
                    try {
                      const token = localStorage.getItem('spb_admin_token');
                      const res = await fetch('/api/admin/products/export-csv', {
                        headers: token ? { Authorization: `Bearer ${token}` } : {},
                      });
                      if (!res.ok) throw new Error('Export failed');
                      const blob = await res.blob();
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'satish-pustak-products.csv';
                      a.click();
                      URL.revokeObjectURL(url);
                      showToast('Products exported to CSV!');
                    } catch (err) {
                      showToast(`Export error: ${err.message}`);
                    } finally {
                      setExportingCsv(false);
                    }
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#EAE2D6] bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#1E3A5F] hover:bg-[#FAF7F2] disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#D96B27] bg-[#FDF4EB] px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#B4532A] hover:bg-[#D96B27] hover:text-white"
                >
                  <ScanBarcode className="h-4 w-4" />
                  Scan Barcode
                </button>
                <button
                  type="button"
                  onClick={() => setBulkUploadOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#1E3A5F] bg-[#FAF7F2] px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                >
                  <Upload className="h-4 w-4" />
                  Bulk Upload
                </button>
                <button
                  type="button"
                  onClick={() => setQuickAddOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#D96B27] px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-[#C15B1D] cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  Snap &amp; Add Product
                </button>
                <button
                  onClick={openNewProduct}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#1E3A5F] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-[#162C49] cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Add Product
                </button>
              </div>
            </div>

            {/* Mobile Install SPB Manager App Banner */}
            {!isAdminStandalone && !adminInstallDismissed && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#D96B27]/30 bg-gradient-to-r from-[#FFF8F2] to-white px-3.5 py-3 shadow-xs lg:hidden">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D96B27] text-white shadow-xs">
                    <Smartphone className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-[#1E3A5F]">
                      Install SPB Manager App
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      1-tap access from home screen — no browser or re-login
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={handleInstallAdminApp}
                    className="rounded-full bg-[#1E3A5F] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#162C49] cursor-pointer"
                  >
                    Install
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss install banner"
                    onClick={() => {
                      setAdminInstallDismissed(true);
                      sessionStorage.setItem('spb_admin_pwa_dismissed', '1');
                    }}
                    className="p-1 text-[#9A9185] hover:text-[#1E3A5F] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Mobile Touch-Friendly Product Cards (Zero Horizontal Scroll) */}
            <div className="space-y-3 md:hidden">
              {filteredAdminProducts.map((p) => (
                <div
                  key={`mob-${p.id}`}
                  className="rounded-2xl border border-[#EAE2D6] bg-white p-3.5 shadow-xs"
                >
                  <div className="flex gap-3">
                    <img
                      src={p.image}
                      alt={p.name}
                      className="h-16 w-16 shrink-0 rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-[#9A9185]">
                        {catMap[p.categoryId] || 'Stationery'}
                      </div>
                      <div className="line-clamp-2 text-sm font-bold leading-snug text-[#1F242D]">
                        {p.name}
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="text-sm font-bold text-[#1E3A5F]">
                          {formatINR(p.price)}
                        </span>
                        {p.mrp > p.price && (
                          <span className="text-xs text-[#9A9185] line-through">
                            {formatINR(p.mrp)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F3EDE3] pt-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold text-[#6B7280]">Stock:</span>
                      <div className="flex items-center rounded-full border border-[#E2D9CB] bg-[#FAF7F2]">
                        <button
                          type="button"
                          disabled={updatingStockId === p.id || (p.stock || 0) <= 0}
                          onClick={() => handleQuickStockAdjust(p, -1)}
                          aria-label={`Decrease stock for ${p.name}`}
                          className="flex h-8 w-8 items-center justify-center text-[#1E3A5F] hover:text-[#D96B27] disabled:opacity-40 cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span
                          className={`min-w-8 text-center text-xs font-bold ${
                            p.stock <= 5
                              ? 'text-rose-600'
                              : p.stock <= 15
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {p.stock}
                        </span>
                        <button
                          type="button"
                          disabled={updatingStockId === p.id}
                          onClick={() => handleQuickStockAdjust(p, 1)}
                          aria-label={`Increase stock for ${p.name}`}
                          className="flex h-8 w-8 items-center justify-center text-[#1E3A5F] hover:text-[#D96B27] disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditProduct(p)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#E2D9CB] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#FAF7F2] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(p.id)}
                        aria-label={`Delete ${p.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto rounded-2xl border border-[#EAE2D6] bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#EFE8DC] bg-[#FAF7F2] text-xs font-semibold uppercase text-[#6B7280]">
                  <tr>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Price / MRP</th>
                    <th className="px-4 py-3">Stock</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3EDE3]">
                  {filteredAdminProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-[#FFFDF9]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={p.image}
                            alt={p.name}
                            className="h-12 w-12 rounded-lg object-cover bg-[#FAF7F2] shrink-0"
                          />
                          <div>
                            <div className="font-semibold text-[#1F242D]">{p.name}</div>
                            <div className="text-xs text-[#8A8175]">
                              SKU: {p.sku}{' '}
                              {p.featured && (
                                <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  Featured
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-[#4B5563]">
                        {catMap[p.categoryId] || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-bold text-[#1E3A5F]">{formatINR(p.price)}</span>
                        {p.mrp > p.price && (
                          <span className="ml-1.5 text-xs text-[#9A9185] line-through">
                            {formatINR(p.mrp)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            p.stock <= 5
                              ? 'bg-rose-100 text-rose-700'
                              : p.stock <= 15
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {p.stock} in stock
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openEditProduct(p)}
                            className="rounded-lg border border-[#E2D9CB] p-2 text-[#1E3A5F] hover:bg-[#FAF7F2]"
                            title="Edit"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(p.id)}
                            className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50"
                            title="Delete"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ORDERS TAB */}
        {tab === 'orders' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">Order Management</h1>
                <p className="text-sm text-[#6B7280]">
                  Update order statuses and send instant WhatsApp updates to customers.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadExport(
                      '/api/admin/orders/export-csv',
                      `orders-${new Date().toISOString().slice(0, 10)}.csv`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
                <div className="flex flex-wrap gap-1.5">
                  {['All', ...ORDER_STATUSES].map((st) => (
                  <button
                    key={st}
                    onClick={() => setOrderFilter(st)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      orderFilter === st
                        ? 'bg-[#1E3A5F] text-white'
                        : 'bg-white border border-[#E2D9CB] text-[#4B5563] hover:bg-[#FAF7F2]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              {filteredOrders.length === 0 ? (
                <div className="rounded-2xl border border-[#EAE2D6] bg-white p-10 text-center text-sm text-[#6B7280]">
                  No orders in this status.
                </div>
              ) : (
                filteredOrders.map((o) => (
                  <div
                    key={o.id}
                    className="rounded-2xl border border-[#EAE2D6] bg-white p-5 shadow-2xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#F3EDE3] pb-4">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-base font-bold text-[#1E3A5F]">
                            {o.orderNumber}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              STATUS_BADGE[o.status] || 'bg-gray-100'
                            }`}
                          >
                            {o.status}
                          </span>
                          <span className="rounded-full bg-[#FAF7F2] px-2.5 py-0.5 text-xs font-medium text-[#6B7280]">
                            {o.paymentMethod}
                          </span>
                          {o.deliveryType === 'pickup' && (
                            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                              Store Pickup
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 text-sm font-semibold text-[#1F242D]">
                          {o.customerName} • <span className="text-[#4B5563]">{o.phone}</span>
                        </div>
                        <div className="text-xs text-[#6B7280]">
                          {o.address}
                          {o.city ? `, ${o.city}` : ''}
                          {o.pincode ? ` - ${o.pincode}` : ''}
                        </div>
                        {o.notes && (
                          <div className="mt-1 text-xs font-medium text-[#D96B27]">
                            Note: {o.notes}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={o.status}
                          onChange={(e) => handleUpdateOrderStatus(o.id, e.target.value)}
                          className="rounded-full border border-[#E2D9CB] bg-[#FAF7F2] px-3.5 py-2 text-xs font-semibold text-[#1E3A5F] focus:border-[#1E3A5F] focus:outline-none"
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>

                        <button
                          onClick={() => {
                            setInvoiceMode('label');
                            setInvoiceOrder(o);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#D96B27] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C15B1D]"
                          title="Print shipping slip to paste on box"
                        >
                          <Package className="h-3.5 w-3.5" />
                          Parcel Slip
                        </button>

                        <button
                          onClick={() => {
                            setInvoiceMode('invoice');
                            setInvoiceOrder(o);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F] bg-white px-3.5 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Tax Invoice
                        </button>

                        <a
                          href={buildWhatsAppCustomerUpdateUrl(o, settings?.shopName)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#25D366] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1EB958]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          WhatsApp
                        </a>

                        <button
                          type="button"
                          onClick={() => handleDeleteOrder(o)}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                          title="Delete order"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#EFE8DC] text-[#8A8175]">
                            <th className="pb-2 pr-2">Item</th>
                            <th className="pb-2 px-2 text-center whitespace-nowrap">Qty</th>
                            <th className="pb-2 px-2 text-right whitespace-nowrap">Rate</th>
                            <th className="pb-2 pl-2 text-right whitespace-nowrap">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F7F3EC]">
                          {o.items.map((it, idx) => (
                            <tr key={idx}>
                              <td className="py-2 pr-2 font-medium text-[#1F242D]">{it.name}</td>
                              <td className="py-2 px-2 text-center font-bold text-[#1E3A5F] whitespace-nowrap">
                                × {it.quantity}
                              </td>
                              <td className="py-2 px-2 text-right text-[#6B7280] whitespace-nowrap">
                                {formatINR(it.price)}
                              </td>
                              <td className="py-2 pl-2 text-right font-semibold text-[#1F242D] whitespace-nowrap">
                                {formatINR(it.price * it.quantity)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE8DC] pt-2.5 text-xs">
                        <div className="flex flex-wrap gap-3 text-[#6B7280]">
                          <span>Subtotal: {formatINR(o.subtotal)}</span>
                          {o.discount > 0 && (
                            <span className="font-semibold text-emerald-700">
                              Discount ({o.couponCode}): -{formatINR(o.discount)}
                            </span>
                          )}
                          <span>
                            Delivery:{' '}
                            {o.deliveryCharge === 0 ? 'FREE' : formatINR(o.deliveryCharge)}
                          </span>
                        </div>
                        <div className="text-sm font-bold text-[#1E3A5F]">
                          Grand Total: {formatINR(o.total)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* SUPPLIERS & WHATSAPP PO TAB */}
        {tab === 'suppliers' && (
          <Suspense fallback={<div className="py-12 text-center text-sm text-[#6B7280]">Loading suppliers...</div>}>
            <SupplierPoTab
              suppliers={suppliers}
              purchaseOrders={purchaseOrders}
              products={products}
              settings={settings}
              onMutated={() => {
                loadAllAdminData();
                onStoreMutated();
              }}
              showToast={showToast}
            />
          </Suspense>
        )}

        {/* CUSTOMERS & UPSELL CRM TAB */}
        {tab === 'customers' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">
                  Customers &amp; Upsell Marketing
                </h1>
                <p className="text-sm text-[#6B7280]">
                  Every registered user &amp; buyer is saved here automatically for future sales,
                  WhatsApp offers, and email campaigns.
                </p>
              </div>
              <button
                onClick={handleExportCustomersCSV}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F] bg-white px-4 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
              >
                <Download className="h-4 w-4" />
                Export CSV (Excel)
              </button>
            </div>

            {/* Promotional / Sale Email Composer */}
            <form
              onSubmit={handleSendPromoEmail}
              className="rounded-2xl border border-[#EAE2D6] bg-white p-5 space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-[#EFE8DC] pb-3">
                <Mail className="h-4 w-4 text-[#D96B27]" />
                <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
                  Send Sale / Upsell Email Campaign
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Send To
                  </label>
                  <select
                    value={promoForm.target}
                    onChange={(e) => setPromoForm({ ...promoForm, target: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3 py-2 text-sm"
                  >
                    <option value="all">
                      All Customers with Email ({customers.filter((c) => c.email).length})
                    </option>
                    {customers
                      .filter((c) => c.email)
                      .map((c) => (
                        <option key={c.id} value={c.email}>
                          {c.name} ({c.email})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Email Subject *
                  </label>
                  <input
                    required
                    type="text"
                    value={promoForm.subject}
                    onChange={(e) => setPromoForm({ ...promoForm, subject: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Highlight Coupon Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={promoForm.couponCode}
                    onChange={(e) =>
                      setPromoForm({ ...promoForm, couponCode: e.target.value.toUpperCase() })
                    }
                    placeholder="e.g. FESTIVE10"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3 py-2 text-sm uppercase font-semibold"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Offer / Sale Message *
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={promoForm.message}
                    onChange={(e) => setPromoForm({ ...promoForm, message: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={sendingPromo}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1E3A5F] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingPromo ? 'Sending...' : 'Send Offer Email'}
                </button>
                {promoResult?.previewUrl && (
                  <a
                    href={promoResult.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#D96B27] underline"
                  >
                    Preview Campaign Email ({promoResult.sentCount} recipient
                    {promoResult.sentCount === 1 ? '' : 's'})
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </form>

            {/* Customer Directory Table */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
                  Saved Customer Directory ({customers.length})
                </h2>
                <input
                  type="text"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Search name, phone, email, city..."
                  className="rounded-full border border-[#E2D9CB] bg-white px-4 py-2 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div className="overflow-x-auto rounded-2xl border border-[#EAE2D6] bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#EFE8DC] bg-[#FAF7F2] text-xs font-semibold uppercase text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Contact &amp; Email</th>
                      <th className="px-4 py-3">Location</th>
                      <th className="px-4 py-3 whitespace-nowrap">Orders / Spend</th>
                      <th className="px-4 py-3 text-right">Upsell Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3EDE3]">
                    {customers
                      .filter((c) => {
                        const q = customerSearch.toLowerCase().trim();
                        if (!q) return true;
                        return (
                          (c.name || '').toLowerCase().includes(q) ||
                          (c.phone || '').toLowerCase().includes(q) ||
                          (c.email || '').toLowerCase().includes(q) ||
                          (c.city || '').toLowerCase().includes(q)
                        );
                      })
                      .map((c) => (
                        <tr key={c.id} className="hover:bg-[#FFFDF9]">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#1E3A5F]">{c.name}</div>
                            {c.lastOrderNumber && (
                              <div className="text-[11px] text-[#8A8175]">
                                Last Order: {c.lastOrderNumber}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="font-semibold text-[#1F242D]">{c.phone}</div>
                            <div className="text-[#6B7280]">{c.email || '—'}</div>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#4B5563]">
                            {c.city || c.address || '—'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-bold text-[#1E3A5F]">
                              {formatINR(c.totalSpent)}
                            </div>
                            <div className="text-[11px] text-[#6B7280]">
                              {c.totalOrders} {c.totalOrders === 1 ? 'order' : 'orders'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <a
                                href={buildWhatsAppChatUrl(
                                  c.phone,
                                  `Namaste ${c.name}! Special offer from *${
                                    settings?.shopName || 'Satish Pustak Bhandar'
                                  }* — Use code *FESTIVE10* for 10% OFF on stationery, notebooks & gift hampers!`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-full bg-[#25D366] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1EB958]"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                WhatsApp Offer
                              </a>
                              {c.email && (
                                <button
                                  onClick={() =>
                                    setPromoForm((prev) => ({ ...prev, target: c.email }))
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-[#E2D9CB] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                                >
                                  <Mail className="h-3.5 w-3.5" />
                                  Email
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* BOOKLIST QUOTES TAB */}
        {tab === 'quotes' && (
          <div className="space-y-5">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">
                School Booklist &amp; Photo Quote Requests
              </h1>
              <p className="text-sm text-[#6B7280]">
                Review uploaded school booklist photos and send quotes directly on WhatsApp.
              </p>
            </div>

            {quotes.length === 0 ? (
              <div className="rounded-2xl border border-[#EAE2D6] bg-white p-10 text-center text-sm text-[#6B7280]">
                No booklist requests yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {quotes.map((q) => (
                  <div
                    key={q.id}
                    className="rounded-2xl border border-[#EAE2D6] bg-white p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex gap-4">
                      {q.imageUrl && (
                        <a
                          href={q.imageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0"
                        >
                          <img
                            src={q.imageUrl}
                            alt="Booklist"
                            className="h-24 w-24 rounded-xl border border-[#EAE2D6] object-cover"
                          />
                        </a>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#1E3A5F] truncate">{q.customerName}</span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              q.status === 'Completed'
                                ? 'bg-emerald-100 text-emerald-700'
                                : q.status === 'Quoted'
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {q.status}
                          </span>
                        </div>
                        <div className="text-xs font-medium text-[#4B5563]">{q.phone}</div>
                        {q.schoolOrClass && (
                          <div className="mt-1 text-xs font-semibold text-[#D96B27]">
                            {q.schoolOrClass}
                          </div>
                        )}
                        {q.notes && <p className="mt-1 text-xs text-[#6B7280]">{q.notes}</p>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F3EDE3] pt-3">
                      <select
                        value={q.status}
                        onChange={(e) => handleUpdateQuoteStatus(q.id, e.target.value)}
                        className="rounded-full border border-[#E2D9CB] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#1E3A5F]"
                      >
                        {['New', 'Quoted', 'Completed'].map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center gap-2">
                        <a
                          href={buildWhatsAppChatUrl(
                            q.phone,
                            `Namaste ${q.customerName}! Regarding your booklist / stationery request (${q.schoolOrClass || 'Custom List'}) at ${settings?.shopName || 'Satish Pustak Bhandar'} — your bundle is ready! Total quote: ₹`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#25D366] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1EB958]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Reply Quote
                        </a>
                        <button
                          onClick={() => handleDeleteQuote(q.id)}
                          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* CUSTOMER FEEDBACK / REVIEWS TAB */}
        {tab === 'reviews' && (
          <div className="space-y-5">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">
                Verified Customer Feedback ({allReviews.length})
              </h1>
              <p className="text-sm text-[#6B7280]">
                Only signed-in customers who purchased a product can submit feedback. View who
                reviewed each item or delete inappropriate reviews.
              </p>
            </div>

            {allReviews.length === 0 ? (
              <div className="rounded-2xl border border-[#EAE2D6] bg-white p-10 text-center text-sm text-[#6B7280]">
                No customer feedback submitted yet.
              </div>
            ) : (
              <div className="space-y-3">
                {allReviews.map((r) => (
                  <div
                    key={`${r.productId}-${r.id}`}
                    className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#EAE2D6] bg-white p-4 shadow-2xs"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      {r.productImage && (
                        <img
                          src={r.productImage}
                          alt={r.productName}
                          className="h-12 w-12 shrink-0 rounded-xl border border-[#EFE8DC] object-cover"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#1E3A5F]">{r.productName}</span>
                          <span className="text-xs font-bold text-amber-600">
                            {'★'.repeat(r.rating)} ({r.rating}/5)
                          </span>
                          {r.verifiedPurchase && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              Verified Buyer
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm text-[#1F242D]">{r.comment}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
                          <span>
                            By <strong className="text-[#1E3A5F]">{r.authorName}</strong>
                          </span>
                          {r.authorPhone && <span>• {r.authorPhone}</span>}
                          {r.authorEmail && <span>• {r.authorEmail}</span>}
                          {r.createdAt && (
                            <span>• {new Date(r.createdAt).toLocaleString('en-IN')}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteReview(r.productId, r.id)}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* COUPONS TAB */}
        {tab === 'coupons' && (
          <div className="max-w-3xl space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">
                Promo &amp; Festive Discount Coupons
              </h1>
              <p className="text-sm text-[#6B7280]">
                Create flat (₹) or percentage (%) discount codes customers can apply at checkout.
              </p>
            </div>

            <form
              onSubmit={handleAddCoupon}
              className="grid grid-cols-1 gap-3 rounded-2xl border border-[#EAE2D6] bg-white p-5 sm:grid-cols-2"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#374151]">
                  Coupon Code *
                </label>
                <input
                  required
                  type="text"
                  value={couponForm.code}
                  onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })}
                  placeholder="e.g. SCHOOL15"
                  className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm uppercase font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#374151]">
                  Discount Type
                </label>
                <select
                  value={couponForm.type}
                  onChange={(e) => setCouponForm({ ...couponForm, type: e.target.value })}
                  className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                >
                  <option value="flat">Flat Amount (₹)</option>
                  <option value="percent">Percentage (%)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#374151]">
                  Discount Value *
                </label>
                <input
                  required
                  type="number"
                  min="1"
                  value={couponForm.value}
                  onChange={(e) => setCouponForm({ ...couponForm, value: e.target.value })}
                  placeholder={couponForm.type === 'percent' ? 'e.g. 10 (%)' : 'e.g. 50 (₹)'}
                  className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#374151]">
                  Minimum Order (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  value={couponForm.minOrder}
                  onChange={(e) => setCouponForm({ ...couponForm, minOrder: e.target.value })}
                  className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2 flex gap-2">
                <input
                  type="text"
                  value={couponForm.description}
                  onChange={(e) => setCouponForm({ ...couponForm, description: e.target.value })}
                  placeholder="Short description (optional)"
                  className="flex-1 rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#1E3A5F] px-5 py-2 text-sm font-semibold text-white hover:bg-[#162C49]"
                >
                  <Plus className="h-4 w-4" />
                  Create
                </button>
              </div>
            </form>

            <div className="divide-y divide-[#F3EDE3] rounded-2xl border border-[#EAE2D6] bg-white">
              {coupons.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-[#FAF7F2] border border-[#E2D9CB] px-2.5 py-1 font-mono text-sm font-bold text-[#1E3A5F]">
                        {c.code}
                      </span>
                      <span className="text-sm font-bold text-[#D96B27]">
                        {c.type === 'percent' ? `${c.value}% OFF` : `₹${c.value} OFF`}
                      </span>
                      <span className="text-xs text-[#6B7280]">Min ₹{c.minOrder}</span>
                    </div>
                    {c.description && <p className="mt-1 text-xs text-[#6B7280]">{c.description}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleToggleCoupon(c)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        c.active
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      {c.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      onClick={() => handleDeleteCoupon(c.id)}
                      className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CATEGORIES TAB */}
        {tab === 'categories' && (
          <div className="max-w-2xl space-y-5">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">Categories</h1>
              <p className="text-sm text-[#6B7280]">Organize your stationery &amp; gift sections.</p>
            </div>

            <form onSubmit={handleAddCategory} className="flex gap-2">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="New category name (e.g. Exam Guides)"
                className="flex-1 rounded-full border border-[#E2D9CB] bg-white px-4 py-2.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#1E3A5F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#162C49]"
              >
                <Plus className="h-4 w-4" />
                Add
              </button>
            </form>

            <div className="divide-y divide-[#F3EDE3] rounded-2xl border border-[#EAE2D6] bg-white">
              {categories.map((cat) => {
                const count = products.filter((p) => p.categoryId === cat.id).length;
                return (
                  <div key={cat.id} className="flex items-center justify-between px-5 py-3.5">
                    <div>
                      <div className="font-semibold text-[#1F242D]">{cat.name}</div>
                      <div className="text-xs text-[#8A8175]">{count} products</div>
                    </div>
                    <button
                      onClick={() => handleDeleteCategory(cat.id)}
                      className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50"
                      title="Delete category"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* APP INSTALLS & MESSAGE NOTIFICATIONS TAB */}
        {tab === 'app-alerts' && (
          <Suspense fallback={<div className="py-12 text-center text-sm text-[#6B7280]">Loading alerts...</div>}>
            <AppAlertsTab
              pwaSummary={dashboard?.pwaSummary}
              appNotifications={appNotifications}
              onUpdated={() => loadAllAdminData({ silent: true })}
              showToast={showToast}
            />
          </Suspense>
        )}

        {/* SETTINGS TAB */}
        {tab === 'settings' && settings && (
          <form onSubmit={handleSaveSettings} className="max-w-4xl space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">
                Logo, Branding &amp; Contact Settings
              </h1>
              <p className="text-sm text-[#6B7280]">
                Fully customize your shop logo, hero banner, contact details, WhatsApp ordering
                number, delivery charges, and admin password.
              </p>
            </div>

            {/* Section 1: Logo & Branding */}
            <div className="rounded-2xl border border-[#EAE2D6] bg-white p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-2 border-b border-[#EFE8DC] pb-3">
                <ImageIcon className="h-4 w-4 text-[#D96B27]" />
                <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
                  Shop Logo &amp; Hero Branding
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                {/* Logo Uploader */}
                <div className="sm:col-span-2 rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] p-4">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#1E3A5F]">
                    Shop Logo (Shown in Navbar, Footer &amp; Admin)
                  </label>
                  <div className="mt-3 flex flex-wrap items-center gap-4">
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E2D9CB] bg-white p-1.5">
                      <img
                        src={settings.logoUrl || '/images/logo.jpg'}
                        alt="Shop Logo Preview"
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="flex-1 min-w-[200px] space-y-2">
                      <input
                        type="text"
                        value={settings.logoUrl || ''}
                        onChange={(e) => setSettings({ ...settings, logoUrl: e.target.value })}
                        placeholder="Paste logo image URL or upload from device"
                        className="w-full rounded-xl border border-[#E2D9CB] bg-white px-3.5 py-2 text-sm"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#1E3A5F] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#162C49]">
                          <Upload className="h-3.5 w-3.5" />
                          {uploadingBrand === 'logoUrl' ? 'Uploading...' : 'Upload Logo'}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleBrandImageUpload('logoUrl', e)}
                            className="hidden"
                          />
                        </label>
                        {settings.logoUrl && (
                          <button
                            type="button"
                            onClick={() => setSettings({ ...settings, logoUrl: '' })}
                            className="rounded-full border border-rose-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                          >
                            Reset to Default Icon
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Hero Banner Uploader */}
                <div className="sm:col-span-2 rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] p-4">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#1E3A5F]">
                    Homepage Hero Banner Image
                  </label>
                  <div className="mt-3 flex flex-wrap items-center gap-4">
                    <img
                      src={settings.heroImageUrl || '/images/hero-banner.jpg'}
                      alt="Hero Preview"
                      className="h-16 w-28 shrink-0 rounded-xl border border-[#E2D9CB] object-cover"
                    />
                    <div className="flex-1 min-w-[200px] flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={settings.heroImageUrl || ''}
                        onChange={(e) => setSettings({ ...settings, heroImageUrl: e.target.value })}
                        className="flex-1 min-w-[180px] rounded-xl border border-[#E2D9CB] bg-white px-3.5 py-2 text-sm"
                      />
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white border border-[#E2D9CB] px-3.5 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#EFE8DC]">
                        <Upload className="h-3.5 w-3.5" />
                        {uploadingBrand === 'heroImageUrl' ? 'Uploading...' : 'Upload Banner'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleBrandImageUpload('heroImageUrl', e)}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Shop Name
                  </label>
                  <input
                    type="text"
                    value={settings.shopName || ''}
                    onChange={(e) => setSettings({ ...settings, shopName: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">Tagline</label>
                  <input
                    type="text"
                    value={settings.tagline || ''}
                    onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Hero Headline
                  </label>
                  <input
                    type="text"
                    value={settings.heroTitle || ''}
                    onChange={(e) => setSettings({ ...settings, heroTitle: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Hero Subtitle
                  </label>
                  <textarea
                    rows={2}
                    value={settings.heroSubtitle || ''}
                    onChange={(e) => setSettings({ ...settings, heroSubtitle: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Top Header Announcement Line (Shown above navbar — leave blank to hide)
                  </label>
                  <input
                    type="text"
                    value={settings.announcementBanner || ''}
                    onChange={(e) =>
                      setSettings({ ...settings, announcementBanner: e.target.value })
                    }
                    placeholder="e.g. Free Local Delivery above ₹499 • Instant WhatsApp Ordering"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                  {settings.announcementBanner && (
                    <div className="mt-2 overflow-hidden rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-center text-[11px] font-medium text-[#FAF7F2]">
                      Preview: {settings.announcementBanner}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Section 2: Contact & Location Details */}
            <div className="rounded-2xl border border-[#EAE2D6] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 border-b border-[#EFE8DC] pb-3">
                <PhoneCall className="h-4 w-4 text-[#25D366]" />
                <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
                  Contact, WhatsApp &amp; Store Location
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#128C7E]">
                    WhatsApp Number (with country code, e.g. 919876543210)
                  </label>
                  <input
                    type="text"
                    value={settings.whatsappNumber || ''}
                    onChange={(e) => setSettings({ ...settings, whatsappNumber: e.target.value })}
                    className="w-full rounded-xl border border-[#25D366] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Primary Phone Number
                  </label>
                  <input
                    type="text"
                    value={settings.phone || ''}
                    onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Alternate Phone (Optional)
                  </label>
                  <input
                    type="text"
                    value={settings.alternatePhone || ''}
                    onChange={(e) => setSettings({ ...settings, alternatePhone: e.target.value })}
                    placeholder="e.g. +91 98290 00000"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Contact Email
                  </label>
                  <input
                    type="email"
                    value={settings.email || ''}
                    onChange={(e) => setSettings({ ...settings, email: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Full Shop Address
                  </label>
                  <input
                    type="text"
                    value={settings.address || ''}
                    onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Google Maps Link (for &ldquo;Get Directions&rdquo; button)
                  </label>
                  <input
                    type="url"
                    value={settings.googleMapsUrl || ''}
                    onChange={(e) => setSettings({ ...settings, googleMapsUrl: e.target.value })}
                    placeholder="https://maps.google.com/..."
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Google Maps Embed URL (Optional — auto-generated from shop name &amp; address if blank)
                  </label>
                  <input
                    type="url"
                    value={settings.mapEmbedUrl || ''}
                    onChange={(e) => setSettings({ ...settings, mapEmbedUrl: e.target.value })}
                    placeholder="https://www.google.com/maps/embed?pb=..."
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-[#6B7280]">
                    Note: Only <code>google.com/maps/embed?...</code> URLs (from Google Maps → Share → Embed a map) can load inside the map box. Short <code>share.google/...</code> links are blocked by Google from embedding, so use them in &ldquo;Google Maps Link&rdquo; above instead.
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Opening Hours
                  </label>
                  <input
                    type="text"
                    value={settings.openingHours || ''}
                    onChange={(e) => setSettings({ ...settings, openingHours: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Instagram Page URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={settings.instagramUrl || ''}
                    onChange={(e) => setSettings({ ...settings, instagramUrl: e.target.value })}
                    placeholder="https://instagram.com/..."
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Facebook Page URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={settings.facebookUrl || ''}
                    onChange={(e) => setSettings({ ...settings, facebookUrl: e.target.value })}
                    placeholder="https://facebook.com/..."
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Delivery, Payments & Security */}
            <div className="rounded-2xl border border-[#EAE2D6] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 border-b border-[#EFE8DC] pb-3">
                <Globe className="h-4 w-4 text-[#1E3A5F]" />
                <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
                  Delivery, UPI &amp; Admin Security
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">UPI ID</label>
                  <input
                    type="text"
                    value={settings.upiId || ''}
                    onChange={(e) => setSettings({ ...settings, upiId: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    GST Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={settings.gstNumber || ''}
                    onChange={(e) => setSettings({ ...settings, gstNumber: e.target.value })}
                    placeholder="e.g. 08AAAAA0000A1Z5"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Razorpay Key ID (Optional — enables Online Payment)
                  </label>
                  <input
                    type="text"
                    value={settings.razorpayKeyId || ''}
                    onChange={(e) => setSettings({ ...settings, razorpayKeyId: e.target.value })}
                    placeholder="rzp_live_... or rzp_test_..."
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Razorpay Key Secret
                  </label>
                  <input
                    type="password"
                    value={settings.razorpayKeySecret || ''}
                    onChange={(e) =>
                      setSettings({ ...settings, razorpayKeySecret: e.target.value })
                    }
                    placeholder="Enter Razorpay Key Secret"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Free Delivery Above (₹)
                  </label>
                  <input
                    type="number"
                    value={settings.freeDeliveryAbove ?? 499}
                    onChange={(e) =>
                      setSettings({ ...settings, freeDeliveryAbove: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Standard Delivery Charge (₹)
                  </label>
                  <input
                    type="number"
                    value={settings.deliveryCharge ?? 40}
                    onChange={(e) => setSettings({ ...settings, deliveryCharge: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                {/* Home Delivery ON/OFF Toggle */}
                <div className="sm:col-span-2 flex items-center justify-between gap-4 rounded-xl border border-[#EAE2D6] bg-[#FAF7F2] px-4 py-3">
                  <div>
                    <div className="text-sm font-bold text-[#1E3A5F]">
                      Home Delivery Option
                    </div>
                    <p className="text-xs text-[#6B7280]">
                      {settings.homeDeliveryEnabled !== false
                        ? 'Enabled — customers can choose Home Delivery or Store Pickup at checkout.'
                        : 'Disabled — only Store Pickup (FREE) is shown at checkout.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.homeDeliveryEnabled !== false}
                    onClick={() =>
                      setSettings({
                        ...settings,
                        homeDeliveryEnabled: !(settings.homeDeliveryEnabled !== false),
                      })
                    }
                    className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      settings.homeDeliveryEnabled !== false ? 'bg-emerald-600' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        settings.homeDeliveryEnabled !== false ? 'translate-x-7' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Cash on Delivery (COD) ON/OFF Toggle */}
                <div className="sm:col-span-2 flex items-center justify-between gap-4 rounded-xl border border-[#EAE2D6] bg-[#FAF7F2] px-4 py-3">
                  <div>
                    <div className="text-sm font-bold text-[#1E3A5F]">
                      Cash on Delivery (COD)
                    </div>
                    <p className="text-xs text-[#6B7280]">
                      {settings.codEnabled
                        ? 'Enabled — customers can select Cash on Delivery at checkout.'
                        : 'Disabled — Cash on Delivery is hidden at checkout.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(settings.codEnabled)}
                    onClick={() =>
                      setSettings({ ...settings, codEnabled: !settings.codEnabled })
                    }
                    className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      settings.codEnabled ? 'bg-emerald-600' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        settings.codEnabled ? 'translate-x-7' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Pay on Store ON/OFF Toggle */}
                <div className="sm:col-span-2 flex items-center justify-between gap-4 rounded-xl border border-[#EAE2D6] bg-[#FAF7F2] px-4 py-3">
                  <div>
                    <div className="text-sm font-bold text-[#1E3A5F]">
                      Pay on Store Option
                    </div>
                    <p className="text-xs text-[#6B7280]">
                      {settings.payOnStoreEnabled !== false
                        ? 'Enabled — customers can select "Pay on Store" and pay directly at the shop counter.'
                        : 'Disabled — "Pay on Store" is hidden at checkout.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.payOnStoreEnabled !== false}
                    onClick={() =>
                      setSettings({
                        ...settings,
                        payOnStoreEnabled: !(settings.payOnStoreEnabled !== false),
                      })
                    }
                    className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      settings.payOnStoreEnabled !== false ? 'bg-emerald-600' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        settings.payOnStoreEnabled !== false ? 'translate-x-7' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Area-Wise Delivery Charges */}
                <div className="sm:col-span-2 rounded-xl border border-[#EAE2D6] bg-[#FAF7F2]/70 p-4 space-y-3">
                  <div>
                    <div className="text-sm font-bold text-[#1E3A5F]">
                      Area-Wise Delivery Charges
                    </div>
                    <p className="text-xs text-[#6B7280]">
                      Set custom delivery charges by locality/area (e.g., Dalmianagar ₹20, Dehri ₹30, Sasaram ₹60). Customers choose their area at checkout. Click &ldquo;Save Settings&rdquo; after changes.
                    </p>
                  </div>

                  {(settings.deliveryAreas || []).length > 0 && (
                    <div className="space-y-2">
                      {(settings.deliveryAreas || []).map((area) => (
                        <div
                          key={area.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2D9CB] bg-white px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-[#1E3A5F]">{area.name}</span>
                            {area.pincode && (
                              <span className="rounded-md bg-[#FAF7F2] px-2 py-0.5 font-mono text-[11px] text-[#6B7280]">
                                {area.pincode}
                              </span>
                            )}
                            <span className="font-semibold text-emerald-700">
                              Charge: {formatINR(area.charge)}
                            </span>
                            {area.freeAbove !== '' && area.freeAbove !== undefined && area.freeAbove !== null && (
                              <span className="text-[#6B7280]">
                                (Free above {formatINR(area.freeAbove)})
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setSettings({
                                ...settings,
                                deliveryAreas: (settings.deliveryAreas || []).filter(
                                  (a) => a.id !== area.id
                                ),
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      type="text"
                      value={newArea.name}
                      onChange={(e) => setNewArea({ ...newArea, name: e.target.value })}
                      placeholder="Area Name (e.g. Dalmianagar)"
                      className="sm:col-span-4 rounded-xl border border-[#E2D9CB] bg-white px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      value={newArea.pincode}
                      onChange={(e) => setNewArea({ ...newArea, pincode: e.target.value })}
                      placeholder="Pincode (optional)"
                      className="sm:col-span-2 rounded-xl border border-[#E2D9CB] bg-white px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      value={newArea.charge}
                      onChange={(e) => setNewArea({ ...newArea, charge: e.target.value })}
                      placeholder="Charge ₹"
                      className="sm:col-span-2 rounded-xl border border-[#E2D9CB] bg-white px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      value={newArea.freeAbove}
                      onChange={(e) => setNewArea({ ...newArea, freeAbove: e.target.value })}
                      placeholder="Free above ₹"
                      className="sm:col-span-2 rounded-xl border border-[#E2D9CB] bg-white px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const name = newArea.name.trim();
                        if (!name) return showToast('Enter an area name first.');
                        const entry = {
                          id: `area-${Date.now()}`,
                          name,
                          pincode: newArea.pincode.trim(),
                          charge: Math.max(0, Number(newArea.charge) || 0),
                          freeAbove:
                            newArea.freeAbove === ''
                              ? ''
                              : Math.max(0, Number(newArea.freeAbove) || 0),
                        };
                        setSettings({
                          ...settings,
                          deliveryAreas: [...(settings.deliveryAreas || []), entry],
                        });
                        setNewArea({ name: '', pincode: '', charge: '', freeAbove: '' });
                      }}
                      className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#162C49]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Area
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Google Books API Key (Optional — improves ISBN Book Barcode Auto-Fetch)
                  </label>
                  <input
                    type="password"
                    value={settings.googleBooksApiKey || ''}
                    onChange={(e) =>
                      setSettings({ ...settings, googleBooksApiKey: e.target.value })
                    }
                    placeholder="AIzaSy... (Free 1,000 lookups/day from Google Cloud Console)"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-[#6B7280]">
                    Get a free key at Google Cloud Console → Enable <strong>Books API</strong> → Create API Key → paste here and click <strong>Save Settings</strong>.
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Gemini API Key (Free — enables AI Photo-to-Product Auto-Fill for Any Item)
                  </label>
                  <input
                    type="password"
                    value={settings.geminiApiKey || ''}
                    onChange={(e) =>
                      setSettings({ ...settings, geminiApiKey: e.target.value })
                    }
                    placeholder="AIzaSy... (Free key from aistudio.google.com/apikey)"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-[#6B7280]">
                    Get a free key at <strong>aistudio.google.com/apikey</strong> (1 click, no credit card) → paste here → click <strong>Save Settings</strong>. Then snap any stationery or book photo inside <strong>Scan Barcode</strong> to auto-fill Name, MRP, Category &amp; Description!
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Change Admin Password (leave blank to keep current)
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password (min 8 characters)"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Section 3B: SEO, Google Analytics (GA4) & Search Console (GSC) */}
            <div className="rounded-2xl border border-[#EAE2D6] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE8DC] pb-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
                    SEO, Google Analytics (GA4) &amp; Search Console (GSC)
                  </h2>
                  <p className="text-xs text-[#6B7280]">
                    Connect GA4 &amp; Google Search Console. Your sitemap, robots.txt, JSON-LD
                    schema, and llms.txt are generated automatically.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs font-semibold">
                  <a
                    href="/sitemap.xml"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-[#E2D9CB] bg-[#FAF7F2] px-3 py-1 text-[#1E3A5F] hover:border-[#1E3A5F]"
                  >
                    /sitemap.xml
                  </a>
                  <a
                    href="/robots.txt"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-[#E2D9CB] bg-[#FAF7F2] px-3 py-1 text-[#1E3A5F] hover:border-[#1E3A5F]"
                  >
                    /robots.txt
                  </a>
                  <a
                    href="/llms.txt"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-[#E2D9CB] bg-[#FAF7F2] px-3 py-1 text-[#1E3A5F] hover:border-[#1E3A5F]"
                  >
                    /llms.txt
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Google Analytics 4 Measurement ID (GA4)
                  </label>
                  <input
                    type="text"
                    value={settings.ga4MeasurementId || ''}
                    onChange={(e) =>
                      setSettings({ ...settings, ga4MeasurementId: e.target.value })
                    }
                    placeholder="G-XXXXXXXXXX"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Google Search Console Verification Code (HTML Tag content)
                  </label>
                  <input
                    type="text"
                    value={settings.gscVerificationCode || ''}
                    onChange={(e) =>
                      setSettings({ ...settings, gscVerificationCode: e.target.value })
                    }
                    placeholder="Paste content=... value from GSC"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Section 4: Order Confirmation Email (SMTP) */}
            <div className="rounded-2xl border border-[#EAE2D6] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE8DC] pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
                      Order Confirmation &amp; Marketing Email (SMTP)
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        settings.smtpHost && settings.smtpUser && settings.smtpPass
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {settings.smtpHost && settings.smtpUser && settings.smtpPass
                        ? 'Live SMTP Active'
                        : 'Preview Mode (Add SMTP to send real emails)'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#6B7280]">
                    Powers login alerts, order confirmations, order status updates, admin new-order
                    alerts, and bulk offer emails. Use Gmail (`smtp.gmail.com`, port `587`) with a
                    16-character Gmail App Password.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={testingEmail}
                  onClick={async () => {
                    setTestingEmail(true);
                    try {
                      const res = await apiFetch('/api/admin/test-email', {
                        method: 'POST',
                        body: JSON.stringify({
                          smtpHost: settings.smtpHost,
                          smtpPort: settings.smtpPort,
                          smtpUser: settings.smtpUser,
                          smtpPass: settings.smtpPass,
                          to: settings.email || settings.smtpUser,
                        }),
                      });
                      showToast(`Test email sent to ${res.to}!`);
                    } catch (err) {
                      showToast(err.message || 'SMTP test failed.');
                    } finally {
                      setTestingEmail(false);
                    }
                  }}
                  className="rounded-full border border-[#1E3A5F] px-4 py-1.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white disabled:opacity-50"
                >
                  {testingEmail ? 'Sending Test...' : 'Send Test Email'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    SMTP Host (e.g. smtp.gmail.com)
                  </label>
                  <input
                    type="text"
                    value={settings.smtpHost || ''}
                    onChange={(e) => setSettings({ ...settings, smtpHost: e.target.value })}
                    placeholder="smtp.gmail.com"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    SMTP Port
                  </label>
                  <input
                    type="number"
                    value={settings.smtpPort ?? 587}
                    onChange={(e) => setSettings({ ...settings, smtpPort: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    SMTP Email / Username
                  </label>
                  <input
                    type="email"
                    value={settings.smtpUser || ''}
                    onChange={(e) => setSettings({ ...settings, smtpUser: e.target.value })}
                    placeholder="yourshop@gmail.com"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    SMTP Password / Gmail App Password
                  </label>
                  <input
                    type="password"
                    value={settings.smtpPass || ''}
                    onChange={(e) => setSettings({ ...settings, smtpPass: e.target.value })}
                    placeholder="16-char App Password"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full sm:w-auto rounded-full bg-[#1E3A5F] px-8 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#162C49] disabled:opacity-60"
            >
              {savingSettings ? 'Saving Settings...' : 'Save All Settings'}
            </button>

            {/* Section 5: Database Export & Cleanup */}
            <div className="rounded-2xl border border-[#EAE2D6] bg-white p-5 sm:p-6 space-y-4">
              <div className="border-b border-[#EFE8DC] pb-3">
                <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
                  Database Export &amp; Cleanup
                </h2>
                <p className="text-xs text-[#6B7280]">
                  Download a full JSON backup of your store database or orders CSV, or permanently
                  delete old records.
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadExport(
                      '/api/admin/database/export',
                      `satish-pustak-backup-${new Date().toISOString().slice(0, 10)}.json`
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-full bg-[#1E3A5F] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#162C49]"
                >
                  <Download className="h-4 w-4" />
                  Export Full Database (JSON)
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleDownloadExport(
                      '/api/admin/orders/export-csv',
                      `orders-${new Date().toISOString().slice(0, 10)}.csv`
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-full border border-[#1E3A5F] bg-white px-5 py-2.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                >
                  <Download className="h-4 w-4" />
                  Export Orders (CSV)
                </button>
              </div>

              <div className="border-t border-[#EFE8DC] pt-4">
                <div className="mb-2.5 text-xs font-bold uppercase tracking-wider text-rose-700">
                  Delete Records (Permanent)
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleClearDatabase('cancelled_orders', 'all cancelled orders')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Cancelled Orders
                  </button>
                  <button
                    type="button"
                    onClick={() => handleClearDatabase('all_orders', 'ALL orders')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete All Orders ({orders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleClearDatabase('quotes', 'all booklist quotes')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete All Booklist Quotes ({quotes.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleClearDatabase('purchase_orders', 'all purchase orders')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete All Purchase Orders ({purchaseOrders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleClearDatabase('customers', 'all customer accounts')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete All Customer Accounts ({customers.length})
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </main>

      {/* PRINTABLE INVOICE & PARCEL SLIP MODAL */}
      {invoiceOrder && (
        <Suspense fallback={null}>
          <InvoiceModal
            order={invoiceOrder}
            settings={settings}
            initialMode={invoiceMode}
            onClose={() => setInvoiceOrder(null)}
          />
        </Suspense>
      )}

      {/* ADD / EDIT PRODUCT MODAL */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setEditingProduct(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setEditingProduct(null)}
              className="absolute right-4 top-4 rounded-full p-2 text-[#6B7280] hover:bg-[#FAF7F2]"
            >
              <X className="h-5 w-5" />
            </button>

            <h2 className="font-display text-xl font-bold text-[#1E3A5F]">
              {editingProduct === 'new' ? 'Add New Product' : 'Edit Product'}
            </h2>

            <form onSubmit={handleSaveProduct} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Product Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={productForm.name || ''}
                    onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Category *
                  </label>
                  <select
                    required
                    value={productForm.categoryId || ''}
                    onChange={(e) => setProductForm({ ...productForm, categoryId: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">SKU</label>
                  <input
                    type="text"
                    value={productForm.sku || ''}
                    onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                    placeholder="Auto-generated if blank"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Selling Price (₹) *
                  </label>
                  <input
                    required
                    type="number"
                    min="1"
                    value={productForm.price || ''}
                    onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">MRP (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={productForm.mrp || ''}
                    onChange={(e) => setProductForm({ ...productForm, mrp: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Stock Quantity
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={productForm.stock ?? 0}
                    onChange={(e) => setProductForm({ ...productForm, stock: e.target.value })}
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Badge (Optional)
                  </label>
                  <input
                    type="text"
                    value={productForm.badge || ''}
                    onChange={(e) => setProductForm({ ...productForm, badge: e.target.value })}
                    placeholder="e.g. Bestseller, Gift Pick"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                {/* Multi-Photo Upload + Alt Text (Front, Back, Photo 3 & 4 Optional) */}
                <div className="sm:col-span-2 space-y-2.5 rounded-xl border border-[#EFE8DC] bg-[#FAF7F2]/60 p-3.5">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[#1E3A5F]">
                      Product Photos &amp; SEO Alt Text
                    </div>
                    <p className="text-[11px] text-[#6B7280]">
                      Add Front Photo, optional Back Photo, and optional Photo 3 &amp; Photo 4 with
                      descriptive alt text for Google Image Search.
                    </p>
                  </div>

                  {buildImageSlots(productForm).map((slot, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#E2D9CB] bg-white p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#1E3A5F]">{slot.label}</span>
                        {idx > 0 && slot.url && (
                          <button
                            type="button"
                            onClick={() =>
                              setProductForm((prev) => {
                                const nextImages = buildImageSlots(prev);
                                nextImages[idx] = { ...nextImages[idx], url: '', alt: '' };
                                return { ...prev, images: nextImages };
                              })
                            }
                            className="text-[11px] font-semibold text-rose-600 hover:underline"
                          >
                            Remove
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {slot.url && (
                          <img
                            src={slot.url}
                            alt={slot.alt || slot.label}
                            className="h-12 w-12 shrink-0 rounded-lg border border-[#EAE2D6] object-cover"
                          />
                        )}
                        <input
                          type="text"
                          required={idx === 0}
                          value={slot.url}
                          onChange={(e) => {
                            const val = e.target.value;
                            setProductForm((prev) => {
                              const nextImages = buildImageSlots(prev);
                              nextImages[idx] = { ...nextImages[idx], url: val };
                              return {
                                ...prev,
                                ...(idx === 0 ? { image: val } : {}),
                                images: nextImages,
                              };
                            });
                          }}
                          placeholder="Paste image URL or click Upload"
                          className="min-w-[180px] flex-1 rounded-xl border border-[#E2D9CB] px-3 py-1.5 text-xs"
                        />
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#E2D9CB] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#EFE8DC]">
                          <Upload className="h-3.5 w-3.5" />
                          {uploadingImg === idx ? 'Uploading...' : 'Upload'}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleImageUpload(e, idx)}
                            className="hidden"
                          />
                        </label>
                      </div>

                      <input
                        type="text"
                        value={slot.alt}
                        onChange={(e) => {
                          const val = e.target.value;
                          setProductForm((prev) => {
                            const nextImages = buildImageSlots(prev);
                            nextImages[idx] = { ...nextImages[idx], alt: val };
                            return {
                              ...prev,
                              ...(idx === 0 ? { imageAlt: val } : {}),
                              images: nextImages,
                            };
                          });
                        }}
                        placeholder={`Alt text for SEO (e.g. ${productForm.name || 'Product'} - ${
                          idx === 0 ? 'Front view' : idx === 1 ? 'Back view' : `View ${idx + 1}`
                        })`}
                        className="w-full rounded-xl border border-[#E2D9CB] bg-[#FAF7F2]/50 px-3 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={productForm.description || ''}
                    onChange={(e) =>
                      setProductForm({ ...productForm, description: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#374151]">
                    Key Highlights (one per line)
                  </label>
                  <textarea
                    rows={3}
                    value={productForm.highlights || ''}
                    onChange={(e) => setProductForm({ ...productForm, highlights: e.target.value })}
                    placeholder="100 GSM paper&#10;Free gift wrapping"
                    className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2 rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] p-3.5 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#1E3A5F]">
                    Google Search (SERP) Snippet Overrides (Optional)
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#374151]">
                      SEO Title (50–60 chars recommended • {(productForm.seoTitle || '').length}/60)
                    </label>
                    <input
                      type="text"
                      value={productForm.seoTitle || ''}
                      onChange={(e) => setProductForm({ ...productForm, seoTitle: e.target.value })}
                      placeholder={`${productForm.name || 'Product Name'} — Buy Online at Satish Pustak Bhandar`}
                      className="w-full rounded-xl border border-[#E2D9CB] bg-white px-3.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#374151]">
                      SEO Meta Description (140–155 chars recommended •{' '}
                      {(productForm.seoDescription || '').length}/155)
                    </label>
                    <textarea
                      rows={2}
                      value={productForm.seoDescription || ''}
                      onChange={(e) =>
                        setProductForm({ ...productForm, seoDescription: e.target.value })
                      }
                      placeholder="Short keyword-rich summary shown under your product link in Google Search..."
                      className="w-full rounded-xl border border-[#E2D9CB] bg-white px-3.5 py-2 text-xs"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-[#374151]">
                  <input
                    type="checkbox"
                    checked={Boolean(productForm.featured)}
                    onChange={(e) => setProductForm({ ...productForm, featured: e.target.checked })}
                  />
                  Mark as Featured Product
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="rounded-full border border-[#E2D9CB] px-5 py-2 text-sm font-semibold text-[#4B5563]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="rounded-full bg-[#1E3A5F] px-6 py-2 text-sm font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                >
                  {savingProduct ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <Suspense fallback={null}>
        {bulkUploadOpen && (
          <BulkUploadModal
            isOpen={bulkUploadOpen}
            onClose={() => setBulkUploadOpen(false)}
            categories={categories}
            existingProducts={products}
            showToast={showToast}
            onImported={async () => {
              await Promise.all([loadAllAdminData(), onStoreMutated()]);
            }}
          />
        )}
        {scannerOpen && (
          <BarcodeScannerModal
            isOpen={scannerOpen}
            onClose={() => setScannerOpen(false)}
            onUseSuggestion={openNewProductFromBarcode}
            onEditExisting={(prod) => {
              setTab('products');
              openEditProduct(prod);
            }}
            showToast={showToast}
          />
        )}
        {quickAddOpen && (
          <MobileQuickAddModal
            isOpen={quickAddOpen}
            onClose={() => setQuickAddOpen(false)}
            categories={categories}
            showToast={showToast}
            onProductCreated={(createdProduct) => {
              if (createdProduct) {
                setProducts((prev) => [createdProduct, ...prev]);
              }
              onStoreMutated?.();
            }}
          />
        )}
      </Suspense>

      {/* Mobile Bottom Navigation Bar (Thumb-Friendly Shop Manager) */}
      <nav
        aria-label="Mobile admin navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#EAE2D6] bg-white/95 px-2 py-2 shadow-[0_-8px_24px_-8px_rgba(30,58,95,0.18)] backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('products')}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold transition cursor-pointer ${
              tab === 'products' ? 'text-[#1E3A5F]' : 'text-[#8A8175]'
            }`}
          >
            <Package className="h-5 w-5" />
            <span>Products</span>
          </button>

          <button
            type="button"
            onClick={() => setQuickAddOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 rounded-2xl bg-[#D96B27] py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#C15B1D] cursor-pointer"
          >
            <Camera className="h-5 w-5" />
            <span>Quick Add</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold transition cursor-pointer ${
              tab === 'orders' ? 'text-[#1E3A5F]' : 'text-[#8A8175]'
            }`}
          >
            <ShoppingCart className="h-5 w-5" />
            <span>Orders</span>
            {orders.filter((o) => o.status === 'Pending').length > 0 && (
              <span className="absolute right-4 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                {orders.filter((o) => o.status === 'Pending').length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileNavOpen((o) => !o)}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold transition cursor-pointer ${
              mobileNavOpen ? 'text-[#1E3A5F]' : 'text-[#8A8175] hover:text-[#1E3A5F]'
            }`}
          >
            {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            <span>Menu</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
