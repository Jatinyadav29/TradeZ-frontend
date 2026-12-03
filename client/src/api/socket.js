// One Socket.IO connection for live quotes (Phase 3). Components never touch it directly:
// they use useMarketQuotes(), which calls subscribeQuotes() here.
import { io } from "socket.io-client";
import { API_BASE_URL, getAuthToken } from "./client";

let socket = null;
/** symbol → number of active subscribers (the ticker and the watchlist share symbols). */
const counts = new Map();
const listeners = new Set();

function connect() {
  if (socket || !API_BASE_URL) return socket;
  socket = io(API_BASE_URL, {
    transports: ["websocket", "polling"],
    // A function, so every (re)connect sends the current token (Clerk tokens are short-lived).
    auth: (cb) => {
      getAuthToken()
        .then((token) => cb(token ? { token } : {}))
        .catch(() => cb({}));
    },
    reconnectionDelayMax: 10_000,
  });
  socket.on("quote", (q) => listeners.forEach((fn) => fn([q])));
  // After a reconnect the server has forgotten our rooms: join them again.
  socket.on("connect", () => join([...counts.keys()]));
  return socket;
}

function join(symbols) {
  if (!socket?.connected || symbols.length === 0) return;
  socket.emit("subscribe", symbols, (ack) => {
    if (ack?.ok && ack.quotes.length) listeners.forEach((fn) => fn(ack.quotes));
  });
}

/**
 * Receive live quotes for `symbols`. `onQuotes(quotes[])` gets every quote on the socket (callers
 * filter). Returns an unsubscribe function.
 */
export function subscribeQuotes(symbols, onQuotes) {
  const s = connect();
  if (!s) return () => {};
  listeners.add(onQuotes);
  const fresh = symbols.filter((sym) => {
    const n = counts.get(sym) ?? 0;
    counts.set(sym, n + 1);
    return n === 0;
  });
  join(fresh);
  return () => {
    listeners.delete(onQuotes);
    const gone = symbols.filter((sym) => {
      const n = (counts.get(sym) ?? 1) - 1;
      if (n <= 0) counts.delete(sym);
      else counts.set(sym, n);
      return n <= 0;
    });
    if (gone.length && socket?.connected) socket.emit("unsubscribe", gone);
  };
}

/** Identity changed (sign-in/out, demo): reconnect so the handshake carries the new token. */
export function reconnectQuoteSocket() {
  if (!socket) return;
  socket.disconnect();
  socket.connect();
}

/** Tests only. */
export function __resetQuoteSocket() {
  socket?.disconnect();
  socket = null;
  counts.clear();
  listeners.clear();
}
