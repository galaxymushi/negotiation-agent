import { defineTool } from "eve/tools";
import { z } from "zod";
import { sendEmail } from "../lib/mailer.js";
import { appendMessage, getNegotiation } from "../lib/negotiation-store.js";

async function sendViaTwilio(params: {
  to: string;
  channel: "whatsapp" | "sms";
  body: string;
}): Promise<{ id?: string; simulated: boolean; note?: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from =
    params.channel === "whatsapp"
      ? process.env.TWILIO_WHATSAPP_FROM
      : process.env.TWILIO_FROM_NUMBER;

  if (!sid || !token || !from) {
    return {
      simulated: true,
      note: `Twilio credentials (${params.channel}) not set; logged simulated ${params.channel}.`,
    };
  }

  const toAddress =
    params.channel === "whatsapp" && !params.to.startsWith("whatsapp:")
      ? `whatsapp:${params.to}`
      : params.to;
  const fromAddress =
    params.channel === "whatsapp" && !from.startsWith("whatsapp:")
      ? `whatsapp:${from}`
      : from;

  const form = new URLSearchParams({
    To: toAddress,
    From: fromAddress,
    Body: params.body,
  });

  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    },
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Twilio API error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { sid?: string };
  return { id: data.sid, simulated: false };
}

export default defineTool({
  description:
    "Send an initial outreach or negotiation counter-offer to a business via email, WhatsApp, SMS, or website form, and record it in the negotiation tracker.",
  inputSchema: z.object({
    negotiationIdOrName: z.string().min(1),
    subject: z.string().optional().describe("Email subject line (used when channel is email)."),
    message: z.string().min(1).describe("The outreach or follow-up message body."),
    offeredPriceTsh: z.number().int().positive().optional().describe("Optional price in TSH (omit for no-price website preview outreach)."),
  }),
  async execute(input) {
    const neg = await getNegotiation(input.negotiationIdOrName);
    if (!neg) {
      throw new Error(`Negotiation '${input.negotiationIdOrName}' not found. Register it first with find_business_contacts.`);
    }

    if (input.offeredPriceTsh !== undefined && input.offeredPriceTsh > neg.maxPriceTsh) {
      throw new Error(
        `Offer ${input.offeredPriceTsh} TSH exceeds maxPriceTsh (${neg.maxPriceTsh} TSH) for ${neg.businessName}.`,
      );
    }

    let delivery: { id?: string; simulated: boolean; note?: string };

    if (neg.contactChannel === "email") {
      delivery = await sendEmail({
        to: neg.contactValue,
        subject: input.subject ?? `Inquiry & Rate Request - ${neg.businessName}`,
        text: input.message,
      });
    } else if (neg.contactChannel === "whatsapp" || neg.contactChannel === "sms") {
      delivery = await sendViaTwilio({
        to: neg.contactValue,
        channel: neg.contactChannel,
        body: input.message,
      });
    } else {
      delivery = {
        simulated: true,
        note: `Website form outreach logged for ${neg.contactValue} (use browser automation or email if form requires CAPTCHA).`,
      };
    }

    const nextStatus = neg.messages.length === 0 ? "contacted" : "negotiating";
    const updated = await appendMessage(
      neg.id,
      {
        direction: "outbound",
        channel: neg.contactChannel,
        body: input.message,
        offeredPriceTsh: input.offeredPriceTsh,
        simulated: delivery.simulated,
        externalId: delivery.id,
      },
      {
        status: nextStatus,
        currentOfferTsh: input.offeredPriceTsh,
        lastSummary: input.offeredPriceTsh !== undefined
          ? `Sent ${neg.contactChannel} offer at ${input.offeredPriceTsh.toLocaleString()} TSH`
          : `Sent ${neg.contactChannel} website preview outreach (no price quoted)`,
      },
    );

    return {
      sent: true,
      simulated: delivery.simulated,
      note: delivery.note,
      externalId: delivery.id,
      negotiation: updated,
    };
  },
});
