import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

interface NegotiationRecord {
  id: string;
  businessName: string;
  category: string;
  hasWebsite: boolean;
  websiteUrl?: string;
  contactChannel: string;
  contactValue: string;
  targetPriceTsh: number;
  currentOfferTsh?: number;
  vendorQuoteTsh?: number;
  status: string;
  lastSummary?: string;
  updatedAt: string;
}

interface NotificationRecord {
  id: string;
  businessName: string;
  event: string;
  details: string;
  createdAt: string;
}

interface StoreData {
  negotiations: NegotiationRecord[];
  notifications: NotificationRecord[];
}

const STORE_KEY = "negotiation_agent:store_v1";

async function loadStoreFromSupabase(): Promise<StoreData> {
  const url = process.env.SUPABASE_URL?.trim()
    ?.replace(/\/rest\/v1\/?$/, "")
    .replace(/\/$/, "");
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_KEY?.trim();

  if (!url || !key) {
    return { negotiations: [], notifications: [] };
  }

  try {
    const res = await fetch(
      `${url}/rest/v1/negotiation_store?key=eq.${encodeURIComponent(STORE_KEY)}&select=data`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
        },
        cache: "no-store",
      },
    );
    if (!res.ok) return { negotiations: [], notifications: [] };
    const rows = (await res.json()) as Array<{ data?: Partial<StoreData> }>;
    const data = rows[0]?.data;
    return {
      negotiations: Array.isArray(data?.negotiations) ? data.negotiations : [],
      notifications: Array.isArray(data?.notifications) ? data.notifications : [],
    };
  } catch {
    return { negotiations: [], notifications: [] };
  }
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "agreed":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "negotiating":
    case "replied":
      return "bg-amber-100 text-amber-800 border-amber-200";
    case "contacted":
      return "bg-blue-100 text-blue-800 border-blue-200";
    case "rejected":
      return "bg-rose-100 text-rose-800 border-rose-200";
    default:
      return "bg-zinc-100 text-zinc-700 border-zinc-200";
  }
}

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/");
  }
  const store = await loadStoreFromSupabase();
  const negotiations = [...store.negotiations].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  const notifications = [...store.notifications].slice(0, 20);

  const withWebsite = negotiations.filter((n) => n.hasWebsite).length;
  const withoutWebsite = negotiations.length - withWebsite;
  const agreedCount = negotiations.filter((n) => n.status === "agreed").length;
  const activeCount = negotiations.filter((n) =>
    ["contacted", "replied", "negotiating"].includes(n.status),
  ).length;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 text-zinc-900">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Negotiation &amp; Outreach Dashboard
          </h1>
          <p className="text-sm text-zinc-500">
            Live data from Supabase · Website Preview Outreach
          </p>
        </div>
        <Link
          href="/"
          className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"
        >
          ← Back to Agent Chat
        </Link>
      </div>

      <section className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-5">
        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Total Businesses</p>
          <p className="mt-1 text-2xl font-semibold">{negotiations.length}</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">With Website</p>
          <p className="mt-1 text-2xl font-semibold">{withWebsite}</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Without Website</p>
          <p className="mt-1 text-2xl font-semibold">{withoutWebsite}</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Active / Contacted</p>
          <p className="mt-1 text-2xl font-semibold">{activeCount}</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Agreed (≤ 25k TSH)</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-700">
            {agreedCount}
          </p>
        </div>
      </section>

      <section className="mb-10 overflow-hidden rounded-xl border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-4 py-3">
          <h2 className="text-base font-medium">Businesses &amp; Offers</h2>
        </div>
        {negotiations.length === 0 ? (
          <p className="p-6 text-sm text-zinc-500">
            No negotiations recorded yet. Ask the agent in chat to search for
            businesses and send 25,000 TSH offers.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Business</th>
                  <th className="px-4 py-3">Presence</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Offer / Quote (TSH)</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {negotiations.map((n) => (
                  <tr key={n.id} className="hover:bg-zinc-50/70">
                    <td className="px-4 py-3 font-medium">
                      <div>{n.businessName}</div>
                      <div className="text-xs font-normal text-zinc-500">
                        {n.category}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {n.hasWebsite && n.websiteUrl ? (
                        <a
                          href={n.websiteUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-blue-600 underline"
                        >
                          Website
                        </a>
                      ) : (
                        <span className="text-xs text-zinc-500">No website</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="uppercase text-zinc-500">
                        {n.contactChannel}
                      </span>
                      <div className="text-zinc-800">{n.contactValue}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {n.currentOfferTsh !== undefined ? (
                        <div>
                          Offer:{" "}
                          <span className="font-medium">
                            {n.currentOfferTsh.toLocaleString()}
                          </span>
                        </div>
                      ) : (
                        <div className="text-zinc-500">No price quoted</div>
                      )}
                      {n.vendorQuoteTsh !== undefined && (
                        <div className="text-zinc-500">
                          Quote: {n.vendorQuoteTsh.toLocaleString()}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(n.status)}`}
                      >
                        {n.status}
                      </span>
                    </td>
                    <td className="max-w-xs px-4 py-3 text-xs text-zinc-600">
                      {n.lastSummary ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-4 py-3">
          <h2 className="text-base font-medium">Recent Notifications</h2>
        </div>
        {notifications.length === 0 ? (
          <p className="p-6 text-sm text-zinc-500">No notifications yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-200">
            {notifications.map((note) => (
              <li key={note.id} className="px-4 py-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    {note.businessName}: {note.event}
                  </span>
                  <span className="text-xs text-zinc-400">
                    {new Date(note.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-600">{note.details}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
