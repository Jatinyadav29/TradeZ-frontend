import { describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { z } from "zod";
import { errorHandler } from "../../src/middleware/error.js";
import { AppError } from "../../src/lib/errors.js";

function appThatThrows(err: unknown, isProd = false) {
  const app = express();
  app.use(express.json());
  app.post("/x", () => {
    throw err;
  });
  app.use(errorHandler(isProd));
  return app;
}

describe("errorHandler", () => {
  it("maps AppError", async () => {
    const res = await request(appThatThrows(AppError.notFound("Trade"))).post("/x");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: "NOT_FOUND", message: "Trade not found" } });
  });

  it("maps ZodError to VALIDATION_ERROR with paths", async () => {
    const parsed = z.object({ qty: z.number().positive() }).safeParse({ qty: -1 });
    const res = await request(appThatThrows(parsed.error)).post("/x");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details[0].path).toBe("qty");
  });

  it("hides internal messages in production", async () => {
    const res = await request(appThatThrows(new Error("db password leaked"), true)).post("/x");
    expect(res.status).toBe(500);
    expect(res.body.error.message).toBe("Something went wrong");
  });

  it("malformed JSON → 400 INVALID_JSON", async () => {
    const app = express();
    app.use(express.json());
    app.post("/x", (_req, res) => {
      res.json({});
    });
    app.use(errorHandler(false));
    const res = await request(app).post("/x").set("Content-Type", "application/json").send("{bad");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });
});
