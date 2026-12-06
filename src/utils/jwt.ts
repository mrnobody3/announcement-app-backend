import "dotenv/config";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";

const secret = process.env.JWT_SECRET;
if (!secret) {
  throw new Error("JWT_SECRET is not set in environment variables");
}
export const JWT_SECRET: string = secret;

export const ACCESS_TOKEN_TTL = "15m";
export const REFRESH_TOKEN_TTL = "7d";
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type TokenType = "access" | "refresh";

export interface AuthPayload {
  sub: number;
  username: string;
  type: TokenType;
}

interface UserForToken {
  id: number;
  username: string;
}

export function generateTokens(user: UserForToken) {
  const accessToken = jwt.sign(
    { sub: user.id, username: user.username, type: "access" },
    JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL },
  );
  // jwtid makes every refresh token unique, even if two are issued in the same second
  const refreshToken = jwt.sign(
    { sub: user.id, username: user.username, type: "refresh" },
    JWT_SECRET,
    { expiresIn: REFRESH_TOKEN_TTL, jwtid: randomUUID() },
  );
  const refreshTokenExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  return { accessToken, refreshToken, refreshTokenExpiresAt };
}

/** Verifies signature/expiry and the token type. Returns null when invalid. */
export function verifyToken(token: string, type: TokenType): AuthPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      decoded.type !== type ||
      typeof decoded.sub !== "number" ||
      typeof decoded.username !== "string"
    ) {
      return null;
    }
    return { sub: decoded.sub, username: decoded.username, type };
  } catch {
    return null;
  }
}
