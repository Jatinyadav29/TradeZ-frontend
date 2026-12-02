import { z } from "zod";
import { objectId } from "./common.js";

export const importBody = z.object({
  accountId: objectId.optional(),
  format: z.enum(["mt5", "generic"]).optional(),
  /** JSON object: our field name → CSV header, e.g. {"qty":"Lots"} */
  mapping: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return undefined;
      try {
        return z.record(z.string(), z.string().max(60)).parse(JSON.parse(v));
      } catch {
        ctx.addIssue({ code: "custom", message: "mapping must be a JSON object of strings" });
        return z.NEVER;
      }
    }),
});

export const batchParams = z.object({ batchId: objectId });
