import type { Request, Response } from "express";
import bcrypt from "bcrypt";
import prisma from "../../prisma/client.ts";
import logger from "../logger.ts";
import { generateTokens, verifyToken } from "../utils/jwt.ts";
import type {
  LoginInput,
  RefreshInput,
  RegisterInput,
} from "../validators/auth.validator.ts";

const SALT_ROUNDS = 10;
// Compared against when the user does not exist, so both failure paths take similar time
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", SALT_ROUNDS);

const authUserSelect = {
  id: true,
  username: true,
  email: true,
  name: true,
} as const;

export async function register(req: Request, res: Response) {
  const { username, email, password, name } = req.body as RegisterInput;

  const existing = await prisma.user.findFirst({
    where: { OR: [{ username }, { email }] },
    select: { id: true },
  });
  if (existing) {
    return res.status(409).json({ error: "Username or email already taken" });
  }

  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  let user;
  try {
    user = await prisma.user.create({
      data: { username, email, password: hashedPassword, name },
      select: authUserSelect,
    });
  } catch (err: any) {
    // Race: another request registered the same username/email in between
    if (err?.code === "P2002") {
      return res.status(409).json({ error: "Username or email already taken" });
    }
    throw err;
  }

  const { accessToken, refreshToken, refreshTokenExpiresAt } =
    generateTokens(user);
  await prisma.refreshToken.create({
    data: { token: refreshToken, userId: user.id, expiresAt: refreshTokenExpiresAt },
  });

  logger.info({ userId: user.id, username: user.username }, "New user registered");
  res.status(201).json({ user, accessToken, refreshToken });
}

export async function login(req: Request, res: Response) {
  const { username, password } = req.body as LoginInput;

  const found = await prisma.user.findUnique({ where: { username } });
  const passwordOk = await bcrypt.compare(
    password,
    found ? found.password : DUMMY_HASH,
  );

  if (!found || !passwordOk) {
    logger.warn({ username, ip: req.ip }, "Failed login attempt");
    return res.status(401).json({ error: "Invalid credentials" });
  }

  const user = {
    id: found.id,
    username: found.username,
    email: found.email,
    name: found.name,
  };
  const { accessToken, refreshToken, refreshTokenExpiresAt } =
    generateTokens(user);

  // Replace any previous refresh tokens of this user with the new one
  await prisma.$transaction([
    prisma.refreshToken.deleteMany({ where: { userId: user.id } }),
    prisma.refreshToken.create({
      data: { token: refreshToken, userId: user.id, expiresAt: refreshTokenExpiresAt },
    }),
  ]);

  logger.info({ userId: user.id, username: user.username }, "User logged in");
  res.status(200).json({ user, accessToken, refreshToken });
}

export async function refresh(req: Request, res: Response) {
  const { refreshToken: oldToken } = req.body as RefreshInput;

  const payload = verifyToken(oldToken, "refresh");
  if (!payload) {
    return res.status(401).json({ error: "Invalid or expired refresh token" });
  }

  const stored = await prisma.refreshToken.findUnique({
    where: { token: oldToken },
    include: { user: { select: { id: true, username: true } } },
  });
  if (!stored || stored.userId !== payload.sub || stored.expiresAt < new Date()) {
    return res.status(401).json({ error: "Invalid or expired refresh token" });
  }

  const { accessToken, refreshToken, refreshTokenExpiresAt } = generateTokens(
    stored.user,
  );

  const rotated = await prisma.$transaction(async (tx) => {
    const { count } = await tx.refreshToken.deleteMany({ where: { token: oldToken } });
    if (count === 0) return false;
    await tx.refreshToken.create({
      data: { token: refreshToken, userId: stored.userId, expiresAt: refreshTokenExpiresAt },
    });
    return true;
  });

  if (!rotated) {
    return res.status(401).json({ error: "Invalid or expired refresh token" });
  }

  res.status(200).json({ accessToken, refreshToken });
}

export async function logout(req: Request, res: Response) {
  await prisma.refreshToken.deleteMany({ where: { userId: req.user!.sub } });
  logger.info({ userId: req.user!.sub }, "User logged out");
  res.status(204).end();
}

export async function me(req: Request, res: Response) {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.sub },
    select: { ...authUserSelect, createdAt: true },
  });
  if (!user) {
    return res.status(401).json({ error: "User no longer exists" });
  }
  res.status(200).json(user);
}
