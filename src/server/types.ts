export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type DishVegType = 'veg' | 'egg' | 'nonveg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface CityInfo {
  name: string;
  lat: number;
  lng: number;
  defaultAddress: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  token: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
  createdAt: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface SanitizedRestaurant extends Restaurant {
  clean_description: string;
  injection_detected: boolean;
  distance_km: number;
  travel_minutes: number;
  avg_prep_minutes: number;
  eta_minutes: number;
  matching_dishes_count?: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface AnnotatedDish extends Dish {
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
  veg_type: DishVegType;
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

export interface StatusHistoryEntry {
  status: OrderStatus;
  timestamp: number;
  note: string;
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
  status_history: StatusHistoryEntry[];
  created_at: number;
  updated_at: number;
}

export interface ConfirmationRecord {
  id: string;
  user_id: string;
  cart_hash: string;
  total_amount: number;
  expires_at: number;
  used: boolean;
  created_at: number;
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
  user_id: string;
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
