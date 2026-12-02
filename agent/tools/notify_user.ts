import { defineTool } from "eve/tools";
import { z } from "zod";
import { sendEmail } from "../lib/mailer.js";
import { addNotification, getNegotiation } from "../lib/negotiation-store.js";

export default defineTool({
  description:
    "Notify the user with feedback about what happened with a website or off-website business negotiation. Saves to the notification log and optionally sends an email or webhook alert.",
  inputSchema: z.object({
    negotiationIdOrName: z.string().min(1),
    event: z.string().min(1).describe("Short title, e.g. 'Deal agreed at 25,000 TSH' or 'Counter-offer received'"),
    details: z.string().min(1).describe("Clear summary of what happened, quoted prices, and next steps."),
  }),
  async execute(input) {
    const neg = await getNegotiation(input.negotiationIdOrName);
    const negotiationId = neg?.id ?? input.negotiationIdOrName;
    const businessName = neg?.businessName ?? input.negotiationIdOrName;

    const note = await addNotification({
      negotiationId,
      businessName,
      event: input.event,
      details: input.details,
    });

    const deliveredVia: string[] = ["in_app_log"];

    // Optional email notification to user
    const userEmail = process.env.USER_NOTIFY_EMAIL || process.env.GMAIL_USER;
    if (userEmail) {
      const emailResult = await sendEmail({
        to: userEmail,
        subject: `[Negotiation Update] ${businessName}: ${input.event}`,
        text: `${input.details}\n\nChannel: ${neg?.contactChannel ?? "unknown"}\nWebsite: ${neg?.websiteUrl ?? "No website"}`,
      });
      if (!emailResult.simulated) deliveredVia.push("email");
    }

    // Optional webhook notification (e.g. Slack/Discord/Zapier/n8n)
    const webhookUrl = process.env.USER_WEBHOOK_URL;
    if (webhookUrl) {
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName,
          negotiationId,
          event: input.event,
          details: input.details,
          websiteUrl: neg?.websiteUrl ?? null,
          hasWebsite: neg?.hasWebsite ?? null,
          status: neg?.status ?? null,
        }),
      });
      if (res.ok) deliveredVia.push("webhook");
    }

    return {
      notified: true,
      deliveredVia,
      notification: note,
    };
  },
});
