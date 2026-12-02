import type { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";
import multer from "multer";
import { AppError } from "../lib/errors.js";

export const notFound: RequestHandler = (req) => {
  throw new AppError(404, "ROUTE_NOT_FOUND", `No route for ${req.method} ${req.path}`);
};

export function errorHandler(isProd: boolean): ErrorRequestHandler {
  return (err, _req, res, _next) => {
    if (err instanceof AppError) {
      res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request",
          details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      });
      return;
    }
    if (err instanceof mongoose.Error.ValidationError) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid data",
          details: Object.values(err.errors).map((e) => ({ path: e.path, message: e.message })),
        },
      });
      return;
    }
    if (err instanceof multer.MulterError) {
      const tooBig = err.code === "LIMIT_FILE_SIZE";
      res.status(tooBig ? 413 : 400).json({
        error: { code: tooBig ? "FILE_TOO_LARGE" : "UPLOAD_ERROR", message: err.message },
      });
      return;
    }
    if (err instanceof mongoose.Error.CastError) {
      res.status(400).json({ error: { code: "INVALID_ID", message: `Invalid ${err.path}` } });
      return;
    }
    if (typeof err === "object" && err && "type" in err && err.type === "entity.parse.failed") {
      res.status(400).json({ error: { code: "INVALID_JSON", message: "Malformed JSON body" } });
      return;
    }
    console.error(err);
    res.status(500).json({
      error: {
        code: "INTERNAL",
        message: isProd ? "Something went wrong" : String((err as Error)?.message ?? err),
      },
    });
  };
}
