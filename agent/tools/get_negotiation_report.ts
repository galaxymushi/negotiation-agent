import { defineTool } from "eve/tools";
import { z } from "zod";
import {
  listNegotiations,
  listNotifications,
  markNotificationsRead,
} from "../lib/negotiation-store.js";

export default defineTool({
  description:
    "Get a complete feedback report of all negotiations (both businesses with websites and businesses without websites), their prices in TSH, statuses, and unread notifications.",
  inputSchema: z.object({
    status: z
      .enum(["discovered", "contacted", "replied", "negotiating", "agreed", "rejected", "no_response"])
      .optional(),
    hasWebsite: z.boolean().optional(),
    markAsRead: z.boolean().default(false),
  }),
  async execute(input) {
    const negotiations = await listNegotiations({
      status: input.status,
      hasWebsite: input.hasWebsite,
    });
    const unreadNotifications = await listNotifications(true);

    if (input.markAsRead && unreadNotifications.length > 0) {
      await markNotificationsRead();
    }

    const summary = {
      total: negotiations.length,
      withWebsite: negotiations.filter((n) => n.hasWebsite).length,
      withoutWebsite: negotiations.filter((n) => !n.hasWebsite).length,
      agreed: negotiations.filter((n) => n.status === "agreed").length,
      negotiating: negotiations.filter((n) => n.status === "negotiating" || n.status === "replied").length,
      contacted: negotiations.filter((n) => n.status === "contacted").length,
      rejected: negotiations.filter((n) => n.status === "rejected").length,
    };

    return {
      summary,
      unreadNotifications,
      negotiations,
    };
  },
});
