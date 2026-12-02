import { Router } from "express";
import * as c from "../controllers/trades.controller.js";

export const tradesRouter = Router();
tradesRouter.get("/", c.list);
tradesRouter.post("/", c.create);
tradesRouter.get("/:id", c.getOne);
tradesRouter.patch("/:id", c.update);
tradesRouter.delete("/:id", c.remove);
