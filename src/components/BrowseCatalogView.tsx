import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Search, Sparkles, Utensils, X } from 'lucide-react';
import { api } from '../api';
import type {
  CartView,
  DishItem,
  RestaurantItem,
  SmartSearchDishMatch,
  SmartSearchResponse,
  UserProfile,
} from '../types';

interface BrowseCatalogViewProps {
  token: string;
  user: UserProfile;
  onCartUpdated: (cart: CartView) => void;
}

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const CUISINES = [
  'All',
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

const HERO_IMG = '/src/assets/images/hero_indian_feast_1797832979351.jpg';
const CUISINE_CARDS = [
  {
    cuisine: 'Biryani',
    title: 'Fragrant Biryani & Kebabs',
    subtitle: 'Slow-cooked handi biryanis with raita',
    image: '/src/assets/images/cuisine_biryani_1797832975852.jpg',
  },
  {
    cuisine: 'Street Food',
    title: 'Artisanal Chaat & Street Bites',
    subtitle: 'Crisp puris, chutneys, and spice blends',
    image: '/src/assets/images/cuisine_chaat_1797832978715.jpg',
  },
  {
    cuisine: 'Desserts',
    title: 'Saffron & Pistachio Mithai',
    subtitle: 'Warm gulab jamun and chilled rasmalai',
    image: '/src/assets/images/cuisine_desserts_1797832978890.jpg',
  },
];

function ImageWithFallback({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F3F1EC] text-[#6B655D] ${className}`}
      >
        <Utensils className="h-8 w-8 text-[#B0A99F]" />
        <span className="mt-2 text-xs font-medium px-3 text-center">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function BrowseCatalogView({
  token,
  user,
  onCartUpdated,
}: BrowseCatalogViewProps) {
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState('All');
  const [query, setQuery] = useState('');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [maxEta, setMaxEta] = useState<string>('');
  const [onlyOpen, setOnlyOpen] = useState(false);

  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRestaurant, setSelectedRestaurant] = useState<RestaurantItem | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  const [smartResult, setSmartResult] = useState<SmartSearchResponse | null>(null);
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartError, setSmartError] = useState('');
  const [smartCartMsg, setSmartCartMsg] = useState('');
  const [smartCartErr, setSmartCartErr] = useState('');

  const SMART_EXAMPLES = [
    'Spicy veg dinner under ₹300 in 30m',
    'Light comfort lunch',
    'Sweet dessert under ₹200',
  ];

  useEffect(() => {
    setCity(user.city);
  }, [user.city]);

  useEffect(() => {
    if (smartResult) return;
    let cancelled = false;
    setLoading(true);
    api
      .searchRestaurants(token, {
        city,
        cuisine: cuisine === 'All' ? undefined : cuisine,
        query: query.trim() || undefined,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        max_eta_minutes: maxEta ? Number(maxEta) : undefined,
        only_open: onlyOpen,
      })
      .then((res) => {
        if (!cancelled) setRestaurants(res.restaurants);
      })
      .catch(() => {
        if (!cancelled) setRestaurants([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, city, cuisine, query, maxPrice, maxEta, onlyOpen, smartResult]);

  const executeSmartSearch = async (targetQuery: string, targetCity = city) => {
    const trimmed = targetQuery.trim();
    if (!trimmed || smartLoading) return;
    setQuery(trimmed);
    setSmartLoading(true);
    setSmartError('');
    setSmartCartMsg('');
    setSmartCartErr('');
    try {
      const res = await api.smartSearch(token, { query: trimmed, city: targetCity });
      setSmartResult(res);
      setRestaurants(res.restaurants);
    } catch (err) {
      setSmartError(err instanceof Error ? err.message : 'Unable to run Smart Search.');
    } finally {
      setSmartLoading(false);
    }
  };

  const handleSmartSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setSmartResult(null);
      setSmartError('');
      return;
    }
    void executeSmartSearch(query);
  };

  const clearSmartSearch = () => {
    setSmartResult(null);
    setSmartError('');
    setSmartCartMsg('');
    setSmartCartErr('');
    setQuery('');
  };

  const handleAddSmartDish = async (dish: SmartSearchDishMatch) => {
    setSmartCartMsg('');
    setSmartCartErr('');
    try {
      const res = await api.updateCartItem(token, {
        dish_id: dish.id,
        quantity: 1,
        action: 'add',
      });
      onCartUpdated(res.cart);
      setSmartCartMsg(`Added ${dish.name} from ${dish.restaurant_name} to your cart.`);
    } catch (err) {
      setSmartCartErr(err instanceof Error ? err.message : 'Unable to add dish.');
    }
  };

  const openMenu = async (restaurant: RestaurantItem) => {
    setSelectedRestaurant(restaurant);
    setMenuLoading(true);
    setActionError('');
    setActionSuccess('');
    try {
      const res = await api.getMenu(token, restaurant.id);
      setMenuDishes(res.dishes);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load menu.');
      setMenuDishes([]);
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAddDish = async (dish: DishItem) => {
    setActionError('');
    setActionSuccess('');
    try {
      const res = await api.updateCartItem(token, {
        dish_id: dish.id,
        quantity: 1,
        action: 'add',
      });
      onCartUpdated(res.cart);
      setActionSuccess(`Added ${dish.name} to your cart.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to add dish.');
    }
  };

  if (selectedRestaurant) {
    return (
      <section aria-label="Restaurant menu" className="space-y-5">
        <div className="rounded-xl border border-[#E5E1D8] bg-white p-6">
          <button
            type="button"
            onClick={() => {
              setSelectedRestaurant(null);
              setActionError('');
              setActionSuccess('');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B655D] hover:text-[#1A1816]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to {city} restaurants</span>
          </button>

          <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#1A1816]">
                {selectedRestaurant.name}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B655D]">
                <span>{selectedRestaurant.cuisine}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">★ {selectedRestaurant.rating.toFixed(1)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{selectedRestaurant.distance_km} km</span>
                <span aria-hidden="true">·</span>
                <span>{selectedRestaurant.open_hours}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    selectedRestaurant.is_open
                      ? 'font-semibold text-emerald-700'
                      : 'font-semibold text-red-700'
                  }
                >
                  {selectedRestaurant.is_open ? 'Open now' : 'Closed'}
                </span>
              </div>
              <p className="mt-2 text-sm text-[#4A453F] max-w-2xl">
                {selectedRestaurant.clean_description}
              </p>
            </div>
          </div>

          {actionError && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {actionError}
            </div>
          )}
          {actionSuccess && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              {actionSuccess}
            </div>
          )}
        </div>

        {menuLoading ? (
          <div className="rounded-xl border border-[#E5E1D8] bg-white p-8 text-center text-sm text-[#6B655D]">
            Loading menu...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {menuDishes.map((dish) => (
              <div
                key={dish.id}
                className="flex items-start justify-between gap-4 rounded-xl border border-[#E5E1D8] bg-white p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#1A1816] truncate">
                      {dish.name}
                    </h3>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B655D] tabular-nums">
                    <span className="capitalize">{dish.veg_type}</span>
                    {dish.jain_friendly && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 font-medium">Jain-friendly</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>Spice {dish.spice_level}/5</span>
                    <span aria-hidden="true">·</span>
                    <span>{dish.eta_minutes} min ETA</span>
                    <span aria-hidden="true">·</span>
                    <span>★ {dish.rating.toFixed(1)}</span>
                  </div>

                  {dish.allergens.length > 0 && (
                    <div className="mt-1.5 text-xs text-[#6B655D]">
                      Contains: {dish.allergens.join(', ')}
                    </div>
                  )}

                  {!dish.safe_for_user && (
                    <div className="mt-1.5 text-xs font-medium text-red-700">
                      Blocked by profile:{' '}
                      {!dish.diet_compatible
                        ? `not ${user.diet}`
                        : `contains ${dish.allergen_conflicts.join(', ')}`}
                    </div>
                  )}
                </div>

                <div className="flex flex-col items-end gap-2 shrink-0">
                  <span className="font-mono text-sm font-bold tabular-nums text-[#1A1816]">
                    ₹{dish.price}
                  </span>
                  <button
                    type="button"
                    disabled={!selectedRestaurant.is_open}
                    onClick={() => void handleAddDish(dish)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      !selectedRestaurant.is_open
                        ? 'border border-[#E5E1D8] bg-[#F3F1EC] text-[#8E887E] cursor-not-allowed'
                        : dish.safe_for_user
                          ? 'bg-[#1A1816] text-white hover:bg-[#332F2B]'
                          : 'border border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                    }`}
                  >
                    {!selectedRestaurant.is_open ? 'Closed' : 'Add'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section aria-label="Browse restaurants and menus" className="space-y-8">
      {/* Storefront Hero */}
      <div className="overflow-hidden rounded-xl border border-[#E5E1D8] bg-white grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-center">
          <p className="text-xs font-semibold text-[#E85D04]">
            {city} · 120 kitchens · 3,000 curated dishes
          </p>
          <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#1A1816] text-balance">
            Fresh regional kitchens, filtered for your plate.
          </h1>
          <p className="mt-3 text-sm text-[#6B655D] leading-relaxed max-w-xl">
            Every restaurant menu computes real delivery ETAs from kitchen prep time plus distance,
            and strictly blocks conflicting allergens or diets before an item ever enters your cart.
          </p>

          <form onSubmit={handleSmartSearchSubmit} className="mt-6 space-y-2.5">
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <select
                aria-label="Filter city"
                value={city}
                onChange={(e) => {
                  const nextCity = e.target.value;
                  setCity(nextCity);
                  if (smartResult) {
                    void executeSmartSearch(smartResult.query, nextCity);
                  }
                }}
                className="rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] px-3 py-2 text-sm font-medium text-[#1A1816] focus:border-[#E85D04] focus:outline-none shrink-0"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E887E]" />
                <input
                  type="text"
                  aria-label="Smart search dishes or cravings"
                  value={query}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuery(val);
                    if (!val.trim() && smartResult) {
                      setSmartResult(null);
                      setSmartError('');
                    }
                  }}
                  placeholder="Try 'spicy dinner under 300 in 30m'..."
                  className="w-full min-w-0 rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] pl-9 pr-3 py-2 text-sm text-[#1A1816] placeholder:text-[#8E887E] focus:border-[#E85D04] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={smartLoading || !query.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E85D04] px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#D14F00] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-4 w-4" />
                <span>{smartLoading ? 'Searching...' : 'Smart Search'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#6B655D]">
              <span>Try:</span>
              {SMART_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={smartLoading}
                  onClick={() => void executeSmartSearch(example)}
                  className="text-left font-medium text-[#1A1816] underline decoration-[#E5E1D8] underline-offset-4 hover:text-[#E85D04] hover:decoration-[#E85D04] disabled:opacity-50"
                >
                  {example}
                </button>
              ))}
            </div>
          </form>

          {smartError && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
            >
              {smartError}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 min-h-[240px]">
          <ImageWithFallback
            src={HERO_IMG}
            alt="Overhead spread of masala dosa, idli, and sambar"
            className="h-full w-full object-cover"
          />
        </div>
      </div>

      {/* Gemini Smart Search Summary & Direct Dish Matches */}
      {smartResult && (
        <div
          data-testid="smart-search-panel"
          className="rounded-xl border border-[#E5E1D8] bg-white p-5 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E1D8] pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#E85D04]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Smart Search</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-normal text-[#6B655D]">{smartResult.model}</span>
              </div>
              <p className="text-sm font-medium text-[#1A1816]">{smartResult.interpretation}</p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B655D] tabular-nums">
                <span>{smartResult.filters.city}</span>
                {smartResult.filters.cuisine && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{smartResult.filters.cuisine}</span>
                  </>
                )}
                {smartResult.filters.keywords.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Keywords: {smartResult.filters.keywords.join(', ')}</span>
                  </>
                )}
                {smartResult.filters.max_price !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Max ₹{smartResult.filters.max_price}</span>
                  </>
                )}
                {smartResult.filters.max_eta_minutes !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Max {smartResult.filters.max_eta_minutes} min</span>
                  </>
                )}
                {smartResult.filters.min_spice !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Spice ≥ {smartResult.filters.min_spice}/5</span>
                  </>
                )}
                {smartResult.filters.max_spice !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Spice ≤ {smartResult.filters.max_spice}/5</span>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={clearSmartSearch}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E1D8] px-3 py-1.5 text-xs font-medium text-[#4A453F] hover:bg-[#FAF9F6] whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" />
              <span>Clear Smart Search</span>
            </button>
          </div>

          {smartCartErr && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
            >
              {smartCartErr}
            </div>
          )}
          {smartCartMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
              {smartCartMsg}
            </div>
          )}

          {smartResult.matching_dishes.length > 0 && (
            <div className="space-y-3">
              <h2 className="font-display text-base font-bold text-[#1A1816]">
                Top Safe Dish Matches ({smartResult.matching_dishes.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {smartResult.matching_dishes.slice(0, 6).map((dish) => (
                  <div
                    key={dish.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[#1A1816] truncate">
                        {dish.name}
                      </div>
                      <div className="mt-0.5 text-xs text-[#6B655D] truncate">
                        {dish.restaurant_name} · {dish.restaurant_cuisine}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B655D] tabular-nums">
                        <span className="capitalize">{dish.veg_type}</span>
                        <span aria-hidden="true">·</span>
                        <span>Spice {dish.spice_level}/5</span>
                        <span aria-hidden="true">·</span>
                        <span>{dish.eta_minutes} min</span>
                        <span aria-hidden="true">·</span>
                        <span>★ {dish.rating.toFixed(1)}</span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="font-mono text-sm font-bold tabular-nums text-[#1A1816]">
                        ₹{dish.price}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleAddSmartDish(dish)}
                        className="rounded-lg bg-[#1A1816] px-3 py-1 text-xs font-semibold text-white hover:bg-[#332F2B] whitespace-nowrap"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Featured Cuisine Spotlights */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {CUISINE_CARDS.map((card) => (
          <button
            key={card.cuisine}
            type="button"
            onClick={() => {
              setSmartResult(null);
              setCuisine(card.cuisine);
            }}
            className="group overflow-hidden rounded-xl border border-[#E5E1D8] bg-white text-left transition-transform duration-150 hover:-translate-y-0.5"
          >
            <div className="aspect-[4/3] w-full overflow-hidden bg-[#F3F1EC]">
              <ImageWithFallback
                src={card.image}
                alt={card.title}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              />
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-[#E85D04]">{card.cuisine}</div>
              <h2 className="mt-0.5 font-display text-base font-bold text-[#1A1816]">
                {card.title}
              </h2>
              <p className="mt-1 text-xs text-[#6B655D]">{card.subtitle}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-y border-[#E5E1D8] py-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {CUISINES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setSmartResult(null);
                setCuisine(c);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                !smartResult && cuisine === c
                  ? 'bg-[#1A1816] text-white'
                  : 'bg-[#F3F1EC] text-[#4A453F] hover:text-[#1A1816]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <input
            type="number"
            aria-label="Max price in rupees"
            placeholder="Max ₹"
            value={maxPrice}
            onChange={(e) => {
              setSmartResult(null);
              setMaxPrice(e.target.value);
            }}
            className="w-24 rounded-lg border border-[#E5E1D8] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#E85D04] focus:outline-none"
          />
          <input
            type="number"
            aria-label="Max ETA in minutes"
            placeholder="Max min"
            value={maxEta}
            onChange={(e) => {
              setSmartResult(null);
              setMaxEta(e.target.value);
            }}
            className="w-24 rounded-lg border border-[#E5E1D8] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#E85D04] focus:outline-none"
          />
          <label className="inline-flex items-center gap-1.5 text-[#1A1816] font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={onlyOpen}
              onChange={(e) => {
                setSmartResult(null);
                setOnlyOpen(e.target.checked);
              }}
              className="accent-[#E85D04]"
            />
            <span>Open only</span>
          </label>
        </div>
      </div>

      {/* Restaurant Grid */}
      {loading || smartLoading ? (
        <div className="rounded-xl border border-[#E5E1D8] bg-white p-10 text-center text-sm text-[#6B655D]">
          {smartLoading ? `Running Gemini Smart Search in ${city}...` : `Loading restaurants in ${city}...`}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="rounded-xl border border-[#E5E1D8] bg-white p-10 text-center">
          <p className="text-sm font-semibold text-[#1A1816]">No matching restaurants found</p>
          <p className="mt-1 text-xs text-[#6B655D]">
            Try clearing your price, ETA, or cuisine filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((r) => (
            <div
              key={r.id}
              className="flex flex-col justify-between rounded-xl border border-[#E5E1D8] bg-white p-5 transition-colors hover:border-[#1A1816]/30"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#1A1816]">{r.name}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B655D] tabular-nums">
                      <span>{r.cuisine}</span>
                      <span aria-hidden="true">·</span>
                      <span>★ {r.rating.toFixed(1)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{r.eta_minutes} min</span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold whitespace-nowrap ${
                      r.is_open ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {r.is_open ? 'Open' : 'Closed'}
                  </span>
                </div>

                <p className="mt-3 text-xs text-[#4A453F] leading-relaxed">
                  {r.clean_description}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#E5E1D8] pt-3.5 text-xs">
                <span className="text-[#6B655D] tabular-nums">
                  {r.matching_dishes_count ?? 0} safe dishes · {r.distance_km} km
                </span>
                <button
                  type="button"
                  onClick={() => void openMenu(r)}
                  className="font-semibold text-[#E85D04] hover:underline whitespace-nowrap"
                >
                  View Menu
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
