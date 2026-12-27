import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { api } from '../api';
import type { CartView, DishItem, GroupCart, RestaurantItem } from '../types';

interface GroupOrderViewProps {
  groupId: string;
  token: string | null;
  onExit: () => void;
  onImported: (cart: CartView) => void;
}

export function GroupOrderView({
  groupId,
  token,
  onExit,
  onImported,
}: GroupOrderViewProps) {
  const [group, setGroup] = useState<GroupCart | null>(null);
  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string>('');
  const [dishes, setDishes] = useState<DishItem[]>([]);
  const [friendName, setFriendName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadGroup = async () => {
    try {
      const res = await api.getGroupCart(groupId);
      setGroup(res.group);
      const restId = res.group.restaurant_id;
      if (restId) {
        setSelectedRestaurantId(restId);
        const menuRes = await api.getMenu(token || '', restId);
        setDishes(menuRes.dishes);
      } else if (token) {
        const listRes = await api.searchRestaurants(token, {
          city: res.group.city,
          only_open: true,
        });
        setRestaurants(listRes.restaurants);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Group order not found.');
    }
  };

  useEffect(() => {
    void loadGroup();
  }, [groupId]);

  const handleSelectRestaurant = async (id: string) => {
    setSelectedRestaurantId(id);
    setError('');
    try {
      const menuRes = await api.getMenu(token || '', id);
      setDishes(menuRes.dishes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load restaurant menu.');
    }
  };

  const handleFriendAdd = async (dish: DishItem) => {
    if (!friendName.trim()) {
      setError('Enter your name first so the host knows whose dish this is.');
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await api.addToGroupCart(groupId, {
        participant_name: friendName.trim(),
        dish_id: dish.id,
        quantity: 1,
      });
      setGroup(res.group);
      setNotice(`Added ${dish.name} for ${friendName.trim()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add item.');
    }
  };

  const handleImport = async () => {
    if (!token) return;
    setError('');
    setNotice('');
    try {
      const res = await api.importGroupCart(token, groupId);
      onImported(res.cart);
      if (res.skipped.length > 0) {
        setNotice(
          `Imported safe items. Skipped ${res.skipped.length} item(s) blocked by your profile guardrails.`
        );
      } else {
        onExit();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import group cart.');
    }
  };

  return (
    <section aria-label="Shared group order" className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-xl border border-[#E5E1D8] bg-white p-6">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B655D] hover:text-[#1A1816]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Twiggy Genie</span>
        </button>

        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#1A1816]">
              Group Order · {group?.host_name || 'Host'}
            </h1>
            <p className="mt-1 text-sm text-[#6B655D]">
              {group?.restaurant_name
                ? `Ordering from ${group.restaurant_name} (${group.city})`
                : `Pick an open restaurant in ${group?.city || 'Bengaluru'} and add your dishes`}
            </p>
          </div>
          {token && group && group.items.length > 0 && (
            <button
              type="button"
              onClick={() => void handleImport()}
              className="rounded-lg bg-[#E85D04] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D14F00]"
            >
              Import Into My Cart
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
          >
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
            {notice}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-[#E5E1D8] bg-white p-5 space-y-4">
          <div>
            <label htmlFor="friend-name" className="block text-xs font-semibold text-[#1A1816]">
              Your Name
            </label>
            <input
              id="friend-name"
              type="text"
              value={friendName}
              onChange={(e) => setFriendName(e.target.value)}
              placeholder="e.g. Kabir"
              className="mt-1.5 w-full rounded-lg border border-[#E5E1D8] px-3.5 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
            />
          </div>

          {!group?.restaurant_id && restaurants.length > 0 && (
            <div>
              <label htmlFor="group-rest" className="block text-xs font-semibold text-[#1A1816]">
                Choose Restaurant
              </label>
              <select
                id="group-rest"
                value={selectedRestaurantId}
                onChange={(e) => void handleSelectRestaurant(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#E5E1D8] bg-white px-3.5 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
              >
                <option value="">Select a restaurant...</option>
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.cuisine})
                  </option>
                ))}
              </select>
            </div>
          )}

          {dishes.length > 0 && (
            <div className="divide-y divide-[#E5E1D8]">
              {dishes.slice(0, 12).map((dish) => (
                <div key={dish.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <div className="text-sm font-medium text-[#1A1816]">{dish.name}</div>
                    <div className="text-xs text-[#6B655D] tabular-nums">
                      ₹{dish.price} · {dish.veg_type} · Spice {dish.spice_level}/5
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleFriendAdd(dish)}
                    className="rounded-lg bg-[#1A1816] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#332F2B]"
                  >
                    Add
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-[#E5E1D8] bg-white p-5 space-y-3 h-fit">
          <h2 className="font-display text-base font-bold text-[#1A1816]">
            Shared Items ({group?.items.length ?? 0})
          </h2>
          {!group || group.items.length === 0 ? (
            <p className="text-xs text-[#6B655D]">No items added yet.</p>
          ) : (
            <ul className="divide-y divide-[#E5E1D8] text-sm">
              {group.items.map((item, idx) => (
                <li key={`${item.dish_id}-${idx}`} className="flex justify-between py-2">
                  <div>
                    <div className="font-medium text-[#1A1816]">
                      {item.quantity}x {item.dish_name}
                    </div>
                    <div className="text-xs text-[#6B655D]">Added by {item.participant_name}</div>
                  </div>
                  <span className="font-mono tabular-nums text-[#1A1816]">
                    ₹{item.quantity * item.unit_price}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
