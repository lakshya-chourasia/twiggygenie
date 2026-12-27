import { GoogleGenAI } from '@google/genai';
import { smartSearchCatalog, type SmartSearchFilters } from './commerce';
import type { User } from './types';

let sharedAiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  if (!sharedAiClient) {
    sharedAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 15000,
      },
    });
  }
  return sharedAiClient;
}

const VALID_CUISINES = [
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
] as const;

export interface SmartSearchInterpretation {
  summary: string;
  cuisine?: string;
  keywords: string[];
  max_price?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  min_rating?: number;
  only_open: boolean;
}

const SMART_SEARCH_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'One concise user-facing sentence describing the applied search criteria.',
    },
    cuisine: {
      type: 'string',
      enum: [...VALID_CUISINES],
      description: 'Optional matching cuisine from the catalog.',
    },
    keywords: {
      type: 'array',
      items: { type: 'string' },
      description:
        '0 to 5 concrete dish or ingredient names ONLY (e.g. ["dosa", "idli"] or ["paneer", "biryani"]). Never include generic words like "spicy", "veg", "dinner", "lunch", "food", "quick", or "under".',
    },
    max_price: {
      type: 'number',
      description: 'Maximum dish price in INR if specified or implied (e.g. 300 for "under 300").',
    },
    max_eta_minutes: {
      type: 'number',
      description: 'Maximum delivery ETA in minutes if specified or implied (e.g. 30 for "within 30 mins" or "quick").',
    },
    min_spice: {
      type: 'integer',
      description: 'Minimum spice level 1-5 (use 4 for spicy/hot/teekha, 3 for medium spicy).',
    },
    max_spice: {
      type: 'integer',
      description: 'Maximum spice level 1-5 (use 2 for mild/light/comfort).',
    },
    min_rating: {
      type: 'number',
      description: 'Minimum restaurant rating 1-5 (use 4.2 for top-rated/best).',
    },
    only_open: {
      type: 'boolean',
      description: 'True to show only currently open restaurants (default true).',
    },
  },
  required: ['summary', 'keywords', 'only_open'],
};

export async function runGeminiSmartSearch(params: {
  user: User;
  query: string;
  city?: string;
}) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const trimmedQuery = params.query.trim();
  if (!trimmedQuery) {
    throw new Error('Please enter a search query.');
  }

  const targetCity = params.city?.trim() || params.user.city;
  const ai = getAiClient();

  const systemInstruction = `You translate natural-language Indian food delivery search queries (in English or Hinglish) into structured catalog filters for Twiggy.
Available cuisines: ${VALID_CUISINES.join(', ')}.
User context:
- City: ${targetCity}
- Diet: ${params.user.diet}
- Blocked allergens: ${params.user.allergens.length > 0 ? params.user.allergens.join(', ') : 'none'}
- Default meal budget: ₹${params.user.budget}

Rules:
- Put ONLY concrete dish or ingredient words into keywords (e.g. ["dosa", "idli"], ["gulab jamun", "rasmalai"], ["paneer"]). Leave keywords as [] when the user asks broadly (e.g. "spicy veg dinner under 300" or "light comfort lunch") so numeric filters match all qualifying dishes!
- Never put adjectives or meal times ("spicy", "veg", "dinner", "lunch", "breakfast", "comfort", "sweet", "quick") in keywords.
- If the user asks for "spicy" / "teekha", set min_spice=4. If "mild" / "light" / "comfort", set max_spice=2.
- If the user asks for "dessert" / "sweet" / "mithai", set cuisine="Desserts".
- If the user asks for "quick" / "fast" without a number, set max_eta_minutes=30.
- If the user asks for "top rated" / "best", set min_rating=4.2.
- Write a crisp 1-sentence summary mentioning the city and key filters applied.`;

  const modelAttempts: Array<{ model: string; thinkingLevel?: 'low' | 'minimal'; waitMs: number }> = [
    { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', waitMs: 0 },
    { model: 'gemini-4-hydrogen', thinkingLevel: 'low', waitMs: 400 },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', waitMs: 2000 },
  ];

  let parsed: SmartSearchInterpretation | null = null;
  let usedModel = 'gemini-3.5-flash-lite';
  let lastError: Error | null = null;

  for (const attempt of modelAttempts) {
    if (attempt.waitMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.waitMs));
    }
    try {
      const interaction = await ai.interactions.create({
        model: attempt.model,
        input: `Search query: "${trimmedQuery}"`,
        system_instruction: systemInstruction,
        generation_config: attempt.thinkingLevel
          ? { thinking_level: attempt.thinkingLevel }
          : undefined,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: SMART_SEARCH_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty smart search response.');
      }

      const jsonObj = JSON.parse(rawText) as Partial<SmartSearchInterpretation>;
      parsed = {
        summary:
          typeof jsonObj.summary === 'string' && jsonObj.summary.trim()
            ? jsonObj.summary.trim()
            : `Smart search results for "${trimmedQuery}" in ${targetCity}.`,
        cuisine:
          typeof jsonObj.cuisine === 'string' &&
          VALID_CUISINES.includes(jsonObj.cuisine as (typeof VALID_CUISINES)[number])
            ? jsonObj.cuisine
            : undefined,
        keywords: Array.isArray(jsonObj.keywords)
          ? jsonObj.keywords
              .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
              .map((k) => k.trim().toLowerCase())
              .slice(0, 6)
          : [],
        max_price:
          typeof jsonObj.max_price === 'number' && Number.isFinite(jsonObj.max_price)
            ? Math.max(50, Math.round(jsonObj.max_price))
            : undefined,
        max_eta_minutes:
          typeof jsonObj.max_eta_minutes === 'number' && Number.isFinite(jsonObj.max_eta_minutes)
            ? Math.max(10, Math.round(jsonObj.max_eta_minutes))
            : undefined,
        min_spice:
          typeof jsonObj.min_spice === 'number' && Number.isFinite(jsonObj.min_spice)
            ? Math.min(5, Math.max(1, Math.round(jsonObj.min_spice)))
            : undefined,
        max_spice:
          typeof jsonObj.max_spice === 'number' && Number.isFinite(jsonObj.max_spice)
            ? Math.min(5, Math.max(1, Math.round(jsonObj.max_spice)))
            : undefined,
        min_rating:
          typeof jsonObj.min_rating === 'number' && Number.isFinite(jsonObj.min_rating)
            ? Math.min(5, Math.max(1, Number(jsonObj.min_rating)))
            : undefined,
        only_open: typeof jsonObj.only_open === 'boolean' ? jsonObj.only_open : true,
      };
      usedModel = attempt.model;
      lastError = null;
      break;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const statusCode = (err as { statusCode?: number })?.statusCode;
      const msg = lastError.message.toLowerCase();
      const isRetryable =
        statusCode === 429 ||
        statusCode === 503 ||
        msg.includes('429') ||
        msg.includes('rate limit') ||
        msg.includes('too_many_requests') ||
        msg.includes('high demand') ||
        msg.includes('service_unavailable') ||
        msg.includes('unavailable') ||
        msg.includes('timeout') ||
        msg.includes('503');
      if (!isRetryable) throw lastError;
    }
  }

  if (!parsed) {
    throw lastError || new Error('Smart search failed to reach Gemini.');
  }

  const filters: SmartSearchFilters = {
    city: targetCity,
    cuisine: parsed.cuisine,
    keywords: parsed.keywords,
    max_price: parsed.max_price,
    max_eta_minutes: parsed.max_eta_minutes,
    min_spice: parsed.min_spice,
    max_spice: parsed.max_spice,
    min_rating: parsed.min_rating,
    only_open: parsed.only_open,
    limit: 24,
  };

  let catalogResult = smartSearchCatalog(params.user, filters);
  let broadened = false;

  if (catalogResult.total_found === 0 && parsed.keywords.length > 0) {
    catalogResult = smartSearchCatalog(params.user, {
      ...filters,
      keywords: [],
    });
    broadened = true;
  }

  return {
    query: trimmedQuery,
    model: usedModel,
    interpretation: broadened
      ? `${parsed.summary} (Broadened beyond exact dish keywords to show closest safe matches.)`
      : parsed.summary,
    filters: {
      city: targetCity,
      cuisine: parsed.cuisine ?? null,
      keywords: parsed.keywords,
      max_price: parsed.max_price ?? null,
      max_eta_minutes: parsed.max_eta_minutes ?? null,
      min_spice: parsed.min_spice ?? null,
      max_spice: parsed.max_spice ?? null,
      min_rating: parsed.min_rating ?? null,
      only_open: parsed.only_open,
    },
    total_found: catalogResult.total_found,
    restaurants: catalogResult.restaurants,
    matching_dishes: catalogResult.matching_dishes,
  };
}
