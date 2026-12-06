import type { NextFunction, Request, Response } from "express";
import { verifyToken, type AuthPayload } from "../utils/jwt.ts";

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export function authenticate(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;

  if (!header || !header.startsWith("Bearer ")) {
    return res
      .status(401)
      .json({ error: "Authorization header missing or malformed" });
  }

  const token = header.slice("Bearer ".length).trim();
  const payload = token ? verifyToken(token, "access") : null;

  if (!payload) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  req.user = payload;
  next();
}
