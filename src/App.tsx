import { useEffect, useState } from 'react';
import { api } from './api';
import { AuthModal } from './components/AuthModal';
import { BrowseCatalogView } from './components/BrowseCatalogView';
import { CartOrderPanel } from './components/CartOrderPanel';
import { GenieChatPanel } from './components/GenieChatPanel';
import { GroupOrderView } from './components/GroupOrderView';
import { OrdersView } from './components/OrdersView';
import { ProfileMcpView } from './components/ProfileMcpView';
import { TopBar, type NavTab } from './components/TopBar';
import type { CartView, ChatMessage, Order, UserProfile } from './types';

export default function App() {
  const [token, setToken] = useState<string>('');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('chat');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [cart, setCart] = useState<CartView | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [favoriteRestaurant, setFavoriteRestaurant] = useState<string | null>(null);
  const [bootError, setBootError] = useState('');

  const [groupId, setGroupId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('group');
  });

  const hydrateUserWorkspace = async (authToken: string, profile: UserProfile) => {
    setToken(authToken);
    setUser(profile);
    const [meRes, cartRes, ordersRes, chatRes] = await Promise.all([
      api.getMe(authToken),
      api.getCart(authToken),
      api.getOrders(authToken),
      api.getChatHistory(authToken),
    ]);
    setUser(meRes.user);
    setFavoriteRestaurant(meRes.favorite_restaurant);
    setCart(cartRes);
    setOrders(ordersRes.orders);
    setMessages(chatRes.messages);
  };

  useEffect(() => {
    let cancelled = false;
    api
      .demoLogin('ananya@twiggy.in')
      .then((res) => {
        if (!cancelled) {
          return hydrateUserWorkspace(res.token, res.user);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : 'Unable to connect to Twiggy server.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Subscribe to real-time order updates via SSE (G3)
  useEffect(() => {
    if (!token) return;
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);

    es.addEventListener('order_update', (event) => {
      const updatedOrder = JSON.parse((event as MessageEvent).data) as Order;
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === updatedOrder.id);
        return exists
          ? prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
          : [updatedOrder, ...prev];
      });

      const latestNote =
        updatedOrder.status_history[updatedOrder.status_history.length - 1]?.note ?? '';
      setMessages((prev) => [
        ...prev,
        {
          id: `sse-${updatedOrder.id}-${updatedOrder.status}-${Date.now()}`,
          role: 'system_event',
          content: `Order ${updatedOrder.id} (${updatedOrder.restaurant_name}) is now ${updatedOrder.status.replace(/_/g, ' ')}: ${latestNote}`,
          created_at: Date.now(),
        },
      ]);
    });

    return () => {
      es.close();
    };
  }, [token]);

  const handleOrderCreated = (newOrder: Order) => {
    setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);
  };

  const handleOrderUpdated = (updated: Order) => {
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
  };

  const handleResetChat = async () => {
    if (!token) return;
    await api.clearChatHistory(token);
    setMessages([]);
  };

  const activeOrder =
    orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ?? orders[0] ?? null;

  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center">
          <h1 className="font-display text-xl font-bold text-[#1A1816]">Connection Error</h1>
          <p className="mt-2 text-sm text-[#6B655D]">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#FAF9F6]">
        <div className="text-sm font-medium text-[#6B655D]">Loading Twiggy Genie...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1A1816]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setGroupId(null);
          setActiveTab(tab);
        }}
        user={user}
        cartCount={cart?.item_count ?? 0}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      {!groupId && (activeTab === 'chat' || activeTab === 'browse') && !!cart?.items.length &&
        <a className="basket-jump lg:hidden" href="#basket">View cart · {cart.item_count} · ₹{cart.total} ↓</a>}
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        {groupId ? (
          <GroupOrderView
            groupId={groupId}
            token={token}
            onExit={() => {
              setGroupId(null);
              window.history.replaceState({}, '', '/');
            }}
            onImported={(nextCart) => setCart(nextCart)}
          />
        ) : activeTab === 'chat' ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            <div className="min-w-0 lg:col-span-8">
              <GenieChatPanel
                token={token}
                user={user}
                messages={messages}
                favoriteRestaurant={favoriteRestaurant}
                onMessagesChange={setMessages}
                onCartUpdated={setCart}
                onOrderCreated={handleOrderCreated}
                onResetChat={() => void handleResetChat()}
              />
            </div>
            <div className="lg:col-span-4 lg:sticky lg:top-20">
              <CartOrderPanel
                token={token}
                user={user}
                cart={cart}
                activeOrder={activeOrder}
                onCartUpdated={setCart}
                onOrderCreated={handleOrderCreated}
                onOrderUpdated={handleOrderUpdated}
                onOpenGroupOrder={(id) => setGroupId(id)}
              />
            </div>
          </div>
        ) : activeTab === 'browse' ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            <div className="min-w-0 lg:col-span-8">
              <BrowseCatalogView token={token} user={user} onCartUpdated={setCart} />
            </div>
            <div className="lg:col-span-4 lg:sticky lg:top-20">
              <CartOrderPanel
                token={token}
                user={user}
                cart={cart}
                activeOrder={activeOrder}
                onCartUpdated={setCart}
                onOrderCreated={handleOrderCreated}
                onOrderUpdated={handleOrderUpdated}
                onOpenGroupOrder={(id) => setGroupId(id)}
              />
            </div>
          </div>
        ) : activeTab === 'orders' ? (
          <OrdersView token={token} orders={orders} onOrderUpdated={handleOrderUpdated} />
        ) : (
          <ProfileMcpView
            token={token}
            user={user}
            onUserUpdated={(updated) => setUser(updated)}
          />
        )}
      </main>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        currentUser={user}
        onAuthenticated={(newToken, newUser) => {
          void hydrateUserWorkspace(newToken, newUser);
        }}
      />
    </div>
  );
}
