import { defineTool } from "eve/tools";
import { z } from "zod";
import {
  addNotification,
  appendMessage,
  getNegotiation,
} from "../lib/negotiation-store.js";

export default defineTool({
  description:
    "Record an inbound reply from a business (email, WhatsApp, SMS, or website chat), update their quoted price in TSH and status, and log a notification for the user.",
  inputSchema: z.object({
    negotiationIdOrName: z.string().min(1),
    replyBody: z.string().min(1),
    vendorQuoteTsh: z.number().int().positive().optional(),
    outcome: z.enum(["replied", "negotiating", "agreed", "rejected"]).default("replied"),
    summary: z.string().min(1),
  }),
  async execute(input) {
    const neg = await getNegotiation(input.negotiationIdOrName);
    if (!neg) {
      throw new Error(`Negotiation '${input.negotiationIdOrName}' not found.`);
    }

    const updated = await appendMessage(
      neg.id,
      {
        direction: "inbound",
        channel: neg.contactChannel,
        body: input.replyBody,
        offeredPriceTsh: input.vendorQuoteTsh,
      },
      {
        status: input.outcome,
        vendorQuoteTsh: input.vendorQuoteTsh,
        lastSummary: input.summary,
      },
    );

    const notification = await addNotification({
      negotiationId: neg.id,
      businessName: neg.businessName,
      event: `Vendor ${input.outcome}`,
      details: input.summary,
    });

    return {
      recorded: true,
      negotiation: updated,
      notification,
    };
  },
});
