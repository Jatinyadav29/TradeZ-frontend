import { Types } from "mongoose";
import { z } from "zod";

export const objectId = z
  .string()
  .refine((v) => Types.ObjectId.isValid(v) && String(new Types.ObjectId(v)) === v, {
    message: "Invalid id",
  });

export const idParams = z.object({ id: objectId });

/** Parse or throw ZodError (mapped to 400 VALIDATION_ERROR by the error middleware). */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  return schema.parse(data);
}
