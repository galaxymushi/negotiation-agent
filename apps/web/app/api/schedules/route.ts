import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export interface OutreachSchedule {
  id: string;
  name: string;
  enabled: boolean;
  timeEat: string; // HH:MM in Africa/Dar_es_Salaam (UTC+3)
  city: string;
  category: string;
  maxBusinesses: number;
  lastRunDate?: string; // YYYY-MM-DD in EAT
}

const SCHEDULES_KEY = "negotiation_agent:schedules_v1";

const DEFAULT_SCHEDULES: OutreachSchedule[] = [
  {
    id: "sched_default_morning",
    name: "Morning Dar es Salaam Outreach",
    enabled: true,
    timeEat: "09:00",
    city: "Dar es Salaam",
    category: "restaurant",
    maxBusinesses: 3,
  },
];

function getSupabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim()
    ?.replace(/\/rest\/v1\/?$/, "")
    .replace(/\/$/, "");
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_KEY?.trim();
  if (!url || !key) return null;
  return { url, key };
}

async function readSchedules(): Promise<OutreachSchedule[]> {
  const sb = getSupabaseConfig();
  if (!sb) return DEFAULT_SCHEDULES;

  try {
    const res = await fetch(
      `${sb.url}/rest/v1/negotiation_store?key=eq.${encodeURIComponent(SCHEDULES_KEY)}&select=data`,
      {
        headers: {
          apikey: sb.key,
          Authorization: `Bearer ${sb.key}`,
        },
        cache: "no-store",
      },
    );
    if (!res.ok) return DEFAULT_SCHEDULES;
    const rows = (await res.json()) as Array<{ data?: { schedules?: OutreachSchedule[] } }>;
    const list = rows[0]?.data?.schedules;
    return Array.isArray(list) ? list : DEFAULT_SCHEDULES;
  } catch {
    return DEFAULT_SCHEDULES;
  }
}

async function writeSchedules(schedules: OutreachSchedule[]): Promise<void> {
  const sb = getSupabaseConfig();
  if (!sb) return;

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
        key: SCHEDULES_KEY,
        data: { schedules },
        updated_at: new Date().toISOString(),
      }),
    },
  );
  if (!res.ok) {
    throw new Error(`Supabase schedules save failed (${res.status})`);
  }
}

export async function GET() {
  const schedules = await readSchedules();
  return NextResponse.json({ schedules });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { schedules?: OutreachSchedule[] };
    if (!Array.isArray(body.schedules)) {
      return NextResponse.json({ error: "schedules array required" }, { status: 400 });
    }
    await writeSchedules(body.schedules);
    return NextResponse.json({ ok: true, schedules: body.schedules });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save schedules" },
      { status: 500 },
    );
  }
}
