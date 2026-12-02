import crypto from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "eve_session";
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days

export interface StoredUser {
  email: string;
  passwordHash: string; // salt:scryptHex
  createdAt: string;
  resetCodeHash?: string;
  resetExpiresAt?: number;
}

function getSecret(): string {
  return (
    process.env.AUTH_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.GMAIL_APP_PASSWORD?.trim() ||
    "eve-dev-fallback-secret"
  );
}

export function getSupabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim()
    ?.replace(/\/rest\/v1\/?$/, "")
    .replace(/\/$/, "");
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_KEY?.trim();
  if (!url || !key) return null;
  return { url, key };
}

export async function readSupabaseDoc<T>(docKey: string): Promise<T | null> {
  const sb = getSupabaseConfig();
  if (!sb) return null;
  try {
    const res = await fetch(
      `${sb.url}/rest/v1/negotiation_store?key=eq.${encodeURIComponent(docKey)}&select=data`,
      {
        headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}` },
        cache: "no-store",
      },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ data?: T }>;
    return rows[0]?.data ?? null;
  } catch {
    return null;
  }
}

export async function writeSupabaseDoc<T>(docKey: string, data: T): Promise<void> {
  const sb = getSupabaseConfig();
  if (!sb) throw new Error("Supabase is not configured");
  const res = await fetch(`${sb.url}/rest/v1/negotiation_store?on_conflict=key`, {
    method: "POST",
    headers: {
      apikey: sb.key,
      Authorization: `Bearer ${sb.key}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify({
      key: docKey,
      data,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) {
    throw new Error(`Supabase write failed (${res.status})`);
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(":");
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signSessionToken(email: string): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC;
  const payload = Buffer.from(JSON.stringify({ email, exp })).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): { email: string } | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expectedSig = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      email?: string;
      exp?: number;
    };
    if (!data.email || !data.exp || data.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return { email: data.email };
  } catch {
    return null;
  }
}

export async function getCurrentUser(): Promise<{ email: string } | null> {
  const store = await cookies();
  return verifySessionToken(store.get(COOKIE_NAME)?.value);
}

export function sessionCookieOptions(token: string) {
  return {
    name: COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  };
}

export function clearSessionCookieOptions() {
  return {
    name: COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };
}
