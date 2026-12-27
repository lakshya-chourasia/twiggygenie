import { useState, type FormEvent } from 'react';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { api } from '../api';
import type { DietType, UserProfile } from '../types';

interface ProfileMcpViewProps {
  token: string;
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
}

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

export function ProfileMcpView({ token, user, onUserUpdated }: ProfileMcpViewProps) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.budget);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [showToken, setShowToken] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);

  const toggleAllergen = (item: string) => {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    setErrorMsg('');
    try {
      const res = await api.updateProfile(token, {
        name,
        city,
        address,
        diet,
        allergens,
        budget,
      });
      onUserUpdated(res.user);
      setAddress(res.user.address);
      setSavedMsg('Profile preferences saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const mcpUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/mcp` : 'http://localhost:3000/mcp';

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${showToken ? token : '<YOUR_BEARER_TOKEN>'}`,
          },
        },
      },
    },
    null,
    2
  );

  const copyToken = async () => {
    await navigator.clipboard?.writeText(token).catch(() => {});
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 1800);
  };

  const copyConfig = async () => {
    await navigator.clipboard?.writeText(mcpConfigJson).catch(() => {});
    setCopiedConfig(true);
    setTimeout(() => setCopiedConfig(false), 1800);
  };

  return (
    <section
      aria-label="Profile and MCP configuration"
      className="mx-auto max-w-5xl grid grid-cols-1 gap-6 lg:grid-cols-12"
    >
      {/* Left: Dietary & Delivery Profile */}
      <form
        onSubmit={handleSave}
        className="lg:col-span-7 rounded-xl border border-[#E5E1D8] bg-white p-6 space-y-5"
      >
        <div className="border-b border-[#E5E1D8] pb-4">
          <h1 className="font-display text-2xl font-bold text-[#1A1816]">
            Dining Profile & Guardrails
          </h1>
          <p className="mt-1 text-sm text-[#6B655D]">
            These rules are enforced in code across both Genie Chat and the remote MCP server.
          </p>
        </div>

        {savedMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
            {savedMsg}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
          >
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prof-name" className="block text-xs font-semibold text-[#1A1816]">
              Name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#E5E1D8] px-3.5 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="prof-city" className="block text-xs font-semibold text-[#1A1816]">
              City
            </label>
            <select
              id="prof-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#E5E1D8] bg-white px-3.5 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="prof-address" className="block text-xs font-semibold text-[#1A1816]">
            Delivery Address
          </label>
          <input
            id="prof-address"
            type="text"
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-[#E5E1D8] px-3.5 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prof-diet" className="block text-xs font-semibold text-[#1A1816]">
              Dietary Preference
            </label>
            <select
              id="prof-diet"
              value={diet}
              onChange={(e) => setDiet(e.target.value as DietType)}
              className="mt-1.5 w-full rounded-lg border border-[#E5E1D8] bg-white px-3.5 py-2 text-sm focus:border-[#E85D04] focus:outline-none"
            >
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain (Strict Jain-friendly only)</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-Veg</option>
            </select>
          </div>
          <div>
            <label htmlFor="prof-budget" className="block text-xs font-semibold text-[#1A1816]">
              Default Meal Budget (₹)
            </label>
            <input
              id="prof-budget"
              type="number"
              min={50}
              step={50}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="mt-1.5 w-full rounded-lg border border-[#E5E1D8] px-3.5 py-2 text-sm tabular-nums focus:border-[#E85D04] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <span className="block text-xs font-semibold text-[#1A1816]">
            Blocked Allergens (strictly rejected by cart API)
          </span>
          <div className="mt-2 flex flex-wrap gap-2">
            {ALLERGENS.map((item) => {
              const active = allergens.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleAllergen(item)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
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
          disabled={saving}
          className="rounded-lg bg-[#E85D04] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#D14F00] disabled:opacity-60"
        >
          {saving ? 'Saving...' : 'Save Preferences'}
        </button>
      </form>

      {/* Right: MCP Server Connection Details */}
      <div className="lg:col-span-5 rounded-xl border border-[#E5E1D8] bg-white p-6 space-y-5 h-fit">
        <div className="border-b border-[#E5E1D8] pb-4">
          <h2 className="font-display text-lg font-bold text-[#1A1816]">
            Connect External AI Assistants
          </h2>
          <p className="mt-1 text-xs text-[#6B655D] leading-relaxed">
            Use this Streamable HTTP MCP endpoint in Claude Desktop, Cursor, or MCP Inspector with
            your personal Bearer token.
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <div className="text-xs font-semibold text-[#1A1816]">MCP Endpoint</div>
            <code className="mt-1 block rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] px-3 py-2 text-xs font-mono text-[#1A1816] break-all">
              {mcpUrl}
            </code>
          </div>

          <div>
            <div className="text-xs font-semibold text-[#1A1816]">Bearer Token</div>
            <div className="mt-1 flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] px-3 py-2 text-xs font-mono text-[#1A1816]">
                {showToken ? token : `${token.slice(0, 10)}••••••••••••••••`}
              </code>
              <button
                type="button"
                onClick={() => setShowToken((s) => !s)}
                aria-label={showToken ? 'Hide bearer token' : 'Reveal bearer token'}
                className="rounded-lg border border-[#E5E1D8] p-2 text-[#4A453F] hover:bg-[#FAF9F6]"
              >
                {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => void copyToken()}
                aria-label="Copy bearer token"
                className="rounded-lg border border-[#E5E1D8] p-2 text-[#4A453F] hover:bg-[#FAF9F6]"
              >
                {copiedToken ? (
                  <Check className="h-4 w-4 text-emerald-700" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#1A1816]">Client JSON Config</span>
              <button
                type="button"
                onClick={() => void copyConfig()}
                className="text-xs font-semibold text-[#E85D04] hover:underline"
              >
                {copiedConfig ? 'Copied' : 'Copy JSON'}
              </button>
            </div>
            <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-[#E5E1D8] bg-[#FAF9F6] p-3 text-[11px] font-mono text-[#4A453F]">
              {mcpConfigJson}
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
}
