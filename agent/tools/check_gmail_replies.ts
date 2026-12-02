import { defineTool } from "eve/tools";
import { ImapFlow } from "imapflow";
import { z } from "zod";
import { listNegotiations } from "../lib/negotiation-store.js";

function extractPlainSnippet(rawSource: string): string {
  const normalized = rawSource.replace(/\r\n/g, "\n");
  const headerEnd = normalized.indexOf("\n\n");
  const body = headerEnd >= 0 ? normalized.slice(headerEnd + 2) : normalized;
  return body
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/=[0-9A-F]{2}/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}

export default defineTool({
  description:
    "Check the connected Gmail inbox (via IMAP) for replies from businesses we contacted, and match them to tracked negotiations.",
  inputSchema: z.object({
    limit: z.number().int().min(1).max(30).default(15),
    unseenOnly: z.boolean().default(false),
  }),
  async execute(input) {
    const user = process.env.GMAIL_USER?.trim();
    const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");
    if (!user || !pass) {
      return {
        checked: false,
        error: "GMAIL_USER or GMAIL_APP_PASSWORD is not configured.",
        matchedReplies: [],
        otherRecentEmails: [],
      };
    }

    const negotiations = await listNegotiations();
    const byEmail = new Map(
      negotiations
        .filter((n) => n.contactChannel === "email")
        .map((n) => [n.contactValue.trim().toLowerCase(), n]),
    );

    const client = new ImapFlow({
      host: "imap.gmail.com",
      port: 993,
      secure: true,
      auth: { user, pass },
      logger: false,
    });

    const matchedReplies: Array<{
      negotiationId: string;
      businessName: string;
      fromEmail: string;
      subject: string;
      date: string;
      snippet: string;
    }> = [];
    const otherRecentEmails: Array<{
      fromEmail: string;
      subject: string;
      date: string;
      snippet: string;
    }> = [];

    try {
      await client.connect();
      const lock = await client.getMailboxLock("INBOX");
      try {
        const uids = await client.search(
          input.unseenOnly ? { seen: false } : { all: true },
          { uid: true },
        );
        const recentUids = Array.isArray(uids) ? uids.slice(-input.limit).reverse() : [];

        if (recentUids.length > 0) {
          for await (const msg of client.fetch(recentUids, {
            uid: true,
            envelope: true,
            source: true,
          }, { uid: true })) {
            const fromAddr =
              msg.envelope?.from?.[0]?.address?.trim().toLowerCase() ?? "";
            const subject = msg.envelope?.subject ?? "(no subject)";
            const date = msg.envelope?.date
              ? new Date(msg.envelope.date).toISOString()
              : "";

            // Skip self-sent agent notification emails
            if (fromAddr === user.toLowerCase() && subject.startsWith("[Negotiation Update]")) {
              continue;
            }

            const snippet = msg.source
              ? extractPlainSnippet(msg.source.toString("utf8"))
              : "";

            const matched = byEmail.get(fromAddr);
            if (matched) {
              matchedReplies.push({
                negotiationId: matched.id,
                businessName: matched.businessName,
                fromEmail: fromAddr,
                subject,
                date,
                snippet,
              });
            } else {
              otherRecentEmails.push({
                fromEmail: fromAddr,
                subject,
                date,
                snippet: snippet.slice(0, 400),
              });
            }
          }
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => {});
    }

    return {
      checked: true,
      gmailUser: user,
      matchedCount: matchedReplies.length,
      matchedReplies,
      otherRecentEmails,
    };
  },
});
