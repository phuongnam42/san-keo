export interface Product {
  id: string;
  user_id?: string | null;
  source: string | null;
  category: string | null;
  title: string | null;
  url: string;
  image_url: string | null;
  current_price: number | null;
  lowest_price: number | null;
  highest_price: number | null;
  is_active: boolean;
  last_checked_at: string | null;
  created_at: string;
}

export interface PriceHistoryPoint {
  id: number;
  product_id: string;
  price: number;
  recorded_at: string;
}

export interface AlertItem {
  id: string;
  user_id?: string | null;
  product_id: string;
  target_price: number;
  is_triggered: boolean;
  created_at: string;
}

export type RadarSource = 'chotot' | 'tgdd_flashsale' | 'all';

export interface RadarKeyword {
  id: string;
  user_id?: string | null;
  keyword: string;
  max_price: number | null;
  source: RadarSource | string;
  is_active: boolean;
  created_at: string;
}

export type HuntSourceType =
  | 'chotot_auto'
  | 'tgdd_flashsale'
  | 'cellphones_sale'
  | 'custom_web';

export interface HuntSource {
  id: string;
  user_id?: string | null;
  name: string;
  source_type: HuntSourceType | string;
  url: string;
  min_discount: number;
  is_active: boolean;
  created_at: string;
}

export interface SeenDeal {
  deal_url: string;
  created_at: string;
  title?: string | null;
  price?: number | null;
  original_price?: number | null;
  discount_percent?: number | null;
  source?: string | null;
  image_url?: string | null;
}

export interface UserSettings {
  user_id: string;
  discord_webhook_url: string | null;
  updated_at?: string | null;
}
