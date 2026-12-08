import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../prisma/client.ts", () => {
  const prisma = {
    user: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    refreshToken: { create: vi.fn(), deleteMany: vi.fn() },
    $transaction: vi.fn(async (ops: unknown) =>
      Array.isArray(ops) ? Promise.all(ops) : undefined,
    ),
  };
  return { default: prisma };
});

import prisma from "../prisma/client.ts";
import app from "../app.ts";
import { generateTokens, verifyToken, JWT_SECRET } from "../src/utils/jwt.ts";
import { authLimiter } from "../src/middleware/rateLimit.ts";

const db = vi.mocked(prisma, { deep: true });

beforeEach(async () => {
  for (const ip of ["::ffff:127.0.0.1", "127.0.0.1", "::1"]) {
    await authLimiter.resetKey(ip);
  }
});

describe("utils/jwt (unit)", () => {
  const user = { id: 7, username: "ivan_petrenko" };

  it("generates an access token that verifies with the right payload", () => {
    const { accessToken } = generateTokens(user);

    expect(verifyToken(accessToken, "access")).toEqual({
      sub: 7,
      username: "ivan_petrenko",
      type: "access",
    });
  });

  it("does not accept a refresh token as an access token", () => {
    const { refreshToken } = generateTokens(user);

    expect(verifyToken(refreshToken, "refresh")).not.toBeNull();
    expect(verifyToken(refreshToken, "access")).toBeNull();
  });

  it("rejects tampered and expired tokens", () => {
    const { accessToken } = generateTokens(user);
    const tampered = accessToken.slice(0, -2) + (accessToken.endsWith("A") ? "BB" : "AA");
    const expired = jwt.sign(
      { sub: 7, username: "ivan_petrenko", type: "access" },
      JWT_SECRET,
      { expiresIn: -10 },
    );

    expect(verifyToken(tampered, "access")).toBeNull();
    expect(verifyToken(expired, "access")).toBeNull();
  });

  it("issues a unique refresh token every time", () => {
    expect(generateTokens(user).refreshToken).not.toBe(generateTokens(user).refreshToken);
  });
});

describe("password hashing (unit)", () => {
  it("stores a hash, not the password, and verifies it", async () => {
    const hash = await bcrypt.hash("secret123", 10);

    expect(hash).not.toBe("secret123");
    expect(await bcrypt.compare("secret123", hash)).toBe(true);
    expect(await bcrypt.compare("wrong-password", hash)).toBe(false);
  });
});

describe("POST /auth/register (integration)", () => {
  const validUser = {
    username: "ivan_petrenko",
    email: "Ivan@Example.com",
    password: "secret123",
    name: "Іван",
  };

  it("returns 201 with the user and tokens for valid data", async () => {
    db.user.findFirst.mockResolvedValue(null);
    db.user.create.mockImplementation((async ({ data }: any) => ({
      id: 1,
      username: data.username,
      email: data.email,
      name: data.name,
    })) as any);

    const res = await request(app).post("/auth/register").send(validUser);

    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({
      id: 1,
      username: "ivan_petrenko",
      email: "ivan@example.com",
      name: "Іван",
    });
    expect(verifyToken(res.body.accessToken, "access")?.sub).toBe(1);
    expect(res.body.refreshToken).toEqual(expect.any(String));

    const saved = db.user.create.mock.calls[0]![0].data as any;
    expect(saved.password).not.toBe("secret123");
    expect(await bcrypt.compare("secret123", saved.password)).toBe(true);
  });

  it("returns 400 and does not touch the DB for invalid data", async () => {
    const res = await request(app)
      .post("/auth/register")
      .send({ ...validUser, email: "not-an-email", password: "123" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("returns 409 when the username or email is taken", async () => {
    db.user.findFirst.mockResolvedValue({ id: 99 } as any);

    const res = await request(app).post("/auth/register").send(validUser);

    expect(res.status).toBe(409);
  });
});

describe("POST /auth/login (integration)", () => {
  it("returns 401 for a wrong password", async () => {
    db.user.findUnique.mockResolvedValue({
      id: 1,
      username: "ivan_petrenko",
      email: "ivan@example.com",
      name: "Іван",
      password: await bcrypt.hash("correct-password", 10),
      createdAt: new Date(),
    });

    const res = await request(app)
      .post("/auth/login")
      .send({ username: "ivan_petrenko", password: "wrong-password" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid credentials" });
    expect(res.body.accessToken).toBeUndefined();
  });

  it("returns 401 for an unknown user (same message, no user enumeration)", async () => {
    db.user.findUnique.mockResolvedValue(null);

    const res = await request(app)
      .post("/auth/login")
      .send({ username: "nobody", password: "whatever" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid credentials" });
  });
});

describe("security middleware (integration)", () => {
  it("limits /auth routes to 10 requests per IP, then returns 429", async () => {
    db.user.findUnique.mockResolvedValue(null);
    const login = () =>
      request(app).post("/auth/login").send({ username: "x", password: "y" });

    for (let i = 0; i < 10; i++) {
      expect((await login()).status).toBe(401);
    }
    const blocked = await login();

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: "Too many requests, please try again later" });
  });

  it("does not rate-limit non-auth routes", async () => {
    db.user.findUnique.mockResolvedValue(null);
    for (let i = 0; i < 11; i++) {
      await request(app).post("/auth/login").send({ username: "x", password: "y" });
    }

    const res = await request(app).get("/unknown-route");
    expect(res.status).toBe(404);
  });

  it("sets helmet security headers", async () => {
    const res = await request(app).get("/unknown-route");

    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows CORS only for origins from ALLOWED_ORIGINS", async () => {
    const allowed = await request(app)
      .get("/unknown-route")
      .set("Origin", "http://localhost:5173");
    const denied = await request(app)
      .get("/unknown-route")
      .set("Origin", "https://evil.example.com");

    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
