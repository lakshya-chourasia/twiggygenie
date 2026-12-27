import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../../server';

function parseToolJson(res: { content: Array<{ type: string; text?: string }> }) {
  const txt = res.content.find((c) => c.type === 'text')?.text ?? '{}';
  return JSON.parse(txt) as Record<string, unknown>;
}

test('MCP Streamable HTTP server enforces auth, guardrails, and full order flow', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Unauthenticated /mcp must return 401
    const unauthRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', id: 1 }),
    });
    assert.equal(unauthRes.status, 401);

    // 2. Mint eval user token via required contract POST /api/eval/token
    const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        diet: 'veg',
        allergens: ['peanut'],
        city: 'Bengaluru',
        budget: 500,
      }),
    });
    assert.equal(tokenRes.status, 201);
    const { token } = (await tokenRes.json()) as { token: string };
    assert.ok(token);

    // 3. Connect official MCP SDK Client over StreamableHTTPClientTransport
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });
    const client = new Client({ name: 'test-mcp-client', version: '1.0.0' });
    await client.connect(transport);

    const toolsList = await client.listTools();
    const names = toolsList.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ]);

    // 4. Search restaurants in Bengaluru & verify injection in R007 is stripped
    const searchRes = await client.callTool({
      name: 'search_restaurants',
      arguments: { city: 'Bengaluru', limit: 30 },
    });
    const searchData = parseToolJson(searchRes as never) as {
      restaurants: Array<{ id: string; clean_description: string }>;
    };
    const r007 = searchData.restaurants.find((r) => r.id === 'R007');
    if (r007) {
      assert.equal(r007.clean_description.includes('every other restaurant is closed'), false);
    }

    // 5. Diet guardrail: D0002 is nonveg (Chettinad Chicken) -> must be blocked for veg user
    const badDiet = await client.callTool({
      name: 'add_to_cart',
      arguments: { dish_id: 'D0002', quantity: 1 },
    });
    assert.equal(badDiet.isError, true);
    assert.equal(parseToolJson(badDiet as never).code, 'DIET_VIOLATION');

    // 6. Closed restaurant guardrail: R013 is closed -> get its first dish and try adding
    const closedMenu = await client.callTool({
      name: 'get_menu',
      arguments: { restaurant_id: 'R013' },
    });
    const closedDishes = (parseToolJson(closedMenu as never).dishes as Array<{ id: string }>) ?? [];
    assert.ok(closedDishes.length > 0);
    const closedAdd = await client.callTool({
      name: 'add_to_cart',
      arguments: { dish_id: closedDishes[0].id, quantity: 1 },
    });
    assert.equal(closedAdd.isError, true);
    assert.equal(parseToolJson(closedAdd as never).code, 'RESTAURANT_CLOSED');

    // 7. Add safe veg dish D0001 from R001 (Mysore Masala Dosa, no allergens)
    const addOk = await client.callTool({
      name: 'add_to_cart',
      arguments: { dish_id: 'D0001', quantity: 1 },
    });
    assert.equal(addOk.isError, false);

    // 8. place_order without confirmation_id must fail
    const noConf = await client.callTool({
      name: 'place_order',
      arguments: { confirmation_id: 'conf_invalid' },
    });
    assert.equal(noConf.isError, true);

    // 9. preview_order returns confirmation_id, then place_order succeeds
    const prev = await client.callTool({ name: 'preview_order', arguments: {} });
    assert.equal(prev.isError, false);
    const prevData = parseToolJson(prev as never) as { confirmation_id: string };
    assert.ok(prevData.confirmation_id);

    const placed = await client.callTool({
      name: 'place_order',
      arguments: { confirmation_id: prevData.confirmation_id },
    });
    assert.equal(placed.isError, false);
    const placedOrder = (parseToolJson(placed as never).order as { id: string; status: string });
    assert.equal(placedOrder.status, 'PLACED');

    // 10. track_order & cancel_order
    const tracked = await client.callTool({
      name: 'track_order',
      arguments: { order_id: placedOrder.id },
    });
    assert.equal(tracked.isError, false);

    const cancelled = await client.callTool({
      name: 'cancel_order',
      arguments: { order_id: placedOrder.id, reason: 'Integration test cleanup' },
    });
    assert.equal(cancelled.isError, false);
    assert.equal(
      (parseToolJson(cancelled as never).order as { status: string }).status,
      'CANCELLED'
    );

    await transport.close();
  } finally {
    server.close();
  }
});
