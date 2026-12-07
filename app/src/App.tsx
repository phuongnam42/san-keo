import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Globe,
  Link2,
  Loader2,
  Package,
  Percent,
  Plus,
  Power,
  Radar,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Target,
  Trash2,
  TrendingDown,
  X,
  Zap,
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
import { isSupabaseConfigured, supabase, SUPABASE_URL } from './lib/supabase';
import type {
  AlertItem,
  HuntSource,
  PriceHistoryPoint,
  Product,
  RadarKeyword,
  RadarSource,
  SeenDeal,
} from './types';

type ActiveTab = 'sources' | 'products' | 'radar' | 'deals';
type SyncState = 'idle' | 'syncing' | 'connected' | 'unconfigured' | 'error';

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

const formatDealTitleFallback = (dealUrl: string): string => {
  try {
    const parsed = new URL(dealUrl);
    const slug = parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname;
    return decodeURIComponent(slug).replace(/\.(htm|html)$/i, '').replace(/[-_]+/g, ' ');
  } catch {
    return dealUrl;
  }
};

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('sources');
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

  // Form states - Tab 1: Hunt Sources (hunt_sources)
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceMinDiscount, setSourceMinDiscount] = useState('40');
  const [submittingSource, setSubmittingSource] = useState(false);

  // Form states - Tab 2: Canh Link (products + alerts)
  const [newUrl, setNewUrl] = useState('');
  const [newProductTargetPrice, setNewProductTargetPrice] = useState('');
  const [submittingProduct, setSubmittingProduct] = useState(false);
  const [targetInputs, setTargetInputs] = useState<Record<string, string>>({});
  const [savingTargetId, setSavingTargetId] = useState<string | null>(null);

  // Form states - Tab 3: Radar Từ Khóa (radar_keywords)
  const [newKeyword, setNewKeyword] = useState('');
  const [newMaxPrice, setNewMaxPrice] = useState('');
  const [newSource, setNewSource] = useState<RadarSource>('chotot');
  const [submittingKeyword, setSubmittingKeyword] = useState(false);

  // Price History Modal states
  const [chartProduct, setChartProduct] = useState<Product | null>(null);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryPoint[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const detectedDomain = useMemo(() => extractDomain(newUrl), [newUrl]);

  const fetchAllData = useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
      setSyncState('unconfigured');
      return;
    }

    setSyncState('syncing');
    setErrorMsg(null);

    try {
      const [sourcesRes, productsRes, alertsRes, keywordsRes, dealsRes] =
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
            .limit(100),
        ]);

      if (sourcesRes.error) throw sourcesRes.error;
      if (productsRes.error) throw productsRes.error;
      if (alertsRes.error) throw alertsRes.error;
      if (keywordsRes.error) throw keywordsRes.error;
      if (dealsRes.error) throw dealsRes.error;

      const sourceList = (sourcesRes.data ?? []) as HuntSource[];
      const productList = (productsRes.data ?? []) as Product[];
      const alertList = (alertsRes.data ?? []) as AlertItem[];
      const keywordList = (keywordsRes.data ?? []) as RadarKeyword[];
      const dealList = (dealsRes.data ?? []) as SeenDeal[];

      const alertMap: Record<string, AlertItem> = {};
      const inputMap: Record<string, string> = {};
      for (const alert of alertList) {
        if (!alertMap[alert.product_id]) {
          alertMap[alert.product_id] = alert;
          inputMap[alert.product_id] = String(alert.target_price);
        }
      }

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
  }, []);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Tab 1: Hunt Sources
  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !sourceName.trim() || !sourceUrl.trim()) return;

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

  // Tab 2: Add product URL + optional target price
  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !newUrl.trim()) return;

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

  // Target Price (alerts table)
  const handleSaveTargetPrice = async (productId: string) => {
    if (!supabase) return;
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

  // Price History Modal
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

  // Tab 3: Radar Keywords
  const handleAddKeyword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !newKeyword.trim()) return;

    const cleanMax = newMaxPrice.replace(/[^\d]/g, '');
    const parsedMax = cleanMax ? Number(cleanMax) : null;

    setSubmittingKeyword(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from('radar_keywords')
        .insert({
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

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#070b14] text-slate-100">
      {/* Ambient background glow orbs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 -left-32 h-96 w-96 rounded-full bg-cyan-500/20 blur-[120px]" />
        <div className="absolute top-1/3 -right-32 h-[28rem] w-[28rem] rounded-full bg-indigo-600/20 blur-[140px]" />
        <div className="absolute -bottom-40 left-1/3 h-96 w-96 rounded-full bg-fuchsia-500/15 blur-[130px]" />
      </div>

      <div className="relative z-10 mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="mb-8 rounded-3xl bg-gradient-to-r from-cyan-500/30 via-indigo-500/30 to-fuchsia-500/30 p-[1px] shadow-2xl shadow-cyan-950/30">
          <div className="flex flex-col gap-4 rounded-[23px] bg-[#0b1120]/80 px-5 py-4 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 via-indigo-500 to-fuchsia-500 p-[1px] shadow-lg shadow-cyan-500/20">
                <div className="flex h-full w-full items-center justify-center rounded-[15px] bg-[#070b14]">
                  <Zap className="h-6 w-6 text-cyan-400" />
                </div>
              </div>
              <div>
                <h1 className="bg-gradient-to-r from-cyan-300 via-indigo-200 to-fuchsia-300 bg-clip-text text-xl font-bold tracking-tight text-transparent sm:text-2xl">
                  Deal Hunter 24/7
                </h1>
                <p className="text-xs text-slate-400 sm:text-sm">
                  Điều khiển công tắc nguồn săn, canh link &amp; radar đa sàn
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md ${
                  syncState === 'connected'
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                    : syncState === 'syncing'
                      ? 'border-cyan-400/30 bg-cyan-500/10 text-cyan-300'
                      : syncState === 'unconfigured'
                        ? 'border-amber-400/30 bg-amber-500/10 text-amber-300'
                        : 'border-rose-400/30 bg-rose-500/10 text-rose-300'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    syncState === 'connected'
                      ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                      : syncState === 'syncing'
                        ? 'animate-pulse bg-cyan-400'
                        : syncState === 'unconfigured'
                          ? 'bg-amber-400'
                          : 'bg-rose-400'
                  }`}
                />
                <span>
                  {syncState === 'connected' && 'Supabase: Đã đồng bộ'}
                  {syncState === 'syncing' && 'Đang đồng bộ...'}
                  {syncState === 'unconfigured' && 'Supabase: Chưa có Key'}
                  {syncState === 'error' && 'Supabase: Lỗi kết nối'}
                  {syncState === 'idle' && 'Supabase: Sẵn sàng'}
                </span>
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-200 backdrop-blur-md">
                <BellRing className="h-3.5 w-3.5 text-indigo-300" />
                <span>Discord Bot: 24/7</span>
              </div>

              <button
                type="button"
                onClick={fetchAllData}
                disabled={syncState === 'syncing'}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/40 hover:bg-cyan-500/15 hover:text-cyan-200 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`}
                />
                <span>Làm mới</span>
              </button>
            </div>
          </div>
        </header>

        {/* Unconfigured warning banner */}
        {!isSupabaseConfigured && (
          <div className="mb-6 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 backdrop-blur-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="text-sm text-amber-100">
                <p className="font-semibold">
                  Chưa cấu hình{' '}
                  <code className="rounded bg-black/30 px-1.5 py-0.5 text-amber-300">
                    VITE_SUPABASE_ANON_KEY
                  </code>
                </p>
                <p className="mt-1 text-xs text-amber-200/80">
                  Mở file <code className="rounded bg-black/30 px-1 py-0.5">.env</code> và
                  dán Publishable / Anon Key của{' '}
                  <span className="font-mono text-amber-200">{SUPABASE_URL}</span>.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Error banner */}
        {errorMsg && (
          <div className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 backdrop-blur-xl">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="rounded-lg p-1 text-rose-300 hover:bg-rose-500/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Navigation Tabs + Quick Stats */}
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] p-1.5 backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setActiveTab('sources')}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                activeTab === 'sources'
                  ? 'bg-gradient-to-r from-emerald-500/25 via-cyan-500/25 to-indigo-500/25 text-white ring-1 ring-emerald-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Power className="h-4 w-4 text-emerald-400" />
              <span>Nguồn Săn</span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-emerald-300">
                {activeSourcesCount}/{huntSources.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('products')}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                activeTab === 'products'
                  ? 'bg-gradient-to-r from-cyan-500/25 via-indigo-500/25 to-fuchsia-500/25 text-white ring-1 ring-cyan-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Link2 className="h-4 w-4 text-cyan-400" />
              <span>Canh Link</span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-cyan-300">
                {products.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('radar')}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                activeTab === 'radar'
                  ? 'bg-gradient-to-r from-fuchsia-500/25 via-indigo-500/25 to-cyan-500/25 text-white ring-1 ring-fuchsia-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Radar className="h-4 w-4 text-fuchsia-400" />
              <span>Radar Từ Khóa</span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-fuchsia-300">
                {keywords.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('deals')}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                activeTab === 'deals'
                  ? 'bg-gradient-to-r from-amber-500/25 via-rose-500/25 to-fuchsia-500/25 text-white ring-1 ring-amber-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Flame className="h-4 w-4 text-amber-400" />
              <span>Kèo Quỷ Đã Bắt Được</span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-amber-300">
                {seenDeals.length}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5">
              Canh link: <strong className="text-cyan-300">{activeProductsCount}</strong>
            </span>
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5">
              Radar: <strong className="text-fuchsia-300">{activeKeywordsCount}</strong>
            </span>
            {lastSyncedAt && (
              <span className="hidden items-center gap-1 sm:inline-flex">
                <Clock className="h-3.5 w-3.5" />
                {lastSyncedAt.toLocaleTimeString('vi-VN')}
              </span>
            )}
          </div>
        </div>

        {/* TAB 1: CÔNG TẮC NGUỒN SĂN & THÊM WEB TÌM KIẾM (hunt_sources) */}
        {activeTab === 'sources' && (
          <div className="space-y-6">
            {/* Form Thêm Web Tìm Kiếm Mới */}
            <form
              onSubmit={handleAddSource}
              className="rounded-3xl bg-gradient-to-r from-emerald-500/25 via-cyan-500/25 to-indigo-500/25 p-[1px]"
            >
              <div className="rounded-[23px] bg-[#0b1120]/85 p-4 backdrop-blur-xl sm:p-5">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <Sparkles className="h-4 w-4" />
                  <span>Thêm Web Tìm Kiếm Mới</span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs text-slate-400">
                      Tên nguồn (VD: Nshop Xả Kho)
                    </label>
                    <input
                      type="text"
                      required
                      value={sourceName}
                      onChange={(e) => setSourceName(e.target.value)}
                      placeholder="Nshop Xả Kho, FPT Sale..."
                      className="w-full rounded-2xl border border-white/10 bg-white/[0.05] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-400/50"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <label className="mb-1 block text-xs text-slate-400">
                      URL trang danh mục / khuyến mãi
                    </label>
                    <input
                      type="url"
                      required
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder="https://nshopvn.com/khuyen-mai/..."
                      className="w-full rounded-2xl border border-white/10 bg-white/[0.05] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-400/50"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs text-slate-400">
                      % giảm tối thiểu
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={sourceMinDiscount}
                        onChange={(e) => setSourceMinDiscount(e.target.value)}
                        className="w-full rounded-2xl border border-white/10 bg-white/[0.05] py-2.5 pr-8 pl-3.5 text-sm text-white outline-none focus:border-emerald-400/50"
                      />
                      <Percent className="pointer-events-none absolute top-1/2 right-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    </div>
                  </div>

                  <div className="flex items-end sm:col-span-2">
                    <button
                      type="submit"
                      disabled={submittingSource || !isSupabaseConfigured}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 via-cyan-500 to-indigo-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-50"
                    >
                      {submittingSource ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Plus className="h-4 w-4" />
                      )}
                      <span>Thêm nguồn</span>
                    </button>
                  </div>
                </div>
              </div>
            </form>

            {/* Danh sách công tắc nguồn săn */}
            {huntSources.length === 0 ? (
              <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-12 text-center backdrop-blur-xl">
                <Power className="mx-auto mb-3 h-10 w-10 text-slate-500" />
                <p className="text-base font-medium text-slate-300">
                  Chưa có nguồn săn kèo nào trong bảng hunt_sources
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {huntSources.map((src) => {
                  const isCustom = src.source_type === 'custom_web';
                  const isChototAuto = src.source_type === 'chotot_auto';
                  return (
                    <div
                      key={src.id}
                      className={`rounded-3xl p-[1px] transition ${
                        src.is_active
                          ? 'bg-gradient-to-br from-emerald-400/50 via-cyan-500/40 to-indigo-500/40 shadow-lg shadow-emerald-950/25'
                          : 'bg-white/10 opacity-85'
                      }`}
                    >
                      <div className="flex h-full flex-col justify-between rounded-[23px] bg-[#0b1120]/90 p-5 backdrop-blur-xl">
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                    isChototAuto
                                      ? 'border border-amber-400/30 bg-amber-500/15 text-amber-200'
                                      : isCustom
                                        ? 'border border-fuchsia-400/30 bg-fuchsia-500/15 text-fuchsia-200'
                                        : 'border border-cyan-400/30 bg-cyan-500/15 text-cyan-200'
                                  }`}
                                >
                                  {src.source_type}
                                </span>
                                {src.min_discount > 0 && (
                                  <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                                    Giảm &ge; {src.min_discount}%
                                  </span>
                                )}
                              </div>
                              <h3 className="text-base font-bold text-white">
                                {src.name}
                              </h3>
                            </div>

                            {/* Big clear Toggle Switch */}
                            <button
                              type="button"
                              role="switch"
                              aria-checked={src.is_active}
                              onClick={() => handleToggleHuntSource(src)}
                              className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border p-1 transition-colors ${
                                src.is_active
                                  ? 'border-emerald-400/60 bg-emerald-500/35 shadow-[0_0_14px_rgba(16,185,129,0.3)]'
                                  : 'border-white/15 bg-white/10'
                              }`}
                            >
                              <span
                                className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition ${
                                  src.is_active ? 'translate-x-6' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>

                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-2.5 inline-flex max-w-full items-center gap-1.5 truncate text-xs text-slate-400 hover:text-cyan-300"
                          >
                            <Globe className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                            <span className="truncate">{src.url}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                          <span
                            className={`text-xs font-semibold ${
                              src.is_active ? 'text-emerald-300' : 'text-slate-500'
                            }`}
                          >
                            {src.is_active
                              ? '● ĐANG BẬT QUÉT TỰ ĐỘNG'
                              : isChototAuto
                                ? '○ ĐANG TẮT (Chống spam tin rác)'
                                : '○ ĐANG TẮT'}
                          </span>

                          {isCustom && (
                            <button
                              type="button"
                              onClick={() => handleDeleteHuntSource(src.id)}
                              title="Xóa nguồn tự thêm"
                              className="rounded-xl border border-white/10 bg-white/[0.05] p-1.5 text-slate-400 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: CANH LINK SẢN PHẨM CỤ THỂ (products + alerts) */}
        {activeTab === 'products' && (
          <div className="space-y-6">
            {/* Add URL + optional Target Price Form */}
            <form
              onSubmit={handleAddProduct}
              className="rounded-3xl bg-gradient-to-r from-cyan-500/25 via-indigo-500/25 to-fuchsia-500/25 p-[1px]"
            >
              <div className="grid grid-cols-1 gap-3 rounded-[23px] bg-[#0b1120]/80 p-4 backdrop-blur-xl sm:grid-cols-12 sm:p-5">
                <div className="relative sm:col-span-7">
                  <Link2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cyan-400" />
                  <input
                    type="url"
                    required
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="Dán URL sản phẩm (TGDĐ, ĐMX, CellphoneS, FPT, Nshop...)"
                    className="w-full rounded-2xl border border-white/10 bg-white/[0.05] py-3 pr-28 pl-10 text-sm text-white placeholder-slate-400 outline-none transition focus:border-cyan-400/50 focus:bg-white/[0.08]"
                  />
                  {detectedDomain && (
                    <span className="absolute top-1/2 right-2.5 inline-flex -translate-y-1/2 items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200">
                      <Globe className="h-3 w-3" />
                      {detectedDomain}
                    </span>
                  )}
                </div>

                <div className="relative sm:col-span-3">
                  <Target className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-amber-400" />
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    value={newProductTargetPrice}
                    onChange={(e) => setNewProductTargetPrice(e.target.value)}
                    placeholder="Giá mục tiêu (tùy chọn)"
                    className="w-full rounded-2xl border border-white/10 bg-white/[0.05] py-3 pr-3 pl-10 text-sm text-white placeholder-slate-400 outline-none transition focus:border-amber-400/50"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingProduct || !isSupabaseConfigured}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-500 via-indigo-500 to-fuchsia-500 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-2"
                >
                  {submittingProduct ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  <span>Canh Link</span>
                </button>
              </div>
            </form>

            {/* Products Grid */}
            {products.length === 0 ? (
              <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-12 text-center backdrop-blur-xl">
                <Package className="mx-auto mb-3 h-10 w-10 text-slate-500" />
                <p className="text-base font-medium text-slate-300">
                  Chưa có sản phẩm nào trong danh sách canh giá
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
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
                      className={`group rounded-3xl p-[1px] transition duration-300 ${
                        isAtBottom
                          ? 'bg-gradient-to-br from-emerald-400/50 via-cyan-500/40 to-indigo-500/40 shadow-lg shadow-emerald-950/30'
                          : 'bg-gradient-to-br from-cyan-500/25 via-indigo-500/20 to-fuchsia-500/25 hover:from-cyan-400/45 hover:to-fuchsia-400/45'
                      }`}
                    >
                      <div className="flex h-full flex-col justify-between rounded-[23px] bg-[#0b1120]/85 p-5 backdrop-blur-xl">
                        <div>
                          <div className="flex gap-3.5">
                            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
                              {product.image_url ? (
                                <img
                                  src={product.image_url}
                                  alt={product.title || 'Sản phẩm'}
                                  className="h-full w-full object-cover"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-slate-500">
                                  <Package className="h-7 w-7" />
                                </div>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                                  <Globe className="h-3 w-3 text-cyan-400" />
                                  {domainLabel}
                                </span>

                                {isAtBottom && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                                    <Flame className="h-3 w-3" />
                                    ĐÁY LỊCH SỬ
                                  </span>
                                )}
                              </div>

                              <h3
                                className="line-clamp-2 text-sm font-semibold leading-snug text-slate-100"
                                title={product.title || product.url}
                              >
                                {product.title || 'Đang chờ quét giá...'}
                              </h3>
                            </div>
                          </div>

                          <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                            <div>
                              <p className="text-[11px] text-slate-400">Hiện tại</p>
                              <p className="mt-0.5 text-sm font-bold text-cyan-300">
                                {formatVND(product.current_price)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-slate-400">Giá đáy</p>
                              <p className="mt-0.5 text-sm font-semibold text-emerald-300">
                                {formatVND(product.lowest_price)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-slate-400">Giá đỉnh</p>
                              <p className="mt-0.5 text-sm font-semibold text-fuchsia-300">
                                {formatVND(product.highest_price)}
                              </p>
                            </div>
                          </div>

                          <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                            <div className="mb-2 flex items-center justify-between text-xs">
                              <span className="inline-flex items-center gap-1.5 font-medium text-slate-300">
                                <Target className="h-3.5 w-3.5 text-amber-400" />
                                Giá mục tiêu
                              </span>
                              {alert && (
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    alert.is_triggered
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'bg-amber-500/20 text-amber-300'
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
                                      Đang canh {formatVND(alert.target_price)}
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
                                className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-1.5 text-xs text-white placeholder-slate-500 outline-none focus:border-amber-400/50"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveTargetPrice(product.id)}
                                disabled={
                                  savingTargetId === product.id || !isSupabaseConfigured
                                }
                                className="shrink-0 rounded-xl border border-amber-400/30 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
                              >
                                {savingTargetId === product.id ? '...' : 'Lưu'}
                              </button>
                              {alert && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveTargetPrice(product.id)}
                                  disabled={savingTargetId === product.id}
                                  title="Xóa giá mục tiêu"
                                  className="shrink-0 rounded-xl border border-white/10 bg-white/[0.05] p-1.5 text-slate-400 transition hover:border-rose-400/40 hover:text-rose-300"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Clock className="h-3 w-3" />
                            {formatDateTime(product.last_checked_at)}
                          </span>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleProduct(product)}
                              className={`rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                                product.is_active
                                  ? 'border-cyan-400/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                                  : 'border-white/10 bg-white/[0.04] text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {product.is_active ? 'Đang bật' : 'Tạm tắt'}
                            </button>

                            <button
                              type="button"
                              onClick={() => openPriceHistory(product)}
                              title="Biểu đồ biến động giá"
                              className="rounded-xl border border-indigo-400/30 bg-indigo-500/15 p-1.5 text-indigo-200 transition hover:bg-indigo-500/25"
                            >
                              <Activity className="h-4 w-4" />
                            </button>

                            <a
                              href={product.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Mở link gốc"
                              className="rounded-xl border border-white/10 bg-white/[0.05] p-1.5 text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>

                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(product.id)}
                              title="Xóa sản phẩm"
                              className="rounded-xl border border-white/10 bg-white/[0.05] p-1.5 text-slate-400 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: RADAR TỪ KHÓA (radar_keywords) */}
        {activeTab === 'radar' && (
          <div className="space-y-6">
            <form
              onSubmit={handleAddKeyword}
              className="rounded-3xl bg-gradient-to-r from-fuchsia-500/25 via-indigo-500/25 to-cyan-500/25 p-[1px]"
            >
              <div className="grid grid-cols-1 gap-3 rounded-[23px] bg-[#0b1120]/80 p-4 backdrop-blur-xl sm:grid-cols-12 sm:p-5">
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    Tên sản phẩm / Từ khóa săn
                  </label>
                  <input
                    type="text"
                    required
                    value={newKeyword}
                    onChange={(e) => setNewKeyword(e.target.value)}
                    placeholder="VD: Loa Harman Kardon, ESP32, Tai nghe Sony..."
                    className="w-full rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-fuchsia-400/50"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    Giá trần tối đa (VNĐ)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={10000}
                    value={newMaxPrice}
                    onChange={(e) => setNewMaxPrice(e.target.value)}
                    placeholder="VD: 2500000"
                    className="w-full rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-fuchsia-400/50"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    Nơi tìm
                  </label>
                  <select
                    value={newSource}
                    onChange={(e) => setNewSource(e.target.value as RadarSource)}
                    className="w-full rounded-2xl border border-white/10 bg-[#0f172a] px-3 py-2.5 text-sm text-white outline-none focus:border-fuchsia-400/50"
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
                    className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-fuchsia-500 via-indigo-500 to-cyan-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-fuchsia-500/20 transition hover:brightness-110 disabled:opacity-50"
                  >
                    {submittingKeyword ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    <span>Thêm Radar</span>
                  </button>
                </div>
              </div>
            </form>

            {keywords.length === 0 ? (
              <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-12 text-center backdrop-blur-xl">
                <Radar className="mx-auto mb-3 h-10 w-10 text-slate-500" />
                <p className="text-base font-medium text-slate-300">
                  Chưa có từ khóa Radar nào
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {keywords.map((kw) => (
                  <div
                    key={kw.id}
                    className="rounded-2xl bg-gradient-to-r from-fuchsia-500/20 via-indigo-500/20 to-cyan-500/20 p-[1px]"
                  >
                    <div className="flex items-center justify-between gap-4 rounded-[15px] bg-[#0b1120]/85 p-4 backdrop-blur-xl">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-base font-semibold text-white">
                            {kw.keyword}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                              kw.source === 'chotot'
                                ? 'border border-amber-400/30 bg-amber-500/15 text-amber-200'
                                : kw.source === 'all'
                                  ? 'border border-fuchsia-400/30 bg-fuchsia-500/15 text-fuchsia-200'
                                  : 'border border-cyan-400/30 bg-cyan-500/15 text-cyan-200'
                            }`}
                          >
                            {kw.source === 'chotot'
                              ? 'Chợ Tốt'
                              : kw.source === 'all'
                                ? 'Tất cả'
                                : 'TGDĐ / ĐMX'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">
                          Giá trần:{' '}
                          <strong className="text-emerald-300">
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
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                            kw.is_active
                              ? 'border-cyan-400/50 bg-cyan-500/40'
                              : 'border-white/15 bg-white/10'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                              kw.is_active ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteKeyword(kw.id)}
                          title="Xóa từ khóa"
                          className="rounded-xl border border-white/10 bg-white/[0.05] p-2 text-slate-400 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-300"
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

        {/* TAB 4: KÈO QUỶ ĐÃ BẮT ĐƯỢC (seen_deals) */}
        {activeTab === 'deals' && (
          <div className="space-y-4">
            {seenDeals.length === 0 ? (
              <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-12 text-center backdrop-blur-xl">
                <ShoppingBag className="mx-auto mb-3 h-10 w-10 text-slate-500" />
                <p className="text-base font-medium text-slate-300">
                  Chưa có kèo nào được ghi nhận trong seen_deals
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Bật các nguồn săn hoặc Radar từ khóa để bot tự động bắt kèo.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {seenDeals.map((deal) => {
                  const domainLabel =
                    deal.source || extractDomain(deal.deal_url) || 'Deal';
                  const displayTitle =
                    deal.title || formatDealTitleFallback(deal.deal_url);
                  const hasDiscount =
                    typeof deal.discount_percent === 'number' &&
                    deal.discount_percent > 0;

                  return (
                    <div
                      key={deal.deal_url}
                      className="rounded-3xl bg-gradient-to-br from-amber-500/30 via-rose-500/25 to-fuchsia-500/30 p-[1px]"
                    >
                      <div className="flex h-full flex-col justify-between rounded-[23px] bg-[#0b1120]/90 p-5 backdrop-blur-xl">
                        <div>
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                              <Globe className="h-3 w-3 text-cyan-400" />
                              {domainLabel}
                            </span>

                            {hasDiscount && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/40 bg-rose-500/20 px-2.5 py-0.5 text-xs font-extrabold text-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.25)]">
                                <Flame className="h-3.5 w-3.5" />
                                -{deal.discount_percent}%
                              </span>
                            )}
                          </div>

                          <div className="flex gap-3">
                            {deal.image_url && (
                              <img
                                src={deal.image_url}
                                alt={displayTitle}
                                className="h-16 w-16 shrink-0 rounded-2xl border border-white/10 object-cover"
                                loading="lazy"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <h3 className="line-clamp-2 text-sm font-semibold text-white">
                                {displayTitle}
                              </h3>
                              {deal.price ? (
                                <div className="mt-1.5 flex items-baseline gap-2">
                                  <span className="text-base font-bold text-amber-300">
                                    {formatVND(deal.price)}
                                  </span>
                                  {deal.original_price && (
                                    <span className="text-xs text-slate-500 line-through">
                                      {formatVND(deal.original_price)}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <p className="mt-1.5 truncate text-xs text-slate-400">
                                  {deal.deal_url}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Clock className="h-3 w-3" />
                            {formatDateTime(deal.created_at)}
                          </span>

                          <a
                            href={deal.deal_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-md shadow-rose-500/20 transition hover:brightness-110"
                          >
                            <span>Chốt đơn ngay</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Price History Modal */}
      {chartProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
          onClick={() => setChartProduct(null)}
        >
          <div
            className="w-full max-w-3xl rounded-3xl bg-gradient-to-br from-cyan-500/40 via-indigo-500/40 to-fuchsia-500/40 p-[1px] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="rounded-[23px] bg-[#0b1120]/95 p-5 backdrop-blur-2xl sm:p-6">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300">
                    <TrendingDown className="h-4 w-4" />
                    <span>Biểu đồ biến động giá</span>
                  </div>
                  <h2 className="mt-1 line-clamp-2 text-base font-bold text-white sm:text-lg">
                    {chartProduct.title || chartProduct.url}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setChartProduct(null)}
                  className="rounded-xl border border-white/10 bg-white/[0.05] p-2 text-slate-300 hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {loadingHistory ? (
                <div className="flex h-64 items-center justify-center gap-2 text-sm text-slate-400">
                  <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
                  <span>Đang tải lịch sử giá...</span>
                </div>
              ) : chartData.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/[0.02] text-center">
                  <Activity className="mb-2 h-8 w-8 text-slate-500" />
                  <p className="text-sm text-slate-300">
                    Chưa có dữ liệu biến động giá cho sản phẩm này
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Dữ liệu sẽ được ghi nhận mỗi khi bot phát hiện giá thay đổi.
                  </p>
                </div>
              ) : (
                <div className="h-72 w-full rounded-2xl border border-white/10 bg-white/[0.02] p-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={chartData}
                      margin={{ top: 10, right: 16, left: 8, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="priceAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.45} />
                          <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: '#94a3b8', fontSize: 11 }}
                        axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(val: number) => `${Math.round(val / 1000)}k`}
                        tick={{ fill: '#94a3b8', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'rgba(11, 17, 32, 0.92)',
                          borderColor: 'rgba(34, 211, 238, 0.35)',
                          borderRadius: '14px',
                          backdropFilter: 'blur(12px)',
                          color: '#f8fafc',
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
                          stroke="#fbbf24"
                          strokeDasharray="4 4"
                          label={{
                            value: `Mục tiêu: ${formatVND(
                              alertsByProduct[chartProduct.id].target_price,
                            )}`,
                            fill: '#fbbf24',
                            fontSize: 11,
                            position: 'insideTopRight',
                          }}
                        />
                      )}
                      <Area
                        type="monotone"
                        dataKey="price"
                        stroke="#22d3ee"
                        strokeWidth={2.5}
                        fill="url(#priceAreaGrad)"
                        activeDot={{ r: 5, fill: '#22d3ee', stroke: '#070b14', strokeWidth: 2 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
