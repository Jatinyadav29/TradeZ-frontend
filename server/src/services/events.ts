import type { Types } from "mongoose";

type Listener = (userId: Types.ObjectId) => Promise<void> | void;
const listeners: Listener[] = [];

/** Subscribe to "this user's trades changed" (used by the analytics cache in Phase 2). */
export function onTradesChanged(fn: Listener) {
  listeners.push(fn);
}

export async function notifyTradesChanged(userId: Types.ObjectId) {
  for (const fn of listeners) {
    try {
      await fn(userId);
    } catch (err) {
      console.error("tradesChanged listener failed", err);
    }
  }
}
