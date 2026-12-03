import { MarketSnapshotModel } from "../models/MarketSnapshot.js";

/**
 * Last good market data, kept across restarts (ADR-28): free Render sleeps, and re-fetching on every
 * wake would spend Twelve Data credits. Values are validated by the caller when loaded.
 */
export interface SnapshotRepo {
  load(key: string): Promise<{ data: unknown; updatedAt: Date } | null>;
  save(key: string, data: unknown): Promise<void>;
}

export class MongoSnapshotRepo implements SnapshotRepo {
  async load(key: string) {
    const doc = await MarketSnapshotModel.findOne({ key }).lean();
    return doc ? { data: doc.data as unknown, updatedAt: doc.updatedAt } : null;
  }
  async save(key: string, data: unknown) {
    await MarketSnapshotModel.updateOne({ key }, { $set: { data } }, { upsert: true });
  }
}

export class MemorySnapshotRepo implements SnapshotRepo {
  readonly items = new Map<string, { data: unknown; updatedAt: Date }>();
  async load(key: string) {
    return this.items.get(key) ?? null;
  }
  async save(key: string, data: unknown) {
    this.items.set(key, { data: structuredClone(data), updatedAt: new Date() });
  }
}
