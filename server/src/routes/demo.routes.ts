import { Router } from "express";
import { createDemoSession } from "../services/demo.service.js";

export function demoRouter(demoSecret: string) {
  const r = Router();
  r.post("/session", async (_req, res) => {
    res.status(201).json(await createDemoSession(demoSecret));
  });
  return r;
}
