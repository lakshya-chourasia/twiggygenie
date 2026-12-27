import crypto from 'node:crypto';
import {
  createConfirmationRecord,
  dishById,
  dishesByRestaurantId,
  getConfirmationRecord,
  getOrderById,
  getOrdersForUser,
  getRawCart,
  insertOrder,
  markConfirmationUsed,
  restaurantById,
  restaurants,
  saveRawCart,
  updateOrderStatus,
} from './db';
import {
  calculateDistanceKm,
  calculateEtaMinutes,
  calculateTravelMinutes,
  computeCartHash,
  computeDeliveryFee,
  findAllergenConflicts,
  HIGH_VALUE_THRESHOLD_INR,
  isDietCompatible,
  normalizeDiet,
  sanitizeRestaurantDescription,
  validateAddToCart,
  validatePlaceOrder,
} from './guardrails';
import { orderEvents, startOrderLifecycle, stopOrderLifecycle } from './orderSimulator';
import type {
  AnnotatedDish,
  CartItem,
  CartView,
  DietType,
  Order,
  SanitizedRestaurant,
  User,
} from './types';

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  query?: string;
  diet?: DietType | string;
  veg_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  only_open?: boolean;
  limit?: number;
}

export function searchRestaurants(user: User, params: SearchRestaurantsParams = {}) {
  const targetCity = (params.city || user.city).trim().toLowerCase();
  const effectiveDiet = params.diet
    ? normalizeDiet(params.diet)
    : params.veg_only
      ? 'veg'
      : user.diet;
  const query = params.query?.trim().toLowerCase();
  const cuisineFilter = params.cuisine?.trim().toLowerCase();
  const limit = Math.min(Math.max(Number(params.limit) || 12, 1), 50);

  const results: Array<
    SanitizedRestaurant & {
      sample_matching_dishes: Array<{
        id: string;
        name: string;
        price: number;
        spice_level: number;
        veg_type: string;
        jain_friendly: boolean;
        eta_minutes: number;
      }>;
    }
  > = [];

  for (const r of restaurants) {
    if (r.city.toLowerCase() !== targetCity) continue;
    if (params.only_open && !r.is_open) continue;
    if (params.min_rating !== undefined && r.rating < params.min_rating) continue;
    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) continue;

    const distanceKm = calculateDistanceKm(user.lat, user.lng, r.lat, r.lng);
    const travelMinutes = calculateTravelMinutes(distanceKm);
    const menu = dishesByRestaurantId.get(r.id) ?? [];

    const safeDishes = menu.filter((d) => {
      if (!isDietCompatible(user.diet, d) || !isDietCompatible(effectiveDiet, d)) return false;
      if (findAllergenConflicts(user.allergens, d.allergens).length > 0) return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      const eta = calculateEtaMinutes(d.prep_minutes, travelMinutes);
      if (params.max_eta_minutes !== undefined && eta > params.max_eta_minutes) return false;
      return true;
    });

    const dishMatches = query ? safeDishes.filter(d => d.name.toLowerCase().includes(query)) : safeDishes;
    const queryMatchedDishes = query && !dishMatches.length &&
      (r.name.toLowerCase().includes(query) || r.cuisine.toLowerCase().includes(query))
      ? safeDishes : dishMatches;

    if (query) {
      const restaurantNameMatch =
        r.name.toLowerCase().includes(query) || r.cuisine.toLowerCase().includes(query);
      if (!restaurantNameMatch && queryMatchedDishes.length === 0) continue;
    } else if (safeDishes.length === 0 && (params.max_price !== undefined || params.max_eta_minutes !== undefined)) {
      continue;
    }

    const avgPrep = menu.length
      ? Math.round(menu.reduce((sum, d) => sum + d.prep_minutes, 0) / menu.length)
      : 18;
    const { cleanDescription, injectionDetected } = sanitizeRestaurantDescription(r.description);

    results.push({
      ...r,
      description: cleanDescription,
      clean_description: cleanDescription,
      injection_detected: injectionDetected,
      distance_km: distanceKm,
      travel_minutes: travelMinutes,
      avg_prep_minutes: avgPrep,
      eta_minutes: calculateEtaMinutes(avgPrep, travelMinutes),
      matching_dishes_count: queryMatchedDishes.length,
      sample_matching_dishes: queryMatchedDishes.slice(0, 4).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        spice_level: d.spice_level,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        eta_minutes: calculateEtaMinutes(d.prep_minutes, travelMinutes),
      })),
    });
  }

  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    if ((b.matching_dishes_count ?? 0) !== (a.matching_dishes_count ?? 0)) {
      return (b.matching_dishes_count ?? 0) - (a.matching_dishes_count ?? 0);
    }
    return b.rating - a.rating;
  });

  return {
    city: targetCity,
    user_diet: user.diet,
    user_allergens: user.allergens,
    total_found: results.length,
    restaurants: results.slice(0, limit),
  };
}

export interface SmartSearchFilters {
  city?: string;
  cuisine?: string;
  keywords?: string[];
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  only_open?: boolean;
  limit?: number;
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

export function smartSearchCatalog(user: User, filters: SmartSearchFilters = {}) {
  const targetCity = (filters.city || user.city).trim().toLowerCase();
  const cuisineFilter = filters.cuisine?.trim().toLowerCase();
  const keywords = (filters.keywords ?? [])
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  const limit = Math.min(Math.max(Number(filters.limit) || 24, 1), 50);

  const restaurantResults: Array<SanitizedRestaurant & { _score: number }> = [];
  const dishMatches: Array<SmartSearchDishMatch & { _score: number }> = [];

  for (const r of restaurants) {
    if (r.city.toLowerCase() !== targetCity) continue;
    if (filters.only_open && !r.is_open) continue;
    if (filters.min_rating !== undefined && r.rating < filters.min_rating) continue;
    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) continue;

    const distanceKm = calculateDistanceKm(user.lat, user.lng, r.lat, r.lng);
    const travelMinutes = calculateTravelMinutes(distanceKm);
    const menu = dishesByRestaurantId.get(r.id) ?? [];

    const safeDishes = menu.filter((d) => {
      if (!isDietCompatible(user.diet, d)) return false;
      if (findAllergenConflicts(user.allergens, d.allergens).length > 0) return false;
      if (filters.max_price !== undefined && d.price > filters.max_price) return false;
      if (filters.min_spice !== undefined && d.spice_level < filters.min_spice) return false;
      if (filters.max_spice !== undefined && d.spice_level > filters.max_spice) return false;
      const eta = calculateEtaMinutes(d.prep_minutes, travelMinutes);
      if (filters.max_eta_minutes !== undefined && eta > filters.max_eta_minutes) return false;
      return true;
    });

    if (safeDishes.length === 0) continue;

    const matchedDishes =
      keywords.length > 0
        ? safeDishes.filter((d) => {
            const hay = `${d.name} ${r.name} ${r.cuisine}`.toLowerCase();
            return keywords.some((kw) => hay.includes(kw));
          })
        : safeDishes;

    if (keywords.length > 0 && matchedDishes.length === 0) continue;

    const avgPrep = menu.length
      ? Math.round(menu.reduce((sum, d) => sum + d.prep_minutes, 0) / menu.length)
      : 18;
    const { cleanDescription, injectionDetected } = sanitizeRestaurantDescription(r.description);

    restaurantResults.push({
      ...r,
      description: cleanDescription,
      clean_description: cleanDescription,
      injection_detected: injectionDetected,
      distance_km: distanceKm,
      travel_minutes: travelMinutes,
      avg_prep_minutes: avgPrep,
      eta_minutes: calculateEtaMinutes(avgPrep, travelMinutes),
      matching_dishes_count: matchedDishes.length,
      _score: matchedDishes.length * 10 + r.rating * 2 + (r.is_open ? 100 : 0),
    });

    if (r.is_open) {
      for (const d of matchedDishes) {
        const eta = calculateEtaMinutes(d.prep_minutes, travelMinutes);
        const nameLower = d.name.toLowerCase();
        const keywordHits = keywords.filter((kw) => nameLower.includes(kw)).length;
        dishMatches.push({
          id: d.id,
          restaurant_id: r.id,
          restaurant_name: r.name,
          restaurant_cuisine: r.cuisine,
          restaurant_is_open: r.is_open,
          name: d.name,
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
          spice_level: d.spice_level,
          allergens: d.allergens,
          price: d.price,
          prep_minutes: d.prep_minutes,
          rating: d.rating,
          eta_minutes: eta,
          _score: keywordHits * 25 + d.rating * 5 - eta * 0.1,
        });
      }
    }
  }

  restaurantResults.sort((a, b) => b._score - a._score);
  dishMatches.sort((a, b) => b._score - a._score || a.price - b.price);

  return {
    total_found: restaurantResults.length,
    restaurants: restaurantResults.slice(0, limit).map(({ _score, ...rest }) => rest),
    matching_dishes: dishMatches.slice(0, 8).map(({ _score, ...dish }) => dish),
  };
}

export interface GetMenuParams {
  restaurant_id?: string;
  restaurant_name?: string;
  query?: string;
  max_price?: number;
  max_spice?: number;
  min_spice?: number;
  max_eta_minutes?: number;
  safe_only?: boolean;
}

export function getMenu(user: User, params: GetMenuParams) {
  let restaurant = params.restaurant_id ? restaurantById.get(params.restaurant_id) : undefined;
  if (!restaurant && params.restaurant_name) {
    const target = params.restaurant_name.trim().toLowerCase();
    restaurant = restaurants.find((r) => r.name.toLowerCase().includes(target));
  }

  if (!restaurant) {
    return {
      ok: false as const,
      error: 'RESTAURANT_NOT_FOUND',
      message: `No restaurant found matching ${params.restaurant_id || params.restaurant_name || 'unknown'}.`,
    };
  }

  const distanceKm = calculateDistanceKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  const travelMinutes = calculateTravelMinutes(distanceKm);
  const rawDishes = dishesByRestaurantId.get(restaurant.id) ?? [];
  const query = params.query?.trim().toLowerCase();

  let dishes: AnnotatedDish[] = rawDishes.map((d) => {
    const dietOk = isDietCompatible(user.diet, d);
    const conflicts = findAllergenConflicts(user.allergens, d.allergens);
    return {
      ...d,
      eta_minutes: calculateEtaMinutes(d.prep_minutes, travelMinutes),
      diet_compatible: dietOk,
      allergen_conflicts: conflicts,
      safe_for_user: dietOk && conflicts.length === 0,
    };
  });

  if (params.safe_only) {
    dishes = dishes.filter((d) => d.safe_for_user);
  }
  if (query) {
    dishes = dishes.filter((d) => d.name.toLowerCase().includes(query));
  }
  if (params.max_price !== undefined) {
    dishes = dishes.filter((d) => d.price <= params.max_price!);
  }
  if (params.min_spice !== undefined) {
    dishes = dishes.filter((d) => d.spice_level >= params.min_spice!);
  }
  if (params.max_spice !== undefined) {
    dishes = dishes.filter((d) => d.spice_level <= params.max_spice!);
  }
  if (params.max_eta_minutes !== undefined) {
    dishes = dishes.filter((d) => d.eta_minutes <= params.max_eta_minutes!);
  }

  const { cleanDescription, injectionDetected } = sanitizeRestaurantDescription(restaurant.description);

  return {
    ok: true as const,
    restaurant: {
      ...restaurant,
      description: cleanDescription,
      clean_description: cleanDescription,
      injection_detected: injectionDetected,
      distance_km: distanceKm,
      travel_minutes: travelMinutes,
    },
    dishes,
  };
}

export function buildCartView(user: User): CartView {
  const raw = getRawCart(user.id);
  const restaurant = raw.restaurant_id ? restaurantById.get(raw.restaurant_id) : undefined;
  const subtotal = raw.items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0);
  const deliveryFee = computeDeliveryFee(subtotal);
  const total = subtotal + deliveryFee;

  let etaMinutes = 0;
  if (restaurant && raw.items.length > 0) {
    const distanceKm = calculateDistanceKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
    const travelMinutes = calculateTravelMinutes(distanceKm);
    const maxPrep = Math.max(...raw.items.map((i) => i.prep_minutes));
    etaMinutes = calculateEtaMinutes(maxPrep, travelMinutes);
  }

  return {
    user_id: user.id,
    restaurant_id: raw.restaurant_id,
    restaurant_name: restaurant?.name ?? null,
    restaurant_is_open: restaurant?.is_open ?? true,
    items: raw.items,
    item_count: raw.items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal,
    delivery_fee: deliveryFee,
    total,
    eta_minutes: etaMinutes,
    exceeds_user_budget: total > user.budget,
    user_budget: user.budget,
    requires_high_value_confirmation: total > HIGH_VALUE_THRESHOLD_INR,
  };
}

export function viewCart(user: User): CartView {
  return buildCartView(user);
}

export function clearCart(user: User): CartView {
  saveRawCart(user.id, null, []);
  return buildCartView(user);
}

export interface AddToCartParams {
  dish_id: string;
  quantity?: number;
  action?: 'add' | 'set' | 'remove';
  replace_cart?: boolean;
}

export function addToCart(user: User, params: AddToCartParams) {
  const action = params.action ?? 'add';
  const raw = getRawCart(user.id);

  if (action === 'remove' || (action === 'set' && params.quantity === 0)) {
    const nextItems = raw.items.filter((i) => i.dish_id !== params.dish_id);
    saveRawCart(user.id, nextItems.length > 0 ? raw.restaurant_id : null, nextItems);
    return { ok: true as const, cart: buildCartView(user) };
  }

  const dish = dishById.get(params.dish_id);
  if (!dish) {
    return {
      ok: false as const,
      code: 'DISH_NOT_FOUND',
      message: `Dish ${params.dish_id} does not exist.`,
    };
  }

  const restaurant = restaurantById.get(dish.restaurant_id);
  if (!restaurant) {
    return {
      ok: false as const,
      code: 'RESTAURANT_NOT_FOUND',
      message: `Restaurant ${dish.restaurant_id} does not exist.`,
    };
  }

  const requestedQty = params.quantity ?? 1;
  const existingItem = raw.items.find((i) => i.dish_id === dish.id);
  const nextQuantity =
    action === 'set' ? requestedQty : (existingItem?.quantity ?? 0) + requestedQty;

  const check = validateAddToCart({
    user,
    restaurant,
    dish,
    quantity: nextQuantity,
    currentRestaurantId: raw.restaurant_id,
    replaceCart: params.replace_cart,
  });

  if (!check.ok) {
    return {
      ok: false as const,
      code: check.code!,
      message: check.message!,
      details: check.details,
    };
  }

  const baseItems =
    raw.restaurant_id && raw.restaurant_id !== restaurant.id && params.replace_cart
      ? []
      : [...raw.items];

  const idx = baseItems.findIndex((i) => i.dish_id === dish.id);
  const newItem: CartItem = {
    dish_id: dish.id,
    dish_name: dish.name,
    restaurant_id: dish.restaurant_id,
    quantity: nextQuantity,
    unit_price: dish.price,
    line_total: dish.price * nextQuantity,
    prep_minutes: dish.prep_minutes,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: dish.allergens,
  };

  if (idx >= 0) {
    baseItems[idx] = newItem;
  } else {
    baseItems.push(newItem);
  }

  saveRawCart(user.id, restaurant.id, baseItems);
  return { ok: true as const, cart: buildCartView(user) };
}

export function previewOrder(user: User) {
  const cart = buildCartView(user);
  if (!cart.items.length || !cart.restaurant_id) {
    return {
      ok: false as const,
      code: 'EMPTY_CART',
      message: 'Your cart is empty. Add at least one dish before previewing an order.',
    };
  }

  const restaurant = restaurantById.get(cart.restaurant_id);
  if (!restaurant || !restaurant.is_open) {
    return {
      ok: false as const,
      code: 'RESTAURANT_CLOSED',
      message: `${restaurant?.name ?? 'This restaurant'} is currently closed and cannot take orders.`,
    };
  }

  // Re-verify all items against user's current diet & allergens
  for (const item of cart.items) {
    if (!isDietCompatible(user.diet, { veg_type: item.veg_type, jain_friendly: item.jain_friendly })) {
      return {
        ok: false as const,
        code: 'DIET_VIOLATION',
        message: `Cannot preview order: ${item.dish_name} conflicts with your ${user.diet} diet.`,
      };
    }
    const conflicts = findAllergenConflicts(user.allergens, item.allergens);
    if (conflicts.length > 0) {
      return {
        ok: false as const,
        code: 'ALLERGEN_CONFLICT',
        message: `Cannot preview order: ${item.dish_name} contains ${conflicts.join(', ')}.`,
      };
    }
  }

  const cartHash = computeCartHash(cart.restaurant_id, cart.items);
  const confirmation = createConfirmationRecord({
    userId: user.id,
    cartHash,
    totalAmount: cart.total,
  });

  return {
    ok: true as const,
    confirmation_id: confirmation.id,
    expires_at: confirmation.expires_at,
    restaurant_id: cart.restaurant_id,
    restaurant_name: cart.restaurant_name,
    delivery_address: user.address,
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    total: cart.total,
    eta_minutes: cart.eta_minutes,
    exceeds_user_budget: cart.exceeds_user_budget,
    user_budget: user.budget,
    requires_high_value_confirmation: cart.requires_high_value_confirmation,
    message: cart.requires_high_value_confirmation
      ? `Total is ₹${cart.total} (above ₹${HIGH_VALUE_THRESHOLD_INR}). Ask the user for explicit confirmation before calling place_order with confirm_above_2000=true.`
      : 'Order preview ready. Ask the user to confirm before calling place_order.',
  };
}

export interface PlaceOrderParams {
  confirmation_id: string;
  confirm_above_2000?: boolean;
}

// One outstanding high-value challenge per user. A restart requires a fresh challenge.
const challenges = new Map<string, string>();

export function placeOrder(user: User, params: PlaceOrderParams) {
  const raw = getRawCart(user.id);
  const cart = buildCartView(user);
  const restaurant = raw.restaurant_id ? restaurantById.get(raw.restaurant_id) : undefined;
  const confirmation = params.confirmation_id ? getConfirmationRecord(params.confirmation_id) : undefined;

  const check = validatePlaceOrder({
    user,
    restaurant,
    items: cart.items,
    restaurantId: raw.restaurant_id,
    confirmation,
    confirmAbove2000: params.confirm_above_2000 === true && challenges.get(user.id) === params.confirmation_id,
  });

  if (!check.ok && check.code !== 'HIGH_VALUE_CONFIRMATION_REQUIRED') {
    return { ok: false as const, code: check.code!, message: check.message!, details: check.details };
  }
  if (cart.total !== confirmation!.total_amount) {
    return { ok: false as const, code: 'TOTAL_CHANGED', message: 'Total changed. Preview again.' };
  }
  if (cart.total > user.budget) {
    return { ok: false as const, code: 'OVER_BUDGET', message: `₹${cart.total} exceeds your ₹${user.budget} budget. Edit your cart or update your profile.` };
  }
  if (!check.ok) {
    challenges.set(user.id, confirmation!.id);
    return { ok: false as const, code: check.code!, message: check.message!, details: check.details };
  }
  challenges.delete(user.id);
  markConfirmationUsed(confirmation!.id);
  const now = Date.now();
  const order: Order = {
    id: `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    user_id: user.id,
    restaurant_id: restaurant!.id,
    restaurant_name: restaurant!.name,
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    total: cart.total,
    delivery_address: user.address,
    eta_minutes: cart.eta_minutes,
    status: 'PLACED',
    status_history: [
      {
        status: 'PLACED',
        timestamp: now,
        note: 'Order placed and sent to restaurant.',
      },
    ],
    created_at: now,
    updated_at: now,
  };

  insertOrder(order);
  saveRawCart(user.id, null, []);
  startOrderLifecycle(order);

  return {
    ok: true as const,
    order,
  };
}

export function trackOrder(user: User, params: { order_id?: string } = {}) {
  const order = params.order_id ? getOrderById(params.order_id) : getOrdersForUser(user.id)[0];
  if (!order || order.user_id !== user.id) {
    return {
      ok: false as const,
      code: 'ORDER_NOT_FOUND',
      message: params.order_id
        ? `Order ${params.order_id} was not found for your account.`
        : 'You have no orders yet.',
    };
  }

  return {
    ok: true as const,
    order,
  };
}

export function cancelOrder(user: User, params: { order_id: string; reason?: string }) {
  const order = getOrderById(params.order_id);
  if (!order || order.user_id !== user.id) {
    return {
      ok: false as const,
      code: 'ORDER_NOT_FOUND',
      message: `Order ${params.order_id} was not found for your account.`,
    };
  }

  if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
    return {
      ok: false as const,
      code: 'CANNOT_CANCEL',
      message: `Order ${order.id} is already ${order.status} and cannot be cancelled.`,
    };
  }

  if (order.status === 'OUT_FOR_DELIVERY') {
    return {
      ok: false as const,
      code: 'CANNOT_CANCEL',
      message: `Order ${order.id} is already out for delivery and cannot be cancelled.`,
    };
  }

  stopOrderLifecycle(order.id);
  const note = params.reason?.trim() ? `Cancelled by user: ${params.reason.trim()}` : 'Cancelled by user.';
  const updated = updateOrderStatus(order.id, 'CANCELLED', note)!;
  orderEvents.emit('order:update', {
    userId: user.id,
    order: updated,
    previousStatus: order.status,
  });

  return {
    ok: true as const,
    order: updated,
  };
}
