export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
  token?: string;
}

export interface CityInfo {
  name: string;
  lat: number;
  lng: number;
  defaultAddress: string;
}

export interface RestaurantItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  clean_description: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  travel_minutes: number;
  avg_prep_minutes: number;
  eta_minutes: number;
  matching_dishes_count?: number;
}

export interface DishItem {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
  diet_compatible: boolean;
  allergen_conflicts: string[];
  safe_for_user: boolean;
}

export interface CartItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
}

export interface CartView {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  exceeds_user_budget: boolean;
  user_budget: number;
  requires_high_value_confirmation: boolean;
}

export interface OrderPreview {
  ok: boolean;
  confirmation_id: string;
  expires_at: number;
  restaurant_id: string;
  restaurant_name: string | null;
  delivery_address: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  exceeds_user_budget: boolean;
  user_budget: number;
  requires_high_value_confirmation: boolean;
  message?: string;
}

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  delivery_address: string;
  eta_minutes: number;
  status: OrderStatus;
  status_history: Array<{
    status: OrderStatus;
    timestamp: number;
    note: string;
  }>;
  created_at: number;
  updated_at: number;
}

export interface ToolCallTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  ok: boolean;
  durationMs: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system_event';
  content: string;
  tool_calls?: ToolCallTrace[];
  created_at: number;
}

export interface GroupCart {
  id: string;
  host_user_id: string;
  host_name: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  city: string;
  items: Array<{
    participant_name: string;
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
  }>;
  created_at: number;
}

export interface SmartSearchDishMatch {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_cuisine: string;
  restaurant_is_open: boolean;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
}

export interface SmartSearchResponse {
  query: string;
  model: string;
  interpretation: string;
  filters: {
    city: string;
    cuisine: string | null;
    keywords: string[];
    max_price: number | null;
    max_eta_minutes: number | null;
    min_spice: number | null;
    max_spice: number | null;
    min_rating: number | null;
    only_open: boolean;
  };
  total_found: number;
  restaurants: RestaurantItem[];
  matching_dishes: SmartSearchDishMatch[];
}
