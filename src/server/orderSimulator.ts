import { EventEmitter } from 'node:events';
import { appendChatMessage, getOrderById, updateOrderStatus } from './db';
import type { Order, OrderStatus } from './types';

export interface OrderUpdateEvent {
  userId: string;
  order: Order;
  previousStatus: OrderStatus;
}

class OrderSimulatorBus extends EventEmitter {}
export const orderEvents = new OrderSimulatorBus();

const activeTimers = new Map<string, NodeJS.Timeout>();

const NEXT_STAGE: Record<string, { status: OrderStatus; delayMs: number; note: string } | undefined> = {
  PLACED: {
    status: 'ACCEPTED',
    delayMs: 4000,
    note: 'Restaurant confirmed your order and assigned a kitchen station.',
  },
  ACCEPTED: {
    status: 'PREPARING',
    delayMs: 5000,
    note: 'Chef is freshly preparing your dishes.',
  },
  PREPARING: {
    status: 'OUT_FOR_DELIVERY',
    delayMs: 6000,
    note: 'Delivery partner picked up your order and is on the way.',
  },
  OUT_FOR_DELIVERY: {
    status: 'DELIVERED',
    delayMs: 7000,
    note: 'Order delivered. Enjoy your meal!',
  },
};

function scheduleNext(orderId: string, currentStatus: OrderStatus): void {
  const existingTimer = activeTimers.get(orderId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    activeTimers.delete(orderId);
  }

  const next = NEXT_STAGE[currentStatus];
  if (!next) return;

  const timer = setTimeout(() => {
    activeTimers.delete(orderId);
    const current = getOrderById(orderId);
    if (!current || current.status !== currentStatus) return;

    const updated = updateOrderStatus(orderId, next.status, next.note);
    if (!updated) return;

    appendChatMessage({
      user_id: updated.user_id,
      role: 'system_event',
      content: `Order ${updated.id} (${updated.restaurant_name}) is now ${updated.status.replace(/_/g, ' ')}: ${next.note}`,
    });

    orderEvents.emit('order:update', {
      userId: updated.user_id,
      order: updated,
      previousStatus: currentStatus,
    } satisfies OrderUpdateEvent);

    if (updated.status !== 'DELIVERED' && updated.status !== 'CANCELLED') {
      scheduleNext(orderId, updated.status);
    }
  }, next.delayMs);

  timer.unref?.();
  activeTimers.set(orderId, timer);
}

export function startOrderLifecycle(order: Order): void {
  orderEvents.emit('order:update', {
    userId: order.user_id,
    order,
    previousStatus: order.status,
  } satisfies OrderUpdateEvent);
  scheduleNext(order.id, order.status);
}

export function stopOrderLifecycle(orderId: string): void {
  const timer = activeTimers.get(orderId);
  if (timer) {
    clearTimeout(timer);
    activeTimers.delete(orderId);
  }
}

export function advanceOrderStep(orderId: string, userId: string): Order | { error: string } {
  const order = getOrderById(orderId);
  if (!order || order.user_id !== userId) {
    return { error: 'Order not found for this user.' };
  }
  const next = NEXT_STAGE[order.status];
  if (!next) {
    return { error: `Order ${orderId} is already in terminal state ${order.status}.` };
  }
  stopOrderLifecycle(orderId);
  const updated = updateOrderStatus(orderId, next.status, next.note);
  if (!updated) return { error: 'Failed to update order status.' };

  appendChatMessage({
    user_id: updated.user_id,
    role: 'system_event',
    content: `Order ${updated.id} (${updated.restaurant_name}) is now ${updated.status.replace(/_/g, ' ')}: ${next.note}`,
  });

  orderEvents.emit('order:update', {
    userId: updated.user_id,
    order: updated,
    previousStatus: order.status,
  } satisfies OrderUpdateEvent);

  if (updated.status !== 'DELIVERED') {
    scheduleNext(orderId, updated.status);
  }
  return updated;
}
