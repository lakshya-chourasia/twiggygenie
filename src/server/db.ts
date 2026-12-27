import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeAllergens, normalizeDiet } from './guardrails';
import type {
  CartItem,
  ChatMessage,
  CityInfo,
  ConfirmationRecord,
  DietType,
  Dish,
  GroupCart,
  Order,
  OrderStatus,
  Restaurant,
  StatusHistoryEntry,
  ToolCallTrace,
  User,
} from './types';

export const CITIES: Record<string, CityInfo> = {
  Bengaluru: {
    name: 'Bengaluru',
    lat: 12.96801,
    lng: 77.5871,
    defaultAddress: '14 Church Street, Shanthala Nagar, Bengaluru 560001',
  },
  Mumbai: {
    name: 'Mumbai',
    lat: 19.05897,
    lng: 72.87822,
    defaultAddress: '28 Pali Hill Road, Bandra West, Mumbai 400050',
  },
  Delhi: {
    name: 'Delhi',
    lat: 28.62248,
    lng: 77.21457,
    defaultAddress: '42 Connaught Circus, Block B, New Delhi 110001',
  },
  Hyderabad: {
    name: 'Hyderabad',
    lat: 17.38923,
    lng: 78.48036,
    defaultAddress: '19 Road No. 12, Banjara Hills, Hyderabad 500034',
  },
  Pune: {
    name: 'Pune',
    lat: 18.51159,
    lng: 73.87447,
    defaultAddress: '11 Lane 7, Koregaon Park, Pune 411001',
  },
  Chennai: {
    name: 'Chennai',
    lat: 13.06893,
    lng: 80.27467,
    defaultAddress: '7 Cathedral Road, Gopalapuram, Chennai 600086',
  },
};

export function resolveCity(cityInput?: string | null): CityInfo {
  if (!cityInput) return CITIES.Bengaluru;
  const normalized = cityInput.trim().toLowerCase();
  const match = Object.values(CITIES).find((c) => c.name.toLowerCase() === normalized);
  return match ?? CITIES.Bengaluru;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATASET_DIR = path.join(DATA_DIR, 'twiggy_genie_v1');
const DB_PATH = process.env.TWIGGY_DB_PATH || path.join(process.env.VERCEL ? '/tmp' : DATA_DIR, 'runtime.db');

export const restaurants: Restaurant[] = JSON.parse(
  fs.readFileSync(path.join(DATASET_DIR, 'restaurants.json'), 'utf-8')
);
export const dishes: Dish[] = JSON.parse(
  fs.readFileSync(path.join(DATASET_DIR, 'dishes.json'), 'utf-8')
);

export const restaurantById = new Map<string, Restaurant>(restaurants.map((r) => [r.id, r]));
export const dishById = new Map<string, Dish>(dishes.map((d) => [d.id, d]));
export const dishesByRestaurantId = new Map<string, Dish[]>();
for (const dish of dishes) {
  const list = dishesByRestaurantId.get(dish.restaurant_id) ?? [];
  list.push(dish);
  dishesByRestaurantId.set(dish.restaurant_id, list);
}

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    token TEXT UNIQUE NOT NULL,
    city TEXT NOT NULL,
    address TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    diet TEXT NOT NULL,
    allergens_json TEXT NOT NULL,
    budget INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS carts (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    restaurant_id TEXT,
    items_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS confirmations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cart_hash TEXT NOT NULL,
    total_amount INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    restaurant_id TEXT NOT NULL,
    restaurant_name TEXT NOT NULL,
    items_json TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    delivery_fee INTEGER NOT NULL,
    total INTEGER NOT NULL,
    delivery_address TEXT NOT NULL,
    eta_minutes INTEGER NOT NULL,
    status TEXT NOT NULL,
    status_history_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    tool_calls_json TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS group_carts (
    id TEXT PRIMARY KEY,
    host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    restaurant_id TEXT,
    city TEXT NOT NULL,
    items_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function rowToUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    token: String(row.token),
    city: String(row.city),
    address: String(row.address),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(String(row.diet)),
    allergens: JSON.parse(String(row.allergens_json)) as string[],
    budget: Number(row.budget),
    createdAt: Number(row.created_at),
  };
}

function validBudget(raw: unknown) {
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Invalid budget');
  return Math.floor(amount);
}

export function createUser(params: {
  email: string;
  name: string;
  password: string;
  city?: string;
  address?: string;
  diet?: string;
  allergens?: string[];
  budget?: number;
}): User {
  const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(params.password, salt);
  const token = `twg_${crypto.randomBytes(24).toString('hex')}`;
  const cityInfo = resolveCity(params.city);
  const diet = normalizeDiet(params.diet);
  const allergens = normalizeAllergens(params.allergens);
  const budget = validBudget(params.budget ?? 500);
  const address = (params.address && params.address.trim()) || cityInfo.defaultAddress;
  const now = Date.now();

  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, salt, token, city, address, lat, lng, diet, allergens_json, budget, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.email.trim().toLowerCase(),
    params.name.trim() || 'Twiggy Diner',
    passwordHash,
    salt,
    token,
    cityInfo.name,
    address,
    cityInfo.lat,
    cityInfo.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now
  );

  db.prepare(`
    INSERT INTO carts (user_id, restaurant_id, items_json, updated_at)
    VALUES (?, NULL, '[]', ?)
  `).run(id, now);

  return getUserById(id)!;
}

export function getUserById(id: string): User | undefined {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToUser(row) : undefined;
}

export function getUserByEmail(email: string): User | undefined {
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;
  return row ? rowToUser(row) : undefined;
}

export function getUserByToken(token: string): User | undefined {
  const row = db.prepare('SELECT * FROM users WHERE token = ?').get(token) as Record<string, unknown> | undefined;
  return row ? rowToUser(row) : undefined;
}

export function verifyUserCredentials(email: string, password: string): User | undefined {
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;
  if (!row) return undefined;
  const expected = String(row.password_hash);
  const actual = hashPassword(password, String(row.salt));
  if (crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex'))) {
    return rowToUser(row);
  }
  return undefined;
}

export function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    city?: string;
    address?: string;
    diet?: DietType | string;
    allergens?: string[];
    budget?: number;
  }
): User | undefined {
  const existing = getUserById(userId);
  if (!existing) return undefined;

  const cityInfo = updates.city ? resolveCity(updates.city) : resolveCity(existing.city);
  const nextCity = updates.city ? cityInfo.name : existing.city;
  const nextAddress =
    updates.address && updates.address.trim()
      ? updates.address.trim()
      : updates.city && updates.city !== existing.city
        ? cityInfo.defaultAddress
        : existing.address;
  const nextLat = updates.city ? cityInfo.lat : existing.lat;
  const nextLng = updates.city ? cityInfo.lng : existing.lng;
  const nextDiet = updates.diet ? normalizeDiet(updates.diet) : existing.diet;
  const nextAllergens =
    updates.allergens !== undefined ? normalizeAllergens(updates.allergens) : existing.allergens;
  const nextBudget =
    updates.budget !== undefined ? validBudget(updates.budget) : existing.budget;
  const nextName = updates.name?.trim() || existing.name;

  db.prepare(`
    UPDATE users
    SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, budget = ?
    WHERE id = ?
  `).run(
    nextName,
    nextCity,
    nextAddress,
    nextLat,
    nextLng,
    nextDiet,
    JSON.stringify(nextAllergens),
    nextBudget,
    userId
  );

  return getUserById(userId);
}

export function getRawCart(userId: string): { restaurant_id: string | null; items: CartItem[]; updated_at: number } {
  const row = db.prepare('SELECT * FROM carts WHERE user_id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!row) {
    return { restaurant_id: null, items: [], updated_at: Date.now() };
  }
  return {
    restaurant_id: row.restaurant_id ? String(row.restaurant_id) : null,
    items: JSON.parse(String(row.items_json)) as CartItem[],
    updated_at: Number(row.updated_at),
  };
}

export function saveRawCart(userId: string, restaurantId: string | null, items: CartItem[]): void {
  const now = Date.now();
  db.prepare(`
    INSERT INTO carts (user_id, restaurant_id, items_json, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      restaurant_id = excluded.restaurant_id,
      items_json = excluded.items_json,
      updated_at = excluded.updated_at
  `).run(userId, items.length > 0 ? restaurantId : null, JSON.stringify(items), now);
}

export function createConfirmationRecord(params: {
  userId: string;
  cartHash: string;
  totalAmount: number;
  ttlMs?: number;
}): ConfirmationRecord {
  const now = Date.now();
  const record: ConfirmationRecord = {
    id: `conf_${crypto.randomUUID().slice(0, 14)}`,
    user_id: params.userId,
    cart_hash: params.cartHash,
    total_amount: params.totalAmount,
    expires_at: now + (params.ttlMs ?? 10 * 60 * 1000),
    used: false,
    created_at: now,
  };
  db.prepare(`
    INSERT INTO confirmations (id, user_id, cart_hash, total_amount, expires_at, used, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `).run(record.id, record.user_id, record.cart_hash, record.total_amount, record.expires_at, record.created_at);
  return record;
}

export function getConfirmationRecord(id: string): ConfirmationRecord | undefined {
  const row = db.prepare('SELECT * FROM confirmations WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return undefined;
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    cart_hash: String(row.cart_hash),
    total_amount: Number(row.total_amount),
    expires_at: Number(row.expires_at),
    used: Boolean(row.used),
    created_at: Number(row.created_at),
  };
}

export function markConfirmationUsed(id: string): void {
  db.prepare('UPDATE confirmations SET used = 1 WHERE id = ?').run(id);
}

function rowToOrder(row: Record<string, unknown>): Order {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: String(row.restaurant_name),
    items: JSON.parse(String(row.items_json)) as CartItem[],
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    total: Number(row.total),
    delivery_address: String(row.delivery_address),
    eta_minutes: Number(row.eta_minutes),
    status: String(row.status) as OrderStatus,
    status_history: JSON.parse(String(row.status_history_json)) as StatusHistoryEntry[],
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

export function insertOrder(order: Order): Order {
  db.prepare(`
    INSERT INTO orders (id, user_id, restaurant_id, restaurant_name, items_json, subtotal, delivery_fee, total, delivery_address, eta_minutes, status, status_history_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    order.id,
    order.user_id,
    order.restaurant_id,
    order.restaurant_name,
    JSON.stringify(order.items),
    order.subtotal,
    order.delivery_fee,
    order.total,
    order.delivery_address,
    order.eta_minutes,
    order.status,
    JSON.stringify(order.status_history),
    order.created_at,
    order.updated_at
  );
  return order;
}

export function getOrderById(id: string): Order | undefined {
  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToOrder(row) : undefined;
}

export function getOrdersForUser(userId: string): Order[] {
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map(rowToOrder);
}

export function updateOrderStatus(orderId: string, status: OrderStatus, note: string): Order | undefined {
  const existing = getOrderById(orderId);
  if (!existing) return undefined;
  const now = Date.now();
  const nextHistory: StatusHistoryEntry[] = [
    ...existing.status_history,
    { status, timestamp: now, note },
  ];
  db.prepare(`
    UPDATE orders SET status = ?, status_history_json = ?, updated_at = ? WHERE id = ?
  `).run(status, JSON.stringify(nextHistory), now, orderId);
  return getOrderById(orderId);
}

export function appendChatMessage(params: {
  user_id: string;
  role: 'user' | 'assistant' | 'system_event';
  content: string;
  tool_calls?: ToolCallTrace[];
}): ChatMessage {
  const msg: ChatMessage = {
    id: `msg_${crypto.randomUUID().slice(0, 12)}`,
    user_id: params.user_id,
    role: params.role,
    content: params.content,
    tool_calls: params.tool_calls,
    created_at: Date.now(),
  };
  db.prepare(`
    INSERT INTO chat_messages (id, user_id, role, content, tool_calls_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    msg.id,
    msg.user_id,
    msg.role,
    msg.content,
    msg.tool_calls ? JSON.stringify(msg.tool_calls) : null,
    msg.created_at
  );
  return msg;
}

export function getChatHistory(userId: string, limit = 40): ChatMessage[] {
  const rows = db
    .prepare('SELECT * FROM chat_messages WHERE user_id = ? ORDER BY created_at ASC LIMIT ?')
    .all(userId, limit) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    user_id: String(row.user_id),
    role: String(row.role) as ChatMessage['role'],
    content: String(row.content),
    tool_calls: row.tool_calls_json ? (JSON.parse(String(row.tool_calls_json)) as ToolCallTrace[]) : undefined,
    created_at: Number(row.created_at),
  }));
}

export function clearChatHistory(userId: string): void {
  db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(userId);
}

export function createGroupCart(hostUser: User, restaurantId: string | null): GroupCart {
  const id = `grp_${crypto.randomBytes(4).toString('hex')}`;
  const now = Date.now();
  db.prepare(`
    INSERT INTO group_carts (id, host_user_id, restaurant_id, city, items_json, created_at)
    VALUES (?, ?, ?, ?, '[]', ?)
  `).run(id, hostUser.id, restaurantId, hostUser.city, now);
  return getGroupCart(id)!;
}

export function getGroupCart(id: string): GroupCart | undefined {
  const row = db.prepare('SELECT * FROM group_carts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return undefined;
  const host = getUserById(String(row.host_user_id));
  const restaurantId = row.restaurant_id ? String(row.restaurant_id) : null;
  const restaurant = restaurantId ? restaurantById.get(restaurantId) : undefined;
  return {
    id: String(row.id),
    host_user_id: String(row.host_user_id),
    host_name: host?.name ?? 'Host',
    restaurant_id: restaurantId,
    restaurant_name: restaurant?.name ?? null,
    city: String(row.city),
    items: JSON.parse(String(row.items_json)) as GroupCart['items'],
    created_at: Number(row.created_at),
  };
}

export function addToGroupCart(
  id: string,
  item: {
    participant_name: string;
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    quantity: number;
    unit_price: number;
  }
): GroupCart | undefined {
  const existing = getGroupCart(id);
  if (!existing) return undefined;
  const restaurantId = existing.restaurant_id ?? item.restaurant_id;
  if (existing.restaurant_id && existing.restaurant_id !== item.restaurant_id) {
    throw new Error(`Group cart is locked to ${existing.restaurant_name ?? existing.restaurant_id}.`);
  }
  const items = [...existing.items];
  const idx = items.findIndex(
    (i) => i.dish_id === item.dish_id && i.participant_name.toLowerCase() === item.participant_name.toLowerCase()
  );
  if (idx >= 0) {
    items[idx].quantity += item.quantity;
  } else {
    items.push({
      participant_name: item.participant_name,
      dish_id: item.dish_id,
      dish_name: item.dish_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
    });
  }
  db.prepare('UPDATE group_carts SET restaurant_id = ?, items_json = ? WHERE id = ?').run(
    restaurantId,
    JSON.stringify(items),
    id
  );
  return getGroupCart(id);
}

export function seedDemoUsersIfNeeded(): void {
  const existingAnanya = getUserByEmail('ananya@twiggy.in');
  if (!existingAnanya) {
    const ananya = createUser({
      email: 'ananya@twiggy.in',
      name: 'Ananya Rao',
      password: 'twiggy-demo-user',
      city: 'Bengaluru',
      address: CITIES.Bengaluru.defaultAddress,
      diet: 'veg',
      allergens: ['peanut'],
      budget: 500,
    });

    // Seed 2 delivered historical orders for G2 Preference Memory ("your usual from Chaat Hub 1?")
    const favRestaurant = restaurantById.get('R001');
    const favDish = dishById.get('D0001');
    if (favRestaurant && favDish) {
      const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
      insertOrder({
        id: 'ORD-DEMO-101',
        user_id: ananya.id,
        restaurant_id: favRestaurant.id,
        restaurant_name: favRestaurant.name,
        items: [
          {
            dish_id: favDish.id,
            dish_name: favDish.name,
            restaurant_id: favRestaurant.id,
            quantity: 1,
            unit_price: favDish.price,
            line_total: favDish.price,
            prep_minutes: favDish.prep_minutes,
            veg_type: favDish.veg_type,
            jain_friendly: favDish.jain_friendly,
            spice_level: favDish.spice_level,
            allergens: favDish.allergens,
          },
        ],
        subtotal: favDish.price,
        delivery_fee: 25,
        total: favDish.price + 25,
        delivery_address: ananya.address,
        eta_minutes: 24,
        status: 'DELIVERED',
        status_history: [
          { status: 'PLACED', timestamp: twoDaysAgo, note: 'Order placed' },
          { status: 'ACCEPTED', timestamp: twoDaysAgo + 60_000, note: 'Kitchen accepted order' },
          { status: 'PREPARING', timestamp: twoDaysAgo + 180_000, note: 'Chef preparing dishes' },
          { status: 'OUT_FOR_DELIVERY', timestamp: twoDaysAgo + 900_000, note: 'Partner picked up order' },
          { status: 'DELIVERED', timestamp: twoDaysAgo + 1_440_000, note: 'Delivered to door' },
        ],
        created_at: twoDaysAgo,
        updated_at: twoDaysAgo + 1_440_000,
      });
    }
  }

  const existingRohan = getUserByEmail('rohan@twiggy.in');
  if (!existingRohan) {
    createUser({
      email: 'rohan@twiggy.in',
      name: 'Rohan Mehta',
      password: 'twiggy-demo-user',
      city: 'Mumbai',
      address: CITIES.Mumbai.defaultAddress,
      diet: 'nonveg',
      allergens: ['shellfish'],
      budget: 800,
    });
  }

  const existingMeera = getUserByEmail('meera@twiggy.in');
  if (!existingMeera) {
    createUser({
      email: 'meera@twiggy.in',
      name: 'Meera Shah',
      password: 'twiggy-demo-user',
      city: 'Delhi',
      address: CITIES.Delhi.defaultAddress,
      diet: 'jain',
      allergens: ['gluten'],
      budget: 600,
    });
  }
}

seedDemoUsersIfNeeded();

// These three profiles are already available through public demo login.
// Match only those exact accounts across isolated Vercel instances.
if (process.env.VERCEL && process.env.VERCEL_DEPLOYMENT_ID) {
  const updateDemo = db.prepare('UPDATE users SET token = ? WHERE email = ?');
  for (const email of ['ananya@twiggy.in', 'rohan@twiggy.in', 'meera@twiggy.in']) {
    const id = crypto.createHash('sha256').update(process.env.VERCEL_DEPLOYMENT_ID + ':' + email).digest('hex');
    updateDemo.run('demo_' + id, email);
  }
}
