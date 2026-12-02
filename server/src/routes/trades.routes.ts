import { Router } from "express";
import rateLimit from "express-rate-limit";
import * as c from "../controllers/trades.controller.js";
import * as imp from "../controllers/import.controller.js";
import { csvUpload } from "../middleware/upload.js";

export function tradesRouter({ limitImports = true } = {}) {
  const r = Router();
  const importLimit = limitImports
    ? rateLimit({
        windowMs: 60_000,
        limit: 10,
        keyGenerator: (req) => String(req.auth?.userId ?? "anonymous"),
        standardHeaders: "draft-7",
        legacyHeaders: false,
      })
    : (_req: unknown, _res: unknown, next: () => void) => next();

  r.post("/import", importLimit, csvUpload, imp.preview);
  r.post("/import/:batchId/commit", imp.commit);
  r.delete("/import/:batchId", imp.undo);

  r.get("/", c.list);
  r.post("/", c.create);
  r.get("/:id", c.getOne);
  r.patch("/:id", c.update);
  r.delete("/:id", c.remove);
  return r;
}
