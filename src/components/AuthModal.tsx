import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { api } from '../api';
import type { DietType, UserProfile } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onAuthenticated: (token: string, user: UserProfile) => void;
}

const ALL_ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

const DEMO_PROFILES = [
  {
    email: 'ananya@twiggy.in',
    label: 'Ananya Rao',
    summary: 'Bengaluru · Veg · No peanut · ₹500 budget',
  },
  {
    email: 'rohan@twiggy.in',
    label: 'Rohan Mehta',
    summary: 'Mumbai · Non-Veg · No shellfish · ₹800 budget',
  },
  {
    email: 'meera@twiggy.in',
    label: 'Meera Shah',
    summary: 'Delhi · Jain · No gluten · ₹600 budget',
  },
];

export function AuthModal({
  isOpen,
  onClose,
  currentUser,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'demo' | 'login' | 'signup'>('demo');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState<DietType>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const toggleAllergen = (item: string) => {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleDemo = async (demoEmail: string) => {
    setError('');
    setLoading(true);
    try {
      const res = await api.demoLogin(demoEmail);
      onAuthenticated(res.token, res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch demo diner.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.login(email, password);
      onAuthenticated(res.token, res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.signup({
        email,
        password,
        name: name || email.split('@')[0],
        city,
        address,
        diet,
        allergens,
        budget,
      });
      onAuthenticated(res.token, res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign up failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#E5E1D8] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E1D8] pb-4">
          <div>
            <h2 id="auth-modal-title" className="font-display text-xl font-bold text-[#1A1816]">
              Diner Account
            </h2>
            <p className="mt-1 text-sm text-[#6B655D]">
              {currentUser
                ? `Signed in as ${currentUser.name} (${currentUser.email})`
                : 'Sign in or switch diner profile to test diet and allergen guardrails.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="rounded-lg p-2 text-[#6B655D] hover:bg-[#F3F1EC] hover:text-[#1A1816]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex gap-1 rounded-lg bg-[#F3F1EC] p-1">
          {(
            [
              { id: 'demo', label: 'Demo Diners' },
              { id: 'login', label: 'Sign In' },
              { id: 'signup', label: 'Create Account' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                setError('');
              }}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === tab.id
                  ? 'bg-white text-[#1A1816] shadow-xs'
                  : 'text-[#6B655D] hover:text-[#1A1816]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {mode === 'demo' && (
          <div className="mt-5 space-y-2.5">
            {DEMO_PROFILES.map((d) => {
              const isCurrent = currentUser?.email === d.email;
              return (
                <button
                  key={d.email}
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemo(d.email)}
                  className={`flex w-full items-center justify-between rounded-lg border p-3.5 text-left transition-colors ${
                    isCurrent
                      ? 'border-[#E85D04] bg-[#E85D04]/5'
                      : 'border-[#E5E1D8] hover:border-[#1A1816]/30 hover:bg-[#FAF9F6]'
                  }`}
                >
                  <div>
                    <div className="text-sm font-semibold text-[#1A1816]">{d.label}</div>
                    <div className="mt-0.5 text-xs text-[#6B655D]">{d.summary}</div>
                  </div>
                  <span className="text-xs font-semibold text-[#E85D04] whitespace-nowrap">
                    {isCurrent ? 'Active' : 'Switch'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold text-[#1A1816]">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full rounded-lg border border-[#E5E1D8] px-3.5 py-2 text-sm text-[#1A1816] focus:border-[#E85D04] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-xs font-semibold text-[#1A1816]">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="mt-1.5 w-full rounded-lg border border-[#E5E1D8] px-3.5 py-2 text-sm text-[#1A1816] focus:border-[#E85D04] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#E85D04] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#D14F00] disabled:opacity-60"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        )}

        {mode === 'signup' && (
          <form onSubmit={handleSignup} className="mt-5 space-y-3.5 max-h-[60vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="signup-name" className="block text-xs font-semibold text-[#1A1816]">
                  Full Name
                </label>
                <input
                  id="signup-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Priya Nair"
                  className="mt-1 w-full rounded-lg border border-[#E5E1D8] px-3 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="signup-email" className="block text-xs font-semibold text-[#1A1816]">
                  Email
                </label>
                <input
                  id="signup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="priya@example.com"
                  className="mt-1 w-full rounded-lg border border-[#E5E1D8] px-3 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="signup-password" className="block text-xs font-semibold text-[#1A1816]">
                  Password
                </label>
                <input
                  id="signup-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 6 chars"
                  className="mt-1 w-full rounded-lg border border-[#E5E1D8] px-3 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="signup-city" className="block text-xs font-semibold text-[#1A1816]">
                  City
                </label>
                <select
                  id="signup-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E1D8] bg-white px-3 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="signup-diet" className="block text-xs font-semibold text-[#1A1816]">
                  Diet
                </label>
                <select
                  id="signup-diet"
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as DietType)}
                  className="mt-1 w-full rounded-lg border border-[#E5E1D8] bg-white px-3 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
                >
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label htmlFor="signup-address" className="block text-xs font-semibold text-[#1A1816]">
                  Delivery Address
                </label>
                <input
                  id="signup-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Optional street address"
                  className="mt-1 w-full rounded-lg border border-[#E5E1D8] px-3 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="signup-budget" className="block text-xs font-semibold text-[#1A1816]">
                  Default Budget (₹)
                </label>
                <input
                  id="signup-budget"
                  type="number"
                  min={50}
                  step={50}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-[#E5E1D8] px-3 py-2 text-sm tabular-nums focus:border-[#E85D04] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-[#1A1816]">Allergens to block</span>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {ALL_ALLERGENS.map((item) => {
                  const active = allergens.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleAllergen(item)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#1A1816] bg-[#1A1816] text-white'
                          : 'border-[#E5E1D8] bg-[#FAF9F6] text-[#4A453F] hover:border-[#1A1816]/40'
                      }`}
                    >
                      {item.replace('_', ' ')}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#E85D04] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#D14F00] disabled:opacity-60"
            >
              {loading ? 'Creating account...' : 'Create Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
