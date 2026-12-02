import { z } from "zod";
import { ACCOUNT_TYPES } from "../models/Account.js";

const money = z.number().min(0).finite();

const rules = z
  .object({
    dailyLossLimit: money.optional(),
    maxOverallLoss: money.optional(),
    profitTarget: money.optional(),
  })
  .strict();

const fields = {
  name: z.string().trim().min(1).max(60),
  type: z.enum(ACCOUNT_TYPES),
  startingBalance: money,
  rules,
  phase: z.string().trim().max(30).optional(),
};

export const createAccountSchema = z.object({
  ...fields,
  type: fields.type.default("personal"),
  rules: rules.default({}),
});

export const updateAccountSchema = z
  .object(fields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
