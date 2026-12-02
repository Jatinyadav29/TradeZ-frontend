import type { Types } from "mongoose";

export interface AuthContext {
  userId: Types.ObjectId;
  isDemo: boolean;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
