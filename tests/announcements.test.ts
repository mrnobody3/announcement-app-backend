import { readdir } from "node:fs/promises";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

vi.mock("../prisma/client.ts", () => ({
  default: {
    announcement: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  },
}));

vi.mock("../src/utils/cloudinary.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/utils/cloudinary.ts")>();
  return {
    ...original,
    uploadToCloudinary: vi.fn(async (path: string) => {
      await original.removeLocalFile(path);
      return "https://res.cloudinary.com/demo/image/upload/v1/announcements/abc123.jpg";
    }),
  };
});

import prisma from "../prisma/client.ts";
import app from "../app.ts";
import { uploadToCloudinary } from "../src/utils/cloudinary.ts";
import { UPLOAD_DIR } from "../src/middleware/upload.ts";
import { generateTokens } from "../src/utils/jwt.ts";

const db = vi.mocked(prisma, { deep: true });
const token = generateTokens({ id: 1, username: "ivan_petrenko" }).accessToken;
const author = { id: 1, username: "ivan_petrenko", email: "ivan@example.com", name: "Іван" };
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const tempFiles = async () => (await readdir(UPLOAD_DIR)).filter((f) => f !== ".gitkeep");

describe("POST /announcements with a photo (integration)", () => {
  it("uploads the image, stores its URL and removes the temp file", async () => {
    db.announcement.create.mockImplementation((async ({ data }: any) => ({
      id: 1,
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
      user: author,
    })) as any);

    const res = await request(app)
      .post("/announcements")
      .set("Authorization", `Bearer ${token}`)
      .field("title", "Продам велосипед")
      .field("description", "Trek у відмінному стані, розмір рами L")
      .field("price", "8500")
      .field("category", "sale")
      .attach("image", png, { filename: "bike.png", contentType: "image/png" });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: "Продам велосипед",
      price: 8500,
      imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/announcements/abc123.jpg",
      user: author,
    });
    expect(uploadToCloudinary).toHaveBeenCalledOnce();
    expect(await tempFiles()).toEqual([]);
  });

  it("rejects non-image files with 400", async () => {
    const res = await request(app)
      .post("/announcements")
      .set("Authorization", `Bearer ${token}`)
      .field("title", "Продам велосипед")
      .attach("image", Buffer.from("hello"), { filename: "a.txt", contentType: "text/plain" });

    expect(res.status).toBe(400);
    expect(uploadToCloudinary).not.toHaveBeenCalled();
  });

  it("removes the temp file when validation fails", async () => {
    const res = await request(app)
      .post("/announcements")
      .set("Authorization", `Bearer ${token}`)
      .field("title", "ok")
      .attach("image", png, { filename: "bike.png", contentType: "image/png" });

    expect(res.status).toBe(400);
    expect(uploadToCloudinary).not.toHaveBeenCalled();
    await vi.waitFor(async () => expect(await tempFiles()).toEqual([]));
  });

  it("does not upload the image of someone else's announcement (403)", async () => {
    db.announcement.findUnique.mockResolvedValue({ userId: 2 } as any);

    const res = await request(app)
      .patch("/announcements/5")
      .set("Authorization", `Bearer ${token}`)
      .attach("image", png, { filename: "bike.png", contentType: "image/png" });

    expect(res.status).toBe(403);
    expect(uploadToCloudinary).not.toHaveBeenCalled();
    await vi.waitFor(async () => expect(await tempFiles()).toEqual([]));
  });
});
