import { z } from "zod";
import { objectId } from "./common.js";

export const accountQuery = z.object({ accountId: objectId.optional() });
export const equityQuery = accountQuery.extend({
  range: z.enum(["1W", "1M", "3M", "ALL"]).default("ALL"),
});
export const calendarQuery = accountQuery.extend({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month must be YYYY-MM")
    .optional(),
});
