import { Types } from "mongoose";
import { AppError } from "./errors.js";

/** Opaque keyset cursor over (closedAt desc, _id desc). */
export function encodeCursor(closedAt: Date, id: Types.ObjectId | string): string {
  return Buffer.from(`${closedAt.toISOString()}_${String(id)}`).toString("base64url");
}

export function decodeCursor(cursor: string): { closedAt: Date; id: Types.ObjectId } {
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const sep = raw.lastIndexOf("_");
  const date = new Date(raw.slice(0, sep));
  const id = raw.slice(sep + 1);
  if (sep < 0 || Number.isNaN(date.getTime()) || !Types.ObjectId.isValid(id)) {
    throw AppError.badRequest("Invalid cursor");
  }
  return { closedAt: date, id: new Types.ObjectId(id) };
}
