import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import type { AuthContext } from "../middleware/auth.js";
import { isCatalogSymbol } from "../market/catalog.js";
import type { MarketStore } from "../market/store.js";
import type { Quote } from "../market/types.js";
import { symbolsPayload } from "../validators/market.js";

export const room = (symbol: string) => `quotes:${symbol}`;

export interface QuoteGatewayOptions {
  store: MarketStore;
  /** Same check as the REST API (ADR-29). Throws when the token is bad. */
  authenticate: (token: string) => Promise<AuthContext>;
  isAllowedOrigin: (origin: string) => boolean;
}

type Ack = (res: { ok: true; quotes: Quote[] } | { ok: false; error: string }) => void;

/**
 * Socket.IO on the API's HTTP server. Clients join `quotes:{symbol}` rooms; every store quote is
 * emitted to its room, so 100 viewers cost the same upstream as one.
 */
export function attachQuoteGateway(http: HttpServer, o: QuoteGatewayOptions) {
  const io = new Server(http, {
    serveClient: false,
    cors: { origin: (origin, cb) => cb(null, origin ? o.isAllowedOrigin(origin) : false) },
    // CORS headers don't stop a WebSocket upgrade from another site; check the Origin ourselves.
    allowRequest: (req, cb) => {
      const origin = req.headers.origin;
      cb(null, origin === undefined || o.isAllowedOrigin(origin));
    },
  });

  io.use((socket, next) => {
    const token: unknown = socket.handshake.auth?.token;
    if (typeof token !== "string" || !token) return next(new Error("UNAUTHORIZED"));
    o.authenticate(token).then(
      (auth) => {
        socket.data.auth = auth;
        next();
      },
      () => next(new Error("UNAUTHORIZED")),
    );
  });

  io.on("connection", (socket) => {
    const parse = (payload: unknown) => {
      const r = symbolsPayload.safeParse(payload);
      return r.success ? r.data.filter(isCatalogSymbol) : null;
    };

    socket.on("subscribe", async (payload: unknown, ack?: Ack) => {
      const symbols = parse(payload);
      if (!symbols) return ack?.({ ok: false, error: "BAD_SYMBOLS" });
      await socket.join(symbols.map(room));
      // Send what we have now so the client doesn't wait for the next tick.
      const current = await o.store.getQuotes(symbols).catch(() => new Map<string, Quote>());
      ack?.({ ok: true, quotes: [...current.values()] });
    });

    socket.on("unsubscribe", async (payload: unknown) => {
      const symbols = parse(payload) ?? [];
      await Promise.all(symbols.map((s) => socket.leave(room(s))));
    });
  });

  const off = o.store.subscribe((q) => {
    io.to(room(q.symbol)).emit("quote", q);
  });

  return {
    io,
    close: async () => {
      off();
      await io.close();
    },
  };
}
