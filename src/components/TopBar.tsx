import { ChefHat } from 'lucide-react';
import type { UserProfile } from '../types';

export type NavTab = 'chat' | 'browse' | 'orders' | 'profile';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  user: UserProfile | null;
  cartCount: number;
  onOpenAuth: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'chat', label: 'Genie Chat' },
  { id: 'browse', label: 'Browse Menu' },
  { id: 'orders', label: 'Orders' },
  { id: 'profile', label: 'Profile' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  user,
  cartCount,
  onOpenAuth,
}: TopBarProps) {
  const firstName = user?.name.split(' ')[0] || 'Sign In';

  return (
    <header className="sticky top-0 z-30 border-b border-[#E5E1D8] bg-[#FAF9F6]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectTab('chat')}
          className="font-display text-lg font-bold tracking-tight text-[#1A1816] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E85D04]"
        >
          <span className="brand-mark"><ChefHat size={21}/></span>Twiggy Genie
        </button>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#6B655D]"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E85D04] ${
                  isActive
                    ? 'text-[#1A1816] font-semibold'
                    : 'text-[#6B655D] hover:text-[#1A1816]'
                }`}
              >
                {item.label}
                {item.id === 'orders' && cartCount > 0 && (
                  <span className="ml-1.5 text-xs font-mono tabular-nums text-[#E85D04]">
                    ({cartCount})
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[13px] h-0.5 bg-[#E85D04]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenAuth}
            className="rounded-lg bg-[#1A1816] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#332F2B] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D04]"
          >
            {user ? `Account · ${firstName}` : 'Sign In'}
          </button>
        </div>
      </div>

      {/* Compact mobile navigation row */}
      <nav
        aria-label="Mobile navigation"
        className="flex md:hidden items-center justify-around border-t border-[#E5E1D8] bg-[#FAF9F6] px-2 py-1.5 text-xs font-medium"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`px-2.5 py-1.5 whitespace-nowrap shrink-0 rounded-md transition-colors ${
                isActive ? 'text-[#E85D04] font-semibold' : 'text-[#6B655D]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
