import { Router } from "express";
import * as c from "../controllers/accounts.controller.js";

export const accountsRouter = Router();
accountsRouter.get("/", c.list);
accountsRouter.post("/", c.create);
accountsRouter.patch("/:id", c.update);
accountsRouter.delete("/:id", c.archive);
