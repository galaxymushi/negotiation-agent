import { defineTool } from "eve/tools";
import { z } from "zod";
import { upsertNegotiation, type ChannelType } from "../lib/negotiation-store.js";

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const WHATSAPP_REGEX = /(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=)(\+?\d{7,15})/gi;
const TEL_REGEX = /tel:(\+?[\d\s\-()]{7,20})/gi;

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

export default defineTool({
  description:
    "Extract contact channels (email, WhatsApp, phone, contact form URL) from a business website, OR register a business with no website using its directory phone/WhatsApp/email, and save it to the negotiation tracker.",
  inputSchema: z.object({
    businessName: z.string().min(1),
    category: z.string().min(1).describe("e.g. restaurant, hotel, zoo, tour operator"),
    websiteUrl: z
      .string()
      .url()
      .optional()
      .describe("Omit if the business has no website."),
    fallbackChannel: z
      .enum(["email", "whatsapp", "sms", "website_form"])
      .optional()
      .describe("Preferred channel if no website or if website scraping finds multiple."),
    fallbackContactValue: z
      .string()
      .optional()
      .describe("Phone number, WhatsApp number, or email from a directory when no website exists."),
    targetPriceTsh: z.number().int().positive().default(25000),
    maxPriceTsh: z.number().int().positive().optional(),
  }),
  async execute(input) {
    const emails: string[] = [];
    const whatsappNumbers: string[] = [];
    const phoneNumbers: string[] = [];
    const formUrls: string[] = [];
    let scrapedPages = 0;

    if (input.websiteUrl) {
      const base = new URL(input.websiteUrl);
      const candidates = [
        base.toString(),
        new URL("/contact", base).toString(),
        new URL("/contact-us", base).toString(),
        new URL("/about", base).toString(),
      ];

      for (const pageUrl of unique(candidates)) {
        try {
          const res = await fetch(pageUrl, {
            headers: { "User-Agent": "NegotiationAgent/1.0" },
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) continue;
          const html = await res.text();
          scrapedPages += 1;

          for (const match of html.match(EMAIL_REGEX) ?? []) {
            if (!match.endsWith(".png") && !match.endsWith(".jpg") && !match.includes("example.")) {
              emails.push(match.toLowerCase());
            }
          }
          for (const match of html.matchAll(WHATSAPP_REGEX)) {
            if (match[1]) whatsappNumbers.push(match[1]);
          }
          for (const match of html.matchAll(TEL_REGEX)) {
            if (match[1]) phoneNumbers.push(match[1].replace(/[^\d+]/g, ""));
          }
          if (/<form\b/i.test(html)) {
            formUrls.push(pageUrl);
          }
        } catch {
          // Ignore unreachable subpages and continue checking others
        }
      }
    }

    const uniqueEmails = unique(emails);
    const uniqueWhatsapp = unique(whatsappNumbers);
    const uniquePhones = unique(phoneNumbers);
    const uniqueForms = unique(formUrls);

    let chosenChannel: ChannelType | undefined = input.fallbackChannel;
    let chosenValue = input.fallbackContactValue;

    if (!chosenValue) {
      if (uniqueEmails.length > 0) {
        chosenChannel = "email";
        chosenValue = uniqueEmails[0];
      } else if (uniqueWhatsapp.length > 0) {
        chosenChannel = "whatsapp";
        chosenValue = uniqueWhatsapp[0];
      } else if (uniquePhones.length > 0) {
        chosenChannel = "sms";
        chosenValue = uniquePhones[0];
      } else if (uniqueForms.length > 0) {
        chosenChannel = "website_form";
        chosenValue = uniqueForms[0];
      }
    }

    if (!chosenChannel || !chosenValue) {
      return {
        saved: false,
        reason:
          "No email, WhatsApp, phone, or contact form found. Provide fallbackChannel and fallbackContactValue from search results.",
        discovered: { uniqueEmails, uniqueWhatsapp, uniquePhones, uniqueForms, scrapedPages },
      };
    }

    const record = await upsertNegotiation({
      businessName: input.businessName,
      category: input.category,
      hasWebsite: Boolean(input.websiteUrl),
      websiteUrl: input.websiteUrl,
      contactChannel: chosenChannel,
      contactValue: chosenValue,
      targetPriceTsh: input.targetPriceTsh,
      maxPriceTsh: input.maxPriceTsh ?? input.targetPriceTsh,
    });

    return {
      saved: true,
      negotiation: record,
      discovered: { uniqueEmails, uniqueWhatsapp, uniquePhones, uniqueForms, scrapedPages },
    };
  },
});
