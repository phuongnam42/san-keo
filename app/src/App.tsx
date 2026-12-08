import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Flame,
  Globe,
  LayoutGrid,
  Link2,
  List,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Moon,
  Package,
  Percent,
  Plus,
  Power,
  Radar,
  RefreshCw,
  ShoppingBag,
  Sun,
  Target,
  Trash2,
  TrendingDown,
  UserPlus,
  Webhook,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getNextFlashSaleSlot, getVietnameseLunarDate } from './lib/lunar';
import { isSupabaseConfigured, supabase, SUPABASE_URL } from './lib/supabase';
import type {
  AlertItem,
  HuntSource,
  PriceHistoryPoint,
  Product,
  RadarKeyword,
  RadarSource,
  SeenDeal,
  UserSettings,
} from './types';

const APP_VERSION = '1.0.3';
const GITHUB_RELEASES_API =
  'https://api.github.com/repos/phuongnam42/san-keo/releases/latest';

type ActiveTab = 'products' | 'radar' | 'deals' | 'sources';
type ViewMode = 'grid' | 'list';
type ThemeMode = 'dark' | 'light';
type SyncState = 'idle' | 'syncing' | 'connected' | 'unconfigured' | 'error';
type AuthMode = 'login' | 'register';

interface ReleaseAsset {
  name: string;
  browser_download_url: string;
}

interface UpdateInfo {
  version: string;
  notes: string;
  downloadUrl: string;
  htmlUrl: string;
}

const DEFAULT_HUNT_SOURCES = [
  {
    name: 'Chợ Tốt - Quét đại trà Hà Nội',
    source_type: 'chotot_auto',
    url: 'https://www.chotot.com',
    min_discount: 0,
    is_active: false,
  },
  {
    name: 'TGDĐ - Flash Sale & Máy đổi trả',
    source_type: 'tgdd_flashsale',
    url: 'https://www.thegioididong.com/flashsale',
    min_discount: 40,
    is_active: true,
  },
  {
    name: 'CellphoneS - Xả kho & Khuyến mãi',
    source_type: 'cellphones_sale',
    url: 'https://cellphones.com.vn/khuyen-mai',
    min_discount: 40,
    is_active: true,
  },
];

const compareVersions = (remote: string, current: string): number => {
  const a = remote.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const b = current.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const isAndroidEnvironment = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  const hasCapAndroid =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() ===
        'android',
    );
  return hasCapAndroid || ua.includes('android');
};

const formatVND = (price: number | null | undefined): string => {
  if (price === null || price === undefined || Number.isNaN(price)) return '—';
  return `${new Intl.NumberFormat('vi-VN').format(price)}₫`;
};

const formatDateTime = (iso: string | null | undefined): string => {
  if (!iso) return 'Chưa quét';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const extractDomain = (rawUrl: string): string => {
  try {
    const normalized = rawUrl.trim().match(/^https?:\/\//i)
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    return new URL(normalized).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
};

const parseScopedDealUrl = (
  rawDealUrl: string,
): { ownerId: string | null; cleanUrl: string } => {
  const match = rawDealUrl.match(
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_(.+)$/i,
  );
  if (match) {
    return { ownerId: match[1], cleanUrl: match[2] };
  }
  return { ownerId: null, cleanUrl: rawDealUrl };
};

const formatDealTitleFallback = (dealUrl: string): string => {
  try {
    const parsed = new URL(dealUrl);
    if (parsed.hostname.includes('chotot.com')) {
      const idMatch = parsed.pathname.match(/(\d+)\.htm/);
      if (idMatch) {
        return `Tin rao Chợ Tốt #${idMatch[1]}`;
      }
    }
    const slug = parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname;
    return decodeURIComponent(slug).replace(/\.(htm|html)$/i, '').replace(/[-_]+/g, ' ');
  } catch {
    return dealUrl;
  }
};

function SiteFavicon({ url, size = 18 }: { url: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const domain = extractDomain(url);

  if (!domain || failed) {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400">
        <Globe className="h-3.5 w-3.5" />
      </span>
    );
  }

  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md border border-zinc-200 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-950">
      <img
        src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`}
        alt={domain}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="h-4 w-4 rounded-sm object-contain"
        loading="lazy"
      />
    </span>
  );
}

export function App() {
  // Real-time Clock & Lunar Date
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const clockParts = useMemo(() => {
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const weekdayNames = [
      'Chủ Nhật',
      'Thứ Hai',
      'Thứ Ba',
      'Thứ Tư',
      'Thứ Năm',
      'Thứ Sáu',
      'Thứ Bảy',
    ];
    const solar = `${weekdayNames[now.getDay()]}, ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    const lunar = getVietnameseLunarDate(now);
    const nextSale = getNextFlashSaleSlot(now);
    return { hh, mm, ss, solar, lunarLabel: lunar.label, nextSale };
  }, [now]);

  // Theme state (default dark)
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('deal_hunter_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('deal_hunter_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Auto-update states
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const checkForUpdates = useCallback(async () => {
    setCheckingUpdate(true);
    try {
      const token = (import.meta.env.VITE_GITHUB_TOKEN as string | undefined)?.trim();
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch(GITHUB_RELEASES_API, { headers });
      if (!res.ok) return;

      const data = (await res.json()) as {
        tag_name?: string;
        body?: string;
        html_url?: string;
        assets?: ReleaseAsset[];
      };

      const rawTag = (data.tag_name ?? '').trim();
      if (!rawTag) return;
      const cleanVersion = rawTag.replace(/^v/i, '');

      if (compareVersions(cleanVersion, APP_VERSION) > 0) {
        const assets = data.assets ?? [];
        const android = isAndroidEnvironment();
        const preferredAsset = android
          ? assets.find((a) => a.name.toLowerCase().endsWith('.apk'))
          : assets.find((a) => a.name.toLowerCase().endsWith('.exe'));

        setUpdateInfo({
          version: cleanVersion,
          notes: (data.body ?? '').trim(),
          downloadUrl:
            preferredAsset?.browser_download_url ||
            data.html_url ||
            'https://github.com/phuongnam42/san-keo/releases',
          htmlUrl:
            data.html_url || 'https://github.com/phuongnam42/san-keo/releases',
        });
      }
    } catch {
      // Bỏ qua êm ái khi repo private (404) hoặc offline
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  useEffect(() => {
    checkForUpdates();
  }, [checkForUpdates]);

  // Auth states
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('products');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem('deal_hunter_view_mode');
    return saved === 'list' ? 'list' : 'grid';
  });
  const [syncState, setSyncState] = useState<SyncState>(
    isSupabaseConfigured ? 'idle' : 'unconfigured',
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  // Data states
  const [huntSources, setHuntSources] = useState<HuntSource[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [alertsByProduct, setAlertsByProduct] = useState<Record<string, AlertItem>>({});
  const [keywords, setKeywords] = useState<RadarKeyword[]>([]);
  const [seenDeals, setSeenDeals] = useState<SeenDeal[]>([]);

  // Webhook Modal states
  const [webhookModalOpen, setWebhookModalOpen] = useState(false);
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState('');
  const [savedWebhookUrl, setSavedWebhookUrl] = useState('');
  const [savingWebhook, setSavingWebhook] = useState(false);

  // Form states - Canh Link
  const [newUrl, setNewUrl] = useState('');
  const [newProductTargetPrice, setNewProductTargetPrice] = useState('');
  const [submittingProduct, setSubmittingProduct] = useState(false);
  const [targetInputs, setTargetInputs] = useState<Record<string, string>>({});
  const [savingTargetId, setSavingTargetId] = useState<string | null>(null);

  // Form states - Radar Từ Khóa
  const [newKeyword, setNewKeyword] = useState('');
  const [newMaxPrice, setNewMaxPrice] = useState('');
  const [newSource, setNewSource] = useState<RadarSource>('chotot');
  const [submittingKeyword, setSubmittingKeyword] = useState(false);

  // Form states - Nguồn Săn
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceMinDiscount, setSourceMinDiscount] = useState('40');
  const [submittingSource, setSubmittingSource] = useState(false);

  // Price History Modal states
  const [chartProduct, setChartProduct] = useState<Product | null>(null);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryPoint[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const detectedDomain = useMemo(() => extractDomain(newUrl), [newUrl]);
  const currentUserId = session?.user?.id ?? null;
  const seedingLockRef = useRef<Set<string>>(new Set());

  const seedDefaultHuntSources = useCallback(async (userId: string) => {
    if (!supabase) return [];
    const seedKey = `seeded_sources_${userId}`;
    if (seedingLockRef.current.has(userId) || localStorage.getItem(seedKey)) {
      return [];
    }

    seedingLockRef.current.add(userId);
    try {
      const { count, error: countError } = await supabase
        .from('hunt_sources')
        .select('id', { count: 'exact', head: true });

      if (countError || (count !== null && count > 0)) {
        if (!countError && count && count > 0) {
          localStorage.setItem(seedKey, '1');
        }
        return [];
      }

      const payload = DEFAULT_HUNT_SOURCES.map((item) => ({
        ...item,
        user_id: userId,
      }));
      const { data, error } = await supabase
        .from('hunt_sources')
        .insert(payload)
        .select();

      if (!error) {
        localStorage.setItem(seedKey, '1');
        return (data ?? []) as HuntSource[];
      }
      return [];
    } finally {
      seedingLockRef.current.delete(userId);
    }
  }, []);

  useEffect(() => {
    if (!supabase || !isSupabaseConfigured) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setAuthLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthLoading(false);
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const fetchAllData = useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
      setSyncState('unconfigured');
      return;
    }
    if (!currentUserId) return;

    setSyncState('syncing');
    setErrorMsg(null);

    try {
      const [sourcesRes, productsRes, alertsRes, keywordsRes, dealsRes, settingsRes] =
        await Promise.all([
          supabase
            .from('hunt_sources')
            .select('*')
            .order('created_at', { ascending: true }),
          supabase
            .from('products')
            .select('*')
            .order('created_at', { ascending: false }),
          supabase
            .from('alerts')
            .select('*')
            .order('created_at', { ascending: false }),
          supabase
            .from('radar_keywords')
            .select('*')
            .order('created_at', { ascending: false }),
          supabase
            .from('seen_deals')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(120),
          supabase
            .from('user_settings')
            .select('*')
            .eq('user_id', currentUserId)
            .maybeSingle(),
        ]);

      if (sourcesRes.error) throw sourcesRes.error;
      if (productsRes.error) throw productsRes.error;
      if (alertsRes.error) throw alertsRes.error;
      if (keywordsRes.error) throw keywordsRes.error;
      if (dealsRes.error) throw dealsRes.error;

      let sourceList = (sourcesRes.data ?? []) as HuntSource[];
      if (sourceList.length === 0) {
        const seeded = await seedDefaultHuntSources(currentUserId);
        if (seeded.length > 0) {
          sourceList = seeded;
        }
      }

      const productList = (productsRes.data ?? []) as Product[];
      const alertList = (alertsRes.data ?? []) as AlertItem[];
      const keywordList = (keywordsRes.data ?? []) as RadarKeyword[];
      const dealList = ((dealsRes.data ?? []) as SeenDeal[]).filter((d) => {
        const { ownerId } = parseScopedDealUrl(d.deal_url);
        return ownerId === null || ownerId === currentUserId;
      });

      const alertMap: Record<string, AlertItem> = {};
      const inputMap: Record<string, string> = {};
      for (const alert of alertList) {
        if (!alertMap[alert.product_id]) {
          alertMap[alert.product_id] = alert;
          inputMap[alert.product_id] = String(alert.target_price);
        }
      }

      const settings = settingsRes.data as UserSettings | null;
      const webhookVal = settings?.discord_webhook_url ?? '';
      setDiscordWebhookUrl(webhookVal);
      setSavedWebhookUrl(webhookVal);

      setHuntSources(sourceList);
      setProducts(productList);
      setAlertsByProduct(alertMap);
      setTargetInputs(inputMap);
      setKeywords(keywordList);
      setSeenDeals(dealList);
      setSyncState('connected');
      setLastSyncedAt(new Date());
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Không thể kết nối tới Supabase';
      setErrorMsg(message);
      setSyncState('error');
    }
  }, [currentUserId, seedDefaultHuntSources]);

  useEffect(() => {
    if (currentUserId) {
      fetchAllData();
    } else {
      setHuntSources([]);
      setProducts([]);
      setAlertsByProduct({});
      setKeywords([]);
      setSeenDeals([]);
      setDiscordWebhookUrl('');
      setSavedWebhookUrl('');
    }
  }, [currentUserId, fetchAllData]);

  // Auth handlers
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;

    setAuthSubmitting(true);
    setAuthError(null);
    setAuthMessage(null);

    try {
      if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: authEmail.trim(),
          password: authPassword,
        });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: authEmail.trim(),
          password: authPassword,
        });
        if (error) throw error;

        if (data.user && data.session) {
          await seedDefaultHuntSources(data.user.id);
        } else {
          setAuthMessage(
            'Đăng ký thành công! Vui lòng kiểm tra hộp thư nếu hệ thống yêu cầu xác thực email.',
          );
          setAuthMode('login');
        }
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Đăng nhập / Đăng ký thất bại',
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
  };

  // Save personal Discord Webhook
  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !currentUserId) return;

    setSavingWebhook(true);
    setErrorMsg(null);
    try {
      const cleaned = discordWebhookUrl.trim() || null;
      const { error } = await supabase.from('user_settings').upsert(
        {
          user_id: currentUserId,
          discord_webhook_url: cleaned,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );

      if (error) throw error;
      setSavedWebhookUrl(cleaned ?? '');
      setWebhookModalOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể lưu Webhook Discord',
      );
    } finally {
      setSavingWebhook(false);
    }
  };

  // Hunt Sources
  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !currentUserId || !sourceName.trim() || !sourceUrl.trim()) return;

    const normalizedUrl = sourceUrl.trim().match(/^https?:\/\//i)
      ? sourceUrl.trim()
      : `https://${sourceUrl.trim()}`;
    const minDiscount = Math.min(
      99,
      Math.max(1, Number(sourceMinDiscount) || 40),
    );

    setSubmittingSource(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from('hunt_sources')
        .insert({
          user_id: currentUserId,
          name: sourceName.trim(),
          url: normalizedUrl,
          source_type: 'custom_web',
          min_discount: minDiscount,
          is_active: true,
        })
        .select()
        .single();

      if (error) throw error;
      if (data) {
        setHuntSources((prev) => [...prev, data as HuntSource]);
      }
      setSourceName('');
      setSourceUrl('');
      setSourceMinDiscount('40');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Lỗi khi thêm nguồn web săn kèo',
      );
    } finally {
      setSubmittingSource(false);
    }
  };

  const handleToggleHuntSource = async (src: HuntSource) => {
    if (!supabase) return;
    const nextState = !src.is_active;
    setHuntSources((prev) =>
      prev.map((s) => (s.id === src.id ? { ...s, is_active: nextState } : s)),
    );

    const { error } = await supabase
      .from('hunt_sources')
      .update({ is_active: nextState })
      .eq('id', src.id);

    if (error) {
      setHuntSources((prev) =>
        prev.map((s) =>
          s.id === src.id ? { ...s, is_active: src.is_active } : s,
        ),
      );
      setErrorMsg(error.message);
    }
  };

  const handleDeleteHuntSource = async (id: string) => {
    if (!supabase) return;
    const prevSources = huntSources;
    setHuntSources((prev) => prev.filter((s) => s.id !== id));

    const { error } = await supabase.from('hunt_sources').delete().eq('id', id);
    if (error) {
      setHuntSources(prevSources);
      setErrorMsg(error.message);
    }
  };

  // Canh Link (products + alerts)
  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !currentUserId || !newUrl.trim()) return;

    const normalizedUrl = newUrl.trim().match(/^https?:\/\//i)
      ? newUrl.trim()
      : `https://${newUrl.trim()}`;
    const domain = extractDomain(normalizedUrl) || 'unknown';
    const cleanTarget = newProductTargetPrice.replace(/[^\d]/g, '');
    const numericTarget = cleanTarget ? Number(cleanTarget) : 0;

    setSubmittingProduct(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from('products')
        .insert({
          user_id: currentUserId,
          url: normalizedUrl,
          source: domain,
          title: 'Đang chờ quét giá...',
          is_active: true,
        })
        .select()
        .single();

      if (error) throw error;
      if (data) {
        const addedProduct = data as Product;
        setProducts((prev) => [addedProduct, ...prev]);

        if (numericTarget > 0) {
          const { data: alertData, error: alertErr } = await supabase
            .from('alerts')
            .insert({
              user_id: currentUserId,
              product_id: addedProduct.id,
              target_price: numericTarget,
              is_triggered: false,
            })
            .select()
            .single();

          if (alertErr) throw alertErr;
          if (alertData) {
            setAlertsByProduct((prev) => ({
              ...prev,
              [addedProduct.id]: alertData as AlertItem,
            }));
            setTargetInputs((prev) => ({
              ...prev,
              [addedProduct.id]: String(numericTarget),
            }));
          }
        }
      }
      setNewUrl('');
      setNewProductTargetPrice('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Lỗi khi thêm link sản phẩm',
      );
    } finally {
      setSubmittingProduct(false);
    }
  };

  const handleToggleProduct = async (product: Product) => {
    if (!supabase) return;
    const nextState = !product.is_active;
    setProducts((prev) =>
      prev.map((p) => (p.id === product.id ? { ...p, is_active: nextState } : p)),
    );

    const { error } = await supabase
      .from('products')
      .update({ is_active: nextState })
      .eq('id', product.id);

    if (error) {
      setProducts((prev) =>
        prev.map((p) =>
          p.id === product.id ? { ...p, is_active: product.is_active } : p,
        ),
      );
      setErrorMsg(error.message);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    if (!supabase) return;
    const prevProducts = products;
    setProducts((prev) => prev.filter((p) => p.id !== productId));

    const { error } = await supabase.from('products').delete().eq('id', productId);
    if (error) {
      setProducts(prevProducts);
      setErrorMsg(error.message);
    }
  };

  const handleSaveTargetPrice = async (productId: string) => {
    if (!supabase || !currentUserId) return;
    const raw = (targetInputs[productId] ?? '').replace(/[^\d]/g, '');
    const numericTarget = Number(raw);
    if (!raw || Number.isNaN(numericTarget) || numericTarget <= 0) {
      setErrorMsg('Vui lòng nhập mức giá mục tiêu hợp lệ (> 0)');
      return;
    }

    setSavingTargetId(productId);
    setErrorMsg(null);
    try {
      const existing = alertsByProduct[productId];
      if (existing) {
        const { data, error } = await supabase
          .from('alerts')
          .update({
            target_price: numericTarget,
            is_triggered: false,
          })
          .eq('id', existing.id)
          .select()
          .single();

        if (error) throw error;
        if (data) {
          setAlertsByProduct((prev) => ({
            ...prev,
            [productId]: data as AlertItem,
          }));
        }
      } else {
        const { data, error } = await supabase
          .from('alerts')
          .insert({
            user_id: currentUserId,
            product_id: productId,
            target_price: numericTarget,
            is_triggered: false,
          })
          .select()
          .single();

        if (error) throw error;
        if (data) {
          setAlertsByProduct((prev) => ({
            ...prev,
            [productId]: data as AlertItem,
          }));
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Lỗi khi lưu mức giá mục tiêu',
      );
    } finally {
      setSavingTargetId(null);
    }
  };

  const handleRemoveTargetPrice = async (productId: string) => {
    if (!supabase) return;
    const existing = alertsByProduct[productId];
    if (!existing) return;

    setSavingTargetId(productId);
    try {
      const { error } = await supabase
        .from('alerts')
        .delete()
        .eq('id', existing.id);
      if (error) throw error;

      setAlertsByProduct((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
      setTargetInputs((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi xóa mục tiêu');
    } finally {
      setSavingTargetId(null);
    }
  };

  const openPriceHistory = async (product: Product) => {
    setChartProduct(product);
    setPriceHistory([]);
    if (!supabase) return;

    setLoadingHistory(true);
    try {
      const { data, error } = await supabase
        .from('price_history')
        .select('*')
        .eq('product_id', product.id)
        .order('recorded_at', { ascending: true });

      if (error) throw error;
      setPriceHistory((data ?? []) as PriceHistoryPoint[]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể tải lịch sử giá',
      );
    } finally {
      setLoadingHistory(false);
    }
  };

  // Radar Keywords
  const handleAddKeyword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !currentUserId || !newKeyword.trim()) return;

    const cleanMax = newMaxPrice.replace(/[^\d]/g, '');
    const parsedMax = cleanMax ? Number(cleanMax) : null;

    setSubmittingKeyword(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from('radar_keywords')
        .insert({
          user_id: currentUserId,
          keyword: newKeyword.trim(),
          max_price: parsedMax,
          source: newSource,
          is_active: true,
        })
        .select()
        .single();

      if (error) throw error;
      if (data) {
        setKeywords((prev) => [data as RadarKeyword, ...prev]);
      }
      setNewKeyword('');
      setNewMaxPrice('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Lỗi khi thêm từ khóa Radar',
      );
    } finally {
      setSubmittingKeyword(false);
    }
  };

  const handleToggleKeyword = async (kw: RadarKeyword) => {
    if (!supabase) return;
    const nextState = !kw.is_active;
    setKeywords((prev) =>
      prev.map((k) => (k.id === kw.id ? { ...k, is_active: nextState } : k)),
    );

    const { error } = await supabase
      .from('radar_keywords')
      .update({ is_active: nextState })
      .eq('id', kw.id);

    if (error) {
      setKeywords((prev) =>
        prev.map((k) =>
          k.id === kw.id ? { ...k, is_active: kw.is_active } : k,
        ),
      );
      setErrorMsg(error.message);
    }
  };

  const handleDeleteKeyword = async (id: string) => {
    if (!supabase) return;
    const prevKeywords = keywords;
    setKeywords((prev) => prev.filter((k) => k.id !== id));

    const { error } = await supabase.from('radar_keywords').delete().eq('id', id);
    if (error) {
      setKeywords(prevKeywords);
      setErrorMsg(error.message);
    }
  };

  // Seen Deals delete / clear all
  const handleDeleteSeenDeal = async (dealUrl: string) => {
    if (!supabase) return;
    const prevDeals = seenDeals;
    setSeenDeals((prev) => prev.filter((d) => d.deal_url !== dealUrl));

    const { error } = await supabase
      .from('seen_deals')
      .delete()
      .eq('deal_url', dealUrl);
    if (error) {
      setSeenDeals(prevDeals);
      setErrorMsg(error.message);
    }
  };

  const handleClearAllSeenDeals = async () => {
    if (!supabase || seenDeals.length === 0) return;
    const prevDeals = seenDeals;
    const urls = seenDeals.map((d) => d.deal_url);
    setSeenDeals([]);

    const { error } = await supabase
      .from('seen_deals')
      .delete()
      .in('deal_url', urls);
    if (error) {
      setSeenDeals(prevDeals);
      setErrorMsg(error.message);
    }
  };

  const handleChangeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    localStorage.setItem('deal_hunter_view_mode', mode);
  };

  const activeSourcesCount = huntSources.filter((s) => s.is_active).length;
  const activeProductsCount = products.filter((p) => p.is_active).length;
  const activeKeywordsCount = keywords.filter((k) => k.is_active).length;

  const chartData = useMemo(
    () =>
      priceHistory.map((pt) => ({
        ...pt,
        label: new Date(pt.recorded_at).toLocaleString('vi-VN', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }),
      })),
    [priceHistory],
  );

  // Loading Splash
  if (authLoading) {
    return (
      <div className="bg-command-grid flex min-h-screen items-center justify-center text-zinc-900 dark:text-zinc-100">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-7 w-7 animate-spin text-amber-600 dark:text-amber-500" />
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            Đang kiểm tra phiên đăng nhập...
          </p>
        </div>
      </div>
    );
  }

  // Auth Screen
  if (!session) {
    return (
      <div className="bg-command-grid relative flex min-h-screen items-center justify-center p-4 text-zinc-900 dark:text-zinc-100">
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối'}
          className="absolute top-4 right-4 rounded-xl border border-zinc-300 bg-white/85 p-2.5 text-zinc-700 shadow-sm backdrop-blur-xl transition hover:border-amber-500 dark:border-zinc-800 dark:bg-zinc-900/85 dark:text-zinc-200"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
        </button>

        <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white/90 p-6 shadow-lg backdrop-blur-xl dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/80 dark:shadow-2xl dark:shadow-black/70 sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <img
              src="./app-icon.png"
              alt="Deal Hunter"
              className="mb-3 h-14 w-14 rounded-2xl border border-zinc-200 shadow-sm dark:border-zinc-800"
            />
            <h1 className="text-xl font-bold tracking-wider text-zinc-900 dark:text-zinc-100">
              DEAL HUNTER
            </h1>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
              Command Center • v{APP_VERSION}
            </p>
          </div>

          {!isSupabaseConfigured && (
            <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
              Chưa cấu hình <code>VITE_SUPABASE_ANON_KEY</code> trong <code>.env</code>.
            </div>
          )}

          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-950">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                authMode === 'login'
                  ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              <LogIn className="h-3.5 w-3.5 text-amber-600 dark:text-amber-500" />
              <span>Đăng nhập</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                authMode === 'register'
                  ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5 text-amber-600 dark:text-amber-500" />
              <span>Tạo tài khoản</span>
            </button>
          </div>

          {authError && (
            <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {authError}
            </div>
          )}

          {authMessage && (
            <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              {authMessage}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-zinc-300 bg-zinc-50 py-2.5 pr-4 pl-10 text-sm text-zinc-900 placeholder-zinc-400 outline-none transition focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                  className="w-full rounded-xl border border-zinc-300 bg-zinc-50 py-2.5 pr-4 pl-10 text-sm text-zinc-900 placeholder-zinc-400 outline-none transition focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={authSubmitting || !isSupabaseConfigured}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {authSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : authMode === 'login' ? (
                <LogIn className="h-4 w-4" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              <span>{authMode === 'login' ? 'Đăng nhập' : 'Đăng ký tài khoản'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navItems: {
    id: ActiveTab;
    label: string;
    count: string | number;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'products',
      label: 'Canh Link',
      count: products.length,
      icon: <Link2 className="h-4 w-4" />,
    },
    {
      id: 'radar',
      label: 'Radar Từ Khóa',
      count: keywords.length,
      icon: <Radar className="h-4 w-4" />,
    },
    {
      id: 'deals',
      label: 'Kèo Quỷ',
      count: seenDeals.length,
      icon: <Flame className="h-4 w-4" />,
    },
    {
      id: 'sources',
      label: 'Nguồn Săn',
      count: `${activeSourcesCount}/${huntSources.length}`,
      icon: <Power className="h-4 w-4" />,
    },
  ];

  return (
    <div className="bg-command-grid min-h-screen text-zinc-900 transition-colors dark:text-zinc-100">
      <div className="mx-auto flex max-w-[1600px] flex-col lg:flex-row">
        {/* LEFT FROSTED SIDEBAR (~268px fixed on desktop) */}
        <aside className="flex w-full flex-col justify-between border-b border-zinc-200 bg-white/80 p-4 backdrop-blur-xl dark:border-r dark:border-b-0 dark:border-zinc-800 dark:bg-zinc-900/75 lg:sticky lg:top-0 lg:h-screen lg:w-[268px] lg:shrink-0">
          <div className="space-y-4">
            {/* Top: Logo + Radar Ping Status */}
            <div className="flex items-center justify-between gap-2.5 px-1">
              <div className="flex items-center gap-2.5">
                <img
                  src="./app-icon.png"
                  alt="Deal Hunter"
                  className="h-10 w-10 rounded-xl border border-zinc-200 shadow-sm dark:border-zinc-700"
                />
                <div>
                  <h1 className="text-sm font-bold tracking-wider text-zinc-900 dark:text-zinc-100">
                    DEAL HUNTER
                  </h1>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                    </span>
                    <span>Bot Active 24/7</span>
                  </div>
                </div>
              </div>

              <span
                title={syncState === 'connected' ? 'Đã đồng bộ' : 'Trạng thái đồng bộ'}
                className={`h-2.5 w-2.5 rounded-full ${
                  syncState === 'connected'
                    ? 'bg-emerald-500 shadow-[0_0_8px_#10b981]'
                    : syncState === 'syncing'
                      ? 'animate-pulse bg-amber-500'
                      : 'bg-rose-500'
                }`}
              />
            </div>

            {/* Real-Time Clock & Vietnamese Lunar Calendar Card */}
            <div className="rounded-xl border border-zinc-200 bg-zinc-100/90 p-3 dark:border-zinc-800/80 dark:border-t-white/10 dark:bg-zinc-950/60">
              <div className="flex items-baseline justify-between">
                <div className="font-mono text-2xl font-bold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
                  {clockParts.hh}:{clockParts.mm}
                  <span className="text-amber-600 dark:text-amber-500">
                    :{clockParts.ss}
                  </span>
                </div>
                <Calendar className="h-4 w-4 text-zinc-400 dark:text-zinc-500" />
              </div>

              <div className="mt-1.5 space-y-1 text-[11px]">
                <p className="font-medium text-zinc-700 dark:text-zinc-300">
                  {clockParts.solar}
                </p>
                <p className="text-zinc-600 dark:text-zinc-400">
                  {clockParts.lunarLabel}
                </p>
              </div>

              <div className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                <Clock className="h-3 w-3 shrink-0" />
                <span className="truncate">{clockParts.nextSale}</span>
              </div>
            </div>

            {/* Vertical Navigation */}
            <nav className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`group relative flex items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition sm:text-sm ${
                      isActive
                        ? 'bg-amber-500/10 text-zinc-900 dark:bg-zinc-800/90 dark:text-white'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800/50 dark:hover:text-white'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute top-2 bottom-2 left-0 w-1 rounded-r-full bg-amber-500" />
                    )}
                    <span className="flex items-center gap-2.5 pl-1">
                      <span
                        className={
                          isActive
                            ? 'text-amber-600 dark:text-amber-500'
                            : 'text-zinc-400 group-hover:text-zinc-700 dark:text-zinc-400 dark:group-hover:text-zinc-200'
                        }
                      >
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] tabular-nums ${
                        isActive
                          ? 'bg-amber-500/20 text-amber-700 dark:text-amber-400'
                          : 'bg-zinc-200/80 text-zinc-700 dark:bg-zinc-950 dark:text-zinc-300'
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom Sidebar: Account + Webhook + Theme + Version + Logout */}
          <div className="mt-4 space-y-2.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-300">
              <Mail className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-500" />
              <span className="truncate">{session.user.email}</span>
            </div>

            <button
              type="button"
              onClick={() => setWebhookModalOpen(true)}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition ${
                savedWebhookUrl
                  ? 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-amber-500 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-200 dark:hover:border-amber-500/50'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-400'
              }`}
            >
              <span className="flex items-center gap-2">
                <Webhook className="h-3.5 w-3.5" />
                <span>{savedWebhookUrl ? 'Webhook Discord' : 'Cài đặt Webhook'}</span>
              </span>
              <span
                className={`h-2 w-2 rounded-full ${
                  savedWebhookUrl ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleTheme}
                title={theme === 'dark' ? 'Giao diện Sáng' : 'Giao diện Tối'}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 py-2 text-xs font-medium text-zinc-700 transition hover:border-amber-500 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-200"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    <span>Sáng</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-zinc-700" />
                    <span>Tối</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={checkForUpdates}
                disabled={checkingUpdate}
                title="Kiểm tra cập nhật"
                className="rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-2 font-mono text-[11px] text-zinc-600 transition hover:border-amber-500 hover:text-amber-600 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-300 dark:hover:text-amber-400"
              >
                {checkingUpdate ? '...' : `v${APP_VERSION}`}
              </button>

              <button
                type="button"
                onClick={handleSignOut}
                title="Đăng xuất"
                className="rounded-xl border border-zinc-200 bg-zinc-50 p-2 text-zinc-600 transition hover:border-rose-500/40 hover:text-rose-600 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-300 dark:hover:text-rose-400"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </aside>

        {/* RIGHT MAIN WORKSPACE */}
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-7">
          {/* Auto-Update Banner */}
          {updateInfo && (
            <div className="mb-5 flex flex-col justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 backdrop-blur-xl sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-700 dark:text-amber-400">
                  <Download className="h-4 w-4 shrink-0" />
                  <span>Đã có phiên bản mới (v{updateInfo.version})!</span>
                </div>
                {updateInfo.notes && (
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-700 dark:text-zinc-300">
                    {updateInfo.notes}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.open(updateInfo.downloadUrl, '_blank', 'noopener,noreferrer')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Tải &amp; Cập nhật ngay</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUpdateInfo(null)}
                  className="rounded-lg p-1.5 text-zinc-600 hover:bg-black/5 dark:text-zinc-300 dark:hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Unconfigured / Error Banners */}
          {!isSupabaseConfigured && (
            <div className="mb-5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300">
              Chưa cấu hình <code>VITE_SUPABASE_ANON_KEY</code> trong <code>.env</code> ({SUPABASE_URL}).
            </div>
          )}

          {errorMsg && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="rounded-lg p-1 hover:bg-rose-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* KPI OVERVIEW (4 cards) + Workspace Toolbar */}
          <div className="mb-6 space-y-3">
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <div className="flex items-center gap-3.5 rounded-2xl border border-zinc-200 bg-white/85 p-3.5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  <Link2 className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Link đang canh
                  </p>
                  <p className="text-lg font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {activeProductsCount}
                    <span className="ml-1 text-xs font-normal text-zinc-400">
                      /{products.length}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3.5 rounded-2xl border border-zinc-200 bg-white/85 p-3.5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Radar className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Từ khóa Radar bật
                  </p>
                  <p className="text-lg font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {activeKeywordsCount}
                    <span className="ml-1 text-xs font-normal text-zinc-400">
                      /{keywords.length}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3.5 rounded-2xl border border-zinc-200 bg-white/85 p-3.5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  <Flame className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Kèo săn được
                  </p>
                  <p className="text-lg font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {seenDeals.length}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3.5 rounded-2xl border border-zinc-200 bg-white/85 p-3.5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Power className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Nguồn hoạt động
                  </p>
                  <p className="text-lg font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {activeSourcesCount}
                    <span className="ml-1 text-xs font-normal text-zinc-400">
                      /{huntSources.length}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            {/* Workspace Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                  {navItems.find((n) => n.id === activeTab)?.label}
                </h2>
                {lastSyncedAt && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white/75 px-2 py-0.5 text-[11px] tabular-nums text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/75 dark:text-zinc-400">
                    <Clock className="h-3 w-3" />
                    {lastSyncedAt.toLocaleTimeString('vi-VN')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={fetchAllData}
                  disabled={syncState === 'syncing'}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white/85 px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-sm backdrop-blur-xl transition hover:border-zinc-300 hover:text-zinc-900 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:text-white"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncState === 'syncing' ? 'animate-spin text-amber-500' : ''}`}
                  />
                  <span>Làm mới</span>
                </button>

                <div className="inline-flex items-center rounded-xl border border-zinc-200 bg-white/85 p-0.5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-900/80">
                  <button
                    type="button"
                    onClick={() => handleChangeViewMode('grid')}
                    title="Hiển thị dạng Lưới (Grid)"
                    className={`rounded-lg p-1.5 transition ${
                      viewMode === 'grid'
                        ? 'bg-zinc-100 text-amber-600 dark:bg-zinc-800 dark:text-amber-400'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeViewMode('list')}
                    title="Hiển thị dạng Dòng (List)"
                    className={`rounded-lg p-1.5 transition ${
                      viewMode === 'list'
                        ? 'bg-zinc-100 text-amber-600 dark:bg-zinc-800 dark:text-amber-400'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* TAB 1: CANH LINK */}
          {activeTab === 'products' && (
            <div className="space-y-5">
              <form
                onSubmit={handleAddProduct}
                className="grid grid-cols-1 gap-3 rounded-2xl border border-zinc-200 bg-white/85 p-3.5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75 sm:grid-cols-12"
              >
                <div className="relative sm:col-span-7">
                  <Link2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
                  <input
                    type="url"
                    required
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="Dán URL sản phẩm (TGDĐ, ĐMX, CellphoneS, FPT, Nshop...)"
                    className="w-full rounded-xl border border-zinc-300 bg-zinc-50 py-2.5 pr-28 pl-10 text-sm text-zinc-900 placeholder-zinc-400 outline-none transition focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
                  />
                  {detectedDomain && (
                    <span className="absolute top-1/2 right-2.5 inline-flex -translate-y-1/2 items-center gap-1 rounded-md border border-zinc-300 bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                      <Globe className="h-3 w-3 text-amber-600 dark:text-amber-500" />
                      {detectedDomain}
                    </span>
                  )}
                </div>

                <div className="relative sm:col-span-3">
                  <Target className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    value={newProductTargetPrice}
                    onChange={(e) => setNewProductTargetPrice(e.target.value)}
                    placeholder="Giá mục tiêu (tùy chọn)"
                    className="w-full rounded-xl border border-zinc-300 bg-zinc-50 py-2.5 pr-3 pl-10 text-sm tabular-nums text-zinc-900 placeholder-zinc-400 outline-none transition focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingProduct || !isSupabaseConfigured}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white sm:col-span-2"
                >
                  {submittingProduct ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  <span>Canh Link</span>
                </button>
              </form>

              {products.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200 bg-white/85 p-12 text-center shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-900/75">
                  <Package className="mx-auto mb-3 h-9 w-9 text-zinc-400 dark:text-zinc-600" />
                  <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
                    Chưa có sản phẩm nào trong danh sách canh giá
                  </p>
                </div>
              ) : viewMode === 'list' ? (
                <div className="flex flex-col gap-2.5">
                  {products.map((product) => {
                    const isAtBottom =
                      product.current_price !== null &&
                      product.lowest_price !== null &&
                      product.current_price <= product.lowest_price;
                    const alert = alertsByProduct[product.id];
                    const domainLabel =
                      product.source || extractDomain(product.url) || 'unknown';

                    return (
                      <div
                        key={product.id}
                        className={`relative flex flex-col gap-3 overflow-hidden rounded-xl border bg-white/85 p-3.5 shadow-sm backdrop-blur-xl transition dark:border-t-white/10 dark:bg-zinc-900/75 lg:flex-row lg:items-center lg:justify-between ${
                          product.is_active
                            ? 'border-zinc-200 dark:border-zinc-800'
                            : 'border-zinc-200/70 opacity-70 dark:border-zinc-800/70'
                        }`}
                      >
                        <span
                          className={`absolute top-0 bottom-0 left-0 w-1 ${
                            product.is_active ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-700'
                          }`}
                        />
                        <div className="flex min-w-0 flex-1 items-center gap-3 pl-1.5">
                          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
                            {product.image_url ? (
                              <img
                                src={product.image_url}
                                alt={product.title || 'Sản phẩm'}
                                className="h-full w-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-zinc-400 dark:text-zinc-600">
                                <Package className="h-5 w-5" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
                              <SiteFavicon url={product.url} />
                              <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                                {domainLabel}
                              </span>
                              {isAtBottom && (
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  ĐÁY LỊCH SỬ
                                </span>
                              )}
                              <span className="text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                                {formatDateTime(product.last_checked_at)}
                              </span>
                            </div>
                            <h3
                              className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100"
                              title={product.title || product.url}
                            >
                              {product.title || 'Đang chờ quét giá...'}
                            </h3>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 pl-1.5 lg:shrink-0">
                          <div className="flex items-center gap-3 text-xs tabular-nums">
                            <span className="text-zinc-600 dark:text-zinc-300">
                              Hiện tại:{' '}
                              <strong className="text-amber-600 dark:text-amber-400">
                                {formatVND(product.current_price)}
                              </strong>
                            </span>
                            <span className="text-zinc-600 dark:text-zinc-400">
                              Đáy:{' '}
                              <strong className="text-emerald-600 dark:text-emerald-400">
                                {formatVND(product.lowest_price)}
                              </strong>
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={1000}
                              step={1000}
                              value={targetInputs[product.id] ?? ''}
                              onChange={(e) =>
                                setTargetInputs((prev) => ({
                                  ...prev,
                                  [product.id]: e.target.value,
                                }))
                              }
                              placeholder="Mục tiêu"
                              className="w-24 rounded-lg border border-zinc-300 bg-zinc-50 px-2 py-1 text-xs tabular-nums text-zinc-900 placeholder-zinc-400 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveTargetPrice(product.id)}
                              disabled={
                                savingTargetId === product.id || !isSupabaseConfigured
                              }
                              className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                            >
                              Lưu
                            </button>
                            {alert && (
                              <button
                                type="button"
                                onClick={() => handleRemoveTargetPrice(product.id)}
                                className="rounded-lg border border-zinc-200 bg-zinc-50 p-1 text-zinc-500 hover:text-rose-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleProduct(product)}
                              className={`rounded-lg border px-2 py-1 text-xs font-medium transition ${
                                product.is_active
                                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                  : 'border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950'
                              }`}
                            >
                              {product.is_active ? 'Bật' : 'Tắt'}
                            </button>
                            <button
                              type="button"
                              onClick={() => openPriceHistory(product)}
                              className="rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 text-amber-600 hover:border-amber-500/40 dark:border-zinc-800 dark:bg-zinc-950 dark:text-amber-400"
                            >
                              <Activity className="h-3.5 w-3.5" />
                            </button>
                            <a
                              href={product.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 text-zinc-600 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:text-white"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(product.id)}
                              className="rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 text-zinc-500 hover:border-red-500/40 hover:text-red-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {products.map((product) => {
                    const isAtBottom =
                      product.current_price !== null &&
                      product.lowest_price !== null &&
                      product.current_price <= product.lowest_price;
                    const alert = alertsByProduct[product.id];
                    const domainLabel =
                      product.source || extractDomain(product.url) || 'unknown';

                    return (
                      <div
                        key={product.id}
                        className={`relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border bg-white/85 p-4 pl-5 shadow-sm backdrop-blur-xl transition dark:border-t-white/10 dark:bg-zinc-900/75 ${
                          product.is_active
                            ? isAtBottom
                              ? 'border-emerald-500/50'
                              : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                            : 'border-zinc-200/70 opacity-70 dark:border-zinc-800/70'
                        }`}
                      >
                        <span
                          className={`absolute top-0 bottom-0 left-0 w-1 ${
                            product.is_active ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-700'
                          }`}
                        />

                        <div>
                          <div className="flex gap-3.5">
                            <div className="h-18 w-18 shrink-0 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
                              {product.image_url ? (
                                <img
                                  src={product.image_url}
                                  alt={product.title || 'Sản phẩm'}
                                  className="h-full w-full object-cover"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-zinc-400 dark:text-zinc-600">
                                  <Package className="h-6 w-6" />
                                </div>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                <SiteFavicon url={product.url} />
                                <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                                  {domainLabel}
                                </span>

                                {isAtBottom && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                    <Flame className="h-3 w-3" />
                                    ĐÁY LỊCH SỬ
                                  </span>
                                )}
                              </div>

                              <h3
                                className="line-clamp-2 text-sm font-semibold leading-snug text-zinc-900 dark:text-zinc-100"
                                title={product.title || product.url}
                              >
                                {product.title || 'Đang chờ quét giá...'}
                              </h3>
                            </div>
                          </div>

                          <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-zinc-200 bg-zinc-50/90 p-3 dark:border-zinc-800 dark:bg-zinc-950/70">
                            <div>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Hiện tại</p>
                              <p className="mt-0.5 text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
                                {formatVND(product.current_price)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Giá đáy</p>
                              <p className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                                {formatVND(product.lowest_price)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Giá đỉnh</p>
                              <p className="mt-0.5 text-sm font-semibold tabular-nums text-zinc-700 dark:text-zinc-300">
                                {formatVND(product.highest_price)}
                              </p>
                            </div>
                          </div>

                          <div className="mt-3 rounded-xl border border-zinc-200 bg-zinc-50/90 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                            <div className="mb-2 flex items-center justify-between text-xs">
                              <span className="inline-flex items-center gap-1.5 font-medium text-zinc-600 dark:text-zinc-300">
                                <Target className="h-3.5 w-3.5 text-amber-600 dark:text-amber-500" />
                                Giá mục tiêu
                              </span>
                              {alert && (
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                    alert.is_triggered
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                                  }`}
                                >
                                  {alert.is_triggered ? (
                                    <>
                                      <CheckCircle2 className="h-3 w-3" />
                                      Đã chạm ngưỡng
                                    </>
                                  ) : (
                                    <>
                                      <Bell className="h-3 w-3" />
                                      {formatVND(alert.target_price)}
                                    </>
                                  )}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={1000}
                                step={1000}
                                value={targetInputs[product.id] ?? ''}
                                onChange={(e) =>
                                  setTargetInputs((prev) => ({
                                    ...prev,
                                    [product.id]: e.target.value,
                                  }))
                                }
                                placeholder="VD: 550000"
                                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs tabular-nums text-zinc-900 placeholder-zinc-400 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder-zinc-500"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveTargetPrice(product.id)}
                                disabled={
                                  savingTargetId === product.id || !isSupabaseConfigured
                                }
                                className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
                              >
                                {savingTargetId === product.id ? '...' : 'Lưu'}
                              </button>
                              {alert && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveTargetPrice(product.id)}
                                  disabled={savingTargetId === product.id}
                                  className="shrink-0 rounded-lg border border-zinc-300 bg-white p-1.5 text-zinc-500 transition hover:border-rose-500/40 hover:text-rose-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-zinc-200 pt-3 dark:border-zinc-800">
                          <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                            <Clock className="h-3 w-3" />
                            {formatDateTime(product.last_checked_at)}
                          </span>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleProduct(product)}
                              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                                product.is_active
                                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-400'
                                  : 'border-zinc-200 bg-zinc-100 text-zinc-500 hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:text-zinc-300'
                              }`}
                            >
                              {product.is_active ? 'Đang bật' : 'Tạm tắt'}
                            </button>

                            <button
                              type="button"
                              onClick={() => openPriceHistory(product)}
                              title="Biểu đồ biến động giá"
                              className="rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 text-amber-600 transition hover:border-amber-500/40 hover:bg-amber-500/10 dark:border-zinc-800 dark:bg-zinc-950 dark:text-amber-400"
                            >
                              <Activity className="h-4 w-4" />
                            </button>

                            <a
                              href={product.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Mở link gốc"
                              className="rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:text-white"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>

                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(product.id)}
                              title="Xóa sản phẩm"
                              className="rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 text-zinc-500 transition hover:border-rose-500/40 hover:text-rose-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: RADAR TỪ KHÓA */}
          {activeTab === 'radar' && (
            <div className="space-y-5">
              <form
                onSubmit={handleAddKeyword}
                className="grid grid-cols-1 gap-3 rounded-2xl border border-zinc-200 bg-white/85 p-3.5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75 sm:grid-cols-12"
              >
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    Tên sản phẩm / Từ khóa săn
                  </label>
                  <input
                    type="text"
                    required
                    value={newKeyword}
                    onChange={(e) => setNewKeyword(e.target.value)}
                    placeholder="VD: Loa Harman Kardon, ESP32, Tai nghe Sony..."
                    className="w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    Giá trần tối đa (VNĐ)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={10000}
                    value={newMaxPrice}
                    onChange={(e) => setNewMaxPrice(e.target.value)}
                    placeholder="VD: 2500000"
                    className="w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-sm tabular-nums text-zinc-900 placeholder-zinc-400 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    Nơi tìm
                  </label>
                  <select
                    value={newSource}
                    onChange={(e) => setNewSource(e.target.value as RadarSource)}
                    className="w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3 py-2.5 text-sm text-zinc-900 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    <option value="chotot">Chợ Tốt</option>
                    <option value="tgdd_flashsale">TGDĐ / ĐMX</option>
                    <option value="all">Tất cả</option>
                  </select>
                </div>

                <div className="flex items-end sm:col-span-2">
                  <button
                    type="submit"
                    disabled={submittingKeyword || !isSupabaseConfigured}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
                  >
                    {submittingKeyword ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    <span>Thêm Radar</span>
                  </button>
                </div>
              </form>

              {keywords.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200 bg-white/85 p-12 text-center shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-900/75">
                  <Radar className="mx-auto mb-3 h-9 w-9 text-zinc-400 dark:text-zinc-600" />
                  <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
                    Chưa có từ khóa Radar nào
                  </p>
                </div>
              ) : (
                <div
                  className={
                    viewMode === 'list'
                      ? 'flex flex-col gap-2.5'
                      : 'grid grid-cols-1 gap-3.5 md:grid-cols-2'
                  }
                >
                  {keywords.map((kw) => (
                    <div
                      key={kw.id}
                      className={`relative flex items-center justify-between gap-4 overflow-hidden border bg-white/85 pl-5 shadow-sm backdrop-blur-xl dark:border-t-white/10 dark:bg-zinc-900/75 ${
                        viewMode === 'list' ? 'rounded-xl py-3 pr-4' : 'rounded-2xl py-4 pr-4'
                      } ${
                        kw.is_active
                          ? 'border-zinc-200 dark:border-zinc-800'
                          : 'border-zinc-200/70 opacity-70 dark:border-zinc-800/70'
                      }`}
                    >
                      <span
                        className={`absolute top-0 bottom-0 left-0 w-1 ${
                          kw.is_active ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-700'
                        }`}
                      />
                      <div
                        className={`min-w-0 flex-1 ${
                          viewMode === 'list'
                            ? 'flex flex-wrap items-center justify-between gap-2'
                            : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {kw.keyword}
                          </span>
                          <span className="rounded-md border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
                            {kw.source === 'chotot'
                              ? 'Chợ Tốt'
                              : kw.source === 'all'
                                ? 'Tất cả'
                                : 'TGDĐ / ĐMX'}
                          </span>
                        </div>
                        <p className={`${viewMode === 'list' ? '' : 'mt-1'} text-xs text-zinc-600 dark:text-zinc-300`}>
                          Giá trần:{' '}
                          <strong className="tabular-nums text-emerald-600 dark:text-emerald-400">
                            {kw.max_price ? formatVND(kw.max_price) : 'Không giới hạn'}
                          </strong>
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={kw.is_active}
                          onClick={() => handleToggleKeyword(kw)}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border p-0.5 transition-colors ${
                            kw.is_active
                              ? 'border-emerald-500/50 bg-emerald-500/30'
                              : 'border-zinc-300 bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800'
                          }`}
                        >
                          <span
                            className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition ${
                              kw.is_active ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteKeyword(kw.id)}
                          title="Xóa từ khóa"
                          className="rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 text-zinc-500 transition hover:border-rose-500/40 hover:text-rose-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: KÈO QUỶ (seen_deals) */}
          {activeTab === 'deals' && (
            <div className="space-y-4">
              {seenDeals.length > 0 && (
                <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white/85 px-4 py-2.5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75">
                  <span className="text-xs text-zinc-600 dark:text-zinc-300">
                    Hiển thị <strong className="tabular-nums text-zinc-900 dark:text-zinc-100">{seenDeals.length}</strong> kèo đã ghi nhận
                  </span>
                  <button
                    type="button"
                    onClick={handleClearAllSeenDeals}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-500/20 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Dọn sạch tất cả</span>
                  </button>
                </div>
              )}

              {seenDeals.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200 bg-white/85 p-12 text-center shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-900/75">
                  <ShoppingBag className="mx-auto mb-3 h-9 w-9 text-zinc-400 dark:text-zinc-600" />
                  <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
                    Chưa có kèo nào được ghi nhận trong seen_deals
                  </p>
                </div>
              ) : viewMode === 'list' ? (
                <div className="flex flex-col gap-2.5">
                  {seenDeals.map((deal) => {
                    const { cleanUrl } = parseScopedDealUrl(deal.deal_url);
                    const domainLabel =
                      deal.source || extractDomain(cleanUrl) || 'Deal';
                    const displayTitle =
                      deal.title || formatDealTitleFallback(cleanUrl);
                    const hasDiscount =
                      typeof deal.discount_percent === 'number' &&
                      deal.discount_percent > 0;

                    return (
                      <div
                        key={deal.deal_url}
                        className="relative flex flex-col gap-3 overflow-hidden rounded-xl border border-zinc-200 bg-white/85 p-3.5 pl-4.5 shadow-sm backdrop-blur-xl transition hover:border-amber-500/50 dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <span className="absolute top-0 bottom-0 left-0 w-1 bg-amber-500" />
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          {deal.image_url && (
                            <img
                              src={deal.image_url}
                              alt={displayTitle}
                              className="h-11 w-11 shrink-0 rounded-lg border border-zinc-200 object-cover dark:border-zinc-800"
                              loading="lazy"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
                              <SiteFavicon url={cleanUrl} />
                              <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                                {domainLabel}
                              </span>
                              {hasDiscount && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-amber-700 dark:text-amber-400">
                                  -{deal.discount_percent}%
                                </span>
                              )}
                              <span className="text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                                {formatDateTime(deal.created_at)}
                              </span>
                            </div>
                            <h3 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {displayTitle}
                            </h3>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2.5">
                          {deal.price && (
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
                                {formatVND(deal.price)}
                              </span>
                              {deal.original_price && (
                                <span className="text-xs tabular-nums text-zinc-400 line-through dark:text-zinc-500">
                                  {formatVND(deal.original_price)}
                                </span>
                              )}
                            </div>
                          )}

                          <a
                            href={cleanUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
                          >
                            <span>Chốt đơn</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>

                          <button
                            type="button"
                            onClick={() => handleDeleteSeenDeal(deal.deal_url)}
                            className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-500 dark:text-zinc-400 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {seenDeals.map((deal) => {
                    const { cleanUrl } = parseScopedDealUrl(deal.deal_url);
                    const domainLabel =
                      deal.source || extractDomain(cleanUrl) || 'Deal';
                    const displayTitle =
                      deal.title || formatDealTitleFallback(cleanUrl);
                    const hasDiscount =
                      typeof deal.discount_percent === 'number' &&
                      deal.discount_percent > 0;

                    return (
                      <div
                        key={deal.deal_url}
                        className="relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-zinc-200 bg-white/85 p-4 pl-5 shadow-sm backdrop-blur-xl transition hover:border-amber-500/50 dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75"
                      >
                        <span className="absolute top-0 bottom-0 left-0 w-1 bg-amber-500" />
                        <div>
                          <div className="mb-2.5 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                              <SiteFavicon url={cleanUrl} />
                              {domainLabel}
                            </span>

                            <div className="flex items-center gap-1.5">
                              {hasDiscount && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-bold tabular-nums text-amber-700 dark:text-amber-400">
                                  -{deal.discount_percent}%
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteSeenDeal(deal.deal_url)}
                                className="rounded-lg p-1 text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-500 dark:text-zinc-400 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="flex gap-3">
                            {deal.image_url && (
                              <img
                                src={deal.image_url}
                                alt={displayTitle}
                                className="h-16 w-16 shrink-0 rounded-xl border border-zinc-200 object-cover dark:border-zinc-800"
                                loading="lazy"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <h3 className="line-clamp-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                {displayTitle}
                              </h3>
                              {deal.price ? (
                                <div className="mt-1.5 flex items-baseline gap-2">
                                  <span className="text-base font-bold tabular-nums text-amber-600 dark:text-amber-400">
                                    {formatVND(deal.price)}
                                  </span>
                                  {deal.original_price && (
                                    <span className="text-xs tabular-nums text-zinc-400 line-through dark:text-zinc-500">
                                      {formatVND(deal.original_price)}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <p className="mt-1.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                                  {cleanUrl}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-zinc-200 pt-3 dark:border-zinc-800">
                          <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                            <Clock className="h-3 w-3" />
                            {formatDateTime(deal.created_at)}
                          </span>

                          <a
                            href={cleanUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
                          >
                            <span>Chốt đơn</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: NGUỒN SĂN (hunt_sources) */}
          {activeTab === 'sources' && (
            <div className="space-y-5">
              <form
                onSubmit={handleAddSource}
                className="rounded-2xl border border-zinc-200 bg-white/85 p-3.5 shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:border-t-white/10 dark:bg-zinc-900/75"
              >
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                  <Plus className="h-3.5 w-3.5 text-amber-600 dark:text-amber-500" />
                  <span>Thêm Web Tìm Kiếm Mới</span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      required
                      value={sourceName}
                      onChange={(e) => setSourceName(e.target.value)}
                      placeholder="Tên nguồn (VD: Nshop Xả Kho)"
                      className="w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <input
                      type="url"
                      required
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder="https://nshopvn.com/khuyen-mai/..."
                      className="w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
                    />
                  </div>

                  <div className="relative sm:col-span-2">
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={sourceMinDiscount}
                      onChange={(e) => setSourceMinDiscount(e.target.value)}
                      className="w-full rounded-xl border border-zinc-300 bg-zinc-50 py-2.5 pr-8 pl-3.5 text-sm tabular-nums text-zinc-900 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    <Percent className="pointer-events-none absolute top-1/2 right-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingSource || !isSupabaseConfigured}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white sm:col-span-2"
                  >
                    {submittingSource ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    <span>Thêm nguồn</span>
                  </button>
                </div>
              </form>

              {huntSources.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200 bg-white/85 p-12 text-center shadow-sm backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-900/75">
                  <Power className="mx-auto mb-3 h-9 w-9 text-zinc-400 dark:text-zinc-600" />
                  <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
                    Chưa có nguồn săn kèo nào
                  </p>
                </div>
              ) : viewMode === 'list' ? (
                <div className="flex flex-col gap-2.5">
                  {huntSources.map((src) => (
                    <div
                      key={src.id}
                      className={`relative flex flex-col gap-3 overflow-hidden rounded-xl border bg-white/85 px-4 py-3 pl-5 shadow-sm backdrop-blur-xl transition dark:border-t-white/10 dark:bg-zinc-900/75 sm:flex-row sm:items-center sm:justify-between ${
                        src.is_active
                          ? 'border-emerald-500/40'
                          : 'border-zinc-200 opacity-70 dark:border-zinc-800'
                      }`}
                    >
                      <span
                        className={`absolute top-0 bottom-0 left-0 w-1 ${
                          src.is_active ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-700'
                        }`}
                      />
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <SiteFavicon url={src.url} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                              {src.name}
                            </span>
                            <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
                              {src.source_type}
                            </span>
                            {src.min_discount > 0 && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                                &ge; {src.min_discount}%
                              </span>
                            )}
                          </div>
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-xs text-zinc-600 hover:text-amber-600 dark:text-zinc-400 dark:hover:text-amber-400"
                          >
                            <span className="truncate">{src.url}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`text-xs font-medium ${
                            src.is_active
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {src.is_active ? 'Đang bật' : 'Đang tắt'}
                        </span>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={src.is_active}
                          onClick={() => handleToggleHuntSource(src)}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border p-0.5 transition-colors ${
                            src.is_active
                              ? 'border-emerald-500/50 bg-emerald-500/35'
                              : 'border-zinc-300 bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800'
                          }`}
                        >
                          <span
                            className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition ${
                              src.is_active ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteHuntSource(src.id)}
                          title="Xóa nguồn săn"
                          className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-500 dark:text-zinc-400 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {huntSources.map((src) => {
                    const isChototAuto = src.source_type === 'chotot_auto';
                    return (
                      <div
                        key={src.id}
                        className={`relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border bg-white/85 p-4 pl-5 shadow-sm backdrop-blur-xl transition dark:border-t-white/10 dark:bg-zinc-900/75 ${
                          src.is_active
                            ? 'border-emerald-500/40'
                            : 'border-zinc-200 opacity-75 dark:border-zinc-800'
                        }`}
                      >
                        <span
                          className={`absolute top-0 bottom-0 left-0 w-1 ${
                            src.is_active ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-700'
                          }`}
                        />
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                <SiteFavicon url={src.url} />
                                <span className="rounded-md border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
                                  {src.source_type}
                                </span>
                                {src.min_discount > 0 && (
                                  <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                                    &ge; {src.min_discount}%
                                  </span>
                                )}
                              </div>
                              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                                {src.name}
                              </h3>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={src.is_active}
                                onClick={() => handleToggleHuntSource(src)}
                                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border p-0.5 transition-colors ${
                                  src.is_active
                                    ? 'border-emerald-500/50 bg-emerald-500/35'
                                    : 'border-zinc-300 bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800'
                                }`}
                              >
                                <span
                                  className={`inline-block h-5.5 w-5.5 transform rounded-full bg-white shadow transition ${
                                    src.is_active ? 'translate-x-5' : 'translate-x-0'
                                  }`}
                                />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDeleteHuntSource(src.id)}
                                title="Xóa nguồn săn"
                                className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-500 dark:text-zinc-400 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-2.5 inline-flex max-w-full items-center gap-1.5 truncate text-xs text-zinc-600 hover:text-amber-600 dark:text-zinc-400 dark:hover:text-amber-400"
                          >
                            <span className="truncate">{src.url}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-zinc-200 pt-3 dark:border-zinc-800">
                          <span
                            className={`text-xs font-medium ${
                              src.is_active
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-zinc-500 dark:text-zinc-400'
                            }`}
                          >
                            {src.is_active
                              ? '● Đang bật quét tự động'
                              : isChototAuto
                                ? '○ Đang tắt (Chống tin rác)'
                                : '○ Đang tắt'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Personal Discord Webhook Modal */}
      {webhookModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setWebhookModalOpen(false)}
        >
          <form
            onSubmit={handleSaveWebhook}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-bold text-zinc-900 dark:text-zinc-100">
                <BellRing className="h-5 w-5 text-amber-600 dark:text-amber-500" />
                <span>Cài đặt Webhook Discord cá nhân</span>
              </div>
              <button
                type="button"
                onClick={() => setWebhookModalOpen(false)}
                className="rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 text-zinc-500 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mb-4 text-xs text-zinc-600 dark:text-zinc-300">
              Dán URL Webhook Discord kênh riêng của bạn. Bot sẽ gửi thông báo giảm giá và
              kèo săn của tài khoản{' '}
              <strong className="text-zinc-900 dark:text-zinc-100">{session.user.email}</strong> về kênh này.
            </p>

            <input
              type="url"
              value={discordWebhookUrl}
              onChange={(e) => setDiscordWebhookUrl(e.target.value)}
              placeholder="https://discord.com/api/webhooks/..."
              className="mb-5 w-full rounded-xl border border-zinc-300 bg-zinc-50 px-4 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
            />

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setWebhookModalOpen(false)}
                className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:text-white"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingWebhook}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
              >
                {savingWebhook && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Lưu Webhook</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Price History Modal (Theme-synced Recharts) */}
      {chartProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setChartProduct(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:p-6"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <TrendingDown className="h-4 w-4" />
                  <span>Biểu đồ biến động giá</span>
                </div>
                <h2 className="mt-1 line-clamp-2 text-base font-bold text-zinc-900 dark:text-zinc-100 sm:text-lg">
                  {chartProduct.title || chartProduct.url}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setChartProduct(null)}
                className="rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 text-zinc-500 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingHistory ? (
              <div className="flex h-64 items-center justify-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
                <Loader2 className="h-5 w-5 animate-spin text-amber-600 dark:text-amber-500" />
                <span>Đang tải lịch sử giá...</span>
              </div>
            ) : chartData.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-center dark:border-zinc-800 dark:bg-zinc-950/60">
                <Activity className="mb-2 h-8 w-8 text-zinc-400 dark:text-zinc-600" />
                <p className="text-sm text-zinc-700 dark:text-zinc-300">
                  Chưa có dữ liệu biến động giá cho sản phẩm này
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Dữ liệu sẽ được ghi nhận mỗi khi bot phát hiện giá thay đổi.
                </p>
              </div>
            ) : (
              <div className="h-72 w-full rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 10, right: 16, left: 8, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="amberAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="5%"
                          stopColor={theme === 'dark' ? '#F59E0B' : '#D97706'}
                          stopOpacity={0.35}
                        />
                        <stop
                          offset="95%"
                          stopColor={theme === 'dark' ? '#F59E0B' : '#D97706'}
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke={theme === 'dark' ? '#27272A' : '#E4E4E7'}
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: theme === 'dark' ? '#A1A1AA' : '#52525B', fontSize: 11 }}
                      axisLine={{ stroke: theme === 'dark' ? '#27272A' : '#D4D4D8' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(val: number) => `${Math.round(val / 1000)}k`}
                      tick={{ fill: theme === 'dark' ? '#A1A1AA' : '#52525B', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={54}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: theme === 'dark' ? '#18181B' : '#FFFFFF',
                        borderColor: theme === 'dark' ? '#3F3F46' : '#E4E4E7',
                        borderRadius: '10px',
                        color: theme === 'dark' ? '#F4F4F5' : '#18181B',
                        fontSize: '12px',
                      }}
                      formatter={(value: unknown) => [
                        formatVND(Number(value)),
                        'Giá ghi nhận',
                      ]}
                    />
                    {alertsByProduct[chartProduct.id]?.target_price && (
                      <ReferenceLine
                        y={alertsByProduct[chartProduct.id].target_price}
                        stroke="#10B981"
                        strokeDasharray="4 4"
                        label={{
                          value: `Mục tiêu: ${formatVND(
                            alertsByProduct[chartProduct.id].target_price,
                          )}`,
                          fill: '#10B981',
                          fontSize: 11,
                          position: 'insideTopRight',
                        }}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="price"
                      stroke={theme === 'dark' ? '#F59E0B' : '#D97706'}
                      strokeWidth={2.25}
                      fill="url(#amberAreaGrad)"
                      activeDot={{
                        r: 5,
                        fill: theme === 'dark' ? '#F59E0B' : '#D97706',
                        stroke: theme === 'dark' ? '#09090B' : '#FFFFFF',
                        strokeWidth: 2,
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
