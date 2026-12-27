import { useState } from 'react';
import { Check, Copy, Minus, Plus, Share2, ShoppingBag, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { CartView, GroupCart, Order, OrderPreview, OrderStatus, UserProfile } from '../types';

interface CartOrderPanelProps {
  token: string;
  user: UserProfile;
  cart: CartView | null;
  activeOrder: Order | null;
  onCartUpdated: (cart: CartView) => void;
  onOrderCreated: (order: Order) => void;
  onOrderUpdated: (order: Order) => void;
  onOpenGroupOrder: (groupId: string) => void;
}

const ORDER_STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: 'PLACED', label: 'Placed' },
  { status: 'ACCEPTED', label: 'Accepted' },
  { status: 'PREPARING', label: 'Preparing' },
  { status: 'OUT_FOR_DELIVERY', label: 'On the way' },
  { status: 'DELIVERED', label: 'Delivered' },
];

export function CartOrderPanel({
  token,
  user,
  cart,
  activeOrder,
  onCartUpdated,
  onOrderCreated,
  onOrderUpdated,
  onOpenGroupOrder,
}: CartOrderPanelProps) {
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [challenged, setChallenged] = useState(false);
  const [confirmAbove2000, setConfirmAbove2000] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [groupLink, setGroupLink] = useState<GroupCart | null>(null);
  const [copied, setCopied] = useState(false);

  const handleQty = async (dishId: string, nextQty: number) => {
    setError('');
    setPreview(null);
    setConfirmAbove2000(false);
    try {
      const res = await api.updateCartItem(token, {
        dish_id: dishId,
        quantity: nextQty,
        action: nextQty <= 0 ? 'remove' : 'set',
      });
      onCartUpdated(res.cart);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update cart.');
    }
  };

  const handleClear = async () => {
    setError('');
    setPreview(null);
    setConfirmAbove2000(false);
    try {
      const res = await api.clearCart(token);
      onCartUpdated(res.cart);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear cart.');
    }
  };

  const handlePreview = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await api.previewOrder(token);
      setPreview(res);
      setChallenged(false);
      setConfirmAbove2000(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview order.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview) return;
    setError('');
    setBusy(true);
    try {
      const res = await api.placeOrder(token, {
        confirmation_id: preview.confirmation_id,
        confirm_above_2000: confirmAbove2000,
      });
      setPreview(null);
      setConfirmAbove2000(false);
      onOrderCreated(res.order);
      const updatedCart = await api.getCart(token);
      onCartUpdated(updatedCart);
    } catch (err) {
      if (preview.requires_high_value_confirmation && err instanceof Error && err.message.includes('exceeds ₹2,000')) setChallenged(true);
      setError(err instanceof Error ? err.message : 'Order failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGroup = async () => {
    setError('');
    try {
      const res = await api.createGroupCart(token, cart?.restaurant_id);
      setGroupLink(res.group);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create group link.');
    }
  };

  const handleCopyGroup = async () => {
    if (!groupLink) return;
    const url = `${window.location.origin}/?group=${groupLink.id}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleAdvanceOrder = async () => {
    if (!activeOrder) return;
    setError('');
    try {
      const res = await api.advanceOrder(token, activeOrder.id);
      onOrderUpdated(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to advance order.');
    }
  };

  const handleCancelOrder = async () => {
    if (!activeOrder) return;
    setError('');
    try {
      const res = await api.cancelOrder(token, activeOrder.id);
      onOrderUpdated(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel order.');
    }
  };

  const currentStepIndex = activeOrder
    ? ORDER_STEPS.findIndex((s) => s.status === activeOrder.status)
    : -1;

  return (
    <aside aria-label="Live cart and order status" className="space-y-4">
      {/* Live Cart Card */}
      <div className="rounded-xl border border-[#E5E1D8] bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-[#E5E1D8] pb-3.5">
          <div>
            <h2 className="font-display text-base font-bold text-[#1A1816]">Live Cart</h2>
            <p className="mt-0.5 text-xs text-[#6B655D] truncate max-w-[230px]">
              {cart?.restaurant_name
                ? `${cart.restaurant_name} · ${cart.eta_minutes} min ETA`
                : `Delivering to ${user.city}`}
            </p>
          </div>
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear cart"
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-[#6B655D] hover:bg-[#F3F1EC] hover:text-[#1A1816]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            {error}
          </div>
        )}

        {!cart || cart.items.length === 0 ? (
          <div className="py-8 text-center">
            <ShoppingBag className="mx-auto h-7 w-7 text-[#B0A99F]" />
            <p className="mt-2.5 text-sm font-medium text-[#1A1816]">Your cart is empty</p>
            <p className="mt-1 text-xs text-[#6B655D]">
              Ask Genie to pick dishes or add safe items from Browse Menu.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <ul className="divide-y divide-[#E5E1D8]" data-testid="cart-items-list">
              {cart.items.map((item) => (
                <li key={item.dish_id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[#1A1816] truncate">
                      {item.dish_name}
                    </div>
                    <div className="mt-0.5 text-xs text-[#6B655D] tabular-nums">
                      ₹{item.unit_price} · Spice {item.spice_level}/5 · {item.veg_type}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="inline-flex items-center rounded-lg border border-[#E5E1D8] bg-[#FAF9F6]">
                      <button
                        type="button"
                        onClick={() => void handleQty(item.dish_id, item.quantity - 1)}
                        aria-label={`Decrease ${item.dish_name}`}
                        className="p-1.5 text-[#4A453F] hover:text-[#1A1816]"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="px-2 text-xs font-mono font-semibold tabular-nums text-[#1A1816]">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleQty(item.dish_id, item.quantity + 1)}
                        aria-label={`Increase ${item.dish_name}`}
                        className="p-1.5 text-[#4A453F] hover:text-[#1A1816]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="w-14 text-right text-sm font-mono font-semibold tabular-nums text-[#1A1816]">
                      ₹{item.line_total}
                    </span>
                  </div>
                </li>
              ))}
            </ul>

            <div className="border-t border-[#E5E1D8] pt-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-[#6B655D]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between text-[#6B655D]">
                <span>Delivery fee (free above ₹399)</span>
                <span className="font-mono tabular-nums">
                  {cart.delivery_fee === 0 ? 'Free' : `₹${cart.delivery_fee}`}
                </span>
              </div>
              <div className="flex justify-between border-t border-[#E5E1D8] pt-2 text-sm font-bold text-[#1A1816]">
                <span>Total</span>
                <span className="font-mono tabular-nums">₹{cart.total}</span>
              </div>
              <div className="text-[11px] text-[#6B655D]">
                Deliver to: {user.address}
              </div>
            </div>

            {cart.exceeds_user_budget && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Total (₹{cart.total}) is above your default budget of ₹{cart.user_budget}.
              </div>
            )}

            {!preview ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePreview()}
                className="w-full rounded-lg bg-[#E85D04] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#D14F00] disabled:opacity-60"
              >
                {busy ? 'Preparing preview...' : 'Preview Order'}
              </button>
            ) : (
              <div className="rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] p-3.5 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1A1816]">Confirmation ready</span>
                  <span className="font-mono text-[#6B655D]">{preview.confirmation_id}</span>
                </div>

                {challenged && (
                  <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmAbove2000}
                      onChange={(e) => setConfirmAbove2000(e.target.checked)}
                      className="mt-0.5 accent-[#E85D04]"
                    />
                    <span>
                      High-value safeguard: confirm placing this order of ₹{preview.total} (above ₹2,000).
                    </span>
                  </label>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="flex-1 rounded-lg border border-[#E5E1D8] bg-white px-3 py-2 text-xs font-semibold text-[#1A1816] hover:bg-[#F3F1EC]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={
                      busy || (challenged && !confirmAbove2000)
                    }
                    onClick={() => void handlePlaceOrder()}
                    className="flex-1 rounded-lg bg-[#1A1816] px-3 py-2 text-xs font-semibold text-white hover:bg-[#332F2B] disabled:opacity-50"
                  >
                    {busy ? 'Placing...' : 'Confirm & Place'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Group Order Share Bonus */}
        <div className="mt-4 border-t border-[#E5E1D8] pt-3">
          {!groupLink ? (
            <button
              type="button"
              onClick={() => void handleCreateGroup()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#1A1816] hover:bg-[#F3F1EC]"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Start Group Order Link</span>
            </button>
          ) : (
            <div className="rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1A1816]">Group link ready</span>
                <button
                  type="button"
                  onClick={() => onOpenGroupOrder(groupLink.id)}
                  className="font-semibold text-[#E85D04] hover:underline"
                >
                  Open page
                </button>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded bg-white px-2 py-1 text-[11px] font-mono text-[#4A453F] border border-[#E5E1D8]">
                  /?group={groupLink.id}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyGroup()}
                  aria-label="Copy group order link"
                  className="rounded border border-[#E5E1D8] bg-white p-1.5 text-[#1A1816] hover:bg-[#F3F1EC]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live Active Order Tracker */}
      {activeOrder && (
        <div
          className="rounded-xl border border-[#E5E1D8] bg-white p-5 space-y-4"
          data-testid="live-order-tracker"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#6B655D]">
                Live order · <span className="font-mono">{activeOrder.id}</span>
              </div>
              <h3 className="mt-0.5 font-display text-base font-bold text-[#1A1816]">
                {activeOrder.restaurant_name}
              </h3>
              <div className="mt-0.5 text-xs text-[#6B655D] tabular-nums">
                ₹{activeOrder.total} · {activeOrder.eta_minutes} min ETA
              </div>
            </div>
            <span className="font-mono text-xs font-semibold text-[#E85D04] whitespace-nowrap">
              {activeOrder.status.replace(/_/g, ' ')}
            </span>
          </div>

          {activeOrder.status !== 'CANCELLED' && (
            <ol className="space-y-2">
              {ORDER_STEPS.map((step, idx) => {
                const done = idx <= currentStepIndex;
                return (
                  <li key={step.status} className="flex items-center gap-2.5 text-xs">
                    <span
                      aria-hidden="true"
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-mono ${
                        done
                          ? 'border-[#E85D04] bg-[#E85D04] text-white'
                          : 'border-[#E5E1D8] bg-[#FAF9F6] text-[#8E887E]'
                      }`}
                    >
                      {done ? '✓' : idx + 1}
                    </span>
                    <span className={done ? 'font-semibold text-[#1A1816]' : 'text-[#8E887E]'}>
                      {step.label}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}

          {activeOrder.status !== 'DELIVERED' && activeOrder.status !== 'CANCELLED' && (
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleAdvanceOrder()}
                className="flex-1 rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] px-3 py-1.5 text-xs font-semibold text-[#1A1816] hover:bg-[#F3F1EC]"
              >
                Advance Stage
              </button>
              {activeOrder.status !== 'OUT_FOR_DELIVERY' && (
                <button
                  type="button"
                  onClick={() => void handleCancelOrder()}
                  className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  Cancel
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
