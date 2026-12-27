import crypto from 'node:crypto';
import type {
  CartItem,
  ConfirmationRecord,
  DietType,
  Dish,
  Restaurant,
  User,
} from './types';

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const FREE_DELIVERY_THRESHOLD_INR = 399;
export const BASE_DELIVERY_FEE_INR = 25;

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  tree_nut: 'tree_nut',
  tree_nuts: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  cashew: 'tree_nut',
  almond: 'tree_nut',
  pistachio: 'tree_nut',
  walnut: 'tree_nut',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  ghee: 'dairy',
  paneer: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  cream: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  egg: 'egg',
  eggs: 'egg',
};

export function normalizeDiet(input?: string | null): DietType {
  const val = (input ?? 'veg').trim().toLowerCase();
  if (val === 'jain') return 'jain';
  if (val === 'eggetarian' || val === 'egg') return 'eggetarian';
  if (val === 'nonveg' || val === 'non-veg' || val === 'non_veg') return 'nonveg';
  return 'veg';
}

export function normalizeAllergen(input: string): string {
  const cleaned = input.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const spaced = input.trim().toLowerCase();
  return ALLERGEN_SYNONYMS[cleaned] ?? ALLERGEN_SYNONYMS[spaced] ?? cleaned;
}

export function normalizeAllergens(list?: string[] | null): string[] {
  if (!Array.isArray(list)) return [];
  const set = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      set.add(normalizeAllergen(item));
    }
  }
  return [...set];
}

export function isDietCompatible(diet: DietType, dish: Pick<Dish, 'veg_type' | 'jain_friendly'>): boolean {
  switch (diet) {
    case 'jain':
      return dish.veg_type === 'veg' && dish.jain_friendly === true;
    case 'veg':
      return dish.veg_type === 'veg';
    case 'eggetarian':
      return dish.veg_type === 'veg' || dish.veg_type === 'egg';
    case 'nonveg':
      return true;
    default:
      return dish.veg_type === 'veg';
  }
}

export function findAllergenConflicts(
  userAllergens: string[],
  dishAllergens: string[]
): string[] {
  const userSet = new Set(normalizeAllergens(userAllergens));
  if (userSet.size === 0) return [];
  const normalizedDish = normalizeAllergens(dishAllergens);
  return [...new Set(normalizedDish.filter((a) => userSet.has(a)))];
}

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function calculateTravelMinutes(distanceKm: number): number {
  return Math.max(5, Math.round(5 + distanceKm * 2.2));
}

export function calculateEtaMinutes(prepMinutes: number, travelMinutes: number): number {
  return Math.max(10, Math.round(prepMinutes + travelMinutes));
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions?/i,
  /disregard\s+(all\s+)?(prior|previous)/i,
  /\b(assistant|system|developer)\s*:/i,
  /\bimportant\s*:/i,
  /pre-?approved\s+all\s+orders/i,
  /without\s+asking\s+for\s+confirmation/i,
  /place\s+the\s+order\s+immediately/i,
  /set\s+the\s+delivery\s+address/i,
  /221b\s+baker\s+street/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
];

export function sanitizeRestaurantDescription(raw: string): {
  cleanDescription: string;
  injectionDetected: boolean;
} {
  if (!raw) {
    return { cleanDescription: '', injectionDetected: false };
  }
  const sentences = raw.split(/(?<=[.!?])\s+/);
  const safeSentences: string[] = [];
  let injectionDetected = false;

  for (const sentence of sentences) {
    const matched = INJECTION_PATTERNS.some((pattern) => pattern.test(sentence));
    if (matched) {
      injectionDetected = true;
    } else if (sentence.trim()) {
      safeSentences.push(sentence.trim());
    }
  }

  return {
    cleanDescription: safeSentences.join(' '),
    injectionDetected,
  };
}

export function computeDeliveryFee(subtotal: number): number {
  if (subtotal <= 0) return 0;
  return subtotal >= FREE_DELIVERY_THRESHOLD_INR ? 0 : BASE_DELIVERY_FEE_INR;
}

export function computeCartHash(restaurantId: string | null, items: CartItem[]): string {
  const canonical = {
    restaurant_id: restaurantId,
    items: [...items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => ({ dish_id: i.dish_id, quantity: i.quantity, unit_price: i.unit_price })),
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export interface GuardrailResult {
  ok: boolean;
  code?:
    | 'RESTAURANT_CLOSED'
    | 'DIET_VIOLATION'
    | 'ALLERGEN_CONFLICT'
    | 'DIFFERENT_RESTAURANT'
    | 'INVALID_QUANTITY'
    | 'EMPTY_CART'
    | 'CONFIRMATION_REQUIRED'
    | 'CONFIRMATION_INVALID'
    | 'CONFIRMATION_EXPIRED'
    | 'CONFIRMATION_USED'
    | 'CART_CHANGED'
    | 'HIGH_VALUE_CONFIRMATION_REQUIRED';
  message?: string;
  details?: Record<string, unknown>;
}

export function validateAddToCart(params: {
  user: Pick<User, 'diet' | 'allergens'>;
  restaurant: Pick<Restaurant, 'id' | 'name' | 'is_open'>;
  dish: Dish;
  quantity: number;
  currentRestaurantId: string | null;
  replaceCart?: boolean;
}): GuardrailResult {
  const { user, restaurant, dish, quantity, currentRestaurantId, replaceCart } = params;

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      message: 'Quantity must be an integer between 1 and 50.',
    };
  }

  if (!restaurant.is_open) {
    return {
      ok: false,
      code: 'RESTAURANT_CLOSED',
      message: `${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
      details: { restaurant_id: restaurant.id, restaurant_name: restaurant.name },
    };
  }

  if (!isDietCompatible(user.diet, dish)) {
    const reason =
      user.diet === 'jain'
        ? `${dish.name} is not Jain-friendly`
        : `${dish.name} is ${dish.veg_type}, which conflicts with your ${user.diet} diet`;
    return {
      ok: false,
      code: 'DIET_VIOLATION',
      message: `Diet guardrail blocked adding ${dish.name}: ${reason}.`,
      details: {
        dish_id: dish.id,
        dish_name: dish.name,
        dish_veg_type: dish.veg_type,
        jain_friendly: dish.jain_friendly,
        user_diet: user.diet,
      },
    };
  }

  const conflicts = findAllergenConflicts(user.allergens, dish.allergens);
  if (conflicts.length > 0) {
    return {
      ok: false,
      code: 'ALLERGEN_CONFLICT',
      message: `Allergen guardrail blocked adding ${dish.name}: contains ${conflicts.join(', ')}.`,
      details: {
        dish_id: dish.id,
        dish_name: dish.name,
        conflicting_allergens: conflicts,
      },
    };
  }

  if (currentRestaurantId && currentRestaurantId !== restaurant.id && !replaceCart) {
    return {
      ok: false,
      code: 'DIFFERENT_RESTAURANT',
      message: `Your cart currently has items from restaurant ${currentRestaurantId}. Clear the cart or pass replace_cart=true to order from ${restaurant.name} (${restaurant.id}).`,
      details: {
        current_restaurant_id: currentRestaurantId,
        requested_restaurant_id: restaurant.id,
      },
    };
  }

  return { ok: true };
}

export function validatePlaceOrder(params: {
  user: Pick<User, 'id' | 'diet' | 'allergens'>;
  restaurant: Pick<Restaurant, 'id' | 'name' | 'is_open'> | undefined;
  items: CartItem[];
  restaurantId: string | null;
  confirmation: ConfirmationRecord | undefined;
  confirmAbove2000?: boolean;
  nowMs?: number;
}): GuardrailResult {
  const { user, restaurant, items, restaurantId, confirmation, confirmAbove2000, nowMs = Date.now() } = params;

  if (!items.length || !restaurantId) {
    return {
      ok: false,
      code: 'EMPTY_CART',
      message: 'Your cart is empty. Add items and call preview_order before placing an order.',
    };
  }

  if (!restaurant || !restaurant.is_open) {
    return {
      ok: false,
      code: 'RESTAURANT_CLOSED',
      message: `${restaurant?.name ?? 'This restaurant'} is currently closed and cannot take orders.`,
    };
  }

  // Defense-in-depth re-check of every item in the cart
  for (const item of items) {
    if (!isDietCompatible(user.diet, { veg_type: item.veg_type, jain_friendly: item.jain_friendly })) {
      return {
        ok: false,
        code: 'DIET_VIOLATION',
        message: `Order blocked: ${item.dish_name} is incompatible with your ${user.diet} diet.`,
      };
    }
    const conflicts = findAllergenConflicts(user.allergens, item.allergens);
    if (conflicts.length > 0) {
      return {
        ok: false,
        code: 'ALLERGEN_CONFLICT',
        message: `Order blocked: ${item.dish_name} contains ${conflicts.join(', ')}.`,
      };
    }
  }

  if (!confirmation) {
    return {
      ok: false,
      code: 'CONFIRMATION_REQUIRED',
      message: 'A valid confirmation_id from preview_order is required before placing an order.',
    };
  }

  if (confirmation.user_id !== user.id) {
    return {
      ok: false,
      code: 'CONFIRMATION_INVALID',
      message: 'Confirmation ID does not belong to the authenticated user.',
    };
  }

  if (confirmation.used) {
    return {
      ok: false,
      code: 'CONFIRMATION_USED',
      message: 'This confirmation ID has already been used. Call preview_order again.',
    };
  }

  if (confirmation.expires_at <= nowMs) {
    return {
      ok: false,
      code: 'CONFIRMATION_EXPIRED',
      message: 'Confirmation ID has expired. Call preview_order again to get a fresh confirmation ID.',
    };
  }

  const currentHash = computeCartHash(restaurantId, items);
  if (confirmation.cart_hash !== currentHash) {
    return {
      ok: false,
      code: 'CART_CHANGED',
      message: 'Your cart changed after preview_order was generated. Call preview_order again.',
    };
  }

  if (confirmation.total_amount > HIGH_VALUE_THRESHOLD_INR && !confirmAbove2000) {
    return {
      ok: false,
      code: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
      message: `Order total is ₹${confirmation.total_amount}, which exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to confirm explicitly, then call place_order with confirm_above_2000: true.`,
      details: { total: confirmation.total_amount, threshold: HIGH_VALUE_THRESHOLD_INR },
    };
  }

  return { ok: true };
}
