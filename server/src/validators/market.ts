import { z } from "zod";
import { ASSET_CLASSES } from "../market/types.js";

export const quotesQuery = z.object({ class: z.enum(ASSET_CLASSES).optional() });
export const marketCalendarQuery = z.object({ range: z.enum(["today", "week"]).default("week") });

/** Socket `subscribe` / `unsubscribe` payload. */
export const symbolsPayload = z.array(z.string().min(1).max(20)).max(30);
