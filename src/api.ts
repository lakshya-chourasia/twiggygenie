import type {
  CartView,
  ChatMessage,
  CityInfo,
  DishItem,
  GroupCart,
  Order,
  OrderPreview,
  RestaurantItem,
  SmartSearchResponse,
  ToolCallTrace,
  UserProfile,
} from './types';

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
  if (!res.ok) {
    throw new Error(data.message || data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  demoLogin(email = 'ananya@twiggy.in') {
    return requestJson<{ token: string; user: UserProfile }>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },
  login(email: string, password: string) {
    return requestJson<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  signup(payload: {
    email: string;
    password: string;
    name: string;
    city: string;
    address: string;
    diet: string;
    allergens: string[];
    budget: number;
  }) {
    return requestJson<{ token: string; user: UserProfile }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getMe(token: string) {
    return requestJson<{ user: UserProfile; orders_count: number; favorite_restaurant: string | null }>(
      '/api/me',
      {},
      token
    );
  },
  updateProfile(token: string, updates: Partial<UserProfile>) {
    return requestJson<{ user: UserProfile }>(
      '/api/me',
      { method: 'PATCH', body: JSON.stringify(updates) },
      token
    );
  },
  getCities() {
    return requestJson<{ cities: CityInfo[] }>('/api/cities');
  },
  searchRestaurants(
    token: string,
    params: {
      city?: string;
      cuisine?: string;
      query?: string;
      veg_only?: boolean;
      max_price?: number;
      max_eta_minutes?: number;
      only_open?: boolean;
    }
  ) {
    const qs = new URLSearchParams();
    if (params.city) qs.set('city', params.city);
    if (params.cuisine) qs.set('cuisine', params.cuisine);
    if (params.query) qs.set('query', params.query);
    if (params.veg_only) qs.set('veg_only', 'true');
    if (params.max_price) qs.set('max_price', String(params.max_price));
    if (params.max_eta_minutes) qs.set('max_eta_minutes', String(params.max_eta_minutes));
    if (params.only_open) qs.set('only_open', 'true');
    return requestJson<{ total_found: number; restaurants: RestaurantItem[] }>(
      `/api/restaurants?${qs.toString()}`,
      {},
      token
    );
  },
  smartSearch(token: string, body: { query: string; city?: string }) {
    return requestJson<SmartSearchResponse>(
      '/api/smart-search',
      { method: 'POST', body: JSON.stringify(body) },
      token
    );
  },
  getMenu(token: string, restaurantId: string) {
    return requestJson<{ ok: boolean; restaurant: RestaurantItem; dishes: DishItem[] }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu`,
      {},
      token
    );
  },
  getCart(token: string) {
    return requestJson<CartView>('/api/cart', {}, token);
  },
  updateCartItem(
    token: string,
    body: { dish_id: string; quantity?: number; action?: 'add' | 'set' | 'remove'; replace_cart?: boolean }
  ) {
    return requestJson<{ ok: boolean; cart: CartView }>(
      '/api/cart/items',
      { method: 'POST', body: JSON.stringify(body) },
      token
    );
  },
  clearCart(token: string) {
    return requestJson<{ ok: boolean; cart: CartView }>('/api/cart', { method: 'DELETE' }, token);
  },
  previewOrder(token: string) {
    return requestJson<OrderPreview>('/api/orders/preview', { method: 'POST' }, token);
  },
  placeOrder(token: string, body: { confirmation_id: string; confirm_above_2000?: boolean }) {
    return requestJson<{ ok: boolean; order: Order }>(
      '/api/orders',
      { method: 'POST', body: JSON.stringify(body) },
      token
    );
  },
  getOrders(token: string) {
    return requestJson<{ orders: Order[] }>('/api/orders', {}, token);
  },
  cancelOrder(token: string, orderId: string) {
    return requestJson<{ ok: boolean; order: Order }>(
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason: 'Cancelled from app' }) },
      token
    );
  },
  advanceOrder(token: string, orderId: string) {
    return requestJson<{ ok: boolean; order: Order }>(
      `/api/orders/${encodeURIComponent(orderId)}/advance`,
      { method: 'POST' },
      token
    );
  },
  getChatHistory(token: string) {
    return requestJson<{ messages: ChatMessage[] }>('/api/chat/history', {}, token);
  },
  clearChatHistory(token: string) {
    return requestJson<{ ok: boolean }>('/api/chat/history', { method: 'DELETE' }, token);
  },
  speakText(token: string, body: { text: string; voice?: string }) {
    return requestJson<{ audioBase64: string; mimeType: string; voice: string }>(
      '/api/voice/speak',
      { method: 'POST', body: JSON.stringify(body) },
      token
    );
  },
  transcribeAudio(token: string, body: { audioBase64: string; mimeType?: string }) {
    return requestJson<{ transcript: string }>(
      '/api/voice/transcribe',
      { method: 'POST', body: JSON.stringify(body) },
      token
    );
  },
  createGroupCart(token: string, restaurantId?: string | null) {
    return requestJson<{ group: GroupCart }>(
      '/api/group-carts',
      { method: 'POST', body: JSON.stringify({ restaurant_id: restaurantId ?? undefined }) },
      token
    );
  },
  getGroupCart(groupId: string) {
    return requestJson<{ group: GroupCart; restaurant?: RestaurantItem }>(`/api/group-carts/${groupId}`);
  },
  addToGroupCart(groupId: string, body: { participant_name: string; dish_id: string; quantity: number }) {
    return requestJson<{ group: GroupCart }>(`/api/group-carts/${groupId}/items`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  importGroupCart(token: string, groupId: string) {
    return requestJson<{ ok: boolean; cart: CartView; skipped: Array<{ dish_name: string; reason: string }> }>(
      `/api/group-carts/${groupId}/import`,
      { method: 'POST' },
      token
    );
  },
  async streamChat(
    token: string,
    message: string,
    handlers: {
      onToolStart?: (tool: { id: string; name: string; args: Record<string, unknown> }) => void;
      onToolResult?: (trace: ToolCallTrace) => void;
      onTextDelta?: (text: string) => void;
      onCartUpdated?: (cart: CartView) => void;
      onOrderCreated?: (order: Order) => void;
      onDone?: (payload: { reply: string; toolCalls: ToolCallTrace[] }) => void;
      onError?: (message: string) => void;
    }
  ) {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message }),
    });

    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({ error: 'Chat request failed' }));
      throw new Error((errData as { error?: string }).error || 'Chat stream failed');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const lines = frame.split('\n');
        let eventName = 'message';
        let dataStr = '';
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataStr += line.slice(5).trim();
          }
        }
        if (!dataStr) continue;
        const payload = JSON.parse(dataStr);
        switch (eventName) {
          case 'tool_start':
            handlers.onToolStart?.(payload);
            break;
          case 'tool_result':
            handlers.onToolResult?.(payload);
            break;
          case 'text_delta':
            handlers.onTextDelta?.(payload.text ?? '');
            break;
          case 'cart_updated':
            handlers.onCartUpdated?.(payload);
            break;
          case 'order_created':
            handlers.onOrderCreated?.(payload);
            break;
          case 'done':
            handlers.onDone?.(payload);
            break;
          case 'error':
            handlers.onError?.(payload.message ?? 'Unknown error');
            break;
        }
      }
    }
  },
};
