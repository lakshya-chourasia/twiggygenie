import { useState } from 'react';
import { api } from '../api';
import type { Order } from '../types';

interface OrdersViewProps {
  token: string;
  orders: Order[];
  onOrderUpdated: (order: Order) => void;
}

export function OrdersView({ token, orders, onOrderUpdated }: OrdersViewProps) {
  const [error, setError] = useState('');

  const handleAdvance = async (orderId: string) => {
    setError('');
    try {
      const res = await api.advanceOrder(token, orderId);
      onOrderUpdated(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to advance order.');
    }
  };

  const handleCancel = async (orderId: string) => {
    setError('');
    try {
      const res = await api.cancelOrder(token, orderId);
      onOrderUpdated(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel order.');
    }
  };

  return (
    <section aria-label="Order history and live tracking" className="mx-auto max-w-4xl space-y-5">
      <div className="border-b border-[#E5E1D8] pb-4">
        <h1 className="font-display text-2xl font-bold text-[#1A1816]">Your Orders</h1>
        <p className="mt-1 text-sm text-[#6B655D]">
          Real-time order updates pushed automatically from the kitchen simulator.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="rounded-xl border border-[#E5E1D8] bg-white p-10 text-center">
          <p className="text-sm font-semibold text-[#1A1816]">No orders yet</p>
          <p className="mt-1 text-xs text-[#6B655D]">
            Place an order through Genie Chat or Browse Menu to track its live delivery timeline.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <article
              key={order.id}
              className="rounded-xl border border-[#E5E1D8] bg-white p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E1D8] pb-3.5">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[#6B655D]">
                    <span className="font-mono font-medium text-[#1A1816]">{order.id}</span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(order.created_at).toLocaleString()}</span>
                  </div>
                  <h2 className="mt-1 font-display text-lg font-bold text-[#1A1816]">
                    {order.restaurant_name}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6B655D]">{order.delivery_address}</p>
                </div>

                <div className="text-right">
                  <div className="font-mono text-base font-bold tabular-nums text-[#1A1816]">
                    ₹{order.total}
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-[#E85D04]">
                    {order.status.replace(/_/g, ' ')}
                  </div>
                </div>
              </div>

              <ul className="space-y-1.5 text-sm">
                {order.items.map((item) => (
                  <li key={item.dish_id} className="flex justify-between text-[#1A1816]">
                    <span>
                      {item.quantity}x {item.dish_name}
                    </span>
                    <span className="font-mono tabular-nums text-[#4A453F]">
                      ₹{item.line_total}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="border-t border-[#E5E1D8] pt-3">
                <div className="text-xs font-semibold text-[#1A1816]">Timeline</div>
                <ul className="mt-2 space-y-1.5 text-xs text-[#6B655D]">
                  {order.status_history.map((entry, idx) => (
                    <li key={`${entry.status}-${idx}`} className="flex items-center justify-between gap-4">
                      <span>
                        <strong className="font-medium text-[#1A1816]">
                          {entry.status.replace(/_/g, ' ')}
                        </strong>{' '}
                        — {entry.note}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {new Date(entry.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleAdvance(order.id)}
                    className="rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] px-3.5 py-1.5 text-xs font-semibold text-[#1A1816] hover:bg-[#F3F1EC]"
                  >
                    Advance Stage
                  </button>
                  {order.status !== 'OUT_FOR_DELIVERY' && (
                    <button
                      type="button"
                      onClick={() => void handleCancel(order.id)}
                      className="rounded-lg border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      Cancel Order
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
