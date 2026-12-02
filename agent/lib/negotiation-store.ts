import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type ChannelType = "email" | "whatsapp" | "sms" | "website_form";

export type NegotiationStatus =
  | "discovered"
  | "contacted"
  | "replied"
  | "negotiating"
  | "agreed"
  | "rejected"
  | "no_response";

export interface VendorMessage {
  id: string;
  direction: "outbound" | "inbound";
  channel: ChannelType;
  body: string;
  offeredPriceTsh?: number;
  timestamp: string;
  simulated?: boolean;
  externalId?: string;
}

export interface NegotiationRecord {
  id: string;
  businessName: string;
  category: string;
  hasWebsite: boolean;
  websiteUrl?: string;
  contactChannel: ChannelType;
  contactValue: string;
  targetPriceTsh: number;
  maxPriceTsh: number;
  currentOfferTsh?: number;
  vendorQuoteTsh?: number;
  status: NegotiationStatus;
  messages: VendorMessage[];
  lastSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  negotiationId: string;
  businessName: string;
  event: string;
  details: string;
  read: boolean;
  createdAt: string;
}

export interface StoreData {
  negotiations: NegotiationRecord[];
  notifications: NotificationRecord[];
}

const STORE_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), "eve-negotiations.json")
  : path.resolve(process.cwd(), ".eve", "negotiations.json");
const STORE_KEY = "negotiation_agent:store_v1";

function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getSupabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_KEY?.trim();
  if (url && key) {
    return { url: url.replace(/\/rest\/v1\/?$/, "").replace(/\/$/, ""), key };
  }
  return null;
}

function getRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return { url: url.replace(/\/$/, ""), token };
  return null;
}

function normalizeStore(parsed: Partial<StoreData> | null | undefined): StoreData {
  return {
    negotiations: Array.isArray(parsed?.negotiations) ? parsed.negotiations : [],
    notifications: Array.isArray(parsed?.notifications) ? parsed.notifications : [],
  };
}

async function readStore(): Promise<StoreData> {
  const sb = getSupabaseConfig();
  if (sb) {
    try {
      const res = await fetch(
        `${sb.url}/rest/v1/negotiation_store?key=eq.${encodeURIComponent(STORE_KEY)}&select=data`,
        {
          headers: {
            apikey: sb.key,
            Authorization: `Bearer ${sb.key}`,
          },
        },
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<{ data?: Partial<StoreData> }>;
        if (rows[0]?.data) return normalizeStore(rows[0].data);
      }
    } catch {
      // Fall through to empty store
    }
    return { negotiations: [], notifications: [] };
  }

  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/${encodeURIComponent(STORE_KEY)}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
      });
      if (res.ok) {
        const json = (await res.json()) as { result?: string | null };
        if (json.result) {
          return normalizeStore(JSON.parse(json.result) as Partial<StoreData>);
        }
      }
    } catch {
      // Fall through to empty store
    }
    return { negotiations: [], notifications: [] };
  }

  try {
    const raw = await readFile(STORE_PATH, "utf8");
    return normalizeStore(JSON.parse(raw) as Partial<StoreData>);
  } catch {
    return { negotiations: [], notifications: [] };
  }
}

async function writeStore(data: StoreData): Promise<void> {
  const sb = getSupabaseConfig();
  if (sb) {
    const res = await fetch(
      `${sb.url}/rest/v1/negotiation_store?on_conflict=key`,
      {
        method: "POST",
        headers: {
          apikey: sb.key,
          Authorization: `Bearer ${sb.key}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
        },
        body: JSON.stringify({
          key: STORE_KEY,
          data,
          updated_at: new Date().toISOString(),
        }),
      },
    );
    if (!res.ok) {
      throw new Error(`Supabase write failed (${res.status}): ${await res.text()}`);
    }
    return;
  }

  const redis = getRedisConfig();
  if (redis) {
    const res = await fetch(`${redis.url}/set/${encodeURIComponent(STORE_KEY)}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(JSON.stringify(data)),
    });
    if (!res.ok) {
      throw new Error(`Upstash Redis write failed (${res.status}): ${await res.text()}`);
    }
    return;
  }

  await mkdir(path.dirname(STORE_PATH), { recursive: true });
  await writeFile(STORE_PATH, JSON.stringify(data, null, 2), "utf8");
}

export async function listNegotiations(filter?: {
  status?: NegotiationStatus;
  hasWebsite?: boolean;
}): Promise<NegotiationRecord[]> {
  const store = await readStore();
  return store.negotiations.filter((item) => {
    if (filter?.status && item.status !== filter.status) return false;
    if (filter?.hasWebsite !== undefined && item.hasWebsite !== filter.hasWebsite) return false;
    return true;
  });
}

export async function getNegotiation(idOrName: string): Promise<NegotiationRecord | undefined> {
  const store = await readStore();
  const normalized = idOrName.trim().toLowerCase();
  return store.negotiations.find(
    (n) => n.id === idOrName || n.businessName.toLowerCase() === normalized,
  );
}

export async function upsertNegotiation(input: {
  id?: string;
  businessName: string;
  category: string;
  hasWebsite: boolean;
  websiteUrl?: string;
  contactChannel: ChannelType;
  contactValue: string;
  targetPriceTsh?: number;
  maxPriceTsh?: number;
  status?: NegotiationStatus;
  lastSummary?: string;
}): Promise<NegotiationRecord> {
  const store = await readStore();
  const now = new Date().toISOString();
  const existingIndex = store.negotiations.findIndex(
    (n) =>
      (input.id && n.id === input.id) ||
      (n.businessName.toLowerCase() === input.businessName.trim().toLowerCase() &&
        n.contactValue.toLowerCase() === input.contactValue.trim().toLowerCase()),
  );

  if (existingIndex >= 0) {
    const existing = store.negotiations[existingIndex];
    const updated: NegotiationRecord = {
      ...existing,
      ...input,
      targetPriceTsh: input.targetPriceTsh ?? existing.targetPriceTsh,
      maxPriceTsh: input.maxPriceTsh ?? existing.maxPriceTsh,
      status: input.status ?? existing.status,
      updatedAt: now,
    };
    store.negotiations[existingIndex] = updated;
    await writeStore(store);
    return updated;
  }

  const targetPriceTsh = input.targetPriceTsh ?? 25000;
  const record: NegotiationRecord = {
    id: input.id ?? createId("neg"),
    businessName: input.businessName.trim(),
    category: input.category.trim(),
    hasWebsite: input.hasWebsite,
    websiteUrl: input.websiteUrl?.trim(),
    contactChannel: input.contactChannel,
    contactValue: input.contactValue.trim(),
    targetPriceTsh,
    maxPriceTsh: input.maxPriceTsh ?? targetPriceTsh,
    status: input.status ?? "discovered",
    messages: [],
    lastSummary: input.lastSummary,
    createdAt: now,
    updatedAt: now,
  };

  store.negotiations.push(record);
  await writeStore(store);
  return record;
}

export async function appendMessage(
  negotiationId: string,
  message: Omit<VendorMessage, "id" | "timestamp">,
  updates?: {
    status?: NegotiationStatus;
    currentOfferTsh?: number;
    vendorQuoteTsh?: number;
    lastSummary?: string;
  },
): Promise<NegotiationRecord> {
  const store = await readStore();
  const idx = store.negotiations.findIndex((n) => n.id === negotiationId);
  if (idx < 0) {
    throw new Error(`Negotiation ${negotiationId} not found`);
  }

  const now = new Date().toISOString();
  const target = store.negotiations[idx];
  const fullMessage: VendorMessage = {
    ...message,
    id: createId("msg"),
    timestamp: now,
  };

  target.messages.push(fullMessage);
  if (updates?.status) target.status = updates.status;
  if (updates?.currentOfferTsh !== undefined) target.currentOfferTsh = updates.currentOfferTsh;
  if (updates?.vendorQuoteTsh !== undefined) target.vendorQuoteTsh = updates.vendorQuoteTsh;
  if (updates?.lastSummary) target.lastSummary = updates.lastSummary;
  target.updatedAt = now;

  store.negotiations[idx] = target;
  await writeStore(store);
  return target;
}

export async function addNotification(input: {
  negotiationId: string;
  businessName: string;
  event: string;
  details: string;
}): Promise<NotificationRecord> {
  const store = await readStore();
  const note: NotificationRecord = {
    id: createId("notif"),
    negotiationId: input.negotiationId,
    businessName: input.businessName,
    event: input.event,
    details: input.details,
    read: false,
    createdAt: new Date().toISOString(),
  };
  store.notifications.unshift(note);
  await writeStore(store);
  return note;
}

export async function listNotifications(onlyUnread = false): Promise<NotificationRecord[]> {
  const store = await readStore();
  return onlyUnread ? store.notifications.filter((n) => !n.read) : store.notifications;
}

export async function markNotificationsRead(): Promise<number> {
  const store = await readStore();
  let count = 0;
  for (const n of store.notifications) {
    if (!n.read) {
      n.read = true;
      count += 1;
    }
  }
  if (count > 0) await writeStore(store);
  return count;
}
