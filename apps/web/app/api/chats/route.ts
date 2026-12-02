import { NextResponse } from "next/server";
import { getCurrentUser, readSupabaseDoc, writeSupabaseDoc } from "@/lib/auth";

export const dynamic = "force-dynamic";

export interface SyncedChat {
  id: string;
  title: string;
  updatedAt: number;
}

function chatsKey(email: string): string {
  return `negotiation_agent:chats:${email}`;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const doc = await readSupabaseDoc<{ chats?: SyncedChat[] }>(chatsKey(user.email));
  return NextResponse.json({ chats: Array.isArray(doc?.chats) ? doc.chats : [] });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await request.json()) as { chats?: SyncedChat[] };
  if (!Array.isArray(body.chats)) {
    return NextResponse.json({ error: "chats array required" }, { status: 400 });
  }
  const trimmed = body.chats.slice(0, 50);
  await writeSupabaseDoc(chatsKey(user.email), { chats: trimmed });
  return NextResponse.json({ ok: true, chats: trimmed });
}
