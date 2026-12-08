import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import createHttpError from "http-errors";
import multer from "multer";
import { removeLocalFile } from "../utils/cloudinary.ts";

export const UPLOAD_DIR = path.resolve("uploads");
export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
    cb(null, `${randomUUID()}${ext}`);
  },
});

const multerUpload = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_SIZE, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(createHttpError(400, `Only images are allowed (${ALLOWED_MIME_TYPES.join(", ")})`));
    }
  },
});

export function uploadImage(req: Request, res: Response, next: NextFunction) {
  res.on("close", () => {
    if (req.file) void removeLocalFile(req.file.path);
  });

  multerUpload.single("image")(req, res, (err?: unknown) => {
    if (err instanceof multer.MulterError) {
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? `Image is too large (max ${MAX_IMAGE_SIZE / 1024 / 1024} MB)`
          : err.code === "LIMIT_UNEXPECTED_FILE"
            ? `Unexpected file field "${err.field}", use "image"`
            : err.message;
      return next(createHttpError(400, message));
    }
    next(err);
  });
}
