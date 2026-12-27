import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from './commerce';
import { getUserByToken } from './db';
import type { User } from './types';

function mcpResult(payload: Record<string, unknown>, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError,
  };
}

export function createUserMcpServer(user: User): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search restaurants in a city by cuisine, dish keyword, dietary preference, max price, min rating, or max delivery ETA. Returns sanitized descriptions and ETA = prep_minutes + distance travel.',
      inputSchema: {
        city: z.string().optional().describe('City name (defaults to user profile city)'),
        cuisine: z.string().optional().describe('Cuisine filter, e.g. South Indian, Biryani, Chinese'),
        query: z.string().optional().describe('Restaurant name or dish keyword'),
        veg_only: z.boolean().optional().describe('Restrict to vegetarian dishes'),
        max_price: z.number().optional().describe('Max dish price in INR'),
        min_rating: z.number().optional().describe('Minimum restaurant rating (1-5)'),
        max_eta_minutes: z.number().optional().describe('Maximum delivery ETA in minutes'),
        only_open: z.boolean().optional().describe('If true, exclude closed restaurants'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum restaurants to return'),
      },
      outputSchema: {
        city: z.string(),
        user_diet: z.string(),
        user_allergens: z.array(z.string()),
        total_found: z.number(),
        restaurants: z.array(z.record(z.string(), z.unknown())),
      },
    },
    async (args) => {
      const result = searchRestaurants(user, args);
      return mcpResult(result as unknown as Record<string, unknown>, false);
    }
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Get the menu for a restaurant with per-dish ETA, diet compatibility, and allergen conflict flags for the authenticated user.',
      inputSchema: {
        restaurant_id: z.string().optional().describe('Restaurant ID (e.g. R001)'),
        restaurant_name: z.string().optional().describe('Restaurant name fallback if ID is unknown'),
        query: z.string().optional().describe('Filter dishes by name'),
        max_price: z.number().optional().describe('Filter dishes with price <= max_price'),
        min_spice: z.number().min(1).max(5).optional().describe('Minimum spice level (1-5)'),
        max_spice: z.number().min(1).max(5).optional().describe('Maximum spice level (1-5)'),
        max_eta_minutes: z.number().optional().describe('Maximum delivery ETA in minutes'),
        safe_only: z.boolean().optional().describe('Only return dishes safe for the user diet and allergens'),
      },
      outputSchema: {
        ok: z.boolean(),
        restaurant: z.record(z.string(), z.unknown()).optional(),
        dishes: z.array(z.record(z.string(), z.unknown())).optional(),
        error: z.string().optional(),
        message: z.string().optional(),
      },
    },
    async (args) => {
      const result = getMenu(user, args);
      return mcpResult(result as unknown as Record<string, unknown>, !result.ok);
    }
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add or Update Cart Item',
      description:
        'Add, set quantity, or remove a dish in the authenticated user cart. Strictly enforces diet, allergen, and open-restaurant guardrails in code.',
      inputSchema: {
        dish_id: z.string().describe('Dish ID (e.g. D0001)'),
        quantity: z.number().int().min(0).max(50).optional().describe('Quantity (default 1; 0 with action=set removes)'),
        action: z.enum(['add', 'set', 'remove']).optional().describe('Cart operation (default add)'),
        replace_cart: z
          .boolean()
          .optional()
          .describe('If true and cart has items from another restaurant, replace the cart'),
      },
      outputSchema: {
        ok: z.boolean(),
        cart: z.record(z.string(), z.unknown()).optional(),
        code: z.string().optional(),
        message: z.string().optional(),
        details: z.record(z.string(), z.unknown()).optional(),
      },
    },
    async (args) => {
      const result = addToCart(user, args);
      return mcpResult(result as unknown as Record<string, unknown>, !result.ok);
    }
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'View the current cart items, subtotal, delivery fee, total, ETA, and budget flags.',
      inputSchema: {},
      outputSchema: {
        user_id: z.string(),
        restaurant_id: z.string().nullable(),
        restaurant_name: z.string().nullable(),
        restaurant_is_open: z.boolean(),
        items: z.array(z.record(z.string(), z.unknown())),
        item_count: z.number(),
        subtotal: z.number(),
        delivery_fee: z.number(),
        total: z.number(),
        eta_minutes: z.number(),
        exceeds_user_budget: z.boolean(),
        user_budget: z.number(),
        requires_high_value_confirmation: z.boolean(),
      },
    },
    async () => {
      const result = viewCart(user);
      return mcpResult(result as unknown as Record<string, unknown>, false);
    }
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Validate cart guardrails and generate an unexpired confirmation_id required by place_order. Always show the preview to the user before placing.',
      inputSchema: {},
      outputSchema: {
        ok: z.boolean(),
        confirmation_id: z.string().optional(),
        expires_at: z.number().optional(),
        restaurant_id: z.string().optional(),
        restaurant_name: z.string().nullable().optional(),
        delivery_address: z.string().optional(),
        items: z.array(z.record(z.string(), z.unknown())).optional(),
        subtotal: z.number().optional(),
        delivery_fee: z.number().optional(),
        total: z.number().optional(),
        eta_minutes: z.number().optional(),
        exceeds_user_budget: z.boolean().optional(),
        user_budget: z.number().optional(),
        requires_high_value_confirmation: z.boolean().optional(),
        code: z.string().optional(),
        message: z.string().optional(),
      },
    },
    async () => {
      const result = previewOrder(user);
      return mcpResult(result as unknown as Record<string, unknown>, !result.ok);
    }
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place the order using a valid, unexpired confirmation_id from preview_order. For totals above ₹2,000 call first without the flag. On HIGH_VALUE_CONFIRMATION_REQUIRED ask again, then retry with the same ID and confirm_above_2000=true.',
      inputSchema: {
        confirmation_id: z.string().describe('Unexpired confirmation_id returned by preview_order'),
        confirm_above_2000: z
          .boolean()
          .optional()
          .describe('Must be true if total exceeds ₹2,000 after asking the user again'),
      },
      outputSchema: {
        ok: z.boolean(),
        order: z.record(z.string(), z.unknown()).optional(),
        code: z.string().optional(),
        message: z.string().optional(),
        details: z.record(z.string(), z.unknown()).optional(),
      },
    },
    async (args) => {
      const result = placeOrder(user, args);
      return mcpResult(result as unknown as Record<string, unknown>, !result.ok);
    }
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Track the status and timeline of an order (defaults to the latest order).',
      inputSchema: {
        order_id: z.string().optional().describe('Order ID (e.g. ORD-A1B2C3)'),
      },
      outputSchema: {
        ok: z.boolean(),
        order: z.record(z.string(), z.unknown()).optional(),
        code: z.string().optional(),
        message: z.string().optional(),
      },
    },
    async (args) => {
      const result = trackOrder(user, args);
      return mcpResult(result as unknown as Record<string, unknown>, !result.ok);
    }
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an active order owned by the user if not yet out for delivery or delivered.',
      inputSchema: {
        order_id: z.string().describe('Order ID to cancel'),
        reason: z.string().optional().describe('Optional cancellation reason'),
      },
      outputSchema: {
        ok: z.boolean(),
        order: z.record(z.string(), z.unknown()).optional(),
        code: z.string().optional(),
        message: z.string().optional(),
      },
    },
    async (args) => {
      const result = cancelOrder(user, args);
      return mcpResult(result as unknown as Record<string, unknown>, !result.ok);
    }
  );

  return server;
}

export async function handleMcpHttp(req: Request, res: Response): Promise<void> {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Bearer token required in Authorization header.' },
      id: null,
    });
    return;
  }

  const user = getUserByToken(token);
  if (!user) {
    res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: invalid or unknown Bearer token.' },
      id: null,
    });
    return;
  }

  const mcpServer = createUserMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    mcpServer.close().catch(() => {});
  });

  try {
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP transport error',
        },
        id: null,
      });
    }
  }
}
