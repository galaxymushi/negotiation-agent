import { defineTool } from "eve/tools";
import { z } from "zod";

interface OutreachSchedule {
  id: string;
  name: string;
  enabled: boolean;
  timeEat: string;
  city: string;
  category: string;
  maxBusinesses: number;
  lastRunDate?: string;
}

const SCHEDULES_KEY = "negotiation_agent:schedules_v1";

function getEatNow(): { date: string; hour: number; time: string } {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Dar_es_Salaam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const hour = Number.parseInt(parts.hour ?? "0", 10);
  return { date, hour, time: `${parts.hour}:${parts.minute}` };
}

export default defineTool({
  description:
    "Check user-configured outreach schedules from Supabase and return any enabled schedules due for the current hour in Africa/Dar_es_Salaam (EAT), marking them as run today.",
  inputSchema: z.object({
    markAsRun: z.boolean().default(true),
  }),
  async execute(input) {
    const url = process.env.SUPABASE_URL?.trim()
      ?.replace(/\/rest\/v1\/?$/, "")
      .replace(/\/$/, "");
    const key =
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
      process.env.SUPABASE_KEY?.trim();

    const eat = getEatNow();
    if (!url || !key) {
      return { eatTime: eat.time, eatDate: eat.date, dueSchedules: [], allSchedules: [] };
    }

    const res = await fetch(
      `${url}/rest/v1/negotiation_store?key=eq.${encodeURIComponent(SCHEDULES_KEY)}&select=data`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } },
    );
    const rows = res.ok
      ? ((await res.json()) as Array<{ data?: { schedules?: OutreachSchedule[] } }>)
      : [];
    const schedules: OutreachSchedule[] = Array.isArray(rows[0]?.data?.schedules)
      ? rows[0].data.schedules
      : [];

    const due = schedules.filter((s) => {
      if (!s.enabled) return false;
      if (s.lastRunDate === eat.date) return false;
      const schedHour = Number.parseInt(s.timeEat.split(":")[0] ?? "0", 10);
      return schedHour === eat.hour;
    });

    if (input.markAsRun && due.length > 0) {
      const dueIds = new Set(due.map((d) => d.id));
      const updated = schedules.map((s) =>
        dueIds.has(s.id) ? { ...s, lastRunDate: eat.date } : s,
      );
      await fetch(`${url}/rest/v1/negotiation_store?on_conflict=key`, {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
        },
        body: JSON.stringify({
          key: SCHEDULES_KEY,
          data: { schedules: updated },
          updated_at: new Date().toISOString(),
        }),
      });
    }

    return {
      eatTime: eat.time,
      eatDate: eat.date,
      dueSchedules: due,
      totalConfigured: schedules.length,
    };
  },
});
