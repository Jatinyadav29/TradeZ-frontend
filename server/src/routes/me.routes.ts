import { Router } from "express";
import { authed } from "../middleware/auth.js";
import { getMe } from "../services/user.service.js";
import { AppError } from "../lib/errors.js";

export const meRouter = Router();

meRouter.get("/", async (req, res) => {
  const { userId, isDemo } = authed(req);
  const me = await getMe(userId);
  if (!me) throw AppError.notFound("User");
  res.json({
    user: {
      id: me.user._id,
      email: me.user.email ?? null,
      name: me.user.name ?? null,
      isDemo,
      settings: me.user.settings,
    },
    accounts: me.accounts,
  });
});
