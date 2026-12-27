import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from './src/server/commerce';
import {
  addToGroupCart,
  CITIES,
  clearChatHistory,
  createGroupCart,
  createUser,
  dishById,
  getGroupCart,
  getOrdersForUser,
  getUserByEmail,
  getUserByToken,
  restaurantById,
  updateUserProfile,
  verifyUserCredentials,
} from './src/server/db';
import { getInitialChatSeed, resetGenieSession, runGenieTurn } from './src/server/genieAgent';
import { handleMcpHttp } from './src/server/mcpServer';
import { advanceOrderStep, orderEvents, type OrderUpdateEvent } from './src/server/orderSimulator';
import { runGeminiSmartSearch } from './src/server/smartSearch';
import { synthesizeGenieSpeech, transcribeGenieAudio } from './src/server/voice';
import type { User } from './src/server/types';

interface AuthedRequest extends Request {
  user?: User;
}

function extractToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return '';
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Provide Authorization: Bearer <token>.' });
    return;
  }
  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return;
  }
  req.user = user;
  next();
}

function optionalUser(req: AuthedRequest): User {
  const token = extractToken(req);
  if (token) {
    const u = getUserByToken(token);
    if (u) return u;
  }
  return {
    id: 'guest',
    email: 'guest@twiggy.in',
    name: 'Guest',
    token: '',
    city: 'Bengaluru',
    address: CITIES.Bengaluru.defaultAddress,
    lat: CITIES.Bengaluru.lat,
    lng: CITIES.Bengaluru.lng,
    diet: 'veg',
    allergens: [],
    budget: 500,
    createdAt: Date.now(),
  };
}

function sanitizeUserResponse(user: User, includeToken = false) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budget,
    ...(includeToken ? { token: user.token } : {}),
  };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'twiggy-genie', timestamp: Date.now() });
  });

  // Required evaluation contract: POST /api/eval/token
  app.post('/api/eval/token', (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        diet?: string;
        allergens?: string[];
        city?: string;
        budget?: number;
        address?: string;
        name?: string;
      };
      const uniqueSuffix = crypto.randomBytes(5).toString('hex');
      const user = createUser({
        email: `eval-${uniqueSuffix}@twiggy.eval`,
        name: body.name || `Eval User ${uniqueSuffix}`,
        password: crypto.randomBytes(16).toString('hex'),
        city: body.city || 'Bengaluru',
        address: body.address,
        diet: body.diet || 'veg',
        allergens: Array.isArray(body.allergens) ? body.allergens : [],
        budget: body.budget ?? 500,
      });
      res.status(201).json({
        token: user.token,
        user: sanitizeUserResponse(user, false),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create eval user token.',
      });
    }
  });

  // Auth routes
  app.post('/api/auth/signup', (req, res) => {
    const { email, password, name, city, address, diet, allergens, budget } = (req.body ?? {}) as {
      email?: string;
      password?: string;
      name?: string;
      city?: string;
      address?: string;
      diet?: string;
      allergens?: string[];
      budget?: number;
    };

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (getUserByEmail(email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const user = createUser({
      email,
      password,
      name: name || email.split('@')[0],
      city,
      address,
      diet,
      allergens,
      budget,
    });
    res.status(201).json({
      token: user.token,
      user: sanitizeUserResponse(user, true),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const user = verifyUserCredentials(email, password);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    res.json({
      token: user.token,
      user: sanitizeUserResponse(user, true),
    });
  });

  const DEMO_EMAILS = new Set(['ananya@twiggy.in', 'rohan@twiggy.in', 'meera@twiggy.in']);
  app.post('/api/auth/demo', (req, res) => {
    const { email } = (req.body ?? {}) as { email?: string };
    const targetEmail = email && DEMO_EMAILS.has(email) ? email : 'ananya@twiggy.in';
    const user = getUserByEmail(targetEmail);
    if (!user) {
      res.status(404).json({ error: 'Demo profile not found.' });
      return;
    }
    res.json({
      token: user.token,
      user: sanitizeUserResponse(user, true),
    });
  });

  app.get('/api/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const orders = getOrdersForUser(user.id);
    const favRestaurant = orders[0]?.restaurant_name ?? null;
    res.json({
      user: sanitizeUserResponse(user, true),
      orders_count: orders.length,
      favorite_restaurant: favRestaurant,
    });
  });

  app.patch('/api/me', requireAuth, (req: AuthedRequest, res) => {
    const updated = updateUserProfile(req.user!.id, req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: sanitizeUserResponse(updated, true) });
  });

  // Commerce API routes
  app.get('/api/cities', (_req, res) => {
    res.json({ cities: Object.values(CITIES) });
  });

  app.get('/api/restaurants', (req: AuthedRequest, res) => {
    const user = optionalUser(req);
    const q = req.query;
    const result = searchRestaurants(user, {
      city: typeof q.city === 'string' ? q.city : undefined,
      cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
      query: typeof q.query === 'string' ? q.query : undefined,
      veg_only: q.veg_only === 'true',
      diet: typeof q.diet === 'string' ? q.diet : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      only_open: q.only_open === 'true',
      limit: q.limit ? Number(q.limit) : 40,
    });
    res.json(result);
  });

  app.post('/api/smart-search', async (req: AuthedRequest, res) => {
    const user = optionalUser(req);
    const body = (req.body ?? {}) as { query?: string; city?: string };
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query) {
      res.status(400).json({ error: 'Please enter a search query.' });
      return;
    }
    try {
      const result = await runGeminiSmartSearch({
        user,
        query,
        city: typeof body.city === 'string' ? body.city : undefined,
      });
      res.json(result);
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      const message = err instanceof Error ? err.message : 'Smart search request failed.';
      res.status(statusCode && statusCode >= 400 && statusCode < 600 ? statusCode : 502).json({
        error: message,
      });
    }
  });

  app.get('/api/restaurants/:id/menu', (req: AuthedRequest, res) => {
    const user = optionalUser(req);
    const q = req.query;
    const result = getMenu(user, {
      restaurant_id: String(req.params.id),
      query: typeof q.query === 'string' ? q.query : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_spice: q.min_spice ? Number(q.min_spice) : undefined,
      max_spice: q.max_spice ? Number(q.max_spice) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      safe_only: q.safe_only === 'true',
    });
    if (!result.ok) {
      res.status(404).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/cart', requireAuth, (req: AuthedRequest, res) => {
    res.json(viewCart(req.user!));
  });

  app.post('/api/cart/items', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as {
      dish_id?: string;
      quantity?: number;
      action?: 'add' | 'set' | 'remove';
      replace_cart?: boolean;
    };
    if (!body.dish_id) {
      res.status(400).json({ ok: false, error: 'dish_id is required.' });
      return;
    }
    const result = addToCart(req.user!, {
      dish_id: body.dish_id,
      quantity: body.quantity,
      action: body.action,
      replace_cart: body.replace_cart,
    });
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.delete('/api/cart', requireAuth, (req: AuthedRequest, res) => {
    res.json({ ok: true, cart: clearCart(req.user!) });
  });

  app.post('/api/orders/preview', requireAuth, (req: AuthedRequest, res) => {
    const result = previewOrder(req.user!);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/orders', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as {
      confirmation_id?: string;
      confirm_above_2000?: boolean;
    };
    const result = placeOrder(req.user!, {
      confirmation_id: body.confirmation_id ?? '',
      confirm_above_2000: body.confirm_above_2000,
    });
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.status(201).json(result);
  });

  // SSE stream for live order status updates (must precede /api/orders/:id)
  app.get('/api/orders/stream', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const initialOrders = getOrdersForUser(userId);
    res.write(`event: snapshot\ndata: ${JSON.stringify({ orders: initialOrders })}\n\n`);

    const onUpdate = (evt: OrderUpdateEvent) => {
      if (evt.userId !== userId) return;
      res.write(`event: order_update\ndata: ${JSON.stringify(evt.order)}\n\n`);
    };

    orderEvents.on('order:update', onUpdate);
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      orderEvents.off('order:update', onUpdate);
    });
  });

  app.get('/api/orders', requireAuth, (req: AuthedRequest, res) => {
    res.json({ orders: getOrdersForUser(req.user!.id) });
  });

  app.get('/api/orders/:id', requireAuth, (req: AuthedRequest, res) => {
    const result = trackOrder(req.user!, { order_id: String(req.params.id) });
    if (!result.ok) {
      res.status(404).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/orders/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
    const result = cancelOrder(req.user!, {
      order_id: String(req.params.id),
      reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
    });
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/orders/:id/advance', requireAuth, (req: AuthedRequest, res) => {
    const updated = advanceOrderStep(String(req.params.id), req.user!.id);
    if ('error' in updated) {
      res.status(400).json({ ok: false, error: updated.error });
      return;
    }
    res.json({ ok: true, order: updated });
  });

  // Group Order Bonus endpoints
  app.post('/api/group-carts', requireAuth, (req: AuthedRequest, res) => {
    const rawCart = viewCart(req.user!);
    const restaurantId =
      typeof req.body?.restaurant_id === 'string' ? req.body.restaurant_id : rawCart.restaurant_id;
    const group = createGroupCart(req.user!, restaurantId);
    res.status(201).json({ group });
  });

  app.get('/api/group-carts/:id', (req, res) => {
    const group = getGroupCart(String(req.params.id));
    if (!group) {
      res.status(404).json({ error: 'Group order link not found.' });
      return;
    }
    const restaurant = group.restaurant_id ? restaurantById.get(group.restaurant_id) : undefined;
    res.json({ group, restaurant });
  });

  app.post('/api/group-carts/:id/items', (req, res) => {
    const { participant_name, dish_id, quantity } = (req.body ?? {}) as {
      participant_name?: string;
      dish_id?: string;
      quantity?: number;
    };
    if (!participant_name?.trim() || !dish_id) {
      res.status(400).json({ error: 'participant_name and dish_id are required.' });
      return;
    }
    const dish = dishById.get(dish_id);
    if (!dish) {
      res.status(404).json({ error: 'Dish not found.' });
      return;
    }
    const restaurant = restaurantById.get(dish.restaurant_id);
    if (!restaurant || !restaurant.is_open) {
      res.status(400).json({ error: 'This restaurant is currently closed.' });
      return;
    }
    try {
      const updated = addToGroupCart(String(req.params.id), {
        participant_name: participant_name.trim(),
        dish_id: dish.id,
        dish_name: dish.name,
        restaurant_id: dish.restaurant_id,
        quantity: Math.max(1, Math.min(20, Math.round(Number(quantity) || 1))),
        unit_price: dish.price,
      });
      if (!updated) {
        res.status(404).json({ error: 'Group order not found.' });
        return;
      }
      res.json({ group: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cannot add item to group cart.' });
    }
  });

  app.post('/api/group-carts/:id/import', requireAuth, (req: AuthedRequest, res) => {
    const group = getGroupCart(String(req.params.id));
    if (!group) {
      res.status(404).json({ error: 'Group order not found.' });
      return;
    }
    const skipped: Array<{ dish_name: string; reason: string }> = [];
    for (const item of group.items) {
      const added = addToCart(req.user!, {
        dish_id: item.dish_id,
        quantity: item.quantity,
        action: 'add',
        replace_cart: true,
      });
      if (!added.ok) {
        skipped.push({ dish_name: item.dish_name, reason: added.message });
      }
    }
    res.json({ ok: true, cart: viewCart(req.user!), skipped });
  });

  // Genie Agent Chat endpoints
  app.get('/api/chat/history', requireAuth, (req: AuthedRequest, res) => {
    res.json({ messages: getInitialChatSeed(req.user!) });
  });

  app.delete('/api/chat/history', requireAuth, (req: AuthedRequest, res) => {
    clearChatHistory(req.user!.id);
    resetGenieSession(req.user!.id);
    res.json({ ok: true });
  });

  app.post('/api/chat', requireAuth, async (req: AuthedRequest, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      await runGenieTurn({
        user: req.user!,
        message,
        persistHistory: true,
        onEvent: (evt) => {
          writeEvent(evt.type, evt.data);
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Genie encountered an unexpected error.';
      writeEvent('error', { message: msg });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Gemini Neural Voice endpoints (TTS & Audio Transcription)
  app.post('/api/voice/speak', requireAuth, async (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { text?: string; voice?: string };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'Text is required for speech generation.' });
      return;
    }
    try {
      const result = await synthesizeGenieSpeech({ text, voice: body.voice });
      res.json(result);
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      const message = err instanceof Error ? err.message : 'Unable to generate speech.';
      res.status(statusCode && statusCode >= 400 && statusCode < 600 ? statusCode : 502).json({
        error: message,
      });
    }
  });

  app.post('/api/voice/transcribe', requireAuth, async (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { audioBase64?: string; mimeType?: string };
    if (typeof body.audioBase64 !== 'string' || !body.audioBase64) {
      res.status(400).json({ error: 'audioBase64 is required.' });
      return;
    }
    try {
      const result = await transcribeGenieAudio({
        audioBase64: body.audioBase64,
        mimeType: body.mimeType,
      });
      res.json(result);
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      const message = err instanceof Error ? err.message : 'Unable to transcribe audio.';
      res.status(statusCode && statusCode >= 400 && statusCode < 600 ? statusCode : 502).json({
        error: message,
      });
    }
  });

  // Streamable HTTP MCP Endpoint (/mcp)
  app.all('/mcp', (req, res) => {
    void handleMcpHttp(req, res);
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    // Fallback for client-side routes
    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/mcp')) {
        next();
        return;
      }
      try {
        const htmlPath = path.resolve(process.cwd(), 'index.html');
        let template = fs.readFileSync(htmlPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        next(e);
      }
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Twiggy Genie server listening on http://0.0.0.0:${port}`);
  });
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  void startServer();
}
